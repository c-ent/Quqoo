"use client";

import { useState, type FormEvent } from "react";
import { Link2, Plus } from "lucide-react";
import type { AccountWithQuotas, QuotaWithAccountIds } from "@/data/repository";
import { getDefaultMeterPreset } from "@/domain/providers";
import { resolveAccountDisplay } from "@/domain/privacy";
import {
  QUOTA_TYPES,
  formatRemainingPercent,
  type QuotaType,
} from "@/domain/quota";
import { fromDatetimeLocalValue, toDatetimeLocalValue } from "@/lib/datetime-local";
import { useHideEmails } from "@/lib/privacy-client";
import { MODAL_BODY_CLASSES, MODAL_FOOTER_CLASSES, ModalFrame } from "./ModalFrame";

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

const TYPE_META: Record<QuotaType, { label: string; description: string }> = {
  rolling: {
    label: "Session window",
    description: "Resets a fixed number of hours after you start or hit the limit.",
  },
  weekly: {
    label: "Scheduled reset",
    description: "Resets on a fixed day and time regardless of usage.",
  },
  credits: {
    label: "Credit balance",
    description: "Fixed pool of credits without a recurring reset timer.",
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
  const hideEmails = useHideEmails();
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
      setValidationError("Limit name is required.");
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
        setValidationError("Reset window duration must be a positive whole number of minutes.");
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
      .map((acc) => `${acc.provider} · ${resolveAccountDisplay(acc, hideEmails).inlineLabel}`) ??
    [];

  const parsedRemNum = Number(remainingValue);
  const parsedMaxNum = Number(maxValue);
  const livePercentText =
    Number.isFinite(parsedRemNum) &&
    Number.isFinite(parsedMaxNum) &&
    parsedMaxNum > 0 &&
    parsedRemNum >= 0
      ? formatRemainingPercent(Math.min(100, Math.max(0, (parsedRemNum / parsedMaxNum) * 100)))
      : null;

  const subtitle =
    mode === "edit"
      ? (editingQuota?.name ?? undefined)
      : targetAccount
        ? `${targetAccount.provider} · ${resolveAccountDisplay(targetAccount, hideEmails).inlineLabel}`
        : undefined;

  return (
    <ModalFrame
      open={open}
      title={mode === "edit" ? "Edit limit" : "Set up limit"}
      subtitle={subtitle}
      titleId="quota-modal-title"
      closeLabel="Close quota limit modal"
      busy={busy}
      maxWidthClass="max-w-lg"
      onClose={onClose}
    >
      {tab === "link" && mode === "create" && targetAccount ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <div className={`${MODAL_BODY_CLASSES} space-y-4`}>
            <div className="grid grid-cols-2 gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-1">
              <button
                type="button"
                disabled={busy}
                aria-pressed={false}
                onClick={() => setTab("new")}
                className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md px-3 text-xs font-medium text-[var(--ink-secondary)] transition-colors hover:text-[var(--ink-primary)]"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                New limit
              </button>
              <button
                type="button"
                disabled={busy}
                aria-pressed
                onClick={() => setTab("link")}
                className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-3 text-xs font-semibold text-[var(--ink-primary)]"
              >
                <Link2 className="h-3.5 w-3.5 text-[var(--accent-text)]" aria-hidden="true" />
                Share existing ({linkablePools.length})
              </button>
            </div>

            {displayError ? (
              <div
                role="alert"
                className="rounded-lg border border-[var(--status-cooling-border)] bg-[var(--status-cooling-bg)] px-3.5 py-2.5 text-xs text-[var(--status-cooling-ink)]"
              >
                {displayError}
              </div>
            ) : null}

            {linkablePools.length === 0 ? (
              <div className="rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--surface-inset)] px-5 py-8 text-center text-xs text-[var(--ink-secondary)]">
                No other limits available to share yet. Switch to{" "}
                <span className="font-semibold text-[var(--ink-primary)]">New limit</span> to
                create one.
              </div>
            ) : (
              <ul className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)]">
                {linkablePools.map((pool) => {
                  const linkedAccounts = pool.account_ids
                    .map((id) => accountById.get(id))
                    .filter((acc): acc is AccountWithQuotas => Boolean(acc));

                  return (
                    <li
                      key={pool.id}
                      className="flex flex-col justify-between gap-3 px-3.5 py-3 sm:flex-row sm:items-center"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-semibold text-[var(--ink-primary)]">
                            {pool.name}
                          </span>
                          <span className="font-mono text-[11px] tabular-nums text-[var(--ink-tertiary)]">
                            {pool.type} · {pool.remaining_value}/{pool.max_value}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-[11px] text-[var(--ink-secondary)]">
                          {linkedAccounts.length > 0
                            ? linkedAccounts
                                .map(
                                  (a) =>
                                    `${a.provider} · ${resolveAccountDisplay(a, hideEmails).inlineLabel}`,
                                )
                                .join(", ")
                            : "Unlinked pool"}
                        </p>
                      </div>

                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onLinkExistingQuota(pool.id, targetAccount.id)}
                        className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3.5 text-xs font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:opacity-50"
                      >
                        <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Link
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className={MODAL_FOOTER_CLASSES}>
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-4 text-xs font-medium text-[var(--ink-primary)] transition-colors hover:bg-[var(--surface-elevated)] disabled:opacity-50"
            >
              Close
            </button>
          </div>
        </div>
      ) : (
        <form
          onSubmit={handleSubmit}
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
          noValidate
        >
          <div className={`${MODAL_BODY_CLASSES} space-y-5`}>
            {mode === "create" && targetAccount ? (
              <div className="grid grid-cols-2 gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-1">
                <button
                  type="button"
                  disabled={busy}
                  aria-pressed
                  onClick={() => setTab("new")}
                  className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-3 text-xs font-semibold text-[var(--ink-primary)]"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  New limit
                </button>
                <button
                  type="button"
                  disabled={busy}
                  aria-pressed={false}
                  onClick={() => setTab("link")}
                  className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md px-3 text-xs font-medium text-[var(--ink-secondary)] transition-colors hover:text-[var(--ink-primary)]"
                >
                  <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Share existing ({linkablePools.length})
                </button>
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

            {mode === "edit" && linkedLabelsForEditing.length > 1 ? (
              <div className="flex items-start gap-2 rounded-lg border border-[var(--accent-border)] bg-[var(--accent-subtle)] px-3.5 py-2.5 text-xs text-[var(--ink-secondary)]">
                <Link2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent-text)]" aria-hidden="true" />
                <span>
                  Shared across {linkedLabelsForEditing.length} accounts (
                  {linkedLabelsForEditing.join(", ")}).
                </span>
              </div>
            ) : null}

            <div className="space-y-2">
              <span className="block text-xs font-medium text-[var(--ink-secondary)]">
                Reset style
              </span>
              <div className="grid grid-cols-1 gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-1 sm:grid-cols-3">
                {QUOTA_TYPES.map((quotaType) => {
                  const meta = TYPE_META[quotaType];
                  const active = type === quotaType;

                  return (
                    <button
                      key={quotaType}
                      type="button"
                      disabled={busy}
                      aria-pressed={active}
                      onClick={() => handleTypeSelect(quotaType)}
                      className={`inline-flex min-h-11 items-center justify-center rounded-md px-2.5 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-ring)] ${
                        active
                          ? "border border-[var(--border-strong)] bg-[var(--surface-elevated)] font-semibold text-[var(--ink-primary)]"
                          : "border border-transparent font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                      }`}
                    >
                      {meta.label}
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-[var(--ink-tertiary)]">
                {TYPE_META[type].description}
              </p>
            </div>

            <div>
              <label
                htmlFor="quota-name-input"
                className="mb-1.5 block text-xs font-medium text-[var(--ink-secondary)]"
              >
                Limit name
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
                className="min-h-11 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-tertiary)] focus:border-[var(--border-strong)] focus:outline-none"
              />
            </div>

            {type === "rolling" ? (
              <div>
                <label
                  htmlFor="quota-window-input"
                  className="mb-1.5 block text-xs font-medium text-[var(--ink-secondary)]"
                >
                  Reset window <span className="font-normal text-[var(--ink-tertiary)]">(minutes)</span>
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
                    className="min-h-11 w-28 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 text-sm tabular-nums text-[var(--ink-primary)] focus:border-[var(--border-strong)] focus:outline-none"
                  />
                  {[
                    { label: "3h · 180m", minutes: "180" },
                    { label: "5h · 300m", minutes: "300" },
                    { label: "24h · 1440m", minutes: "1440" },
                  ].map((preset) => {
                    const active = windowMinutes === preset.minutes;
                    return (
                      <button
                        key={preset.minutes}
                        type="button"
                        disabled={busy}
                        aria-pressed={active}
                        onClick={() => setWindowMinutes(preset.minutes)}
                        className={`inline-flex min-h-11 items-center rounded-lg border px-3 text-xs font-medium tabular-nums transition-colors ${
                          active
                            ? "border-[var(--ink-primary)] bg-[var(--surface-elevated)] font-semibold text-[var(--ink-primary)]"
                            : "border-[var(--border-subtle)] bg-[var(--surface-inset)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--ink-secondary)]">Capacity</span>
                {livePercentText ? (
                  <span
                    className="font-mono text-[11px] tabular-nums text-[var(--ink-tertiary)]"
                    style={{ fontFamily: "var(--font-mono)" }}
                  >
                    {livePercentText} remaining
                  </span>
                ) : null}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="quota-remaining-input"
                    className="mb-1 block text-[11px] text-[var(--ink-tertiary)]"
                  >
                    Remaining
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
                    className="min-h-11 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 text-sm tabular-nums text-[var(--ink-primary)] focus:border-[var(--border-strong)] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="quota-max-input"
                    className="mb-1 block text-[11px] text-[var(--ink-tertiary)]"
                  >
                    Max limit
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
                    className="min-h-11 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 text-sm tabular-nums text-[var(--ink-primary)] focus:border-[var(--border-strong)] focus:outline-none"
                  />
                </div>
              </div>
            </div>

            <div>
              <label
                htmlFor="quota-resets-input"
                className="mb-1.5 block text-xs font-medium text-[var(--ink-secondary)]"
              >
                Next reset time{" "}
                <span className="font-normal text-[var(--ink-tertiary)]">(optional, local time)</span>
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  id="quota-resets-input"
                  type="datetime-local"
                  value={resetsAtLocal}
                  onChange={(event) => setResetsAtLocal(event.target.value)}
                  disabled={busy}
                  className="min-h-11 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 text-sm tabular-nums text-[var(--ink-primary)] focus:border-[var(--border-strong)] focus:outline-none"
                />
                {resetsAtLocal ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setResetsAtLocal("")}
                    className="inline-flex min-h-11 items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 text-xs font-medium text-[var(--ink-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
                  >
                    Clear
                  </button>
                ) : null}
              </div>
            </div>

            {mode === "create" && otherAccounts.length > 0 ? (
              <div className="space-y-2 border-t border-[var(--border-subtle)] pt-4">
                <span className="block text-xs font-medium text-[var(--ink-secondary)]">
                  Share with other accounts{" "}
                  <span className="font-normal text-[var(--ink-tertiary)]">(optional)</span>
                </span>
                <div className="max-h-36 divide-y divide-[var(--border-subtle)] overflow-y-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)]">
                  {otherAccounts.map((account) => {
                    const checked = extraAccountIds.includes(account.id);
                    return (
                      <label
                        key={account.id}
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
                            onChange={() => toggleExtraAccount(account.id)}
                            className="h-4 w-4 shrink-0 accent-[var(--accent-text)]"
                          />
                          <span className="truncate font-medium text-[var(--ink-primary)]">
                            {resolveAccountDisplay(account, hideEmails).inlineLabel}
                          </span>
                        </span>
                        <span className="shrink-0 text-[11px] text-[var(--ink-tertiary)]">
                          {account.provider}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>

          <div className={MODAL_FOOTER_CLASSES}>
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-4 text-xs font-medium text-[var(--ink-primary)] transition-colors hover:bg-[var(--surface-elevated)] disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex min-h-11 items-center justify-center rounded-lg bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:opacity-50"
            >
              {busy
                ? "Saving..."
                : mode === "edit"
                  ? "Save changes"
                  : "Create limit"}
            </button>
          </div>
        </form>
      )}
    </ModalFrame>
  );
}
