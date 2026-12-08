import { GoogleGenAI, Type, type Schema } from "@google/genai";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  PARSE_CONFIDENCE_LEVELS,
  normalizeParsedQuota,
  parseIsoTimestampWithOffset,
  type ParsedQuotaResult,
} from "@/domain/parse";
import { PROVIDER_PRESETS } from "@/domain/providers";
import { QUOTA_TYPES } from "@/domain/quota";
import { extractQuotaFromText } from "@/domain/text-extractor";
import type { AuthenticatedUser } from "@/lib/auth";
import { requireSessionUser } from "./auth";
import { formatZodIssues, jsonError, parseJsonBody } from "./http";

export const MAX_PARSE_IMAGE_BYTES = 4 * 1024 * 1024;
export const MAX_PARSE_TEXT_LENGTH = 50_000;
export const DEFAULT_GEMINI_PARSE_MODEL = "gemini-3.5-flash-lite";
export const DEFAULT_GEMINI_FALLBACK_MODELS = [
  "gemini-3.5-flash",
  "gemini-3.6-flash",
] as const;

export const ALLOWED_IMAGE_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
] as const;

export type AllowedImageMimeType = (typeof ALLOWED_IMAGE_MIME_TYPES)[number];

export type ParseErrorCode =
  | "INVALID_JSON"
  | "INVALID_MULTIPART_BODY"
  | "VALIDATION_ERROR"
  | "MISSING_IMAGE"
  | "TEXT_TOO_LONG"
  | "INVALID_IMAGE_DATA_URL"
  | "UNSUPPORTED_IMAGE_TYPE"
  | "EMPTY_IMAGE"
  | "IMAGE_TOO_LARGE"
  | "GEMINI_API_KEY_MISSING"
  | "GEMINI_KEY_REQUIRED"
  | "GEMINI_RATE_LIMITED"
  | "GEMINI_AUTH_ERROR"
  | "GEMINI_MODEL_NOT_FOUND"
  | "GEMINI_UNAVAILABLE"
  | "GEMINI_REQUEST_FAILED"
  | "GEMINI_EMPTY_RESPONSE"
  | "GEMINI_INVALID_JSON"
  | "GEMINI_SCHEMA_VALIDATION_FAILED";

export interface ParseAccountContext {
  accountId?: string | null;
  accountLabel?: string | null;
  providerHint?: string | null;
}

export interface GeminiVisionRequest {
  model: string;
  mimeType: AllowedImageMimeType;
  base64Data: string;
  capturedAtIso: string;
  accountContext?: ParseAccountContext;
}

export type GeminiGenerateFn = (
  input: GeminiVisionRequest,
  apiKey: string,
) => Promise<string | null | undefined>;

export interface ParseHandlersOptions {
  generateContent?: GeminiGenerateFn;
  getApiKey?: () => string | undefined;
  getUser?: (request: Request) => Promise<AuthenticatedUser | null>;
  requireAuth?: boolean;
  model?: string;
  fallbackModels?: readonly string[];
}

const geminiParsedMeterSchema = z.object({
  name: z.string().nullish().transform((value) => value ?? null),
  meter_type: z.enum(QUOTA_TYPES).nullish().transform((value) => value ?? null),
  remaining_value: z
    .number()
    .finite()
    .min(0, "Remaining value cannot be negative.")
    .nullish()
    .transform((value) => value ?? null),
  max_value: z
    .number()
    .finite()
    .positive("Max value must be greater than 0.")
    .nullish()
    .transform((value) => value ?? null),
  quota_percent_remaining: z
    .number()
    .finite()
    .min(0, "Remaining percentage cannot be below 0.")
    .max(100, "Remaining percentage cannot exceed 100.")
    .nullish()
    .transform((value) => value ?? null),
  resets_at: z.string().nullish().transform((value) => value ?? null),
  relative_reset_text: z.string().nullish().transform((value) => value ?? null),
});

