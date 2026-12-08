import type { QuotaWithAccountIds, SnapshotRecord } from "@/data/repository";
import {
  inferWindowMinutesForMeter,
  parseIsoTimestampWithOffset,
  type ParsedQuotaResult,
} from "@/domain/parse";
import type { ValidatedMeterPlanItem } from "@/domain/parse-confirm";
import { extractQuotaFromText } from "@/domain/text-extractor";
import { readApiError } from "./api-error";
import {
  filenameExtensionForMimeType,
  type UploadImageMimeType,
} from "./image-compress";
import { recognizeTextFromImage } from "./ocr-client";

export interface ParseClientAccountContext {
  accountId?: string | null;
  accountLabel?: string | null;
  providerHint?: string | null;
}

export interface SubmitTextForParseInput {
  text: string;
  capturedAt: string;
  accountContext?: ParseClientAccountContext;
  guestMode?: boolean;
  fetchFn?: typeof fetch;
}

export interface SubmitScreenshotForParseInput {
  image: Blob;
  mimeType: UploadImageMimeType;
  capturedAt: string;
  accountContext?: ParseClientAccountContext;
  preferLocalOcr?: boolean;
  guestMode?: boolean;
  onOcrFallback?: () => void;
  ocrBackupFn?: (image: Blob) => Promise<string>;
  fetchFn?: typeof fetch;
}

export type ParseClientResult =
  | {
      ok: true;
      parsed: ParsedQuotaResult;
      extractedText?: string;
      usedOcrFallback?: boolean;
    }
  | {
      ok: false;
      status: number;
      code?: string;
      error: string;
      fallbackToManual: boolean;
    };

export function buildParseFormData(input: {
  image: Blob;
  mimeType: UploadImageMimeType;
  capturedAt: string;
  accountContext?: ParseClientAccountContext;
}): FormData {
  const formData = new FormData();
  const extension = filenameExtensionForMimeType(input.mimeType);
  const uploadBlob =
    input.image.type === input.mimeType
      ? input.image
      : new Blob([input.image], { type: input.mimeType });

  formData.append("image", uploadBlob, `clipboard-screenshot.${extension}`);
  formData.append("capturedAt", input.capturedAt);

  const accountId = input.accountContext?.accountId?.trim();
  const accountLabel = input.accountContext?.accountLabel?.trim();
  const providerHint = input.accountContext?.providerHint?.trim();

  if (accountId) {
    formData.append("accountId", accountId);
  }
  if (accountLabel) {
    formData.append("accountLabel", accountLabel);
  }
  if (providerHint) {
    formData.append("providerHint", providerHint);
  }

  return formData;
}

async function parseErrorResponse(
  response: Response,
  fallbackMessage: string,
): Promise<Extract<ParseClientResult, { ok: false }>> {
  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  const errorObj =
    typeof payload === "object" && payload !== null
      ? (payload as {
          error?: unknown;
          code?: unknown;
          fallbackToManual?: unknown;
        })
      : {};

  return {
    ok: false,
    status: response.status,
    code: typeof errorObj.code === "string" ? errorObj.code : undefined,
    error:
      typeof errorObj.error === "string" && errorObj.error.trim().length > 0
        ? errorObj.error
        : fallbackMessage,
    fallbackToManual: errorObj.fallbackToManual === true,
  };
}

