"use client";

import { useState, type FormEvent } from "react";
import { Link2 } from "lucide-react";
import type { AccountRecord, QuotaWithAccountIds } from "@/data/repository";
import { PROVIDER_PRESETS, isPresetProvider } from "@/domain/providers";

export interface AccountFormSubmitValues {
  provider: string;
  label: string;
  profile_hint: string | null;
  notes: string | null;
  link_quota_ids?: string[];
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
  const [validationError, setValidationError] = useState<string | null>(null);

  const resolvedProvider =
    selectedPreset === CUSTOM_PROVIDER_KEY ? customProvider.trim() : selectedPreset;

  const togglePoolId = (quotaId: string) => {
    setSelectedPoolIds((prev) =>
      prev.includes(quotaId) ? prev.filter((id) => id !== quotaId) : [...prev, quotaId],
    );
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setValidationError(null);

    if (!resolvedProvider) {
      setValidationError("Please choose a provider preset or enter a custom provider name.");
      return;
    }

    const trimmedLabel = label.trim();
    if (!trimmedLabel) {
      setValidationError("Account label is required.");
      return;
    }

    const trimmedHint = profileHint.trim();
    const trimmedNotes = notes.trim();

    await onSubmit({
      provider: resolvedProvider,
      label: trimmedLabel,
      profile_hint: trimmedHint.length > 0 ? trimmedHint : null,
      notes: trimmedNotes.length > 0 ? trimmedNotes : null,
      ...(mode === "create" && selectedPoolIds.length > 0
        ? { link_quota_ids: selectedPoolIds }
        : {}),
    });
  };

  const displayError = validationError ?? serverError;