export const geminiParsedQuotaSchema = z.object({
  provider: z.string().nullish().transform((value) => value ?? null),
  account_identifier: z.string().nullish().transform((value) => value ?? null),
  meter_type: z.enum(QUOTA_TYPES).nullish().transform((value) => value ?? null),
  remaining_value: z
    .number()
    .finite()
    .min(0, "Remaining value cannot be negative.")
    .nullish()
    .transform((value) => value ?? null),
  max_value: z
    .number()
    .finite()
    .positive("Max value must be greater than 0.")
    .nullish()
    .transform((value) => value ?? null),
  quota_percent_remaining: z
    .number()
    .finite()
    .min(0, "Remaining percentage cannot be below 0.")
    .max(100, "Remaining percentage cannot exceed 100.")
    .nullish()
    .transform((value) => value ?? null),
  resets_at: z.string().nullish().transform((value) => value ?? null),
  relative_reset_text: z.string().nullish().transform((value) => value ?? null),
  confidence: z.enum(PARSE_CONFIDENCE_LEVELS),
  notes: z.string().nullish().transform((value) => value ?? null),
  meters: z
    .array(geminiParsedMeterSchema)
    .nullish()
    .transform((value) => value ?? null),
});

export const GEMINI_PARSE_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    provider: {
      type: Type.STRING,
      nullable: true,
      description: `AI tool or provider name (prefer presets like ${PROVIDER_PRESETS.join(", ")}, or another visible provider name). Null if unclear.`,
    },
    account_identifier: {
      type: Type.STRING,
      nullable: true,
      description:
        "Visible account label, email address, workspace name, or CLI profile identifier. Null if not shown.",
    },
    meter_type: {
      type: Type.STRING,
      format: "enum",
      enum: [...QUOTA_TYPES],
      nullable: true,
      description:
        "Quota meter primitive: 'rolling' for multi-hour session windows, 'weekly' for periodic weekly/monthly caps, or 'credits' for numeric credit balances.",
    },
    remaining_value: {
      type: Type.NUMBER,
      nullable: true,
      description:
        "Remaining numeric quota or credits (or remaining percentage out of 100 when only a percentage is shown).",
    },
    max_value: {
      type: Type.NUMBER,
      nullable: true,
      description:
        "Total capacity/denominator if visible (use 100 when the UI displays percentage remaining, or null when only a raw credit balance is shown).",
    },
    quota_percent_remaining: {
      type: Type.NUMBER,
      nullable: true,
      description:
        "Remaining quota percentage from 0 to 100. If the UI reports percent USED (e.g. 80% used, or a progress bar 12% filled), convert to remaining (20 or 88).",
    },
    resets_at: {
      type: Type.STRING,
      nullable: true,
      description:
        "ISO-8601 reset timestamp if an explicit date or clock time is visible, resolved using the client's capturedAt timezone context. Null if unknown.",
    },
    relative_reset_text: {
      type: Type.STRING,
      nullable: true,
      description:
        "Verbatim relative reset phrase from the screenshot (e.g. 'resets in 3h 20m'), or null if no relative countdown is shown.",
    },
    confidence: {
      type: Type.STRING,
      format: "enum",
      enum: [...PARSE_CONFIDENCE_LEVELS],
      description: "Extraction confidence: 'high', 'medium', or 'low'.",
    },
    notes: {
      type: Type.STRING,
      nullable: true,
      description:
        "Short note explaining any ambiguity, multiple meters, percent-used conversion, or why confidence is not high.",
    },
    meters: {
      type: Type.ARRAY,
      nullable: true,
      description:
        "All distinct quota/usage meters visible in the screenshot, ordered top-to-bottom (for example: 'Gemini Models · Weekly limit', 'Gemini Models · 5h limit', 'Claude and GPT models · Weekly limit'). Always include every visible meter row.",
      items: {
        type: Type.OBJECT,
        properties: {
          name: {
            type: Type.STRING,
            nullable: true,
            description:
              "Clear meter label combining section/model group and window (e.g. 'Gemini Models · Weekly limit', 'Gemini Models · 5h limit', 'Current session', 'This week').",
          },
          meter_type: {
            type: Type.STRING,
            format: "enum",
            enum: [...QUOTA_TYPES],
            nullable: true,
            description:
              "Quota meter primitive: 'rolling' for multi-hour session windows (e.g. 5h limit, Current session), 'weekly' for periodic weekly/monthly caps (e.g. Weekly limit, This week), or 'credits' for numeric credit balances.",
          },
          remaining_value: {
            type: Type.NUMBER,
            nullable: true,
            description:
              "Remaining numeric quota or credits (or remaining percentage out of 100 when only a percentage is shown).",
          },
          max_value: {
            type: Type.NUMBER,
            nullable: true,
            description:
              "Total capacity/denominator (use 100 when percentage is shown, or null for raw credit balances).",
          },
          quota_percent_remaining: {
            type: Type.NUMBER,
            nullable: true,
            description:
              "Remaining quota percentage from 0 to 100. If the UI reports percent USED (or a progress bar measuring usage), convert to remaining.",
          },
          resets_at: {
            type: Type.STRING,
            nullable: true,
            description:
              "ISO-8601 reset timestamp if an explicit date or clock time is visible for this meter, resolved using capturedAt. Null if unknown.",
          },
          relative_reset_text: {
            type: Type.STRING,
            nullable: true,
            description:
              "Verbatim relative reset phrase for this meter (e.g. 'Resets in 5d 20h', 'Resets in 2h 17m'), or null if none shown.",
          },
        },
        required: [
          "name",
          "meter_type",
          "remaining_value",
          "max_value",
          "quota_percent_remaining",
          "resets_at",
          "relative_reset_text",
        ],
      },
    },
  },
  required: [
    "provider",
    "account_identifier",
    "meter_type",
    "remaining_value",
    "max_value",
    "quota_percent_remaining",
    "resets_at",
    "relative_reset_text",
    "confidence",
    "notes",
    "meters",
  ],
};