export async function submitTextForParse(
  input: SubmitTextForParseInput,
): Promise<ParseClientResult> {
  if (input.guestMode) {
    const capturedAtDate = parseIsoTimestampWithOffset(input.capturedAt) ?? new Date();
    const parsed = extractQuotaFromText(input.text, {
      capturedAt: capturedAtDate,
      capturedAtIso: capturedAtDate.toISOString(),
      providerHint: input.accountContext?.providerHint ?? null,
      accountLabel: input.accountContext?.accountLabel ?? null,
    });
    return {
      ok: true,
      parsed,
      extractedText: input.text,
    };
  }

  const fetchImpl = input.fetchFn ?? fetch;

  const response = await fetchImpl("/api/parse", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      text: input.text,
      capturedAt: input.capturedAt,
      accountId: input.accountContext?.accountId?.trim() || undefined,
      accountLabel: input.accountContext?.accountLabel?.trim() || undefined,
      providerHint: input.accountContext?.providerHint?.trim() || undefined,
    }),
  });

  if (!response.ok) {
    return parseErrorResponse(response, `Text extraction failed with status ${response.status}.`);
  }

  const payload = (await response.json()) as ParsedQuotaResult;
  return {
    ok: true,
    parsed: payload,
    extractedText: input.text,
  };
}

function isGeminiUnavailableForBackup(result: Extract<ParseClientResult, { ok: false }>): boolean {
  if (result.code?.startsWith("GEMINI_")) {
    return true;
  }
  return result.status === 429 || result.status >= 500;
}

function appendOcrFallbackNote(
  parsed: ParsedQuotaResult,
  reasonNote: string,
): ParsedQuotaResult {
  const existing = parsed.notes?.trim();
  const note = existing ? `${existing} (${reasonNote})` : reasonNote;
  return {
    ...parsed,
    notes: note,
  };
}

export async function submitScreenshotForParse(
  input: SubmitScreenshotForParseInput,
): Promise<ParseClientResult> {
  const fetchImpl = input.fetchFn ?? fetch;

  let primaryError: Extract<ParseClientResult, { ok: false }> | null = null;

  if (!input.preferLocalOcr && !input.guestMode) {
    const formData = buildParseFormData(input);
    try {
      const response = await fetchImpl("/api/parse", {
        method: "POST",
        body: formData,
      });

      if (response.ok) {
        const payload = (await response.json()) as ParsedQuotaResult;
        return {
          ok: true,
          parsed: payload,
        };
      }

      primaryError = await parseErrorResponse(
        response,
        `Screenshot parse failed with status ${response.status}.`,
      );
    } catch (error) {
      primaryError = {
        ok: false,
        status: 503,
        code: "GEMINI_UNAVAILABLE",
        error:
          error instanceof Error && error.message.trim().length > 0
            ? error.message
            : "Unable to reach screenshot parser.",
        fallbackToManual: true,
      };
    }
  } else {
    primaryError = {
      ok: false,
      status: 403,
      code: "GEMINI_KEY_REQUIRED",
      error: "No personal Gemini API key configured. Using local OCR instead.",
      fallbackToManual: true,
    };
  }

  const canRunBrowserOcr =
    Boolean(input.ocrBackupFn) || typeof window !== "undefined";

  if (!canRunBrowserOcr || !isGeminiUnavailableForBackup(primaryError)) {
    return primaryError;
  }

  try {
    input.onOcrFallback?.();
    const ocrImpl = input.ocrBackupFn ?? recognizeTextFromImage;
    const ocrText = (await ocrImpl(input.image)).trim();
    if (!ocrText) {
      return primaryError;
    }

    const textResult = await submitTextForParse({
      text: ocrText,
      capturedAt: input.capturedAt,
      accountContext: input.accountContext,
      guestMode: input.guestMode,
      fetchFn: fetchImpl,
    });

    if (!textResult.ok) {
      return primaryError;
    }

    return {
      ok: true,
      parsed: appendOcrFallbackNote(
        textResult.parsed,
        "Parsed with local OCR backup (Gemini unavailable)",
      ),
      extractedText: ocrText,
      usedOcrFallback: true,
    };
  } catch {
    return primaryError;
  }
}

export interface ConfirmParsedQuotaInput {
  quotaId: string;
  accountId: string;
  remainingValue: number;
  maxValue?: number;
  resetsAt: string | null;
  rawParsedJson: Record<string, unknown> | null;
  fetchFn?: typeof fetch;
}

