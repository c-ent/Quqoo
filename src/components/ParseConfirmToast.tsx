"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Pencil,
  Plus,
  RotateCcw,
  X,
} from "lucide-react";
import type { AccountWithQuotas } from "@/data/repository";
import type { ParsedQuotaResult } from "@/domain/parse";
import {
  assessParsedQuotaConfidence,
  computeSyncedPercentText,
  computeSyncedRemainingText,
  deriveInitialConfirmValues,
  matchAccountForParsedQuota,
  matchMeterForParsedQuota,
  resolveParseConfirmKeyAction,
  validateConfirmDraft,
  type AccountMatchReason,
  type ParseErrorSummary,
} from "@/domain/parse-confirm";
import { formatRemainingPercent, formatResetCountdown, parseTimestamp } from "@/domain/quota";
import { fromDatetimeLocalValue, toDatetimeLocalValue } from "@/lib/datetime-local";

export interface ParseConfirmSubmitPayload {
  accountId: string;
  quotaId: string;
  remainingValue: number;
  maxValue: number;
  resetsAt: string | null;
  rawParsedJson: Record<string, unknown> | null;
}

export interface ParseConfirmToastProps {
  accounts: AccountWithQuotas[];
  targetedAccountId: string | null;
  targetLabel: string;
  capturedAt: string;
  compressionSummary?: string;
  parsed: ParsedQuotaResult | null;
  parseError?: ParseErrorSummary | null;
  now: Date;
  busy?: boolean;
  hasModalOpen?: boolean;
  serverError?: string | null;
  onConfirm: (payload: ParseConfirmSubmitPayload) => Promise<void> | void;
  onCancel: () => void;
  onAddAccount?: () => void;
  onAddMeter?: (account: AccountWithQuotas) => void;
}

interface EditableDraftState {
  remainingText: string;
  maxText: string;
  percentText: string;
  resetsAtIso: string | null;
  resetsAtLocal: string;
  resetsAtInvalid: boolean;
}

type FocusableField = "remaining" | "max" | "percent" | "resets";

const MATCH_REASON_LABEL: Record<AccountMatchReason, string> = {
  targeted: "Matched focused/targeted card",
  account_identifier: "Matched parsed account identifier",
  provider: "Matched provider",
  single_account: "Only configured account",
  none: "Select target account",
};