const PARSE_SYSTEM_INSTRUCTION = [
  "You extract AI subscription usage, rate-limit, and credit balance data from screenshots for Quqoo.",
  "Return ONLY valid JSON matching the configured response schema.",
  "Guidelines:",
  "- Focus strictly on the usage/quota panel, popover, or status bar; ignore surrounding editor code, model-picker dropdowns, promo buttons ('Upgrade to AI Ultra'), or OS taskbars.",
  "- Always extract EVERY visible quota/usage meter into the `meters` array in top-to-bottom (or left-to-right) order, combining any section/model header and limit name into `name` (e.g. 'Gemini Models · Weekly limit', 'Gemini Models · 5h limit', 'Claude and GPT models · Weekly limit', 'Current session', 'This week').",
  "- Also copy the first/primary meter's values into the top-level fields (`meter_type`, `remaining_value`, `max_value`, `quota_percent_remaining`, `resets_at`, `relative_reset_text`).",
  "- Map 'Current session' / 'Session' / '5h limit' to meter_type 'rolling', and 'This week' / 'Weekly' / 'Weekly limit' to meter_type 'weekly'.",
  "- If the screenshot shows percent USED (e.g. '12% used', '67% used', '100% used') OR a compact bar whose fill matches percent USED (e.g. 'Session 12%' with a 12%-filled bar), convert to REMAINING (88, 33, or 0) in quota_percent_remaining and remaining_value (with max_value 100) and note the conversion.",
  "- If the screenshot shows percent LEFT (e.g. '9% left', '23% left', '100% left'), set quota_percent_remaining to that number, remaining_value to that number, and max_value to 100.",
  "- If a relative countdown is shown (e.g. 'resets in 3h 20m', 'Resets in 5d 11h', 'Reset in 2h 35m', 'available in 45m'), copy that phrase verbatim into relative_reset_text.",
  "- If an absolute date, weekday, or clock time is shown (e.g. 'Resets at 1:00 PM', 'Resets Thursday 8:00 PM', 'Resets Dec 10 at 5:00 PM'), resolve resets_at as an ISO-8601 timestamp using the provided capturedAt local timestamp and timezone.",
  "- If the image does not show AI quota/usage information or key numbers are illegible, set confidence to 'low' and explain briefly in notes instead of guessing.",
].join("\n");

const optionalContextString = z
  .string()
  .trim()
  .max(240)
  .optional()
  .nullable()
  .transform((value) => (value && value.length > 0 ? value : null));