  return (
    <form onSubmit={handleSubmit} className="space-y-5" noValidate>
      {displayError ? (
        <div
          role="alert"
          className="rounded-lg border border-[var(--status-cooling)] bg-[var(--status-cooling-bg)] px-4 py-3 text-sm text-[var(--status-cooling-ink)]"
        >
          {displayError}
        </div>
      ) : null}

      <fieldset className="space-y-2.5">
        <legend className="text-sm font-medium text-[var(--ink-primary)]">Provider</legend>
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
                className={`inline-flex min-h-11 items-center justify-center rounded-lg border px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)] ${
                  active
                    ? "border-[var(--accent-primary)] bg-[var(--accent-primary)] font-semibold text-[var(--surface-canvas)]"
                    : "border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--ink-primary)] hover:border-[var(--accent-primary)]"
                }`}
              >
                {preset}
              </button>
            );
          })}

          <button
            type="button"
            disabled={busy}
            aria-pressed={selectedPreset === CUSTOM_PROVIDER_KEY}
            onClick={() => setSelectedPreset(CUSTOM_PROVIDER_KEY)}
            className={`inline-flex min-h-11 items-center justify-center rounded-lg border px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)] ${
              selectedPreset === CUSTOM_PROVIDER_KEY
                ? "border-[var(--accent-primary)] bg-[var(--accent-primary)] font-semibold text-[var(--surface-canvas)]"
                : "border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--ink-primary)] hover:border-[var(--accent-primary)]"
            }`}
          >
            Custom provider
          </button>
        </div>

        {selectedPreset === CUSTOM_PROVIDER_KEY ? (
          <div className="pt-1">
            <label
              htmlFor="custom-provider-input"
              className="mb-1.5 block text-xs font-medium text-[var(--ink-secondary)]"
            >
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
              className="min-h-11 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-3.5 text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-secondary)] focus:border-[var(--accent-primary)] focus:outline-none"
            />
          </div>
        ) : null}
      </fieldset>

      <div>
        <label
          htmlFor="account-label-input"
          className="mb-1.5 block text-sm font-medium text-[var(--ink-primary)]"
        >
          Account label
        </label>
        <input
          id="account-label-input"
          type="text"
          value={label}
          onChange={(event) => setLabel(event.target.value)}
          placeholder="e.g. Personal #1, Work #2, Claude Code"
          disabled={busy}
          maxLength={120}
          required
          className="min-h-11 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-3.5 text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-secondary)] focus:border-[var(--accent-primary)] focus:outline-none"
        />
      </div>

      <div>
        <label
          htmlFor="profile-hint-input"
          className="mb-1.5 block text-sm font-medium text-[var(--ink-primary)]"
        >
          Profile hint <span className="font-normal text-[var(--ink-secondary)]">(optional)</span>
        </label>
        <input
          id="profile-hint-input"
          type="text"
          value={profileHint}
          onChange={(event) => setProfileHint(event.target.value)}
          placeholder="e.g. Chrome: Work, --profile personal, dev+ai@example.com"
          disabled={busy}
          maxLength={240}
          className="min-h-11 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-3.5 font-mono text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-secondary)] focus:border-[var(--accent-primary)] focus:outline-none"
          style={{ fontFamily: "var(--font-mono)" }}
        />
        <p className="mt-1 text-xs text-[var(--ink-secondary)]">
          Non-sensitive quick-switch hint shown with a 1-click copy button on the card. Leave empty to hide the copy button.
        </p>
      </div>

      <div>
        <label
          htmlFor="account-notes-input"
          className="mb-1.5 block text-sm font-medium text-[var(--ink-primary)]"
        >
          Notes <span className="font-normal text-[var(--ink-secondary)]">(optional)</span>
        </label>
        <textarea
          id="account-notes-input"
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          placeholder="Plan tier, billing cycle, or surface notes"
          disabled={busy}
          maxLength={1000}
          rows={2}
          className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-3.5 py-2.5 text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-secondary)] focus:border-[var(--accent-primary)] focus:outline-none"
        />
      </div>

      {mode === "create" && availablePools.length > 0 ? (
        <fieldset className="space-y-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-3.5">
          <legend className="flex items-center gap-1.5 px-1 text-xs font-semibold uppercase tracking-wide text-[var(--ink-secondary)]">
            <Link2 className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
            Link to existing shared meter pools (optional)
          </legend>
          <div className="space-y-2">
            {availablePools.map((pool) => {
              const checked = selectedPoolIds.includes(pool.id);
              const linkedLabels = pool.account_ids
                .map((id) => accountLabelById?.get(id))
                .filter((name): name is string => Boolean(name));

              return (
                <label
                  key={pool.id}
                  className="flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-2 text-sm transition-colors hover:border-[var(--accent-primary)]"
                >
                  <span className="flex items-center gap-3">
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={busy}
                      onChange={() => togglePoolId(pool.id)}
                      className="h-4 w-4 accent-[var(--accent-primary)]"
                    />
                    <span>
                      <span className="font-medium text-[var(--ink-primary)]">{pool.name}</span>
                      <span className="ml-2 text-xs text-[var(--ink-secondary)]">
                        ({pool.type} · {pool.remaining_value}/{pool.max_value})
                      </span>
                    </span>
                  </span>
                  {linkedLabels.length > 0 ? (
                    <span className="text-xs text-[var(--ink-secondary)]">
                      {linkedLabels.join(", ")}
                    </span>
                  ) : null}
                </label>
              );
            })}
          </div>
        </fieldset>
      ) : null}

      <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-4 text-sm font-medium text-[var(--ink-primary)] transition-colors hover:border-[var(--accent-primary)] disabled:opacity-50"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={busy}
          className="inline-flex min-h-11 items-center justify-center rounded-lg bg-[var(--accent-primary)] px-5 text-sm font-semibold text-[var(--surface-canvas)] transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          {busy
            ? mode === "create"
              ? "Saving account..."
              : "Updating account..."
            : mode === "create"
              ? "Create account"
              : "Save changes"}
        </button>
      </div>
    </form>
  );
}