function formatLocalResetPreview(iso: string | null): string {
  const parsedDate = parseTimestamp(iso);
  if (!parsedDate) {
    return "No reset scheduled";
  }
  return parsedDate.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function ParseConfirmToast({
  accounts,
  targetedAccountId,
  targetLabel,
  capturedAt,
  compressionSummary,
  parsed,
  parseError = null,
  now,
  busy = false,
  hasModalOpen = false,
  serverError = null,
  onConfirm,
  onCancel,
  onAddAccount,
  onAddMeter,
}: ParseConfirmToastProps) {
  const toastRef = useRef<HTMLElement | null>(null);
  const remainingInputRef = useRef<HTMLInputElement | null>(null);
  const maxInputRef = useRef<HTMLInputElement | null>(null);
  const percentInputRef = useRef<HTMLInputElement | null>(null);
  const resetsInputRef = useRef<HTMLInputElement | null>(null);

  const [initialNow] = useState<Date>(() => now);

  const accountMatch = useMemo(
    () =>
      matchAccountForParsedQuota({
        accounts,
        targetedAccountId,
        parsed,
      }),
    [accounts, parsed, targetedAccountId],
  );

  const confidenceAssessment = useMemo(
    () => assessParsedQuotaConfidence(parsed, parseError),
    [parsed, parseError],
  );

  const pendingFocusFieldRef = useRef<FocusableField | null>(
    confidenceAssessment.editModeByDefault ? "remaining" : null,
  );

  const [selectedAccountId, setSelectedAccountId] = useState<string>(
    accountMatch.account?.id ?? "",
  );
  const [selectedQuotaId, setSelectedQuotaId] = useState<string>(() => {
    const meter = accountMatch.account
      ? matchMeterForParsedQuota({ quotas: accountMatch.account.quotas, parsed })
      : null;
    return meter?.id ?? "";
  });
  const [isEditing, setIsEditing] = useState<boolean>(
    confidenceAssessment.editModeByDefault,
  );
  const [customDraft, setCustomDraft] = useState<EditableDraftState | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);

  // Derive effective selections so adding an account or meter while the toast is open updates smoothly.
  const effectiveAccount = useMemo(() => {
    if (selectedAccountId) {
      const found = accounts.find((acc) => acc.id === selectedAccountId);
      if (found) {
        return found;
      }
    }
    if (!selectedAccountId && accounts.length === 1) {
      return accounts[0];
    }
    return null;
  }, [accounts, selectedAccountId]);

  const effectiveAccountId = effectiveAccount?.id ?? "";
  const availableMeters = useMemo(
    () => effectiveAccount?.quotas ?? [],
    [effectiveAccount],
  );

  const effectiveMeter = useMemo(() => {
    if (availableMeters.length === 0) {
      return null;
    }
    if (selectedQuotaId) {
      const found = availableMeters.find((meter) => meter.id === selectedQuotaId);
      if (found) {
        return found;
      }
    }
    return matchMeterForParsedQuota({ quotas: availableMeters, parsed });
  }, [availableMeters, parsed, selectedQuotaId]);

  const effectiveQuotaId = effectiveMeter?.id ?? "";

  const baseDraft = useMemo<EditableDraftState>(() => {
    const derived = deriveInitialConfirmValues({
      parsed,
      meter: effectiveMeter,
      now: initialNow,
    });
    return {
      ...derived,
      resetsAtLocal: toDatetimeLocalValue(derived.resetsAtIso),
      resetsAtInvalid: false,
    };
  }, [effectiveMeter, initialNow, parsed]);

  const activeDraft = customDraft ?? baseDraft;

  useEffect(() => {
    if (!isEditing || !pendingFocusFieldRef.current) {
      return;
    }
    const field = pendingFocusFieldRef.current;
    pendingFocusFieldRef.current = null;
    const targetRef =
      field === "remaining"
        ? remainingInputRef
        : field === "max"
          ? maxInputRef
          : field === "percent"
            ? percentInputRef
            : resetsInputRef;
    targetRef.current?.focus();
  }, [isEditing]);

  const handleAccountChange = (nextAccountId: string) => {
    setSelectedAccountId(nextAccountId);
    setValidationError(null);
    const nextAccount = accounts.find((acc) => acc.id === nextAccountId) ?? null;
    const nextMeter = nextAccount
      ? matchMeterForParsedQuota({ quotas: nextAccount.quotas, parsed })
      : null;
    setSelectedQuotaId(nextMeter?.id ?? "");
  };

  const handleMeterChange = (nextQuotaId: string) => {
    setSelectedQuotaId(nextQuotaId);
    setValidationError(null);
  };

  const updateCustomDraft = (updater: (current: EditableDraftState) => EditableDraftState) => {
    setValidationError(null);
    setCustomDraft((prev) => updater(prev ?? baseDraft));
  };

  const handleRemainingChange = (value: string) => {
    updateCustomDraft((current) => ({
      ...current,
      remainingText: value,
      percentText: computeSyncedPercentText(value, current.maxText),
    }));
  };

  const handleMaxChange = (value: string) => {
    updateCustomDraft((current) => ({
      ...current,
      maxText: value,
      percentText: computeSyncedPercentText(current.remainingText, value),
    }));
  };

  const handlePercentChange = (value: string) => {
    updateCustomDraft((current) => ({
      ...current,
      percentText: value,
      remainingText: computeSyncedRemainingText(value, current.maxText),
    }));
  };

  const handleResetsLocalChange = (value: string) => {
    updateCustomDraft((current) => {
      if (!value.trim()) {
        return {
          ...current,
          resetsAtLocal: "",
          resetsAtIso: null,
          resetsAtInvalid: false,
        };
      }
      const iso = fromDatetimeLocalValue(value);
      if (!iso) {
        return {
          ...current,
          resetsAtLocal: value,
          resetsAtInvalid: true,
        };
      }
      return {
        ...current,
        resetsAtLocal: value,
        resetsAtIso: iso,
        resetsAtInvalid: false,
      };
    });
  };

  const handleClearReset = () => {
    updateCustomDraft((current) => ({
      ...current,
      resetsAtLocal: "",
      resetsAtIso: null,
      resetsAtInvalid: false,
    }));
  };

  const submitConfirm = useCallback(async () => {
    if (busy) {
      return;
    }

    if (activeDraft.resetsAtInvalid) {
      setIsEditing(true);
      setValidationError("Reset timestamp must be a valid date and time.");
      return;
    }

    const validated = validateConfirmDraft({
      accountId: effectiveAccountId,
      quotaId: effectiveQuotaId,
      remainingText: activeDraft.remainingText,
      maxText: activeDraft.maxText,
      resetsAtIso: activeDraft.resetsAtIso,
    });

    if (!validated.ok) {
      setIsEditing(true);
      setValidationError(validated.error);
      return;
    }

    setValidationError(null);

    const rawParsedJson: Record<string, unknown> = parsed
      ? { ...parsed }
      : {
          fallback_manual_entry: true,
          parse_error: parseError?.error ?? "Screenshot parse failed.",
          parse_error_code: parseError?.code ?? null,
          captured_at: capturedAt,
        };

    await onConfirm({
      accountId: validated.accountId,
      quotaId: validated.quotaId,
      remainingValue: validated.remainingValue,
      maxValue: validated.maxValue,
      resetsAt: validated.resetsAtIso,
      rawParsedJson,
    });
  }, [
    activeDraft,
    busy,
    capturedAt,
    effectiveAccountId,
    effectiveQuotaId,
    onConfirm,
    parseError,
    parsed,
  ]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const targetNode = event.target as HTMLElement | null;
      const isInsideToast = Boolean(
        targetNode && toastRef.current && toastRef.current.contains(targetNode),
      );
      const action = resolveParseConfirmKeyAction({
        key: event.key,
        defaultPrevented: event.defaultPrevented,
        isComposing: event.isComposing,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        altKey: event.altKey,
        shiftKey: event.shiftKey,
        busy,
        hasModalOpen,
        target: targetNode,
        isInsideToast,
      });

      if (action === "cancel") {
        event.preventDefault();
        onCancel();
      } else if (action === "confirm") {
        event.preventDefault();
        void submitConfirm();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [busy, hasModalOpen, onCancel, submitConfirm]);

  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void submitConfirm();
  };

  const openEditForField = (field: FocusableField) => {
    pendingFocusFieldRef.current = field;
    setIsEditing(true);
  };

  const isErrorTone = Boolean(parseError) || confidenceAssessment.reason === "parse_error";
  const isWarningTone =
    !isErrorTone &&
    (confidenceAssessment.editModeByDefault || parsed?.confidence === "medium");

  const borderClass = isErrorTone
    ? "border-[var(--status-cooling)]"
    : isWarningTone
      ? "border-[var(--status-low)]"
      : "border-[var(--status-available)]/70";

  const badgeClass = isErrorTone
    ? "bg-[var(--status-cooling-bg)] text-[var(--status-cooling-ink)]"
    : isWarningTone
      ? "bg-[var(--status-low-bg)] text-[var(--status-low-ink)]"
      : "bg-[var(--status-available-bg)] text-[var(--status-available-ink)]";

  const badgeText = parseError
    ? parseError.code ?? "parse failed"
    : parsed
      ? `${parsed.confidence} confidence`
      : "manual entry";

  const displayBannerError =
    validationError ?? serverError ?? confidenceAssessment.message;

  const previewPercentLabel = useMemo(() => {
    const num = Number(activeDraft.percentText);
    if (!activeDraft.percentText.trim() || !Number.isFinite(num)) {
      return "—";
    }
    return formatRemainingPercent(num);
  }, [activeDraft.percentText]);

  const resetCountdown = useMemo(
    () => (activeDraft.resetsAtIso ? formatResetCountdown(activeDraft.resetsAtIso, now) : null),
    [activeDraft.resetsAtIso, now],
  );

  return (
    <aside
      ref={toastRef}
      role="region"
      aria-labelledby="parse-confirm-toast-title"
      aria-live="polite"
      className={`fixed bottom-4 right-4 z-40 w-[calc(100vw-2rem)] max-w-lg rounded-xl border bg-[var(--surface-card)] p-4 text-xs shadow-2xl ${borderClass}`}
    >
      <form onSubmit={handleFormSubmit} className="space-y-3" noValidate>
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-2.5">
            {isErrorTone || isWarningTone ? (
              <AlertTriangle
                className={`mt-0.5 h-4 w-4 shrink-0 ${
                  isErrorTone
                    ? "text-[var(--status-cooling)]"
                    : "text-[var(--status-low)]"
                }`}
                aria-hidden="true"
              />
            ) : (
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-available)]"
                aria-hidden="true"
              />
            )}

            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id="parse-confirm-toast-title"
                  className="text-sm font-semibold text-[var(--ink-primary)]"
                >
                  {parseError
                    ? "Manual quota fallback"
                    : confidenceAssessment.editModeByDefault
                      ? "Review parsed quota"
                      : "Confirm screenshot update"}
                </h2>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${badgeClass}`}
                >
                  {badgeText}
                </span>
              </div>

              <p className="text-[11px] text-[var(--ink-secondary)]">
                Paste target: <span className="text-[var(--ink-primary)]">{targetLabel}</span>
                {parsed?.provider ? ` · Detected: ${parsed.provider}` : ""}
                {compressionSummary ? ` · ${compressionSummary}` : ""}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {!confidenceAssessment.editModeByDefault ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => setIsEditing((prev) => !prev)}
                aria-pressed={isEditing}
                aria-label={isEditing ? "Switch to summary view" : "Edit parsed fields"}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-3 text-xs font-medium text-[var(--ink-primary)] transition-colors hover:border-[var(--accent-primary)] disabled:opacity-50"
              >
                <Pencil className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
                {isEditing ? "Preview" : "Edit"}
              </button>
            ) : null}

            <button
              type="button"
              onClick={onCancel}
              disabled={busy}
              aria-label="Cancel and dismiss screenshot confirmation"
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--ink-secondary)] transition-colors hover:border-[var(--accent-primary)] hover:text-[var(--ink-primary)] disabled:opacity-50"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {displayBannerError ? (
          <div
            role="alert"
            className={`rounded-lg border px-3 py-2 text-xs ${
              isErrorTone || validationError || serverError
                ? "border-[var(--status-cooling)] bg-[var(--status-cooling-bg)] text-[var(--status-cooling-ink)]"
                : "border-[var(--status-low)] bg-[var(--status-low-bg)] text-[var(--status-low-ink)]"
            }`}
          >
            {displayBannerError}
          </div>
        ) : null}

        {accounts.length === 0 ? (
          <div className="space-y-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-3">
            <p className="text-xs text-[var(--ink-secondary)]">
              Add an account and quota meter first to save screenshot updates.
            </p>
            {onAddAccount ? (
              <button
                type="button"
                onClick={onAddAccount}
                disabled={busy}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3.5 text-xs font-semibold text-[var(--surface-canvas)] transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Add account
              </button>
            ) : null}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label
                    htmlFor="parse-confirm-account"
                    className="font-medium text-[var(--ink-primary)]"
                  >
                    Account
                  </label>
                  <span className="text-[11px] text-[var(--ink-secondary)]">
                    {MATCH_REASON_LABEL[accountMatch.reason]}
                  </span>
                </div>
                <select
                  id="parse-confirm-account"
                  value={effectiveAccountId}
                  onChange={(event) => handleAccountChange(event.target.value)}
                  disabled={busy}
                  className="min-h-11 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-3 text-xs text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:outline-none disabled:opacity-50"
                >
                  <option value="">Select account...</option>
                  {accounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.provider} · {acc.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label
                    htmlFor="parse-confirm-meter"
                    className="font-medium text-[var(--ink-primary)]"
                  >
                    Target meter
                  </label>
                  {effectiveMeter ? (
                    <span className="tabular-nums text-[11px] text-[var(--ink-secondary)]">
                      Now: {effectiveMeter.remaining_value} / {effectiveMeter.max_value}
                    </span>
                  ) : null}
                </div>
                <select
                  id="parse-confirm-meter"
                  value={effectiveQuotaId}
                  onChange={(event) => handleMeterChange(event.target.value)}
                  disabled={busy || !effectiveAccount || availableMeters.length === 0}
                  className="min-h-11 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-3 text-xs text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:outline-none disabled:opacity-50"
                >
                  {availableMeters.length === 0 ? (
                    <option value="">No meters on account</option>
                  ) : (
                    availableMeters.map((meter) => (
                      <option key={meter.id} value={meter.id}>
                        {meter.name} ({meter.type})
                      </option>
                    ))
                  )}
                </select>
              </div>
            </div>

            {effectiveAccount && availableMeters.length === 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-3 py-2.5">
                <span className="text-xs text-[var(--ink-secondary)]">
                  {effectiveAccount.label} has no quota meters yet.
                </span>
                {onAddMeter ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onAddMeter(effectiveAccount)}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 text-xs font-semibold text-[var(--ink-primary)] transition-colors hover:border-[var(--accent-primary)] disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
                    Attach meter
                  </button>
                ) : null}
              </div>
            ) : isEditing ? (
              <div className="space-y-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-3">
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label
                      htmlFor="parse-confirm-remaining"
                      className="mb-1 block font-medium text-[var(--ink-primary)]"
                    >
                      Remaining
                    </label>
                    <input
                      ref={remainingInputRef}
                      id="parse-confirm-remaining"
                      type="number"
                      min={0}
                      step="any"
                      value={activeDraft.remainingText}
                      onChange={(event) => handleRemainingChange(event.target.value)}
                      disabled={busy}
                      placeholder="e.g. 42"
                      className="min-h-11 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-2.5 text-xs tabular-nums text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="parse-confirm-max"
                      className="mb-1 block font-medium text-[var(--ink-primary)]"
                    >
                      Max
                    </label>
                    <input
                      ref={maxInputRef}
                      id="parse-confirm-max"
                      type="number"
                      min={0.01}
                      step="any"
                      value={activeDraft.maxText}
                      onChange={(event) => handleMaxChange(event.target.value)}
                      disabled={busy}
                      placeholder="100"
                      className="min-h-11 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-2.5 text-xs tabular-nums text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="parse-confirm-percent"
                      className="mb-1 block font-medium text-[var(--ink-primary)]"
                    >
                      Remaining %
                    </label>
                    <input
                      ref={percentInputRef}
                      id="parse-confirm-percent"
                      type="number"
                      min={0}
                      max={100}
                      step="any"
                      value={activeDraft.percentText}
                      onChange={(event) => handlePercentChange(event.target.value)}
                      disabled={busy}
                      placeholder="0-100"
                      className="min-h-11 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-2.5 text-xs tabular-nums text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <label
                      htmlFor="parse-confirm-resets-at"
                      className="font-medium text-[var(--ink-primary)]"
                    >
                      Resets at{" "}
                      <span className="font-normal text-[var(--ink-secondary)]">
                        (local time, optional)
                      </span>
                    </label>
                    {parsed?.relative_reset_text ? (
                      <span className="text-[11px] text-[var(--ink-secondary)]">
                        Phrase: &ldquo;{parsed.relative_reset_text}&rdquo;
                      </span>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={resetsInputRef}
                      id="parse-confirm-resets-at"
                      type="datetime-local"
                      value={activeDraft.resetsAtLocal}
                      onChange={(event) => handleResetsLocalChange(event.target.value)}
                      disabled={busy}
                      className="min-h-11 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-2.5 text-xs tabular-nums text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                    />
                    {activeDraft.resetsAtLocal || activeDraft.resetsAtIso ? (
                      <button
                        type="button"
                        onClick={handleClearReset}
                        disabled={busy}
                        aria-label="Clear reset timestamp"
                        className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 text-xs font-medium text-[var(--ink-secondary)] transition-colors hover:border-[var(--accent-primary)] hover:text-[var(--ink-primary)] disabled:opacity-50"
                      >
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        Clear
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => openEditForField("remaining")}
                  aria-label="Edit remaining quota values"
                  className="flex min-h-11 flex-col items-start justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-3 py-2 text-left transition-colors hover:border-[var(--accent-primary)]"
                >
                  <span className="text-[11px] text-[var(--ink-secondary)]">
                    Remaining (click to edit)
                  </span>
                  <span className="mt-0.5 text-sm font-semibold tabular-nums text-[var(--ink-primary)]">
                    {activeDraft.remainingText || "0"} / {activeDraft.maxText || "100"}{" "}
                    <span className="text-xs font-medium text-[var(--accent-primary)]">
                      ({previewPercentLabel})
                    </span>
                  </span>
                </button>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => openEditForField("resets")}
                  aria-label="Edit reset timestamp"
                  className="flex min-h-11 flex-col items-start justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-3 py-2 text-left transition-colors hover:border-[var(--accent-primary)]"
                >
                  <span className="text-[11px] text-[var(--ink-secondary)]">
                    Resets at (click to edit)
                  </span>
                  <span className="mt-0.5 text-xs font-semibold tabular-nums text-[var(--ink-primary)]">
                    {activeDraft.resetsAtIso
                      ? `${formatLocalResetPreview(activeDraft.resetsAtIso)}${resetCountdown ? ` (${resetCountdown})` : ""}`
                      : "No reset scheduled"}
                  </span>
                </button>
              </div>
            )}

            {parsed?.notes && !confidenceAssessment.editModeByDefault ? (
              <p className="text-[11px] text-[var(--ink-secondary)]">{parsed.notes}</p>
            ) : null}
          </>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3">
          <span className="text-[11px] text-[var(--ink-secondary)]">
            <kbd className="font-mono text-[var(--ink-primary)]">Enter</kbd> to confirm ·{" "}
            <kbd className="font-mono text-[var(--ink-primary)]">Esc</kbd> to cancel
          </span>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onCancel}
              disabled={busy}
              className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-3.5 text-xs font-medium text-[var(--ink-primary)] transition-colors hover:border-[var(--accent-primary)] disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={
                busy ||
                accounts.length === 0 ||
                !effectiveAccountId ||
                !effectiveQuotaId
              }
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--surface-canvas)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              {busy ? "Saving..." : "Confirm"}
            </button>
          </div>
        </div>
      </form>
    </aside>
  );
}