const jsonParseRequestSchema = z
  .object({
    image: z.string().trim().optional(),
    text: z.string().optional(),
    capturedAt: z.string().optional(),
    captured_at: z.string().optional(),
    accountId: optionalContextString,
    account_id: optionalContextString,
    accountLabel: optionalContextString,
    account_label: optionalContextString,
    providerHint: optionalContextString,
    provider_hint: optionalContextString,
  })
  .superRefine((data, ctx) => {
    const hasImage = typeof data.image === "string" && data.image.trim().length > 0;
    const hasText = typeof data.text === "string" && data.text.trim().length > 0;
    if (!hasImage && !hasText) {
      ctx.addIssue({
        code: "custom",
        path: ["image"],
        message: "Either an image data URL or usage text is required.",
      });
    }

    const rawCapturedAt = data.capturedAt ?? data.captured_at;
    if (!rawCapturedAt || !rawCapturedAt.trim()) {
      ctx.addIssue({
        code: "custom",
        path: ["capturedAt"],
        message: "capturedAt is required and must be an ISO-8601 timestamp with timezone offset.",
      });
      return;
    }

    if (parseIsoTimestampWithOffset(rawCapturedAt) === null) {
      ctx.addIssue({
        code: "custom",
        path: ["capturedAt"],
        message:
          "capturedAt must be a valid ISO-8601 timestamp including a timezone offset (e.g. '2026-12-07T23:12:08+08:00' or '...Z').",
      });
    }
  });

function parseErrorResponse(
  status: number,
  code: ParseErrorCode,
  error: string,
  options: {
    fallbackToManual: boolean;
    extras?: Record<string, unknown>;
  },
): NextResponse {
  return jsonError(status, error, {
    code,
    fallbackToManual: options.fallbackToManual,
    ...options.extras,
  });
}

function emptyImageError(message: string): NextResponse {
  return parseErrorResponse(400, "EMPTY_IMAGE", message, { fallbackToManual: false });
}

function imageTooLargeError(): NextResponse {
  return parseErrorResponse(
    413,
    "IMAGE_TOO_LARGE",
    `Image size exceeds the ${Math.round(MAX_PARSE_IMAGE_BYTES / (1024 * 1024))} MB upload limit.`,
    { fallbackToManual: true },
  );
}

export function normalizeImageMimeType(rawMimeType: string): AllowedImageMimeType | null {
  const baseMime = rawMimeType.split(";")[0]?.trim().toLowerCase() ?? "";
  const normalized = baseMime === "image/jpg" ? "image/jpeg" : baseMime;
  if ((ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(normalized)) {
    return normalized as AllowedImageMimeType;
  }
  return null;
}

const DATA_URL_REGEX = /^data:([^;,]+);base64,([\s\S]+)$/i;
const STRICT_BASE64_REGEX = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

type ExtractedImageResult =
  | { ok: true; mimeType: AllowedImageMimeType; base64Data: string }
  | { ok: false; response: NextResponse };

export function parseDataUrlImage(dataUrl: string): ExtractedImageResult {
  const match = DATA_URL_REGEX.exec(dataUrl.trim());
  if (!match) {
    return {
      ok: false,
      response: parseErrorResponse(
        400,
        "INVALID_IMAGE_DATA_URL",
        "Image must be a valid base64 data URL (e.g. 'data:image/png;base64,...').",
        { fallbackToManual: false },
      ),
    };
  }

  const mimeType = normalizeImageMimeType(match[1]);
  if (!mimeType) {
    return {
      ok: false,
      response: parseErrorResponse(
        400,
        "UNSUPPORTED_IMAGE_TYPE",
        `Unsupported image MIME type "${match[1]}". Allowed types: ${ALLOWED_IMAGE_MIME_TYPES.join(", ")}.`,
        { fallbackToManual: false },
      ),
    };
  }

  const cleanBase64 = match[2].replace(/\s+/g, "");
  if (!cleanBase64) {
    return {
      ok: false,
      response: emptyImageError("Image payload is empty."),
    };
  }

  if (!STRICT_BASE64_REGEX.test(cleanBase64)) {
    return {
      ok: false,
      response: parseErrorResponse(
        400,
        "INVALID_IMAGE_DATA_URL",
        "Image data URL contains invalid base64 content.",
        { fallbackToManual: false },
      ),
    };
  }

  const buffer = Buffer.from(cleanBase64, "base64");
  if (buffer.byteLength === 0) {
    return {
      ok: false,
      response: emptyImageError("Image payload is empty."),
    };
  }

  if (buffer.byteLength > MAX_PARSE_IMAGE_BYTES) {
    return {
      ok: false,
      response: imageTooLargeError(),
    };
  }

  return { ok: true, mimeType, base64Data: cleanBase64 };
}

type ParsedRequestPayloadResult =
  | {
      ok: true;
      kind: "image";
      mimeType: AllowedImageMimeType;
      base64Data: string;
      capturedAtIso: string;
      capturedAtDate: Date;
      accountContext?: ParseAccountContext;
    }
  | {
      ok: true;
      kind: "text";
      text: string;
      capturedAtIso: string;
      capturedAtDate: Date;
      accountContext?: ParseAccountContext;
    }
  | { ok: false; response: NextResponse };

function readFormString(formData: FormData, ...keys: string[]): string | null {
  for (const key of keys) {
    const value = formData.get(key);
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (trimmed.length > 0) {
        return trimmed;
      }
    }
  }
  return null;
}

