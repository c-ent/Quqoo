"use client";

import { useState, type FormEvent } from "react";
import { ArrowLeft, ArrowRight, Check, ChevronDown } from "lucide-react";
import type { AccountRecord, QuotaWithAccountIds } from "@/data/repository";
import {
  PROVIDER_PRESETS,
  getDefaultStarterQuotaForProvider,
  isPresetProvider,
} from "@/domain/providers";
import type { QuotaType } from "@/domain/quota";
import { MODAL_BODY_CLASSES, MODAL_FOOTER_CLASSES } from "./ModalFrame";
import { ProviderIcon } from "./ProviderIcon";

export interface InitialStarterQuota {
  name: string;
  type: QuotaType;
  window_minutes: number | null;
  remaining_value: number;
  max_value: number;
}

export interface AccountFormSubmitValues {
  provider: string;
  label: string;
  profile_hint: string | null;
  notes: string | null;
  link_quota_ids?: string[];
  initial_quota?: InitialStarterQuota | null;
}

export interface AccountFormProps {
  mode: "create" | "edit";
  initialAccount?: AccountRecord | null;
  availablePools?: QuotaWithAccountIds[];
  accountLabelById?: Map<string, string>;
  busy?: boolean;
  serverError?: string | null;
  onSubmit: (values: AccountFormSubmitValues) => Promise<void> | void;
  onCancel: () => void;
}

const CUSTOM_PROVIDER_KEY = "__custom__";
type StarterTrackerChoice = "auto" | "weekly" | "credits" | "none";

