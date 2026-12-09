"use client";

import { useState, type FormEvent } from "react";
import { ArrowLeft, ArrowRight, Check, ChevronDown } from "lucide-react";
import type { AccountRecord, QuotaWithAccountIds } from "@/data/repository";
import {
  PROVIDER_PRESETS,
  getDefaultStarterQuotasForProvider,
  isPresetProvider,
  shouldAutoSelectStarterQuotas,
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
  initial_quotas?: InitialStarterQuota[];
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
  const [starterChoice, setStarterChoice] = useState<StarterTrackerChoice>(() =>
    shouldAutoSelectStarterQuotas(initialProvider) ? "auto" : "none",
  );
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [validationError, setValidationError] = useState<string | null>(null);

  const isCustomProvider = selectedPreset === CUSTOM_PROVIDER_KEY;
  const resolvedProvider = isCustomProvider ? customProvider.trim() : selectedPreset;
  const recommendedStarters = getDefaultStarterQuotasForProvider(
    resolvedProvider || PROVIDER_PRESETS[0],
  );
  const hasMultiStarterPreset = recommendedStarters.length > 1;

  const syncStarterChoiceForProvider = (providerName: string) => {
    setStarterChoice(shouldAutoSelectStarterQuotas(providerName) ? "auto" : "none");
  };

  const handleSelectPreset = (preset: string) => {
    setSelectedPreset(preset);
    if (preset === CUSTOM_PROVIDER_KEY) {
      syncStarterChoiceForProvider(customProvider.trim());
    } else {
      syncStarterChoiceForProvider(preset);
    }
  };

  const togglePoolId = (quotaId: string) => {
    setSelectedPoolIds((prev) =>
      prev.includes(quotaId) ? prev.filter((id) => id !== quotaId) : [...prev, quotaId],
    );
  };

  const resolveInitialQuotas = (): InitialStarterQuota[] => {
    if (mode !== "create" || selectedPoolIds.length > 0 || starterChoice === "none") {
      return [];
    }
    if (starterChoice === "weekly") {
      return [
        {
          name: "Weekly Limit",
          type: "weekly",
          window_minutes: null,
          remaining_value: 100,
          max_value: 100,
        },
      ];
    }
    if (starterChoice === "credits") {
      return [
        {
          name: "AI Credits",
          type: "credits",
          window_minutes: null,
          remaining_value: 100,
          max_value: 100,
        },
      ];
    }
    return recommendedStarters;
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
    const initialQuotas = resolveInitialQuotas();

    await onSubmit({
      provider: resolvedProvider,
      label: trimmedLabel,
      profile_hint: trimmedHint.length > 0 ? trimmedHint : null,
      notes: trimmedNotes.length > 0 ? trimmedNotes : null,
      ...(mode === "create" && selectedPoolIds.length > 0
        ? { link_quota_ids: selectedPoolIds }
        : {}),
      ...(mode === "create" ? { initial_quotas: initialQuotas } : {}),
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
            className="grid grid-cols-3 gap-1.5 rounded-xl border border-(--border-subtle) bg-(--surface-inset) p-1.5 sm:gap-2"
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
                  className={`flex min-h-11 flex-col items-center justify-center gap-0.5 rounded-lg px-1.5 py-1.5 text-center text-[11px] font-medium leading-tight transition-colors sm:flex-row sm:gap-1.5 sm:px-2 sm:text-xs ${
                    isCurrent
                      ? "bg-(--surface-card) text-(--ink-primary) shadow-sm"
                      : isDone
                        ? "text-(--ink-secondary) hover:text-(--ink-primary)"
                        : "cursor-default text-(--ink-tertiary)"
                  }`}
                >
                  <span
                    className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full font-mono text-[10px] ${
                      isCurrent
                        ? "bg-(--accent-subtle) text-(--accent-text)"
                        : isDone
                          ? "bg-(--status-available-bg) text-(--status-available-ink)"
                          : "bg-(--surface-elevated) text-(--ink-tertiary)"
                    }`}
                  >
                    {isDone ? <Check className="h-2.5 w-2.5" aria-hidden="true" /> : item.id}
                  </span>
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        ) : null}

        {displayError ? (
          <div
            role="alert"
            className="rounded-lg border border-(--status-cooling-border) bg-(--status-cooling-bg) px-3.5 py-2.5 text-xs text-(--status-cooling-ink)"
          >
            {displayError}
          </div>
        ) : null}

        {mode === "edit" || step === 1 ? (
          <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-(--ink-secondary)">Provider</span>
            <button
              type="button"
              disabled={busy}
              aria-pressed={isCustomProvider}
              onClick={() =>
                handleSelectPreset(isCustomProvider ? PROVIDER_PRESETS[0] : CUSTOM_PROVIDER_KEY)
              }
              className={`inline-flex min-h-11 items-center rounded-md px-2 text-xs font-medium transition-colors ${
                isCustomProvider
                  ? "text-(--ink-primary) underline underline-offset-4"
                  : "text-(--accent-text) hover:text-(--ink-primary)"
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
                onChange={(event) => {
                  const nextValue = event.target.value;
                  setCustomProvider(nextValue);
                  syncStarterChoiceForProvider(nextValue.trim());
                }}
                placeholder="e.g. Perplexity, Windsurf, Poe"
                disabled={busy}
                maxLength={100}
                required
                className="min-h-11 w-full rounded-lg border border-(--border-subtle) bg-(--surface-inset) px-3.5 text-sm text-(--ink-primary) placeholder:text-(--ink-tertiary) focus:border-(--border-strong) focus:outline-none"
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
                    onClick={() => handleSelectPreset(preset)}
                    className={`inline-flex min-h-11 items-center gap-2 rounded-lg border px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--accent-ring) ${
                      active
                        ? "border-(--ink-primary) bg-(--surface-elevated) font-semibold text-(--ink-primary)"
                        : "border-(--border-subtle) bg-(--surface-inset) text-(--ink-secondary) hover:border-(--border-strong) hover:text-(--ink-primary)"
                    }`}
                  >
                    <ProviderIcon
                      provider={preset}
                      className="h-4 w-4 shrink-0 text-(--ink-secondary)"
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
              className="mb-1.5 block text-xs font-medium text-(--ink-secondary)"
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
              className="min-h-11 w-full rounded-lg border border-(--border-subtle) bg-(--surface-inset) px-3 text-sm text-(--ink-primary) placeholder:text-(--ink-tertiary) focus:border-(--border-strong) focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="profile-hint-input"
              className="mb-1.5 block text-xs font-medium text-(--ink-secondary)"
            >
              Alias or profile hint{" "}
              <span className="font-normal text-(--ink-tertiary)">(optional)</span>
            </label>
            <input
              id="profile-hint-input"
              type="text"
              value={profileHint}
              onChange={(event) => setProfileHint(event.target.value)}
              placeholder="e.g. Main, Chrome: Work, or email"
              disabled={busy}
              maxLength={240}
              className="min-h-11 w-full rounded-lg border border-(--border-subtle) bg-(--surface-inset) px-3 text-sm text-(--ink-primary) placeholder:text-(--ink-tertiary) focus:border-(--border-strong) focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="account-notes-input"
            className="mb-1.5 block text-xs font-medium text-(--ink-secondary)"
          >
            Notes <span className="font-normal text-(--ink-tertiary)">(optional)</span>
          </label>
          <textarea
            id="account-notes-input"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Plan tier, billing cycle, or surface notes"
            disabled={busy}
            maxLength={1000}
            rows={2}
            className="w-full resize-none rounded-lg border border-(--border-subtle) bg-(--surface-inset) px-3 py-2 text-sm text-(--ink-primary) placeholder:text-(--ink-tertiary) focus:border-(--border-strong) focus:outline-none"
          />
            </div>
          </div>
        ) : null}

        {mode === "create" && step === 3 && selectedPoolIds.length === 0 ? (
          <div className="space-y-2.5 border-t border-(--border-subtle) pt-4">
            <span className="block text-xs font-medium text-(--ink-secondary)">
              Starting limit
            </span>
            {(() => {
              const secondaryOptions = [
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
              ];
              const singleAutoOption = {
                id: "auto" as const,
                title: recommendedStarters[0].name,
                subtitle:
                  recommendedStarters[0].type === "rolling" &&
                  recommendedStarters[0].window_minutes
                    ? `${Math.round(recommendedStarters[0].window_minutes / 60)}h session · ${recommendedStarters[0].max_value}/${recommendedStarters[0].max_value}`
                    : recommendedStarters[0].type === "weekly"
                      ? `Scheduled reset · ${recommendedStarters[0].max_value}%`
                      : `Credit pool · ${recommendedStarters[0].max_value}/${recommendedStarters[0].max_value}`,
              };
              const optionCards = hasMultiStarterPreset
                ? secondaryOptions
                : [singleAutoOption, ...secondaryOptions];

              const renderStarterCard = (option: {
                id: StarterTrackerChoice;
                title: string;
                subtitle: string;
              }) => {
                const active = starterChoice === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    disabled={busy}
                    aria-pressed={active}
                    onClick={() => setStarterChoice(option.id)}
                    className={`flex min-h-11 items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--accent-ring) ${
                      active
                        ? "border-(--ink-primary) bg-(--surface-elevated) text-(--ink-primary)"
                        : "border-(--border-subtle) bg-(--surface-inset) text-(--ink-secondary) hover:border-(--border-strong) hover:text-(--ink-primary)"
                    }`}
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-xs font-medium text-(--ink-primary)">
                        {option.title}
                      </span>
                      <span className="block truncate text-[11px] text-(--ink-tertiary)">
                        {option.subtitle}
                      </span>
                    </span>
                    {active ? (
                      <Check
                        className="h-3.5 w-3.5 shrink-0 text-(--accent-text)"
                        aria-hidden="true"
                      />
                    ) : null}
                  </button>
                );
              };

              return (
                <div className="space-y-2">
                  {hasMultiStarterPreset ? (
                    <button
                      type="button"
                      disabled={busy}
                      aria-pressed={starterChoice === "auto"}
                      onClick={() => setStarterChoice("auto")}
                      className={`flex min-h-11 w-full items-start justify-between gap-2 rounded-lg border px-3 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--accent-ring) ${
                        starterChoice === "auto"
                          ? "border-(--ink-primary) bg-(--surface-elevated) text-(--ink-primary)"
                          : "border-(--border-subtle) bg-(--surface-inset) text-(--ink-secondary) hover:border-(--border-strong) hover:text-(--ink-primary)"
                      }`}
                    >
                      <span className="min-w-0 space-y-1">
                        <span className="block text-xs font-medium text-(--ink-primary)">
                          {resolvedProvider || PROVIDER_PRESETS[0]} starter limits (
                          {recommendedStarters.length})
                        </span>
                        <span className="flex flex-wrap gap-1.5">
                          {recommendedStarters.map((starter) => (
                            <span
                              key={starter.name}
                              className="inline-flex items-center rounded-md border border-(--border-subtle) bg-(--surface-card) px-2 py-0.5 text-[11px] text-(--ink-secondary)"
                            >
                              {starter.name}
                            </span>
                          ))}
                        </span>
                      </span>
                      {starterChoice === "auto" ? (
                        <Check
                          className="mt-0.5 h-3.5 w-3.5 shrink-0 text-(--accent-text)"
                          aria-hidden="true"
                        />
                      ) : null}
                    </button>
                  ) : null}
                  <div
                    className={`grid grid-cols-1 gap-2 ${
                      hasMultiStarterPreset ? "sm:grid-cols-3" : "sm:grid-cols-2"
                    }`}
                  >
                    {optionCards.map(renderStarterCard)}
                  </div>
                </div>
              );
            })()}
          </div>
        ) : null}

        {mode === "create" && step === 3 && availablePools.length > 0 ? (
          <div className="space-y-2 border-t border-(--border-subtle) pt-4">
            <button
              type="button"
              onClick={() => setShowExistingPools((prev) => !prev)}
              aria-expanded={showExistingPools}
              className="flex min-h-10 w-full items-center justify-between gap-2 rounded-lg border border-(--border-subtle) bg-(--surface-inset) px-3 py-2 text-left text-xs transition-colors hover:border-(--border-strong) hover:bg-(--surface-elevated)/60"
            >
              <span className="font-medium text-(--ink-secondary)">
                Share an existing limit{" "}
                <span className="font-normal text-(--ink-tertiary)">(optional)</span>
              </span>
              <span className="flex items-center gap-2">
                {selectedPoolIds.length > 0 ? (
                  <span className="font-mono text-[11px] tabular-nums text-(--accent-text)">
                    {selectedPoolIds.length} linked
                  </span>
                ) : null}
                <ChevronDown
                  className={`h-3.5 w-3.5 text-(--ink-tertiary) transition-transform ${
                    showExistingPools ? "rotate-180" : ""
                  }`}
                  aria-hidden="true"
                />
              </span>
            </button>
            {showExistingPools ? (
              <div className="max-h-36 divide-y divide-(--border-subtle) overflow-y-auto rounded-lg border border-(--border-subtle) bg-(--surface-inset)">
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
                          ? "bg-(--surface-elevated)"
                          : "hover:bg-(--surface-elevated)/50"
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={busy}
                          onChange={() => togglePoolId(pool.id)}
                          className="h-4 w-4 shrink-0 accent-(--accent-text)"
                        />
                        <span className="min-w-0">
                          <span className="block truncate font-medium text-(--ink-primary)">
                            {pool.name}
                          </span>
                          {linkedLabels.length > 0 ? (
                            <span className="block truncate text-[11px] text-(--ink-tertiary)">
                              {linkedLabels.join(", ")}
                            </span>
                          ) : null}
                        </span>
                      </span>
                      <span className="shrink-0 font-mono text-[11px] tabular-nums text-(--ink-tertiary)">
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
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-(--border-subtle) bg-(--surface-card) px-4 text-xs font-medium text-(--ink-primary) transition-colors hover:bg-(--surface-elevated) disabled:opacity-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Prev
          </button>
        ) : (
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="inline-flex min-h-11 items-center justify-center rounded-lg border border-(--border-subtle) bg-(--surface-card) px-4 text-xs font-medium text-(--ink-primary) transition-colors hover:bg-(--surface-elevated) disabled:opacity-50"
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
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-(--accent-primary) px-4 text-xs font-semibold text-(--accent-ink) transition-colors hover:bg-(--accent-primary-hover) disabled:opacity-50"
          >
            Next
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        ) : (
          <button
            key="submit-account-btn"
            type="submit"
            disabled={busy}
            className="inline-flex min-h-11 items-center justify-center rounded-lg bg-(--accent-primary) px-4 text-xs font-semibold text-(--accent-ink) transition-colors hover:bg-(--accent-primary-hover) disabled:opacity-50"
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