function isBlobLike(value: unknown): value is Blob {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as Blob).arrayBuffer === "function" &&
    typeof (value as Blob).type === "string"
  );
}

function validateTextLength(rawText: string):
  | { ok: true; text: string }
  | { ok: false; response: NextResponse } {
  const trimmed = rawText.trim();
  if (trimmed.length > MAX_PARSE_TEXT_LENGTH) {
    return {
      ok: false,
      response: parseErrorResponse(
        413,
        "TEXT_TOO_LONG",
        `Input text exceeds the ${MAX_PARSE_TEXT_LENGTH.toLocaleString()} character limit.`,
        { fallbackToManual: true },
      ),
    };
  }
  return { ok: true, text: trimmed };
}

async function extractMultipartPayload(request: Request): Promise<ParsedRequestPayloadResult> {
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return {
      ok: false,
      response: parseErrorResponse(
        400,
        "INVALID_MULTIPART_BODY",
        "Invalid multipart/form-data request body.",
        { fallbackToManual: false },
      ),
    };
  }

  const rawCapturedAt = readFormString(formData, "capturedAt", "captured_at");
  const capturedAtDate = rawCapturedAt ? parseIsoTimestampWithOffset(rawCapturedAt) : null;
  if (!rawCapturedAt || !capturedAtDate) {
    return {
      ok: false,
      response: parseErrorResponse(
        400,
        "VALIDATION_ERROR",
        "capturedAt is required and must be an ISO-8601 timestamp with timezone offset.",
        {
          fallbackToManual: false,
          extras: {
            issues: [
              {
                path: "capturedAt",
                code: "custom",
                message:
                  "capturedAt must be a valid ISO-8601 timestamp including a timezone offset (e.g. '2026-12-07T23:12:08+08:00' or '...Z').",
              },
            ],
          },
        },
      ),
    };
  }

  const accountId = readFormString(formData, "accountId", "account_id");
  const accountLabel = readFormString(formData, "accountLabel", "account_label");
  const providerHint = readFormString(formData, "providerHint", "provider_hint");
  const accountContext =
    accountId || accountLabel || providerHint
      ? { accountId, accountLabel, providerHint }
      : undefined;

  const imageEntry = formData.get("image") ?? formData.get("file");
  if (imageEntry === null) {
    const textEntry = readFormString(formData, "text");
    if (textEntry) {
      const checked = validateTextLength(textEntry);
      if (!checked.ok) {
        return checked;
      }
      return {
        ok: true,
        kind: "text",
        text: checked.text,
        capturedAtIso: rawCapturedAt,
        capturedAtDate,
        accountContext,
      };
    }

    return {
      ok: false,
      response: parseErrorResponse(400, "MISSING_IMAGE", "No image file provided in form data.", {
        fallbackToManual: false,
      }),
    };
  }

  let extractedImage: ExtractedImageResult;
  if (typeof imageEntry === "string") {
    extractedImage = parseDataUrlImage(imageEntry);
  } else if (isBlobLike(imageEntry)) {
    const mimeType = normalizeImageMimeType(imageEntry.type);
    if (!mimeType) {
      return {
        ok: false,
        response: parseErrorResponse(
          400,
          "UNSUPPORTED_IMAGE_TYPE",
          `Unsupported image MIME type "${imageEntry.type || "unknown"}". Allowed types: ${ALLOWED_IMAGE_MIME_TYPES.join(", ")}.`,
          { fallbackToManual: false },
        ),
      };
    }

    if (imageEntry.size === 0) {
      return {
        ok: false,
        response: emptyImageError("Uploaded image file is empty."),
      };
    }

    if (imageEntry.size > MAX_PARSE_IMAGE_BYTES) {
      return {
        ok: false,
        response: imageTooLargeError(),
      };
    }

    const buffer = Buffer.from(await imageEntry.arrayBuffer());
    if (buffer.byteLength === 0) {
      return {
        ok: false,
        response: emptyImageError("Uploaded image file is empty."),
      };
    }
    if (buffer.byteLength > MAX_PARSE_IMAGE_BYTES) {
      return {
        ok: false,
        response: imageTooLargeError(),
      };
    }

    extractedImage = {
      ok: true,
      mimeType,
      base64Data: buffer.toString("base64"),
    };
  } else {
    return {
      ok: false,
      response: parseErrorResponse(400, "MISSING_IMAGE", "Image field must be a file upload.", {
        fallbackToManual: false,
      }),
    };
  }

  if (!extractedImage.ok) {
    return extractedImage;
  }

  return {
    ok: true,
    kind: "image",
    mimeType: extractedImage.mimeType,
    base64Data: extractedImage.base64Data,
    capturedAtIso: rawCapturedAt,
    capturedAtDate,
    accountContext,
  };
}

