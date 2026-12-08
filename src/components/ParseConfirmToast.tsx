"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  Pencil,
  Plus,
  RotateCcw,
  X,
} from "lucide-react";
import { ProviderIcon } from "./ProviderIcon";
import type { AccountWithQuotas } from "@/data/repository";
import type { ParsedQuotaResult } from "@/domain/parse";
import { redactEmailText, resolveAccountDisplay } from "@/domain/privacy";
import { PROVIDER_PRESETS } from "@/domain/providers";
import {
  CREATE_NEW_METER_TARGET,
  assessParsedQuotaConfidence,
  buildInitialMeterPlans,
  computeSyncedPercentText,
  computeSyncedRemainingText,
  matchAccountForParsedQuota,
  resolveParseConfirmKeyAction,
  validateMultiMeterPlans,
  type AccountMatchReason,
  type MeterPlanDraft,
  type ValidatedMeterPlanItem,
} from "@/domain/parse-confirm";
import {
  QUOTA_TYPES,
  formatHumanResetCountdown,
  formatRemainingPercent,
  parseTimestamp,
  type QuotaType,
} from "@/domain/quota";
import { fromDatetimeLocalValue, toDatetimeLocalValue } from "@/lib/datetime-local";
import { useHideEmails } from "@/lib/privacy-client";

export interface ParseConfirmSubmitPayload {
  accountId: string;
  items: ValidatedMeterPlanItem[];
  rawParsedJson: Record<string, unknown> | null;
}

export interface ParseConfirmCreateAccountPayload {
  provider: string;
  label: string;
  items: ValidatedMeterPlanItem[];
  rawParsedJson: Record<string, unknown> | null;
}

export interface ParseConfirmToastProps {
  accounts: AccountWithQuotas[];
  targetedAccountId: string | null;
  targetLabel: string;
  capturedAt: string;
  compressionSummary?: string;
  parsed: ParsedQuotaResult | null;
  parseError?: { code?: string; error: string } | null;
  now: Date;
  busy?: boolean;
  hasModalOpen?: boolean;
  serverError?: string | null;
  onConfirm: (payload: ParseConfirmSubmitPayload) => Promise<void> | void;
  onCreateAccountAndConfirm?: (
    payload: ParseConfirmCreateAccountPayload,
  ) => Promise<void> | void;
  onCancel: () => void;
  onAddAccount?: () => void;
  onAddMeter?: (account: AccountWithQuotas) => void;
}

type FocusableField = "remaining" | "max" | "percent" | "resets";

const CREATE_NEW_ACCOUNT_VALUE = "__create_account__";

const MATCH_REASON_LABEL: Record<AccountMatchReason, string> = {
  targeted: "Selected account",
  account_identifier: "Matched from screenshot",
  provider: "Matched AI tool",
  single_account: "Your only account",
  none: "Pick an account",
};

const QUOTA_TYPE_LABELS: Record<QuotaType, string> = {
  rolling: "Rolling window",
  weekly: "Weekly / periodic",
  credits: "Credits balance",
};