export function AccountForm({
  mode,
  initialAccount,
  availablePools = [],
  accountLabelById,
  busy = false,
  serverError = null,
  onSubmit,
  onCancel,
}: AccountFormProps) {
  const initialProvider = initialAccount?.provider ?? PROVIDER_PRESETS[0];
  const initialIsPreset = isPresetProvider(initialProvider);

  const [selectedPreset, setSelectedPreset] = useState<string>(
    initialIsPreset ? initialProvider : CUSTOM_PROVIDER_KEY,
  );
  const [customProvider, setCustomProvider] = useState<string>(
    initialIsPreset ? "" : initialProvider,
  );
  const [label, setLabel] = useState<string>(initialAccount?.label ?? "");
  const [profileHint, setProfileHint] = useState<string>(initialAccount?.profile_hint ?? "");
  const [notes, setNotes] = useState<string>(initialAccount?.notes ?? "");
  const [selectedPoolIds, setSelectedPoolIds] = useState<string[]>([]);
  const [showExistingPools, setShowExistingPools] = useState<boolean>(false);
  const [starterChoice, setStarterChoice] = useState<StarterTrackerChoice>("none");
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [validationError, setValidationError] = useState<string | null>(null);

  const isCustomProvider = selectedPreset === CUSTOM_PROVIDER_KEY;
  const resolvedProvider = isCustomProvider ? customProvider.trim() : selectedPreset;
  const recommendedStarter = getDefaultStarterQuotaForProvider(
    resolvedProvider || PROVIDER_PRESETS[0],
  );

  const togglePoolId = (quotaId: string) => {
    setSelectedPoolIds((prev) =>
      prev.includes(quotaId) ? prev.filter((id) => id !== quotaId) : [...prev, quotaId],
    );
  };

  const resolveInitialQuota = (): InitialStarterQuota | null => {
    if (mode !== "create" || selectedPoolIds.length > 0 || starterChoice === "none") {
      return null;
    }
    if (starterChoice === "weekly") {
      return {
        name: "Weekly Limit",
        type: "weekly",
        window_minutes: null,
        remaining_value: 100,
        max_value: 100,
      };
    }
    if (starterChoice === "credits") {
      return {
        name: "AI Credits",
        type: "credits",
        window_minutes: null,
        remaining_value: 100,
        max_value: 100,
      };
    }
    return recommendedStarter;
  };

  const handleNextStep = () => {
    setValidationError(null);
    if (step === 1) {
      if (!resolvedProvider) {
        setValidationError("Please choose a provider preset or enter a custom provider name.");
        return;
      }
      setStep(2);
      return;
    }
    if (step === 2) {
      if (!label.trim()) {
        setValidationError("Name or email is required.");
        return;
      }
      setStep(3);
    }
  };

  const handlePrevStep = () => {
    setValidationError(null);
    if (step === 2) {
      setStep(1);
    } else if (step === 3) {
      setStep(2);
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (mode === "create" && step < 3) {
      handleNextStep();
      return;
    }

    setValidationError(null);

    if (!resolvedProvider) {
      setValidationError("Please choose a provider preset or enter a custom provider name.");
      if (mode === "create") {
        setStep(1);
      }
      return;
    }

    const trimmedLabel = label.trim();
    if (!trimmedLabel) {
      setValidationError("Name or email is required.");
      if (mode === "create") {
        setStep(2);
      }
      return;
    }

    const trimmedHint = profileHint.trim();
    const trimmedNotes = notes.trim();
    const initialQuota = resolveInitialQuota();

    await onSubmit({
      provider: resolvedProvider,
      label: trimmedLabel,
      profile_hint: trimmedHint.length > 0 ? trimmedHint : null,
      notes: trimmedNotes.length > 0 ? trimmedNotes : null,
      ...(mode === "create" && selectedPoolIds.length > 0
        ? { link_quota_ids: selectedPoolIds }
        : {}),
      ...(mode === "create" ? { initial_quota: initialQuota } : {}),
    });
  };

  const displayError = validationError ?? serverError;

  return (
    <form
      onSubmit={handleSubmit}
      className="flex min-h-0 flex-1 flex-col overflow-hidden"
      noValidate
    >
      <div className={`${MODAL_BODY_CLASSES} space-y-5`}>
        {mode === "create" ? (
          <div
            aria-label="Account setup steps"
            className="grid grid-cols-3 gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-1.5"
          >
            {(
              [
                { id: 1 as const, label: "Provider" },
                { id: 2 as const, label: "Details" },
                { id: 3 as const, label: "Starting limit" },
              ]
            ).map((item) => {
              const isCurrent = step === item.id;
              const isDone = step > item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={busy || item.id > step}
                  onClick={() => {
                    if (item.id < step) {
                      setValidationError(null);
                      setStep(item.id);
                    }
                  }}
                  className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium transition-colors ${
                    isCurrent
                      ? "bg-[var(--surface-card)] text-[var(--ink-primary)] shadow-sm"
                      : isDone
                        ? "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                        : "cursor-default text-[var(--ink-tertiary)]"
                  }`}
                >
                  <span
                    className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full font-mono text-[10px] ${
                      isCurrent
                        ? "bg-[var(--accent-subtle)] text-[var(--accent-text)]"
                        : isDone
                          ? "bg-[var(--status-available-bg)] text-[var(--status-available-ink)]"
                          : "bg-[var(--surface-elevated)] text-[var(--ink-tertiary)]"
                    }`}
                  >
                    {isDone ? <Check className="h-2.5 w-2.5" aria-hidden="true" /> : item.id}
                  </span>
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        ) : null}

        {displayError ? (
          <div
            role="alert"
            className="rounded-lg border border-[var(--status-cooling-border)] bg-[var(--status-cooling-bg)] px-3.5 py-2.5 text-xs text-[var(--status-cooling-ink)]"
          >
            {displayError}
          </div>
        ) : null}

        {mode === "edit" || step === 1 ? (
          <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--ink-secondary)]">Provider</span>
            <button
              type="button"
              disabled={busy}
              aria-pressed={isCustomProvider}
              onClick={() =>
                setSelectedPreset(isCustomProvider ? PROVIDER_PRESETS[0] : CUSTOM_PROVIDER_KEY)
              }
              className={`inline-flex min-h-11 items-center rounded-md px-2 text-xs font-medium transition-colors ${
                isCustomProvider
                  ? "text-[var(--ink-primary)] underline underline-offset-4"
                  : "text-[var(--accent-text)] hover:text-[var(--ink-primary)]"
              }`}
            >
              {isCustomProvider ? "Use preset" : "Custom provider"}
            </button>
          </div>

          {isCustomProvider ? (
            <div>
              <label htmlFor="custom-provider-input" className="sr-only">
                Custom provider name
              </label>
              <input
                id="custom-provider-input"
                type="text"
                value={customProvider}
                onChange={(event) => setCustomProvider(event.target.value)}
                placeholder="e.g. Perplexity, Windsurf, Poe"
                disabled={busy}
                maxLength={100}
                required
                className="min-h-11 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3.5 text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-tertiary)] focus:border-[var(--border-strong)] focus:outline-none"
              />
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {PROVIDER_PRESETS.map((preset) => {
                const active = selectedPreset === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    disabled={busy}
                    aria-pressed={active}
                    onClick={() => setSelectedPreset(preset)}
                    className={`inline-flex min-h-11 items-center gap-2 rounded-lg border px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-ring)] ${
                      active
                        ? "border-[var(--ink-primary)] bg-[var(--surface-elevated)] font-semibold text-[var(--ink-primary)]"
                        : "border-[var(--border-subtle)] bg-[var(--surface-inset)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
                    }`}
                  >
                    <ProviderIcon
                      provider={preset}
                      className="h-4 w-4 shrink-0 text-[var(--ink-secondary)]"
                    />
                    <span className="truncate">{preset}</span>
                  </button>
                );
              })}
            </div>
          )}
          </div>
        ) : null}

        {mode === "edit" || step === 2 ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="account-label-input"
              className="mb-1.5 block text-xs font-medium text-[var(--ink-secondary)]"
            >
              Name or email
            </label>
            <input
              id="account-label-input"
              type="text"
              value={label}
              onChange={(event) => setLabel(event.target.value)}
              placeholder="e.g. name@gmail.com, Personal"
              disabled={busy}
              maxLength={120}
              required
              className="min-h-11 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-tertiary)] focus:border-[var(--border-strong)] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="profile-hint-input"
              className="mb-1.5 block text-xs font-medium text-[var(--ink-secondary)]"
            >
              Alias or profile hint{" "}
              <span className="font-normal text-[var(--ink-tertiary)]">(optional)</span>
            </label>
            <input
              id="profile-hint-input"
              type="text"
              value={profileHint}
              onChange={(event) => setProfileHint(event.target.value)}
              placeholder="e.g. Main, Chrome: Work, or email"
              disabled={busy}
              maxLength={240}
              className="min-h-11 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-tertiary)] focus:border-[var(--border-strong)] focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="account-notes-input"
            className="mb-1.5 block text-xs font-medium text-[var(--ink-secondary)]"
          >
            Notes <span className="font-normal text-[var(--ink-tertiary)]">(optional)</span>
          </label>
          <textarea
            id="account-notes-input"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Plan tier, billing cycle, or surface notes"
            disabled={busy}
            maxLength={1000}
            rows={2}
            className="w-full resize-none rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-2 text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-tertiary)] focus:border-[var(--border-strong)] focus:outline-none"
          />
            </div>
          </div>
        ) : null}

        {mode === "create" && step === 3 && selectedPoolIds.length === 0 ? (
          <div className="space-y-2.5 border-t border-[var(--border-subtle)] pt-4">
            <span className="block text-xs font-medium text-[var(--ink-secondary)]">
              Starting limit
            </span>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {(
                [
                  {
                    id: "auto" as const,
                    title: recommendedStarter.name,
                    subtitle:
                      recommendedStarter.type === "rolling" && recommendedStarter.window_minutes
                        ? `${Math.round(recommendedStarter.window_minutes / 60)}h session · ${recommendedStarter.max_value}/${recommendedStarter.max_value}`
                        : `${recommendedStarter.type} · ${recommendedStarter.max_value}/${recommendedStarter.max_value}`,
                  },
                  {
                    id: "weekly" as const,
                    title: "Weekly reset",
                    subtitle: "Scheduled · 100%",
                  },
                  {
                    id: "credits" as const,
                    title: "Credit balance",
                    subtitle: "Fixed pool · 100 credits",
                  },
                  {
                    id: "none" as const,
                    title: "Skip for now",
                    subtitle: "Add via paste later",
                  },
                ]
              ).map((option) => {
                const active = starterChoice === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    disabled={busy}
                    aria-pressed={active}
                    onClick={() => setStarterChoice(option.id)}
                    className={`flex min-h-11 items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-ring)] ${
                      active
                        ? "border-[var(--ink-primary)] bg-[var(--surface-elevated)] text-[var(--ink-primary)]"
                        : "border-[var(--border-subtle)] bg-[var(--surface-inset)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
                    }`}
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-xs font-medium text-[var(--ink-primary)]">
                        {option.title}
                      </span>
                      <span className="block truncate text-[11px] text-[var(--ink-tertiary)]">
                        {option.subtitle}
                      </span>
                    </span>
                    {active ? (
                      <Check
                        className="h-3.5 w-3.5 shrink-0 text-[var(--accent-text)]"
                        aria-hidden="true"
                      />
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {mode === "create" && step === 3 && availablePools.length > 0 ? (
          <div className="space-y-2 border-t border-[var(--border-subtle)] pt-4">
            <button
              type="button"
              onClick={() => setShowExistingPools((prev) => !prev)}
              aria-expanded={showExistingPools}
              className="flex min-h-10 w-full items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-2 text-left text-xs transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-elevated)]/60"
            >
              <span className="font-medium text-[var(--ink-secondary)]">
                Share an existing limit{" "}
                <span className="font-normal text-[var(--ink-tertiary)]">(optional)</span>
              </span>
              <span className="flex items-center gap-2">
                {selectedPoolIds.length > 0 ? (
                  <span className="font-mono text-[11px] tabular-nums text-[var(--accent-text)]">
                    {selectedPoolIds.length} linked
                  </span>
                ) : null}
                <ChevronDown
                  className={`h-3.5 w-3.5 text-[var(--ink-tertiary)] transition-transform ${
                    showExistingPools ? "rotate-180" : ""
                  }`}
                  aria-hidden="true"
                />
              </span>
            </button>
            {showExistingPools ? (
              <div className="max-h-36 divide-y divide-[var(--border-subtle)] overflow-y-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)]">
                {availablePools.map((pool) => {
                  const checked = selectedPoolIds.includes(pool.id);
                  const linkedLabels = pool.account_ids
                    .map((id) => accountLabelById?.get(id))
                    .filter((name): name is string => Boolean(name));

                  return (
                    <label
                      key={pool.id}
                      className={`flex min-h-11 cursor-pointer items-center justify-between gap-3 px-3 py-2 text-xs transition-colors ${
                        checked
                          ? "bg-[var(--surface-elevated)]"
                          : "hover:bg-[var(--surface-elevated)]/50"
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={busy}
                          onChange={() => togglePoolId(pool.id)}
                          className="h-4 w-4 shrink-0 accent-[var(--accent-text)]"
                        />
                        <span className="min-w-0">
                          <span className="block truncate font-medium text-[var(--ink-primary)]">
                            {pool.name}
                          </span>
                          {linkedLabels.length > 0 ? (
                            <span className="block truncate text-[11px] text-[var(--ink-tertiary)]">
                              {linkedLabels.join(", ")}
                            </span>
                          ) : null}
                        </span>
                      </span>
                      <span className="shrink-0 font-mono text-[11px] tabular-nums text-[var(--ink-tertiary)]">
                        {pool.remaining_value}/{pool.max_value}
                      </span>
                    </label>
                  );
                })}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className={MODAL_FOOTER_CLASSES}>
        {mode === "create" && step > 1 ? (
          <button
            type="button"
            onClick={handlePrevStep}
            disabled={busy}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-4 text-xs font-medium text-[var(--ink-primary)] transition-colors hover:bg-[var(--surface-elevated)] disabled:opacity-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Prev
          </button>
        ) : (
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-4 text-xs font-medium text-[var(--ink-primary)] transition-colors hover:bg-[var(--surface-elevated)] disabled:opacity-50"
          >
            Cancel
          </button>
        )}
        {mode === "create" && step < 3 ? (
          <button
            key="next-step-btn"
            type="button"
            onClick={(event) => {
              event.preventDefault();
              handleNextStep();
            }}
            disabled={busy}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:opacity-50"
          >
            Next
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        ) : (
          <button
            key="submit-account-btn"
            type="submit"
            disabled={busy}
            className="inline-flex min-h-11 items-center justify-center rounded-lg bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:opacity-50"
          >
            {busy
              ? mode === "create"
                ? "Saving..."
                : "Updating..."
              : mode === "create"
                ? "Create account"
                : "Save changes"}
          </button>
        )}
      </div>
    </form>
  );
}