async function extractJsonPayload(request: Request): Promise<ParsedRequestPayloadResult> {
  const bodyResult = await parseJsonBody(request);
  if (!bodyResult.ok) {
    return {
      ok: false,
      response: parseErrorResponse(400, "INVALID_JSON", "Invalid JSON request body.", {
        fallbackToManual: false,
      }),
    };
  }

  const parsedBody = jsonParseRequestSchema.safeParse(bodyResult.data);
  if (!parsedBody.success) {
    return {
      ok: false,
      response: parseErrorResponse(400, "VALIDATION_ERROR", "Validation failed.", {
        fallbackToManual: false,
        extras: {
          issues: formatZodIssues(parsedBody.error.issues),
        },
      }),
    };
  }

  const rawCapturedAt = (parsedBody.data.capturedAt ?? parsedBody.data.captured_at)!.trim();
  const capturedAtDate = parseIsoTimestampWithOffset(rawCapturedAt)!;

  const accountId = parsedBody.data.accountId ?? parsedBody.data.account_id ?? null;
  const accountLabel = parsedBody.data.accountLabel ?? parsedBody.data.account_label ?? null;
  const providerHint = parsedBody.data.providerHint ?? parsedBody.data.provider_hint ?? null;
  const accountContext =
    accountId || accountLabel || providerHint
      ? { accountId, accountLabel, providerHint }
      : undefined;

  if (parsedBody.data.image && parsedBody.data.image.trim().length > 0) {
    const extractedImage = parseDataUrlImage(parsedBody.data.image);
    if (!extractedImage.ok) {
      return extractedImage;
    }

    return {
      ok: true,
      kind: "image",
      mimeType: extractedImage.mimeType,
      base64Data: extractedImage.base64Data,
      capturedAtIso: rawCapturedAt,
      capturedAtDate,
      accountContext,
    };
  }

  const checked = validateTextLength(parsedBody.data.text ?? "");
  if (!checked.ok) {
    return checked;
  }

  return {
    ok: true,
    kind: "text",
    text: checked.text,
    capturedAtIso: rawCapturedAt,
    capturedAtDate,
    accountContext,
  };
}

export function buildParsePrompt(options: {
  capturedAtIso: string;
  accountContext?: ParseAccountContext;
}): string {
  const lines = [
    "Extract the AI subscription quota, rate-limit, or credit balance details from this screenshot.",
    `Client local capture timestamp (ISO-8601): ${options.capturedAtIso}`,
  ];

  if (options.accountContext?.providerHint) {
    lines.push(`Target card provider hint: ${options.accountContext.providerHint}`);
  }
  if (options.accountContext?.accountLabel) {
    lines.push(`Target card account label: ${options.accountContext.accountLabel}`);
  }
  if (options.accountContext?.accountId) {
    lines.push(`Target card account id: ${options.accountContext.accountId}`);
  }

  return lines.join("\n");
}

function stripMarkdownJsonFence(rawText: string): string {
  const trimmed = rawText.trim();
  const fenceMatch = /^```(?:json)?\s*\r?\n([\s\S]*?)\r?\n```$/i.exec(trimmed);
  return fenceMatch ? fenceMatch[1].trim() : trimmed;
}

