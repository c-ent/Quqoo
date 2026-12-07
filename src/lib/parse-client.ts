import type { QuotaWithAccountIds, SnapshotRecord } from "@/data/repository";
import type { ParsedQuotaResult } from "@/domain/parse";
import {
  filenameExtensionForMimeType,
  type UploadImageMimeType,
} from "./image-compress";

export interface ParseClientAccountContext {
  accountId?: string | null;
  accountLabel?: string | null;
  providerHint?: string | null;
}

export interface SubmitScreenshotForParseInput {
  image: Blob;
  mimeType: UploadImageMimeType;
  capturedAt: string;
  accountContext?: ParseClientAccountContext;
  fetchFn?: typeof fetch;
}

export type ParseClientResult =
  | {
      ok: true;
      parsed: ParsedQuotaResult;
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

export async function submitScreenshotForParse(
  input: SubmitScreenshotForParseInput,
): Promise<ParseClientResult> {
  const fetchImpl = input.fetchFn ?? fetch;
  const formData = buildParseFormData(input);

  const response = await fetchImpl("/api/parse", {
    method: "POST",
    body: formData,
  });

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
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
          : `Screenshot parse failed with status ${response.status}.`,
      fallbackToManual: errorObj.fallbackToManual === true,
    };
  }

  return {
    ok: true,
    parsed: payload as ParsedQuotaResult,
  };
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

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const errorObj =
      typeof payload === "object" && payload !== null
        ? (payload as {
            error?: unknown;
            issues?: Array<{ message?: unknown }>;
          })
        : {};
    const issueMessages = Array.isArray(errorObj.issues)
      ? errorObj.issues
          .map((issue) => (typeof issue?.message === "string" ? issue.message : ""))
          .filter((msg) => msg.length > 0)
      : [];

    const errorMessage =
      issueMessages.length > 0
        ? issueMessages.join(" ")
        : typeof errorObj.error === "string" && errorObj.error.trim().length > 0
          ? errorObj.error
          : `Failed to save quota update (status ${response.status}).`;

    return {
      ok: false,
      status: response.status,
      error: errorMessage,
    };
  }

  const okPayload = payload as {
    quota: QuotaWithAccountIds;
    snapshot: SnapshotRecord;
  };
  return {
    ok: true,
    quota: okPayload.quota,
    snapshot: okPayload.snapshot,
  };
}
