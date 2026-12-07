"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Calendar, Clock, Coins, Link2, Plus, X } from "lucide-react";
import type { AccountWithQuotas, QuotaWithAccountIds } from "@/data/repository";
import { getDefaultMeterPreset } from "@/domain/providers";
import { QUOTA_TYPES, type QuotaType } from "@/domain/quota";
import { fromDatetimeLocalValue, toDatetimeLocalValue } from "@/lib/datetime-local";

export interface QuotaFormSubmitValues {
  name: string;
  type: QuotaType;
  window_minutes: number | null;
  remaining_value: number;
  max_value: number;
  resets_at: string | null;
  account_ids?: string[];
}

export interface QuotaModalProps {
  open: boolean;
  mode: "create" | "edit";
  targetAccount: AccountWithQuotas | null;
  editingQuota?: QuotaWithAccountIds | null;
  allAccounts: AccountWithQuotas[];
  allQuotas: QuotaWithAccountIds[];
  busy?: boolean;
  serverError?: string | null;
  onCreateQuota: (values: QuotaFormSubmitValues) => Promise<void> | void;
  onUpdateQuota: (quotaId: string, values: QuotaFormSubmitValues) => Promise<void> | void;
  onLinkExistingQuota: (quotaId: string, accountId: string) => Promise<void> | void;
  onClose: () => void;
}

const TYPE_META: Record<
  QuotaType,
  { label: string; description: string; icon: typeof Clock }
> = {
  rolling: {
    label: "Rolling",
    description: "Session window (e.g. 5h)",
    icon: Clock,
  },
  weekly: {
    label: "Weekly",
    description: "Fixed periodic reset",
    icon: Calendar,
  },
  credits: {
    label: "Credits",
    description: "Numeric credit pool",
    icon: Coins,
  },
};