function createDefaultGeminiGenerateFn(): GeminiGenerateFn {
  return async (input, apiKey) => {
    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model: input.model,
      contents: [
        {
          role: "user",
          parts: [
            {
              inlineData: {
                mimeType: input.mimeType,
                data: input.base64Data,
              },
            },
            {
              text: buildParsePrompt({
                capturedAtIso: input.capturedAtIso,
                accountContext: input.accountContext,
              }),
            },
          ],
        },
      ],
      config: {
        systemInstruction: PARSE_SYSTEM_INSTRUCTION,
        temperature: 0,
        responseMimeType: "application/json",
        responseSchema: GEMINI_PARSE_RESPONSE_SCHEMA,
      },
    });

    return response.text;
  };
}

function extractErrorStatusAndMessage(error: unknown): {
  status: number;
  normalizedMessage: string;
} {
  const status =
    typeof error === "object" && error !== null && "status" in error
      ? Number((error as { status?: unknown }).status)
      : NaN;
  const message = error instanceof Error ? error.message : String(error ?? "");
  return { status, normalizedMessage: message.toLowerCase() };
}

function isModelNotFoundError(status: number, normalizedMessage: string): boolean {
  return (
    status === 404 ||
    normalizedMessage.includes("not_found") ||
    normalizedMessage.includes("is no longer available")
  );
}

function isTransientUnavailableError(status: number, normalizedMessage: string): boolean {
  return (
    status === 503 ||
    normalizedMessage.includes("unavailable") ||
    normalizedMessage.includes("high demand")
  );
}

function isFallbackEligibleGeminiError(error: unknown): boolean {
  const { status, normalizedMessage } = extractErrorStatusAndMessage(error);
  return (
    isTransientUnavailableError(status, normalizedMessage) ||
    isModelNotFoundError(status, normalizedMessage)
  );
}

function mapGeminiSdkError(error: unknown): NextResponse {
  const { status, normalizedMessage } = extractErrorStatusAndMessage(error);

  if (
    status === 429 ||
    normalizedMessage.includes("429") ||
    normalizedMessage.includes("resource_exhausted") ||
    normalizedMessage.includes("rate limit") ||
    normalizedMessage.includes("quota")
  ) {
    return parseErrorResponse(
      429,
      "GEMINI_RATE_LIMITED",
      "Gemini vision parser is temporarily rate-limited. Enter quota values manually.",
      { fallbackToManual: true },
    );
  }

  if (
    status === 401 ||
    status === 403 ||
    normalizedMessage.includes("api_key_invalid") ||
    normalizedMessage.includes("api key not valid") ||
    normalizedMessage.includes("permission_denied") ||
    normalizedMessage.includes("unauthenticated")
  ) {
    return parseErrorResponse(
      502,
      "GEMINI_AUTH_ERROR",
      "Gemini API credentials were rejected. Enter quota values manually.",
      { fallbackToManual: true },
    );
  }

  if (isModelNotFoundError(status, normalizedMessage)) {
    return parseErrorResponse(
      502,
      "GEMINI_MODEL_NOT_FOUND",
      "Configured Gemini vision model is unavailable or not found. Enter quota values manually.",
      { fallbackToManual: true },
    );
  }

  if (isTransientUnavailableError(status, normalizedMessage)) {
    return parseErrorResponse(
      503,
      "GEMINI_UNAVAILABLE",
      "Gemini vision parser is temporarily unavailable. Enter quota values manually.",
      { fallbackToManual: true },
    );
  }

  return parseErrorResponse(
    502,
    "GEMINI_REQUEST_FAILED",
    "Gemini vision parser request failed. Enter quota values manually.",
    { fallbackToManual: true },
  );
}

function resolveModelCandidates(options: ParseHandlersOptions): string[] {
  const explicitModel = options.model?.trim() || process.env.GEMINI_MODEL?.trim() || "";
  const rawList = explicitModel
    ? [explicitModel, ...(options.fallbackModels ?? [])]
    : [
        DEFAULT_GEMINI_PARSE_MODEL,
        ...(options.fallbackModels ?? DEFAULT_GEMINI_FALLBACK_MODELS),
      ];

  const seen = new Set<string>();
  const candidates: string[] = [];
  for (const candidate of rawList) {
    const trimmed = candidate.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      candidates.push(trimmed);
    }
  }
  return candidates;
}