export type ConfirmParsedQuotaResult =
  | {
      ok: true;
      quota: QuotaWithAccountIds;
      snapshot: SnapshotRecord;
    }
  | {
      ok: false;
      status: number;
      error: string;
    };

export async function confirmParsedQuotaClient(
  input: ConfirmParsedQuotaInput,
): Promise<ConfirmParsedQuotaResult> {
  const fetchImpl = input.fetchFn ?? fetch;
  const response = await fetchImpl(
    `/api/quotas/${encodeURIComponent(input.quotaId)}/confirm`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        account_id: input.accountId,
        remaining_value: input.remainingValue,
        ...(input.maxValue !== undefined ? { max_value: input.maxValue } : {}),
        resets_at: input.resetsAt,
        raw_parsed_json: input.rawParsedJson,
      }),
    },
  );

  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      error: await readApiError(response, `Failed to save quota update (status ${response.status}).`),
    };
  }

  const okPayload = (await response.json()) as {
    quota: QuotaWithAccountIds;
    snapshot: SnapshotRecord;
  };
  return {
    ok: true,
    quota: okPayload.quota,
    snapshot: okPayload.snapshot,
  };
}

export interface SubmitParsedMeterBatchInput {
  accountId: string;
  items: readonly ValidatedMeterPlanItem[];
  rawParsedJson: Record<string, unknown> | null;
  fetchFn?: typeof fetch;
}

export type SubmitParsedMeterBatchResult =
  | {
      ok: true;
      createdCount: number;
      updatedCount: number;
    }
  | {
      ok: false;
      error: string;
      partialSuccess: boolean;
    };

/**
 * Persists a confirmed single- or multi-meter screenshot/paste update, auto-creating
 * missing meters via `POST /api/quotas` before recording their `"screenshot"` snapshot.
 */
export async function submitParsedMeterBatchClient(
  input: SubmitParsedMeterBatchInput,
): Promise<SubmitParsedMeterBatchResult> {
  const fetchImpl = input.fetchFn ?? fetch;
  let createdCount = 0;
  let updatedCount = 0;

  for (const item of input.items) {
    let targetQuotaId: string;

    if (item.mode === "create") {
      const createResponse = await fetchImpl("/api/quotas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: item.name,
          type: item.meterType,
          window_minutes: inferWindowMinutesForMeter(item.name, item.meterType),
          remaining_value: item.remainingValue,
          max_value: item.maxValue,
          resets_at: item.resetsAtIso,
          account_ids: [input.accountId],
        }),
      });

      if (!createResponse.ok) {
        return {
          ok: false,
          partialSuccess: createdCount + updatedCount > 0,
          error: await readApiError(
            createResponse,
            `Failed to create meter "${item.name}" (status ${createResponse.status}).`,
          ),
        };
      }

      const createPayload = (await createResponse.json().catch(() => null)) as {
        quota?: QuotaWithAccountIds;
      } | null;
      const createdQuota = createPayload?.quota;
      if (!createdQuota?.id) {
        return {
          ok: false,
          partialSuccess: createdCount + updatedCount > 0,
          error: `Created meter "${item.name}" did not return an ID.`,
        };
      }

      targetQuotaId = createdQuota.id;
      createdCount += 1;
    } else {
      targetQuotaId = item.quotaId;
    }

    const confirmResult = await confirmParsedQuotaClient({
      quotaId: targetQuotaId,
      accountId: input.accountId,
      remainingValue: item.remainingValue,
      maxValue: item.maxValue,
      resetsAt: item.resetsAtIso,
      rawParsedJson: input.rawParsedJson,
      fetchFn: fetchImpl,
    });

    if (!confirmResult.ok) {
      return {
        ok: false,
        partialSuccess: createdCount + updatedCount > 0,
        error: confirmResult.error,
      };
    }

    if (item.mode === "update") {
      updatedCount += 1;
    }
  }

  return {
    ok: true,
    createdCount,
    updatedCount,
  };
}
