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
import { formatZodIssues, jsonError, parseJsonBody } from "./http";

export const MAX_PARSE_IMAGE_BYTES = 4 * 1024 * 1024;
export const DEFAULT_GEMINI_PARSE_MODEL = "gemini-2.5-flash";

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
  | "INVALID_IMAGE_DATA_URL"
  | "UNSUPPORTED_IMAGE_TYPE"
  | "EMPTY_IMAGE"
  | "IMAGE_TOO_LARGE"
  | "GEMINI_API_KEY_MISSING"
  | "GEMINI_RATE_LIMITED"
  | "GEMINI_AUTH_ERROR"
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
  model?: string;
}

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
        "Remaining quota percentage from 0 to 100. If the UI reports percent USED (e.g. 80% used), convert to remaining (20).",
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
  ],
};

const PARSE_SYSTEM_INSTRUCTION = [
  "You extract AI subscription usage, rate-limit, and credit balance data from screenshots for Quqoo.",
  "Return ONLY valid JSON matching the configured response schema.",
  "Guidelines:",
  "- If the screenshot shows percent USED (e.g. '75% used' or '100% used'), convert to remaining (25 or 0) in quota_percent_remaining and note the conversion.",
  "- If a relative countdown is shown (e.g. 'resets in 3h 20m', 'Resets in 2h 15m', 'available in 45m'), copy that phrase verbatim into relative_reset_text.",
  "- If an absolute date or clock time is shown (e.g. 'Resets Dec 10 at 5:00 PM'), resolve resets_at as an ISO-8601 timestamp using the provided capturedAt local timestamp and timezone.",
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
    image: z.string().trim().min(1, "Image data URL is required."),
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
      response: parseErrorResponse(400, "EMPTY_IMAGE", "Image payload is empty.", {
        fallbackToManual: false,
      }),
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
      response: parseErrorResponse(400, "EMPTY_IMAGE", "Image payload is empty.", {
        fallbackToManual: false,
      }),
    };
  }

  if (buffer.byteLength > MAX_PARSE_IMAGE_BYTES) {
    return {
      ok: false,
      response: parseErrorResponse(
        413,
        "IMAGE_TOO_LARGE",
        `Image size exceeds the ${Math.round(MAX_PARSE_IMAGE_BYTES / (1024 * 1024))} MB upload limit.`,
        { fallbackToManual: true },
      ),
    };
  }

  return { ok: true, mimeType, base64Data: cleanBase64 };
}

type ParsedRequestPayloadResult =
  | {
      ok: true;
      mimeType: AllowedImageMimeType;
      base64Data: string;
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

  const imageEntry = formData.get("image") ?? formData.get("file");
  if (imageEntry === null) {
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
        response: parseErrorResponse(400, "EMPTY_IMAGE", "Uploaded image file is empty.", {
          fallbackToManual: false,
        }),
      };
    }

    if (imageEntry.size > MAX_PARSE_IMAGE_BYTES) {
      return {
        ok: false,
        response: parseErrorResponse(
          413,
          "IMAGE_TOO_LARGE",
          `Image size exceeds the ${Math.round(MAX_PARSE_IMAGE_BYTES / (1024 * 1024))} MB upload limit.`,
          { fallbackToManual: true },
        ),
      };
    }

    const buffer = Buffer.from(await imageEntry.arrayBuffer());
    if (buffer.byteLength === 0) {
      return {
        ok: false,
        response: parseErrorResponse(400, "EMPTY_IMAGE", "Uploaded image file is empty.", {
          fallbackToManual: false,
        }),
      };
    }
    if (buffer.byteLength > MAX_PARSE_IMAGE_BYTES) {
      return {
        ok: false,
        response: parseErrorResponse(
          413,
          "IMAGE_TOO_LARGE",
          `Image size exceeds the ${Math.round(MAX_PARSE_IMAGE_BYTES / (1024 * 1024))} MB upload limit.`,
          { fallbackToManual: true },
        ),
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

  const accountId = readFormString(formData, "accountId", "account_id");
  const accountLabel = readFormString(formData, "accountLabel", "account_label");
  const providerHint = readFormString(formData, "providerHint", "provider_hint");

  return {
    ok: true,
    mimeType: extractedImage.mimeType,
    base64Data: extractedImage.base64Data,
    capturedAtIso: rawCapturedAt,
    capturedAtDate,
    accountContext:
      accountId || accountLabel || providerHint
        ? { accountId, accountLabel, providerHint }
        : undefined,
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

  const extractedImage = parseDataUrlImage(parsedBody.data.image);
  if (!extractedImage.ok) {
    return extractedImage;
  }

  const accountId = parsedBody.data.accountId ?? parsedBody.data.account_id ?? null;
  const accountLabel = parsedBody.data.accountLabel ?? parsedBody.data.account_label ?? null;
  const providerHint = parsedBody.data.providerHint ?? parsedBody.data.provider_hint ?? null;

  return {
    ok: true,
    mimeType: extractedImage.mimeType,
    base64Data: extractedImage.base64Data,
    capturedAtIso: rawCapturedAt,
    capturedAtDate,
    accountContext:
      accountId || accountLabel || providerHint
        ? { accountId, accountLabel, providerHint }
        : undefined,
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

function mapGeminiSdkError(error: unknown): NextResponse {
  const status =
    typeof error === "object" && error !== null && "status" in error
      ? Number((error as { status?: unknown }).status)
      : NaN;
  const message = error instanceof Error ? error.message : String(error ?? "");
  const normalizedMessage = message.toLowerCase();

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

  return parseErrorResponse(
    502,
    "GEMINI_REQUEST_FAILED",
    "Gemini vision parser request failed. Enter quota values manually.",
    { fallbackToManual: true },
  );
}

/**
 * Builds testable screenshot-parsing handlers backed by `@google/genai`.
 */
export function createParseHandlers(options: ParseHandlersOptions = {}) {
  const generateContent = options.generateContent ?? createDefaultGeminiGenerateFn();
  const getApiKey = options.getApiKey ?? (() => process.env.GEMINI_API_KEY);

  return {
    async parseScreenshot(request: Request): Promise<NextResponse> {
      const contentType = request.headers.get("content-type")?.toLowerCase() ?? "";
      const payloadResult = contentType.includes("multipart/form-data")
        ? await extractMultipartPayload(request)
        : await extractJsonPayload(request);

      if (!payloadResult.ok) {
        return payloadResult.response;
      }

      const apiKey = getApiKey()?.trim();
      if (!apiKey) {
        return parseErrorResponse(
          503,
          "GEMINI_API_KEY_MISSING",
          "GEMINI_API_KEY is not configured on the server. Enter quota values manually.",
          { fallbackToManual: true },
        );
      }

      const model =
        options.model ?? (process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_PARSE_MODEL);

      let rawResponseText: string | null | undefined;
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
      } catch (error) {
        return mapGeminiSdkError(error);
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