/**
 * Builds testable parsing handlers supporting Gemini Vision for screenshots
 * (`@google/genai`) and deterministic extraction for copied usage text.
 */
export function createParseHandlers(options: ParseHandlersOptions = {}) {
  const generateContent = options.generateContent ?? createDefaultGeminiGenerateFn();
  const shouldRequireAuth = options.requireAuth ?? true;

  return {
    async parseScreenshot(request: Request): Promise<NextResponse> {
      let currentUser: AuthenticatedUser | null = null;
      if (shouldRequireAuth) {
        const auth = await requireSessionUser(request, { getUser: options.getUser });
        if ("response" in auth) {
          return auth.response;
        }
        currentUser = auth.user;
      }

      const contentType = request.headers.get("content-type")?.toLowerCase() ?? "";
      const payloadResult = contentType.includes("multipart/form-data")
        ? await extractMultipartPayload(request)
        : await extractJsonPayload(request);

      if (!payloadResult.ok) {
        return payloadResult.response;
      }

      if (payloadResult.kind === "text") {
        const normalized: ParsedQuotaResult = extractQuotaFromText(payloadResult.text, {
          capturedAt: payloadResult.capturedAtDate,
          capturedAtIso: payloadResult.capturedAtIso,
          providerHint: payloadResult.accountContext?.providerHint ?? null,
          accountLabel: payloadResult.accountContext?.accountLabel ?? null,
        });
        return NextResponse.json(normalized, { status: 200 });
      }

      const apiKey = options.getApiKey
        ? options.getApiKey()?.trim()
        : currentUser?.geminiApiKey?.trim() ||
          (currentUser?.isOwner ? process.env.GEMINI_API_KEY?.trim() : undefined);

      if (!apiKey) {
        if (currentUser && !currentUser.isOwner) {
          return parseErrorResponse(
            403,
            "GEMINI_KEY_REQUIRED",
            "No personal Gemini API key configured. Using local OCR instead.",
            { fallbackToManual: true },
          );
        }
        return parseErrorResponse(
          503,
          "GEMINI_API_KEY_MISSING",
          "GEMINI_API_KEY is not configured on the server. Enter quota values manually.",
          { fallbackToManual: true },
        );
      }

      const modelCandidates = resolveModelCandidates(options);

      let rawResponseText: string | null | undefined;
      let lastError: unknown = null;
      let succeeded = false;

      for (let index = 0; index < modelCandidates.length; index += 1) {
        const model = modelCandidates[index];
        try {
          rawResponseText = await generateContent(
            {
              model,
              mimeType: payloadResult.mimeType,
              base64Data: payloadResult.base64Data,
              capturedAtIso: payloadResult.capturedAtIso,
              accountContext: payloadResult.accountContext,
            },
            apiKey,
          );
          succeeded = true;
          break;
        } catch (error) {
          lastError = error;
          const hasNext = index < modelCandidates.length - 1;
          if (hasNext && isFallbackEligibleGeminiError(error)) {
            continue;
          }
          return mapGeminiSdkError(error);
        }
      }

      if (!succeeded) {
        return mapGeminiSdkError(lastError);
      }

      if (!rawResponseText || !rawResponseText.trim()) {
        return parseErrorResponse(
          422,
          "GEMINI_EMPTY_RESPONSE",
          "Gemini returned an empty response for this screenshot. Enter quota values manually.",
          { fallbackToManual: true },
        );
      }

      let rawJson: unknown;
      try {
        rawJson = JSON.parse(stripMarkdownJsonFence(rawResponseText));
      } catch {
        return parseErrorResponse(
          422,
          "GEMINI_INVALID_JSON",
          "Gemini returned non-JSON output for this screenshot. Enter quota values manually.",
          { fallbackToManual: true },
        );
      }

      const validated = geminiParsedQuotaSchema.safeParse(rawJson);
      if (!validated.success) {
        return parseErrorResponse(
          422,
          "GEMINI_SCHEMA_VALIDATION_FAILED",
          "Gemini output did not match the expected quota schema. Enter quota values manually.",
          {
            fallbackToManual: true,
            extras: {
              issues: formatZodIssues(validated.error.issues),
            },
          },
        );
      }

      const normalized: ParsedQuotaResult = normalizeParsedQuota(
        validated.data,
        payloadResult.capturedAtDate,
      );

      return NextResponse.json(normalized, { status: 200 });
    },
  };
}