function formatLocalResetPreview(iso: string | null): string {
  const parsedDate = parseTimestamp(iso);
  if (!parsedDate) {
    return "No reset scheduled";
  }
  return parsedDate.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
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
  onCreateAccountAndConfirm,
  onCancel,
  onAddAccount,
  onAddMeter,
}: ParseConfirmToastProps) {
  const toastRef = useRef<HTMLElement | null>(null);
  const firstRemainingInputRef = useRef<HTMLInputElement | null>(null);
  const firstMaxInputRef = useRef<HTMLInputElement | null>(null);
  const firstPercentInputRef = useRef<HTMLInputElement | null>(null);
  const firstResetsInputRef = useRef<HTMLInputElement | null>(null);
  const hideEmails = useHideEmails();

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
    accounts.length === 0 && onCreateAccountAndConfirm
      ? CREATE_NEW_ACCOUNT_VALUE
      : (accountMatch.account?.id ?? ""),
  );
  const [newAccountProvider, setNewAccountProvider] = useState<string>(() => {
    const raw = parsed?.provider?.trim();
    if (raw) {
      const preset = PROVIDER_PRESETS.find(
        (p) => p.toLowerCase() === raw.toLowerCase(),
      );
      return preset ?? raw;
    }
    return "Claude";
  });
  const [newAccountLabel, setNewAccountLabel] = useState<string>(
    () => parsed?.account_identifier?.trim() || "Personal",
  );
  const [isEditing, setIsEditing] = useState<boolean>(
    confidenceAssessment.editModeByDefault,
  );
  const [step, setStep] = useState<1 | 2>(1);
  const [customPlansByAccount, setCustomPlansByAccount] = useState<
    Record<string, MeterPlanDraft[]>
  >({});
  const [invalidResetKeys, setInvalidResetKeys] = useState<Record<string, string>>({});
  const [validationError, setValidationError] = useState<string | null>(null);

  const isCreatingAccount =
    Boolean(onCreateAccountAndConfirm) &&
    (accounts.length === 0 || selectedAccountId === CREATE_NEW_ACCOUNT_VALUE);

  // Derive effective account so adding an account while the toast is open updates smoothly.
  const effectiveAccount = useMemo(() => {
    if (isCreatingAccount) {
      return null;
    }
    if (selectedAccountId) {
      const found = accounts.find((acc) => acc.id === selectedAccountId);
      if (found) {
        return found;
      }
    }
    if (accountMatch.account) {
      const matched = accounts.find((acc) => acc.id === accountMatch.account?.id);
      if (matched) {
        return matched;
      }
    }
    if (accounts.length === 1) {
      return accounts[0];
    }
    return null;
  }, [accountMatch.account, accounts, isCreatingAccount, selectedAccountId]);

  const effectiveAccountId = effectiveAccount?.id ?? "";
  const planScopeKey = isCreatingAccount ? CREATE_NEW_ACCOUNT_VALUE : effectiveAccountId;
  const availableMeters = useMemo(
    () => effectiveAccount?.quotas ?? [],
    [effectiveAccount],
  );

  const basePlans = useMemo(
    () =>
      buildInitialMeterPlans({
        account: effectiveAccount,
        parsed,
        now: initialNow,
      }),
    [effectiveAccount, initialNow, parsed],
  );

  const activePlans =
    (planScopeKey && customPlansByAccount[planScopeKey]) || basePlans;

  const isMultiOrCreateFlow =
    activePlans.length > 1 ||
    activePlans.some((plan) => plan.targetQuotaId === CREATE_NEW_METER_TARGET);

  useEffect(() => {
    if (!isEditing || !pendingFocusFieldRef.current) {
      return;
    }
    const field = pendingFocusFieldRef.current;
    pendingFocusFieldRef.current = null;
    const targetRef =
      field === "remaining"
        ? firstRemainingInputRef
        : field === "max"
          ? firstMaxInputRef
          : field === "percent"
            ? firstPercentInputRef
            : firstResetsInputRef;
    targetRef.current?.focus();
  }, [isEditing]);

  const handleAccountChange = (nextAccountId: string) => {
    setSelectedAccountId(nextAccountId);
    setInvalidResetKeys({});
    setValidationError(null);
  };

  const updatePlan = (
    planKey: string,
    updater: (plan: MeterPlanDraft) => MeterPlanDraft,
  ) => {
    if (!planScopeKey) {
      return;
    }
    setValidationError(null);
    setCustomPlansByAccount((prev) => {
      const currentList = prev[planScopeKey] ?? basePlans;
      return {
        ...prev,
        [planScopeKey]: currentList.map((plan) =>
          plan.key === planKey ? updater(plan) : plan,
        ),
      };
    });
  };

  const handlePlanTargetChange = (planKey: string, nextTargetQuotaId: string) => {
    const targetMeter = availableMeters.find((m) => m.id === nextTargetQuotaId) ?? null;
    updatePlan(planKey, (plan) => ({
      ...plan,
      targetQuotaId: nextTargetQuotaId,
      ...(targetMeter
        ? {
            name: targetMeter.name,
            meterType: targetMeter.type,
          }
        : {}),
    }));
  };

  const handleRemainingChange = (planKey: string, value: string) => {
    updatePlan(planKey, (plan) => ({
      ...plan,
      remainingText: value,
      percentText: computeSyncedPercentText(value, plan.maxText),
    }));
  };

  const handleMaxChange = (planKey: string, value: string) => {
    updatePlan(planKey, (plan) => ({
      ...plan,
      maxText: value,
      percentText: computeSyncedPercentText(plan.remainingText, value),
    }));
  };

  const handlePercentChange = (planKey: string, value: string) => {
    updatePlan(planKey, (plan) => ({
      ...plan,
      percentText: value,
      remainingText: computeSyncedRemainingText(value, plan.maxText),
    }));
  };

  const clearResetTimestamp = (planKey: string) => {
    setInvalidResetKeys((prev) => {
      const next = { ...prev };
      delete next[planKey];
      return next;
    });
    updatePlan(planKey, (plan) => ({
      ...plan,
      resetsAtIso: null,
    }));
  };

  const handleResetsLocalChange = (planKey: string, value: string) => {
    if (!value.trim()) {
      clearResetTimestamp(planKey);
      return;
    }

    const iso = fromDatetimeLocalValue(value);
    if (!iso) {
      setInvalidResetKeys((prev) => ({ ...prev, [planKey]: value }));
      return;
    }

    setInvalidResetKeys((prev) => {
      const next = { ...prev };
      delete next[planKey];
      return next;
    });
    updatePlan(planKey, (plan) => ({
      ...plan,
      resetsAtIso: iso,
    }));
  };

  const handleClearReset = (planKey: string) => {
    clearResetTimestamp(planKey);
  };

  const buildRawParsedJson = useCallback(
    (): Record<string, unknown> =>
      parsed
        ? { ...parsed }
        : {
            fallback_manual_entry: true,
            parse_error: parseError?.error ?? "Screenshot parse failed.",
            parse_error_code: parseError?.code ?? null,
            captured_at: capturedAt,
          },
    [capturedAt, parseError, parsed],
  );

  const submitConfirm = useCallback(async () => {
    if (busy) {
      return;
    }

    const selectedWithInvalidReset = activePlans.find(
      (plan) => plan.selected && plan.key in invalidResetKeys,
    );
    if (selectedWithInvalidReset) {
      setIsEditing(true);
      setValidationError("Reset timestamp must be a valid date and time.");
      return;
    }

    if (isCreatingAccount && onCreateAccountAndConfirm) {
      const trimmedProvider = newAccountProvider.trim();
      const trimmedLabel = newAccountLabel.trim();
      if (!trimmedProvider) {
        setValidationError("Choose or enter an AI tool / provider name.");
        return;
      }
      if (!trimmedLabel) {
        setValidationError("Enter a name or email for this account.");
        return;
      }

      const validated = validateMultiMeterPlans({
        accountId: CREATE_NEW_ACCOUNT_VALUE,
        plans: activePlans,
      });
      if (!validated.ok) {
        setIsEditing(true);
        setValidationError(validated.error);
        return;
      }

      setValidationError(null);
      await onCreateAccountAndConfirm({
        provider: trimmedProvider,
        label: trimmedLabel,
        items: validated.items,
        rawParsedJson: buildRawParsedJson(),
      });
      return;
    }

    const validated = validateMultiMeterPlans({
      accountId: effectiveAccountId,
      plans: activePlans,
    });

    if (!validated.ok) {
      setIsEditing(true);
      setValidationError(validated.error);
      return;
    }

    setValidationError(null);
    await onConfirm({
      accountId: validated.accountId,
      items: validated.items,
      rawParsedJson: buildRawParsedJson(),
    });
  }, [
    activePlans,
    buildRawParsedJson,
    busy,
    effectiveAccountId,
    invalidResetKeys,
    isCreatingAccount,
    newAccountLabel,
    newAccountProvider,
    onConfirm,
    onCreateAccountAndConfirm,
  ]);

  const handleNextStep = useCallback(() => {
    setValidationError(null);
    if (isCreatingAccount) {
      if (!newAccountProvider.trim()) {
        setValidationError("Enter an AI tool / provider name for the new account.");
        return;
      }
      if (!newAccountLabel.trim()) {
        setValidationError("Enter a name or email for the new account.");
        return;
      }
      setStep(2);
      return;
    }

    if (!effectiveAccountId) {
      setValidationError("Pick an account where you want to save this data.");
      return;
    }
    setStep(2);
  }, [effectiveAccountId, isCreatingAccount, newAccountLabel, newAccountProvider]);

  const handlePrevStep = useCallback(() => {
    setValidationError(null);
    setStep(1);
  }, []);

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
        if (step === 1) {
          handleNextStep();
        } else {
          void submitConfirm();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [busy, handleNextStep, hasModalOpen, onCancel, step, submitConfirm]);

  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (step === 1) {
      handleNextStep();
      return;
    }
    void submitConfirm();
  };

  const openEditForField = (field: FocusableField) => {
    pendingFocusFieldRef.current = field;
    setIsEditing(true);
  };

  const selectedPlans = activePlans.filter((plan) => plan.selected);
  const createCount = selectedPlans.filter(
    (plan) => plan.targetQuotaId === CREATE_NEW_METER_TARGET,
  ).length;
  const updateCount = selectedPlans.length - createCount;

  const isErrorTone = Boolean(parseError) || confidenceAssessment.reason === "parse_error";
  const isWarningTone =
    !isErrorTone &&
    (confidenceAssessment.editModeByDefault || parsed?.confidence === "medium");

  const borderClass = isErrorTone
    ? "border-[var(--status-cooling-border)]"
    : isWarningTone
      ? "border-[var(--status-low-border)]"
      : "border-[var(--status-available-border)]";

  const badgeClass = isErrorTone
    ? "border border-[var(--status-cooling-border)] bg-[var(--status-cooling-bg)] text-[var(--status-cooling-ink)]"
    : isWarningTone
      ? "border border-[var(--status-low-border)] bg-[var(--status-low-bg)] text-[var(--status-low-ink)]"
      : "border border-[var(--status-available-border)] bg-[var(--status-available-bg)] text-[var(--status-available-ink)]";

  const badgeText = parseError
    ? (parseError.code ?? "PARSE FAILED").replace(/_/g, " ")
    : parsed
      ? `${parsed.confidence} confidence`
      : "manual entry";

  const displayBannerError =
    validationError ?? serverError ?? confidenceAssessment.message;

  const confirmButtonLabel = useMemo(() => {
    if (busy) {
      return isCreatingAccount || createCount > 0 ? "Creating & saving..." : "Saving...";
    }
    if (isCreatingAccount) {
      return "Create account & save";
    }
    if (selectedPlans.length > 1) {
      return createCount > 0
        ? `Create & save (${selectedPlans.length})`
        : `Confirm all (${selectedPlans.length})`;
    }
    if (createCount === 1 && selectedPlans.length === 1) {
      return "Create & save";
    }
    return "Confirm";
  }, [busy, createCount, isCreatingAccount, selectedPlans.length]);

  const singlePlan = !isMultiOrCreateFlow ? activePlans[0] ?? null : null;
  const singleMeter = singlePlan
    ? availableMeters.find((m) => m.id === singlePlan.targetQuotaId) ?? null
    : null;

  return (
    <aside
      ref={toastRef}
      role="region"
      aria-labelledby="parse-confirm-toast-title"
      aria-live="polite"
      style={{ boxShadow: "var(--shadow-popover)" }}
      className={`fixed inset-x-4 bottom-4 z-40 flex max-h-[calc(100vh-2rem)] flex-col overflow-hidden rounded-xl border bg-[var(--surface-card)] p-4 text-xs sm:left-auto sm:right-4 sm:w-full sm:p-5 ${
        isMultiOrCreateFlow ? "sm:max-w-[600px]" : "sm:max-w-lg"
      } ${borderClass}`}
    >
      <form onSubmit={handleFormSubmit} className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-hidden" noValidate>
        <div className="flex shrink-0 items-start justify-between gap-3">
          <div className="flex min-w-0 flex-1 items-start gap-2.5">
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

            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id="parse-confirm-toast-title"
                  className="text-sm font-semibold text-[var(--ink-primary)]"
                >
                  {step === 1
                    ? "Where do you want to save this data?"
                    : parseError
                      ? "Enter usage manually"
                      : isCreatingAccount
                        ? "Create account & save"
                        : activePlans.length > 1
                          ? `Save ${activePlans.length} detected limits`
                          : createCount > 0
                            ? "Save new limit"
                            : confidenceAssessment.editModeByDefault
                              ? "Review extracted values"
                              : "Save extracted update"}
                </h2>
                <span
                  className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${badgeClass}`}
                >
                  {badgeText}
                </span>
              </div>

              <p className="truncate text-[11px] text-[var(--ink-secondary)]">
                Updating:{" "}
                <span className="font-medium text-[var(--ink-primary)]">
                  {isCreatingAccount
                    ? `${newAccountProvider} · ${redactEmailText(newAccountLabel, hideEmails) ?? newAccountLabel}`
                    : effectiveAccount
                      ? `${effectiveAccount.provider} · ${resolveAccountDisplay(effectiveAccount, hideEmails).inlineLabel}`
                      : (redactEmailText(targetLabel, hideEmails) ?? targetLabel)}
                </span>
                {parsed?.provider ? ` · Detected: ${parsed.provider}` : ""}
                {compressionSummary ? ` · ${compressionSummary}` : ""}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {step === 2 && !confidenceAssessment.editModeByDefault ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => setIsEditing((prev) => !prev)}
                aria-pressed={isEditing}
                aria-label={isEditing ? "Switch to summary view" : "Edit parsed fields"}
                className="inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-3 text-xs font-medium text-[var(--ink-primary)] transition-colors hover:border-[var(--accent-border)] disabled:opacity-50"
              >
                <Pencil className="h-3.5 w-3.5 text-[var(--accent-text)]" aria-hidden="true" />
                {isEditing ? "Preview" : "Edit"}
              </button>
            ) : null}

            <button
              type="button"
              onClick={onCancel}
              disabled={busy}
              aria-label="Cancel and dismiss screenshot confirmation"
              className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-[var(--ink-tertiary)] transition-colors hover:bg-[var(--surface-elevated)] hover:text-[var(--ink-primary)] disabled:opacity-50"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-0.5">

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

        {step === 1 ? (
          accounts.length === 0 && !onCreateAccountAndConfirm ? (
            <div className="space-y-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-3">
              <p className="text-xs text-[var(--ink-secondary)]">
                {parsed
                  ? `Detected ${parsed.provider ?? "usage"} (${parsed.meter_type ?? "limit"}). Add an account first to save this update.`
                  : "Add an account first to track your AI quota limits."}
              </p>
              {onAddAccount ? (
                <button
                  type="button"
                  onClick={onAddAccount}
                  disabled={busy}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3.5 text-xs font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Add account
                </button>
              ) : null}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-[var(--ink-secondary)]">
                  Step 1 of 2 · Choose account
                </span>
                <span className="text-[11px] text-[var(--ink-tertiary)]">
                  {MATCH_REASON_LABEL[accountMatch.reason]}
                </span>
              </div>

              <div className="max-h-[34vh] space-y-1.5 overflow-y-auto pr-0.5">
                {accounts.map((acc) => {
                  const selected = !isCreatingAccount && effectiveAccountId === acc.id;
                  const display = resolveAccountDisplay(acc, hideEmails);
                  return (
                    <button
                      key={acc.id}
                      type="button"
                      disabled={busy}
                      onClick={() => handleAccountChange(acc.id)}
                      aria-pressed={selected}
                      className={`flex min-h-11 w-full items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left transition-colors ${
                        selected
                          ? "border-[var(--ink-primary)] bg-[var(--surface-elevated)] text-[var(--ink-primary)]"
                          : "border-[var(--border-subtle)] bg-[var(--surface-inset)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <ProviderIcon
                          provider={acc.provider}
                          className="h-4 w-4 shrink-0 text-[var(--ink-secondary)]"
                        />
                        <span className="min-w-0">
                          <span className="block truncate text-xs font-medium text-[var(--ink-primary)]">
                            {acc.provider} · {display.inlineLabel}
                          </span>
                          <span className="block text-[11px] text-[var(--ink-tertiary)]">
                            {acc.quotas.length}{" "}
                            {acc.quotas.length === 1 ? "limit" : "limits"}
                          </span>
                        </span>
                      </span>
                      {selected ? (
                        <Check
                          className="h-4 w-4 shrink-0 text-[var(--accent-text)]"
                          aria-hidden="true"
                        />
                      ) : null}
                    </button>
                  );
                })}

                {onCreateAccountAndConfirm ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleAccountChange(CREATE_NEW_ACCOUNT_VALUE)}
                    aria-pressed={isCreatingAccount}
                    className={`flex min-h-11 w-full items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left transition-colors ${
                      isCreatingAccount
                        ? "border-[var(--ink-primary)] bg-[var(--surface-elevated)] text-[var(--ink-primary)]"
                        : "border-dashed border-[var(--border-subtle)] bg-[var(--surface-inset)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
                    }`}
                  >
                    <span className="inline-flex items-center gap-2 text-xs font-medium text-[var(--ink-primary)]">
                      <Plus className="h-4 w-4 text-[var(--accent-text)]" aria-hidden="true" />
                      Create new account
                    </span>
                    {isCreatingAccount ? (
                      <Check
                        className="h-4 w-4 shrink-0 text-[var(--accent-text)]"
                        aria-hidden="true"
                      />
                    ) : null}
                  </button>
                ) : null}
              </div>

              {isCreatingAccount ? (
                <div className="grid grid-cols-1 gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="parse-new-account-provider"
                      className="mb-1 block text-[11px] font-medium text-[var(--ink-secondary)]"
                    >
                      AI tool / provider
                    </label>
                    <input
                      id="parse-new-account-provider"
                      type="text"
                      list="parse-provider-presets"
                      value={newAccountProvider}
                      onChange={(event) => setNewAccountProvider(event.target.value)}
                      disabled={busy}
                      placeholder="e.g. Claude, Antigravity"
                      className="min-h-11 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 text-xs text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                    />
                    <datalist id="parse-provider-presets">
                      {PROVIDER_PRESETS.map((preset) => (
                        <option key={preset} value={preset} />
                      ))}
                    </datalist>
                  </div>

                  <div>
                    <label
                      htmlFor="parse-new-account-label"
                      className="mb-1 block text-[11px] font-medium text-[var(--ink-secondary)]"
                    >
                      Name or email
                    </label>
                    <input
                      id="parse-new-account-label"
                      type="text"
                      value={newAccountLabel}
                      onChange={(event) => setNewAccountLabel(event.target.value)}
                      disabled={busy}
                      placeholder="e.g. name@gmail.com, Personal"
                      className="min-h-11 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 text-xs text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                    />
                  </div>
                </div>
              ) : null}
            </div>
          )
        ) : accounts.length === 0 && !onCreateAccountAndConfirm ? (
          <div className="space-y-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-3">
            <p className="text-xs text-[var(--ink-secondary)]">
              {parsed
                ? `Add an account first — Quqoo detected ${activePlans.length} ${
                    activePlans.length === 1 ? "limit" : "limits"
                  } and can create them automatically.`
                : "Add an account first to save screenshot updates."}
            </p>
            {onAddAccount ? (
              <button
                type="button"
                onClick={onAddAccount}
                disabled={busy}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3.5 text-xs font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Add account
              </button>
            ) : null}
          </div>
        ) : isCreatingAccount ? (
          <div className="space-y-2.5">
            {accounts.length > 0 ? (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-[var(--ink-secondary)]">
                  Creating a new account
                </span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleAccountChange(accountMatch.account?.id ?? accounts[0]?.id ?? "")}
                  className="text-[11px] font-medium text-[var(--accent-text)] hover:underline"
                >
                  Use existing account instead
                </button>
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="parse-new-account-provider"
                  className="mb-1 block text-[11px] font-medium text-[var(--ink-secondary)]"
                >
                  AI tool / provider
                </label>
                <input
                  id="parse-new-account-provider"
                  type="text"
                  list="parse-provider-presets"
                  value={newAccountProvider}
                  onChange={(event) => setNewAccountProvider(event.target.value)}
                  disabled={busy}
                  placeholder="e.g. Claude, Antigravity"
                  className="min-h-11 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 text-xs text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                />
                <datalist id="parse-provider-presets">
                  {PROVIDER_PRESETS.map((preset) => (
                    <option key={preset} value={preset} />
                  ))}
                </datalist>
              </div>

              <div>
                <label
                  htmlFor="parse-new-account-label"
                  className="mb-1 block text-[11px] font-medium text-[var(--ink-secondary)]"
                >
                  Name or email
                </label>
                <input
                  id="parse-new-account-label"
                  type="text"
                  value={newAccountLabel}
                  onChange={(event) => setNewAccountLabel(event.target.value)}
                  disabled={busy}
                  placeholder="e.g. name@gmail.com, Personal"
                  className="min-h-11 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 text-xs text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                />
              </div>
            </div>

            <div className="max-h-[38vh] space-y-2 overflow-y-auto pr-1">
              {activePlans.map((plan, index) => {
                const percentNum = Number(plan.percentText);
                const percentLabel =
                  plan.percentText.trim() && Number.isFinite(percentNum)
                    ? formatRemainingPercent(percentNum)
                    : "—";
                const countdown = plan.resetsAtIso
                  ? formatHumanResetCountdown(plan.resetsAtIso, now)
                  : null;

                return (
                  <div
                    key={plan.key}
                    className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-[var(--ink-primary)]">{plan.name}</span>
                      <span className="inline-flex shrink-0 items-center rounded-full border border-[var(--accent-border)] bg-[var(--surface-card)] px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--accent-text)]">
                        New limit
                      </span>
                    </div>
                    {isEditing ? (
                      <div className="mt-2 space-y-2 border-t border-[var(--border-subtle)]/60 pt-2">
                        <div className="grid grid-cols-3 gap-2">
                          <div>
                            <label
                              htmlFor={`new-plan-rem-${plan.key}`}
                              className="mb-1 block text-[11px] font-medium text-[var(--ink-secondary)]"
                            >
                              Remaining
                            </label>
                            <input
                              ref={index === 0 ? firstRemainingInputRef : undefined}
                              id={`new-plan-rem-${plan.key}`}
                              type="number"
                              min={0}
                              step="any"
                              value={plan.remainingText}
                              disabled={busy}
                              onChange={(event) =>
                                handleRemainingChange(plan.key, event.target.value)
                              }
                              className="min-h-11 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2.5 text-xs tabular-nums text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                            />
                          </div>
                          <div>
                            <label
                              htmlFor={`new-plan-max-${plan.key}`}
                              className="mb-1 block text-[11px] font-medium text-[var(--ink-secondary)]"
                            >
                              Max
                            </label>
                            <input
                              ref={index === 0 ? firstMaxInputRef : undefined}
                              id={`new-plan-max-${plan.key}`}
                              type="number"
                              min={0.01}
                              step="any"
                              value={plan.maxText}
                              disabled={busy}
                              onChange={(event) =>
                                handleMaxChange(plan.key, event.target.value)
                              }
                              className="min-h-11 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2.5 text-xs tabular-nums text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                            />
                          </div>
                          <div>
                            <label
                              htmlFor={`new-plan-pct-${plan.key}`}
                              className="mb-1 block text-[11px] font-medium text-[var(--ink-secondary)]"
                            >
                              Remaining %
                            </label>
                            <input
                              ref={index === 0 ? firstPercentInputRef : undefined}
                              id={`new-plan-pct-${plan.key}`}
                              type="number"
                              min={0}
                              max={100}
                              step="any"
                              value={plan.percentText}
                              disabled={busy}
                              onChange={(event) =>
                                handlePercentChange(plan.key, event.target.value)
                              }
                              className="min-h-11 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2.5 text-xs tabular-nums text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                            />
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            ref={index === 0 ? firstResetsInputRef : undefined}
                            aria-label={`Reset timestamp for ${plan.name}`}
                            type="datetime-local"
                            value={
                              invalidResetKeys[plan.key] ??
                              toDatetimeLocalValue(plan.resetsAtIso)
                            }
                            disabled={busy}
                            onChange={(event) =>
                              handleResetsLocalChange(plan.key, event.target.value)
                            }
                            className="min-h-11 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2.5 text-xs tabular-nums text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                          />
                          {plan.resetsAtIso || invalidResetKeys[plan.key] ? (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleClearReset(plan.key)}
                              className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 text-xs font-medium text-[var(--ink-secondary)] hover:border-[var(--accent-primary)] hover:text-[var(--ink-primary)]"
                            >
                              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                              Clear
                            </button>
                          ) : null}
                        </div>
                      </div>
                    ) : (
                      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums text-[var(--ink-secondary)]">
                        <span>
                          <strong className="text-[var(--ink-primary)]">
                            {plan.remainingText || "0"} / {plan.maxText || "100"}
                          </strong>{" "}
                          <span className="text-[var(--accent-text)]">({percentLabel})</span>
                        </span>
                        <span>
                          {plan.resetsAtIso
                            ? `${formatLocalResetPreview(plan.resetsAtIso)}${
                                countdown ? ` (${countdown})` : ""
                              }`
                            : "No reset scheduled"}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ) : singlePlan && !isMultiOrCreateFlow ? (
          <>
            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label
                  htmlFor="parse-confirm-meter"
                  className="font-medium text-[var(--ink-primary)]"
                >
                  Target meter
                </label>
                {singleMeter ? (
                  <span className="tabular-nums text-[11px] text-[var(--ink-secondary)]">
                    Now: {singleMeter.remaining_value} / {singleMeter.max_value}
                  </span>
                ) : null}
              </div>
              <div className="relative">
                <select
                  id="parse-confirm-meter"
                  value={singlePlan.targetQuotaId}
                  onChange={(event) =>
                    handlePlanTargetChange(singlePlan.key, event.target.value)
                  }
                  disabled={busy || !effectiveAccount}
                  className="min-h-10 w-full appearance-none rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] pl-3 pr-8 text-xs text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:outline-none disabled:opacity-50"
                >
                  {availableMeters.map((meter) => (
                    <option key={meter.id} value={meter.id}>
                      {meter.name} ({meter.type})
                    </option>
                  ))}
                  <option value={CREATE_NEW_METER_TARGET}>+ Create new meter</option>
                </select>
                <ChevronDown
                  className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ink-tertiary)]"
                  aria-hidden="true"
                />
              </div>
            </div>

            {isEditing ? (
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
                      ref={firstRemainingInputRef}
                      id="parse-confirm-remaining"
                      type="number"
                      min={0}
                      step="any"
                      value={singlePlan.remainingText}
                      onChange={(event) =>
                        handleRemainingChange(singlePlan.key, event.target.value)
                      }
                      disabled={busy}
                      placeholder="e.g. 42"
                      className="min-h-11 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2.5 text-xs tabular-nums text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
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
                      ref={firstMaxInputRef}
                      id="parse-confirm-max"
                      type="number"
                      min={0.01}
                      step="any"
                      value={singlePlan.maxText}
                      onChange={(event) =>
                        handleMaxChange(singlePlan.key, event.target.value)
                      }
                      disabled={busy}
                      placeholder="100"
                      className="min-h-11 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2.5 text-xs tabular-nums text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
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
                      ref={firstPercentInputRef}
                      id="parse-confirm-percent"
                      type="number"
                      min={0}
                      max={100}
                      step="any"
                      value={singlePlan.percentText}
                      onChange={(event) =>
                        handlePercentChange(singlePlan.key, event.target.value)
                      }
                      disabled={busy}
                      placeholder="0-100"
                      className="min-h-11 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2.5 text-xs tabular-nums text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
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
                    {singlePlan.relativeResetText ? (
                      <span className="text-[11px] text-[var(--ink-secondary)]">
                        Phrase: &ldquo;{singlePlan.relativeResetText}&rdquo;
                      </span>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={firstResetsInputRef}
                      id="parse-confirm-resets-at"
                      type="datetime-local"
                      value={
                        invalidResetKeys[singlePlan.key] ??
                        toDatetimeLocalValue(singlePlan.resetsAtIso)
                      }
                      onChange={(event) =>
                        handleResetsLocalChange(singlePlan.key, event.target.value)
                      }
                      disabled={busy}
                      className="min-h-11 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2.5 text-xs tabular-nums text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                    />
                    {singlePlan.resetsAtIso || invalidResetKeys[singlePlan.key] ? (
                      <button
                        type="button"
                        onClick={() => handleClearReset(singlePlan.key)}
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
                    {singlePlan.remainingText || "0"} / {singlePlan.maxText || "100"}{" "}
                    <span className="text-xs font-medium text-[var(--accent-text)]">
                      (
                      {singlePlan.percentText.trim() &&
                      Number.isFinite(Number(singlePlan.percentText))
                        ? formatRemainingPercent(Number(singlePlan.percentText))
                        : "—"}
                      )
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
                    {singlePlan.resetsAtIso
                      ? `${formatLocalResetPreview(singlePlan.resetsAtIso)}${
                          formatHumanResetCountdown(singlePlan.resetsAtIso, now)
                            ? ` (${formatHumanResetCountdown(singlePlan.resetsAtIso, now)})`
                            : ""
                        }`
                      : "No reset scheduled"}
                  </span>
                </button>
              </div>
            )}

            {parsed?.notes && !confidenceAssessment.editModeByDefault ? (
              <p className="text-[11px] text-[var(--ink-secondary)]">{parsed.notes}</p>
            ) : null}
          </>
        ) : (
          <>
            {effectiveAccount && availableMeters.length === 0 && onAddMeter ? (
              <div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onAddMeter(effectiveAccount)}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-3 text-xs font-medium text-[var(--ink-secondary)] transition-colors hover:border-[var(--accent-primary)] hover:text-[var(--ink-primary)] disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5 text-[var(--accent-text)]" aria-hidden="true" />
                  Link shared pool
                </button>
              </div>
            ) : null}

            {effectiveAccount ? (
              <div className="space-y-1.5">
                <div className="space-y-1.5">
                  {activePlans.map((plan, index) => {
                    const isCreating = plan.targetQuotaId === CREATE_NEW_METER_TARGET;
                    const percentNum = Number(plan.percentText);
                    const percentLabel =
                      plan.percentText.trim() && Number.isFinite(percentNum)
                        ? formatRemainingPercent(percentNum)
                        : "—";
                    const countdown = plan.resetsAtIso
                      ? formatHumanResetCountdown(plan.resetsAtIso, now)
                      : null;

                    return (
                      <div
                        key={plan.key}
                        className={`rounded-lg border px-3 py-2 transition-colors ${
                          plan.selected
                            ? "border-[var(--border-subtle)] bg-[var(--surface-elevated)]"
                            : "border-[var(--border-subtle)]/50 bg-[var(--surface-canvas)]/50 opacity-60"
                        }`}
                      >
                        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-[minmax(0,1fr)_auto_184px] sm:items-center">
                          <label className="flex min-w-0 cursor-pointer items-center gap-2 py-0.5 text-xs font-semibold text-[var(--ink-primary)]">
                            <input
                              type="checkbox"
                              checked={plan.selected}
                              disabled={busy}
                              onChange={(event) =>
                                updatePlan(plan.key, (current) => ({
                                  ...current,
                                  selected: event.target.checked,
                                }))
                              }
                              aria-label={`Include ${plan.name}`}
                              className="h-3.5 w-3.5 shrink-0 accent-[var(--accent-primary)]"
                            />
                            <span className="truncate" title={plan.name}>
                              {plan.name}
                            </span>
                          </label>

                          <div className="flex items-center justify-start sm:justify-end">
                            <span
                              className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${
                                isCreating
                                  ? "border border-[var(--accent-border)] bg-[var(--surface-card)] text-[var(--accent-text)]"
                                  : "border border-[var(--status-available-border)] bg-[var(--status-available-bg)] text-[var(--status-available-ink)]"
                              }`}
                            >
                              {isCreating ? "New" : "Update"}
                            </span>
                          </div>

                          <div className="relative">
                            <select
                              aria-label={`Target meter for ${plan.name}`}
                              value={plan.targetQuotaId}
                              disabled={busy || !plan.selected}
                              onChange={(event) =>
                                handlePlanTargetChange(plan.key, event.target.value)
                              }
                              className="h-8 w-full min-w-0 appearance-none truncate rounded-md border border-[var(--border-subtle)] bg-[var(--surface-canvas)] pl-2.5 pr-7 text-[11px] text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:outline-none disabled:opacity-50"
                            >
                              <option value={CREATE_NEW_METER_TARGET}>+ Create new meter</option>
                              {availableMeters.map((meter) => (
                                <option key={meter.id} value={meter.id}>
                                  {meter.name} ({meter.type})
                                </option>
                              ))}
                            </select>
                            <ChevronDown
                              className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ink-tertiary)]"
                              aria-hidden="true"
                            />
                          </div>
                        </div>

                        {plan.selected && (isEditing || isCreating) ? (
                          <div className="mt-2 space-y-2 border-t border-[var(--border-subtle)]/60 pt-2">
                            {isCreating ? (
                              <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_140px]">
                                <div>
                                  <label
                                    htmlFor={`plan-name-${plan.key}`}
                                    className="mb-1 block text-[11px] font-medium text-[var(--ink-secondary)]"
                                  >
                                    Meter name
                                  </label>
                                  <input
                                    id={`plan-name-${plan.key}`}
                                    type="text"
                                    value={plan.name}
                                    disabled={busy}
                                    onChange={(event) =>
                                      updatePlan(plan.key, (current) => ({
                                        ...current,
                                        name: event.target.value,
                                      }))
                                    }
                                    className="min-h-11 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-2.5 text-xs text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                                  />
                                </div>
                                <div>
                                  <label
                                    htmlFor={`plan-type-${plan.key}`}
                                    className="mb-1 block text-[11px] font-medium text-[var(--ink-secondary)]"
                                  >
                                    Type
                                  </label>
                                  <select
                                    id={`plan-type-${plan.key}`}
                                    value={plan.meterType}
                                    disabled={busy}
                                    onChange={(event) =>
                                      updatePlan(plan.key, (current) => ({
                                        ...current,
                                        meterType: event.target.value as QuotaType,
                                      }))
                                    }
                                    className="min-h-11 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-2.5 text-xs text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                                  >
                                    {QUOTA_TYPES.map((typeOption) => (
                                      <option key={typeOption} value={typeOption}>
                                        {QUOTA_TYPE_LABELS[typeOption]}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                              </div>
                            ) : null}

                            {isEditing ? (
                              <div className="grid grid-cols-3 gap-2">
                                <div>
                                  <label
                                    htmlFor={`plan-rem-${plan.key}`}
                                    className="mb-1 block text-[11px] font-medium text-[var(--ink-secondary)]"
                                  >
                                    Remaining
                                  </label>
                                  <input
                                    ref={index === 0 ? firstRemainingInputRef : undefined}
                                    id={`plan-rem-${plan.key}`}
                                    type="number"
                                    min={0}
                                    step="any"
                                    value={plan.remainingText}
                                    disabled={busy}
                                    onChange={(event) =>
                                      handleRemainingChange(plan.key, event.target.value)
                                    }
                                    className="min-h-11 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2.5 text-xs tabular-nums text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                                  />
                                </div>
                                <div>
                                  <label
                                    htmlFor={`plan-max-${plan.key}`}
                                    className="mb-1 block text-[11px] font-medium text-[var(--ink-secondary)]"
                                  >
                                    Max
                                  </label>
                                  <input
                                    ref={index === 0 ? firstMaxInputRef : undefined}
                                    id={`plan-max-${plan.key}`}
                                    type="number"
                                    min={0.01}
                                    step="any"
                                    value={plan.maxText}
                                    disabled={busy}
                                    onChange={(event) =>
                                      handleMaxChange(plan.key, event.target.value)
                                    }
                                    className="min-h-11 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2.5 text-xs tabular-nums text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                                  />
                                </div>
                                <div>
                                  <label
                                    htmlFor={`plan-pct-${plan.key}`}
                                    className="mb-1 block text-[11px] font-medium text-[var(--ink-secondary)]"
                                  >
                                    Remaining %
                                  </label>
                                  <input
                                    ref={index === 0 ? firstPercentInputRef : undefined}
                                    id={`plan-pct-${plan.key}`}
                                    type="number"
                                    min={0}
                                    max={100}
                                    step="any"
                                    value={plan.percentText}
                                    disabled={busy}
                                    onChange={(event) =>
                                      handlePercentChange(plan.key, event.target.value)
                                    }
                                    className="min-h-11 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2.5 text-xs tabular-nums text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                                  />
                                </div>
                              </div>
                            ) : null}

                            {isEditing ? (
                              <div className="flex flex-wrap items-center gap-2">
                                <input
                                  ref={index === 0 ? firstResetsInputRef : undefined}
                                  aria-label={`Reset timestamp for ${plan.name}`}
                                  type="datetime-local"
                                  value={
                                    invalidResetKeys[plan.key] ??
                                    toDatetimeLocalValue(plan.resetsAtIso)
                                  }
                                  disabled={busy}
                                  onChange={(event) =>
                                    handleResetsLocalChange(plan.key, event.target.value)
                                  }
                                  className="min-h-11 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2.5 text-xs tabular-nums text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                                />
                                {plan.resetsAtIso || invalidResetKeys[plan.key] ? (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => handleClearReset(plan.key)}
                                    className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 text-xs font-medium text-[var(--ink-secondary)] hover:border-[var(--accent-primary)] hover:text-[var(--ink-primary)]"
                                  >
                                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                                    Clear
                                  </button>
                                ) : null}
                              </div>
                            ) : (
                              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums text-[var(--ink-secondary)]">
                                <span>
                                  <strong className="text-[var(--ink-primary)]">
                                    {plan.remainingText || "0"} / {plan.maxText || "100"}
                                  </strong>{" "}
                                  <span className="text-[var(--accent-text)]">({percentLabel})</span>
                                </span>
                                <span>
                                  {plan.resetsAtIso
                                    ? `${formatLocalResetPreview(plan.resetsAtIso)}${
                                        countdown ? ` (${countdown})` : ""
                                      }`
                                    : "No reset scheduled"}
                                </span>
                              </div>
                            )}
                          </div>
                        ) : plan.selected ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => openEditForField("remaining")}
                            aria-label={`Edit values for ${plan.name}`}
                            className="mt-1 flex w-full flex-wrap items-center justify-between gap-2 rounded-md px-1 py-0.5 text-left text-[11px] tabular-nums text-[var(--ink-secondary)] transition-colors hover:bg-[var(--surface-card)]/60 hover:text-[var(--ink-primary)]"
                          >
                            <span>
                              <strong className="text-[var(--ink-primary)]">
                                {plan.remainingText || "0"} / {plan.maxText || "100"}
                              </strong>{" "}
                              <span className="text-[var(--accent-text)]">({percentLabel})</span>
                            </span>
                            <span>
                              {plan.resetsAtIso
                                ? `${formatLocalResetPreview(plan.resetsAtIso)}${
                                    countdown ? ` (${countdown})` : ""
                                  }`
                                : "No reset scheduled"}
                            </span>
                          </button>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </>
        )}
        </div>

        <div className="flex shrink-0 flex-col-reverse gap-2.5 border-t border-[var(--border-subtle)] pt-3 sm:flex-row sm:items-center sm:justify-between">
          <span className="text-[11px] text-[var(--ink-secondary)]">
            <kbd className="font-mono text-[var(--ink-primary)]">Enter</kbd> to{" "}
            {step === 1 ? "continue" : "save"} ·{" "}
            <kbd className="font-mono text-[var(--ink-primary)]">Esc</kbd> to cancel
          </span>

          <div className="flex shrink-0 items-center justify-end gap-2">
            {step === 2 ? (
              <button
                key="parse-prev-btn"
                type="button"
                onClick={handlePrevStep}
                disabled={busy}
                className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-4 text-xs font-medium text-[var(--ink-primary)] transition-colors hover:border-[var(--accent-primary)] disabled:opacity-50"
              >
                <ArrowLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Prev
              </button>
            ) : (
              <button
                key="parse-cancel-btn"
                type="button"
                onClick={onCancel}
                disabled={busy}
                className="inline-flex min-h-11 shrink-0 items-center justify-center whitespace-nowrap rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-4 text-xs font-medium text-[var(--ink-primary)] transition-colors hover:border-[var(--accent-primary)] disabled:opacity-50"
              >
                Cancel
              </button>
            )}

            {step === 1 ? (
              <button
                key="parse-next-btn"
                type="button"
                onClick={(event) => {
                  event.preventDefault();
                  handleNextStep();
                }}
                disabled={
                  busy ||
                  (!isCreatingAccount && (accounts.length === 0 || !effectiveAccountId))
                }
                className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <span>Next</span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              </button>
            ) : (
              <button
                key="parse-submit-btn"
                type="submit"
                disabled={
                  busy ||
                  (!isCreatingAccount && (accounts.length === 0 || !effectiveAccountId)) ||
                  selectedPlans.length === 0
                }
                className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{confirmButtonLabel}</span>
              </button>
            )}
          </div>
        </div>
      </form>
    </aside>
  );
}