export function QuotaModal({
  open,
  mode,
  targetAccount,
  editingQuota = null,
  allAccounts,
  allQuotas,
  busy = false,
  serverError = null,
  onCreateQuota,
  onUpdateQuota,
  onLinkExistingQuota,
  onClose,
}: QuotaModalProps) {
  const initialType: QuotaType = editingQuota?.type ?? "rolling";
  const defaultPreset = getDefaultMeterPreset(initialType);

  const [tab, setTab] = useState<"new" | "link">("new");
  const [type, setType] = useState<QuotaType>(initialType);
  const [name, setName] = useState<string>(editingQuota?.name ?? defaultPreset.name);
  const [nameEdited, setNameEdited] = useState<boolean>(Boolean(editingQuota));
  const [windowMinutes, setWindowMinutes] = useState<string>(
    editingQuota?.window_minutes !== null && editingQuota?.window_minutes !== undefined
      ? String(editingQuota.window_minutes)
      : String(defaultPreset.window_minutes ?? 300),
  );
  const [remainingValue, setRemainingValue] = useState<string>(
    editingQuota ? String(editingQuota.remaining_value) : String(defaultPreset.remaining_value),
  );
  const [maxValue, setMaxValue] = useState<string>(
    editingQuota ? String(editingQuota.max_value) : String(defaultPreset.max_value),
  );
  const [resetsAtLocal, setResetsAtLocal] = useState<string>(
    toDatetimeLocalValue(editingQuota?.resets_at),
  );
  const [extraAccountIds, setExtraAccountIds] = useState<string[]>([]);
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) {
        onClose();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, busy, onClose]);

  if (!open) {
    return null;
  }

  const accountById = new Map(allAccounts.map((acc) => [acc.id, acc]));
  const linkablePools = targetAccount
    ? allQuotas.filter((quota) => !quota.account_ids.includes(targetAccount.id))
    : [];
  const otherAccounts = targetAccount
    ? allAccounts.filter((account) => account.id !== targetAccount.id)
    : [];

  const handleTypeSelect = (nextType: QuotaType) => {
    setType(nextType);
    const nextPreset = getDefaultMeterPreset(nextType);
    if (!nameEdited) {
      setName(nextPreset.name);
    }
    if (nextType === "rolling" && (!windowMinutes || Number(windowMinutes) <= 0)) {
      setWindowMinutes(String(nextPreset.window_minutes ?? 300));
    }
  };

  const toggleExtraAccount = (accountId: string) => {
    setExtraAccountIds((prev) =>
      prev.includes(accountId) ? prev.filter((id) => id !== accountId) : [...prev, accountId],
    );
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setValidationError(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setValidationError("Meter name is required.");
      return;
    }

    const parsedRemaining = Number(remainingValue);
    if (!Number.isFinite(parsedRemaining) || parsedRemaining < 0) {
      setValidationError("Remaining value must be a non-negative number.");
      return;
    }

    const parsedMax = Number(maxValue);
    if (!Number.isFinite(parsedMax) || parsedMax <= 0) {
      setValidationError("Max value must be greater than 0.");
      return;
    }

    let parsedWindowMinutes: number | null = null;
    if (type === "rolling") {
      const parsedWindow = Number(windowMinutes);
      if (!Number.isInteger(parsedWindow) || parsedWindow <= 0) {
        setValidationError("Rolling window duration must be a positive whole number of minutes.");
        return;
      }
      parsedWindowMinutes = parsedWindow;
    }

    let resetsAtIso: string | null = null;
    if (resetsAtLocal.trim()) {
      resetsAtIso = fromDatetimeLocalValue(resetsAtLocal);
      if (!resetsAtIso) {
        setValidationError("Please enter a valid reset date and time.");
        return;
      }
    }

    if (mode === "edit" && editingQuota) {
      await onUpdateQuota(editingQuota.id, {
        name: trimmedName,
        type,
        window_minutes: parsedWindowMinutes,
        remaining_value: parsedRemaining,
        max_value: parsedMax,
        resets_at: resetsAtIso,
      });
      return;
    }

    const accountIds = targetAccount
      ? Array.from(new Set([targetAccount.id, ...extraAccountIds]))
      : extraAccountIds;

    await onCreateQuota({
      name: trimmedName,
      type,
      window_minutes: parsedWindowMinutes,
      remaining_value: parsedRemaining,
      max_value: parsedMax,
      resets_at: resetsAtIso,
      account_ids: accountIds,
    });
  };

  const displayError = validationError ?? serverError;
  const linkedLabelsForEditing =
    editingQuota?.account_ids
      .map((id) => accountById.get(id))
      .filter((acc): acc is AccountWithQuotas => Boolean(acc))
      .map((acc) => `${acc.provider}: ${acc.label}`) ?? [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/70 p-4"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="quota-modal-title"
        className="my-auto w-full max-w-xl rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6 shadow-2xl"
      >
        <div className="mb-5 flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
          <div>
            <h2
              id="quota-modal-title"
              className="text-lg font-semibold text-[var(--ink-primary)]"
            >
              {mode === "edit"
                ? `Edit meter: ${editingQuota?.name ?? ""}`
                : `Attach quota meter${targetAccount ? ` to ${targetAccount.label}` : ""}`}
            </h2>
            <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">
              {mode === "edit"
                ? "Update meter limits, type, or reset timestamp."
                : "Create a new meter or link an existing shared meter pool."}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Close quota meter modal"
            className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--ink-secondary)] transition-colors hover:text-[var(--ink-primary)] disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {mode === "create" && targetAccount ? (
          <div className="mb-5 grid grid-cols-2 gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-1">
            <button
              type="button"
              disabled={busy}
              aria-pressed={tab === "new"}
              onClick={() => setTab("new")}
              className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-3 text-sm font-medium transition-colors ${
                tab === "new"
                  ? "bg-[var(--accent-primary)] font-semibold text-[var(--surface-canvas)]"
                  : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
              }`}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              New meter
            </button>
            <button
              type="button"
              disabled={busy}
              aria-pressed={tab === "link"}
              onClick={() => setTab("link")}
              className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-3 text-sm font-medium transition-colors ${
                tab === "link"
                  ? "bg-[var(--accent-primary)] font-semibold text-[var(--surface-canvas)]"
                  : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
              }`}
            >
              <Link2 className="h-4 w-4" aria-hidden="true" />
              Link shared pool ({linkablePools.length})
            </button>
          </div>
        ) : null}

        {displayError ? (
          <div
            role="alert"
            className="mb-4 rounded-lg border border-[var(--status-cooling)] bg-[var(--status-cooling-bg)] px-4 py-3 text-sm text-[var(--status-cooling-ink)]"
          >
            {displayError}
          </div>
        ) : null}

        {mode === "edit" && linkedLabelsForEditing.length > 1 ? (
          <div className="mb-4 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-4 py-3 text-xs text-[var(--ink-secondary)]">
            <span className="font-semibold text-[var(--accent-primary)]">
              Shared pool ({linkedLabelsForEditing.length} accounts):
            </span>{" "}
            Edits immediately update {linkedLabelsForEditing.join(", ")}.
          </div>
        ) : null}

        {tab === "link" && mode === "create" && targetAccount ? (
          <div className="space-y-4">
            {linkablePools.length === 0 ? (
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-5 text-center text-sm text-[var(--ink-secondary)]">
                No other quota meters are available to link yet. Switch to{" "}
                <span className="font-semibold text-[var(--ink-primary)]">New meter</span> to
                create one.
              </div>
            ) : (
              <ul className="space-y-2.5">
                {linkablePools.map((pool) => {
                  const linkedAccounts = pool.account_ids
                    .map((id) => accountById.get(id))
                    .filter((acc): acc is AccountWithQuotas => Boolean(acc));

                  return (
                    <li
                      key={pool.id}
                      className="flex flex-col justify-between gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-3.5 sm:flex-row sm:items-center"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-[var(--ink-primary)]">
                            {pool.name}
                          </span>
                          <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-card)] px-2 py-0.5 text-xs capitalize text-[var(--ink-secondary)]">
                            {pool.type}
                          </span>
                          <span className="text-xs tabular-nums text-[var(--ink-secondary)]">
                            {pool.remaining_value} / {pool.max_value}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-[var(--ink-secondary)]">
                          {linkedAccounts.length > 0
                            ? `Linked to: ${linkedAccounts.map((a) => `${a.provider} · ${a.label}`).join(", ")}`
                            : "Unlinked pool"}
                        </p>
                      </div>

                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onLinkExistingQuota(pool.id, targetAccount.id)}
                        className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-lg bg-[var(--accent-primary)] px-4 text-sm font-semibold text-[var(--surface-canvas)] transition-opacity hover:opacity-90 disabled:opacity-50"
                      >
                        <Link2 className="h-4 w-4" aria-hidden="true" />
                        Link pool
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={onClose}
                disabled={busy}
                className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-4 text-sm font-medium text-[var(--ink-primary)] transition-colors hover:border-[var(--accent-primary)] disabled:opacity-50"
              >
                Close
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium text-[var(--ink-primary)]">Meter type</legend>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {QUOTA_TYPES.map((quotaType) => {
                  const meta = TYPE_META[quotaType];
                  const Icon = meta.icon;
                  const active = type === quotaType;

                  return (
                    <button
                      key={quotaType}
                      type="button"
                      disabled={busy}
                      aria-pressed={active}
                      onClick={() => handleTypeSelect(quotaType)}
                      className={`flex min-h-11 flex-col items-start justify-center rounded-lg border px-3 py-2 text-left transition-colors ${
                        active
                          ? "border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--surface-canvas)]"
                          : "border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--ink-primary)] hover:border-[var(--accent-primary)]"
                      }`}
                    >
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
                        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                        {meta.label}
                      </span>
                      <span
                        className={`mt-0.5 text-[11px] ${
                          active ? "text-[var(--surface-canvas)]" : "text-[var(--ink-secondary)]"
                        }`}
                      >
                        {meta.description}
                      </span>
                    </button>
                  );
                })}
              </div>
            </fieldset>

            <div>
              <label
                htmlFor="quota-name-input"
                className="mb-1.5 block text-sm font-medium text-[var(--ink-primary)]"
              >
                Meter name
              </label>
              <input
                id="quota-name-input"
                type="text"
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  setNameEdited(true);
                }}
                placeholder="e.g. 5h Rolling Window, AI Credits"
                disabled={busy}
                maxLength={120}
                required
                className="min-h-11 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-3.5 text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-secondary)] focus:border-[var(--accent-primary)] focus:outline-none"
              />
            </div>

            {type === "rolling" ? (
              <div>
                <label
                  htmlFor="quota-window-input"
                  className="mb-1.5 block text-sm font-medium text-[var(--ink-primary)]"
                >
                  Rolling window (minutes)
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    id="quota-window-input"
                    type="number"
                    min={1}
                    max={525600}
                    step={1}
                    value={windowMinutes}
                    onChange={(event) => setWindowMinutes(event.target.value)}
                    disabled={busy}
                    className="min-h-11 w-32 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-3.5 text-sm tabular-nums text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                  />
                  {[
                    { label: "3h (180m)", minutes: "180" },
                    { label: "5h (300m)", minutes: "300" },
                    { label: "24h (1440m)", minutes: "1440" },
                  ].map((preset) => (
                    <button
                      key={preset.minutes}
                      type="button"
                      disabled={busy}
                      onClick={() => setWindowMinutes(preset.minutes)}
                      className={`inline-flex min-h-11 items-center rounded-lg border px-3 text-xs font-medium transition-colors ${
                        windowMinutes === preset.minutes
                          ? "border-[var(--accent-primary)] bg-[var(--surface-elevated)] text-[var(--accent-primary)]"
                          : "border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="quota-remaining-input"
                  className="mb-1.5 block text-sm font-medium text-[var(--ink-primary)]"
                >
                  Remaining value
                </label>
                <input
                  id="quota-remaining-input"
                  type="number"
                  min={0}
                  step="any"
                  value={remainingValue}
                  onChange={(event) => setRemainingValue(event.target.value)}
                  disabled={busy}
                  required
                  className="min-h-11 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-3.5 text-sm tabular-nums text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="quota-max-input"
                  className="mb-1.5 block text-sm font-medium text-[var(--ink-primary)]"
                >
                  Max capacity
                </label>
                <input
                  id="quota-max-input"
                  type="number"
                  min={0.01}
                  step="any"
                  value={maxValue}
                  onChange={(event) => setMaxValue(event.target.value)}
                  disabled={busy}
                  required
                  className="min-h-11 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-3.5 text-sm tabular-nums text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="quota-resets-input"
                className="mb-1.5 block text-sm font-medium text-[var(--ink-primary)]"
              >
                Next reset time{" "}
                <span className="font-normal text-[var(--ink-secondary)]">(optional, local time)</span>
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  id="quota-resets-input"
                  type="datetime-local"
                  value={resetsAtLocal}
                  onChange={(event) => setResetsAtLocal(event.target.value)}
                  disabled={busy}
                  className="min-h-11 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-3.5 text-sm tabular-nums text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                />
                {resetsAtLocal ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setResetsAtLocal("")}
                    className="inline-flex min-h-11 items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-3 text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                  >
                    Clear
                  </button>
                ) : null}
              </div>
            </div>

            {mode === "create" && otherAccounts.length > 0 ? (
              <fieldset className="space-y-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-3.5">
                <legend className="flex items-center gap-1.5 px-1 text-xs font-semibold uppercase tracking-wide text-[var(--ink-secondary)]">
                  <Link2 className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
                  Share this meter with other accounts (optional)
                </legend>
                <div className="space-y-2">
                  {otherAccounts.map((account) => {
                    const checked = extraAccountIds.includes(account.id);
                    return (
                      <label
                        key={account.id}
                        className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-2 text-sm transition-colors hover:border-[var(--accent-primary)]"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={busy}
                          onChange={() => toggleExtraAccount(account.id)}
                          className="h-4 w-4 accent-[var(--accent-primary)]"
                        />
                        <span className="font-medium text-[var(--ink-primary)]">
                          {account.label}
                        </span>
                        <span className="text-xs text-[var(--ink-secondary)]">
                          {account.provider}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            ) : null}

            <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={onClose}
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
                  ? "Saving meter..."
                  : mode === "edit"
                    ? "Save meter"
                    : "Create meter"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
