"use client";

import type { KeyboardEvent, MouseEvent } from "react";
import {
  AlertOctagon,
  Crosshair,
  Link2,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Trash2,
  Unlink,
} from "lucide-react";
import type { AccountWithQuotas, QuotaWithAccountIds } from "@/data/repository";
import {
  formatRemainingPercent,
  type ProjectedQuota,
  type QuotaStatus,
} from "@/domain/quota";
import { ProfileHintCopyButton } from "./ProfileHintCopyButton";

export interface AccountCardProps {
  account: AccountWithQuotas;
  projectedMeters: ProjectedQuota<QuotaWithAccountIds>[];
  accountLabelById: Map<string, string>;
  isPasteTarget: boolean;
  onSelectPasteTarget: (accountId: string) => void;
  onClearPasteTarget?: () => void;
  onHoverStart?: (accountId: string) => void;
  onHoverEnd?: (accountId: string) => void;
  onEditAccount: (account: AccountWithQuotas) => void;
  onDeleteAccount: (account: AccountWithQuotas) => void;
  onAddQuota: (account: AccountWithQuotas) => void;
  onEditQuota: (account: AccountWithQuotas, quota: QuotaWithAccountIds) => void;
  onUnlinkQuota: (quotaId: string, accountId: string) => void;
  onDeleteQuota: (quota: QuotaWithAccountIds) => void;
  onStartSession?: (
    account: AccountWithQuotas,
    projected: ProjectedQuota<QuotaWithAccountIds>,
  ) => void;
  onHitLimit?: (account: AccountWithQuotas, quota: QuotaWithAccountIds) => void;
  busy?: boolean;
  emptyMessage?: string;
}

const STATUS_BADGE_CLASSES: Record<QuotaStatus, string> = {
  Available: "bg-[var(--status-available-bg)] text-[var(--status-available-ink)]",
  Low: "bg-[var(--status-low-bg)] text-[var(--status-low-ink)]",
  "Cooling Down": "bg-[var(--status-cooling-bg)] text-[var(--status-cooling-ink)]",
};

const STATUS_BAR_VAR: Record<QuotaStatus, string> = {
  Available: "var(--status-available)",
  Low: "var(--status-low)",
  "Cooling Down": "var(--status-cooling)",
};

function formatWindowSummary(minutes: number | null): string | null {
  if (minutes === null || minutes <= 0) {
    return null;
  }
  if (minutes % 60 === 0) {
    return `${minutes / 60}h window`;
  }
  return `${minutes}m window`;
}

function formatResetAtDisplay(date: Date | null): string | null {
  if (!date) {
    return null;
  }
  return `${date.toISOString().replace("T", " ").slice(0, 16)} UTC`;
}

export function AccountCard({
  account,
  projectedMeters,
  accountLabelById,
  isPasteTarget,
  onSelectPasteTarget,
  onClearPasteTarget,
  onHoverStart,
  onHoverEnd,
  onEditAccount,
  onDeleteAccount,
  onAddQuota,
  onEditQuota,
  onUnlinkQuota,
  onDeleteQuota,
  onStartSession,
  onHitLimit,
  busy = false,
  emptyMessage = "No quota meters attached yet. Add a rolling, weekly, or credits meter or link an existing shared pool.",
}: AccountCardProps) {
  const togglePasteTarget = () => {
    if (isPasteTarget) {
      onClearPasteTarget?.();
    } else {
      onSelectPasteTarget(account.id);
    }
  };

  const handleCardClick = (event: MouseEvent<HTMLElement>) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest("button, a, input, select, textarea")) {
      return;
    }
    togglePasteTarget();
  };

  const handleCardKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.target !== event.currentTarget) {
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      togglePasteTarget();
    }
  };

  return (
    <article
      tabIndex={0}
      data-account-id={account.id}
      data-paste-target={isPasteTarget ? "true" : "false"}
      aria-label={`${account.provider} ${account.label}${isPasteTarget ? " (active Ctrl+V paste target)" : ""}`}
      onClick={handleCardClick}
      onFocus={(event) => {
        if (event.target === event.currentTarget) {
          onSelectPasteTarget(account.id);
        }
      }}
      onMouseEnter={() => onHoverStart?.(account.id)}
      onMouseLeave={() => onHoverEnd?.(account.id)}
      onKeyDown={handleCardKeyDown}
      className={`flex cursor-pointer flex-col justify-between gap-4 rounded-xl border bg-[var(--surface-card)] p-5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)] ${
        isPasteTarget
          ? "border-[var(--accent-primary)] ring-2 ring-[var(--accent-primary)]/30"
          : "border-[var(--border-subtle)] hover:border-[var(--accent-primary)]/60"
      }`}
    >
      <div className="space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-2.5 py-0.5 text-xs font-medium text-[var(--accent-primary)]">
                {account.provider}
              </span>
              <h3 className="truncate text-base font-semibold text-[var(--ink-primary)]">
                {account.label}
              </h3>
            </div>

            {account.notes ? (
              <p className="text-xs leading-relaxed text-[var(--ink-secondary)]">
                {account.notes}
              </p>
            ) : null}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={togglePasteTarget}
              aria-pressed={isPasteTarget}
              aria-label={
                isPasteTarget
                  ? `Clear active Ctrl+V paste target for ${account.provider} ${account.label}`
                  : `Set ${account.provider} ${account.label} as active Ctrl+V paste target`
              }
              title={
                isPasteTarget
                  ? "Active Ctrl+V paste target (click to clear)"
                  : "Scope Ctrl+V paste to this account"
              }
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)] ${
                isPasteTarget
                  ? "border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--surface-canvas)]"
                  : "border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--ink-secondary)] hover:border-[var(--accent-primary)] hover:text-[var(--ink-primary)]"
              }`}
            >
              <Crosshair className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{isPasteTarget ? "Paste target" : "Target"}</span>
            </button>

            <button
              type="button"
              onClick={() => onEditAccount(account)}
              disabled={busy}
              aria-label={`Edit account ${account.label}`}
              title="Edit account"
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--ink-secondary)] transition-colors hover:border-[var(--accent-primary)] hover:text-[var(--ink-primary)] disabled:opacity-50"
            >
              <Pencil className="h-4 w-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => onDeleteAccount(account)}
              disabled={busy}
              aria-label={`Delete account ${account.label}`}
              title="Delete account"
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--ink-secondary)] transition-colors hover:border-[var(--status-cooling)] hover:text-[var(--status-cooling)] disabled:opacity-50"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <ProfileHintCopyButton
          profileHint={account.profile_hint}
          accountLabel={account.label}
        />

        <div className="space-y-2.5 pt-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-[var(--ink-secondary)]">
              Quota meters ({projectedMeters.length})
            </span>
            <button
              type="button"
              onClick={() => onAddQuota(account)}
              disabled={busy}
              aria-label={`Add or link quota meter for ${account.label}`}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-3 text-xs font-medium text-[var(--ink-primary)] transition-colors hover:border-[var(--accent-primary)] disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
              Add / link meter
            </button>
          </div>

          {projectedMeters.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-3.5 py-3 text-xs text-[var(--ink-secondary)]">
              {emptyMessage}
            </div>
          ) : (
            <ul className="space-y-2.5">
              {projectedMeters.map((projected) => {
                const fullQuota = projected.meter;
                const siblingLabels = fullQuota.account_ids
                  .filter((id) => id !== account.id)
                  .map((id) => accountLabelById.get(id))
                  .filter((name): name is string => Boolean(name));
                const isShared = fullQuota.account_ids.length > 1;
                const windowSummary = formatWindowSummary(fullQuota.window_minutes);
                const resetDisplay = formatResetAtDisplay(projected.resetsAt);

                return (
                  <li
                    key={fullQuota.id}
                    className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-3.5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-medium text-[var(--ink-primary)]">
                            {fullQuota.name}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${STATUS_BADGE_CLASSES[projected.status]}`}
                          >
                            {projected.status}
                          </span>
                          {projected.autoReset ? (
                            <span className="inline-flex items-center gap-1 rounded-full border border-[var(--status-available)]/50 bg-[var(--surface-card)] px-2 py-0.5 text-[11px] font-medium text-[var(--status-available-ink)]">
                              <RotateCcw className="h-3 w-3 text-[var(--status-available)]" aria-hidden="true" />
                              Auto-reset
                            </span>
                          ) : null}
                          <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-card)] px-2 py-0.5 text-[11px] capitalize text-[var(--ink-secondary)]">
                            {fullQuota.type}
                            {windowSummary ? ` · ${windowSummary}` : ""}
                          </span>
                        </div>

                        {isShared ? (
                          <p className="inline-flex items-center gap-1.5 text-xs text-[var(--accent-primary)]">
                            <Link2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>
                              Shared pool ({fullQuota.account_ids.length} linked):{" "}
                              {siblingLabels.join(", ")}
                            </span>
                          </p>
                        ) : null}
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onEditQuota(account, fullQuota)}
                          disabled={busy}
                          aria-label={`Edit meter ${fullQuota.name}`}
                          title="Edit meter"
                          className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--ink-secondary)] transition-colors hover:border-[var(--accent-primary)] hover:text-[var(--ink-primary)] disabled:opacity-50"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>

                        {isShared ? (
                          <button
                            type="button"
                            onClick={() => onUnlinkQuota(fullQuota.id, account.id)}
                            disabled={busy}
                            aria-label={`Unlink ${fullQuota.name} from ${account.label}`}
                            title="Unlink from this account (keeps meter on other linked accounts)"
                            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--ink-secondary)] transition-colors hover:border-[var(--status-low)] hover:text-[var(--status-low)] disabled:opacity-50"
                          >
                            <Unlink className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        ) : null}

                        <button
                          type="button"
                          onClick={() => onDeleteQuota(fullQuota)}
                          disabled={busy}
                          aria-label={`Delete meter ${fullQuota.name}`}
                          title="Delete meter"
                          className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--ink-secondary)] transition-colors hover:border-[var(--status-cooling)] hover:text-[var(--status-cooling)] disabled:opacity-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    <div className="mt-3 space-y-2">
                      <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                        <span className="font-medium text-[var(--ink-primary)]">
                          {projected.remainingValue} / {projected.maxValue} (
                          {formatRemainingPercent(projected.remainingPercent)})
                        </span>
                        {projected.countdown === null && resetDisplay ? (
                          <span className="text-[var(--ink-secondary)]">
                            Resets {resetDisplay}
                          </span>
                        ) : null}
                      </div>

                      <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--surface-canvas)]">
                        <div
                          className="h-full rounded-full transition-all"
                          style={{
                            width: `${Math.max(0, Math.min(100, projected.remainingPercent))}%`,
                            backgroundColor: STATUS_BAR_VAR[projected.status],
                          }}
                        />
                      </div>

                      {projected.countdown !== null ? (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--surface-card)] px-2.5 py-1.5 text-xs">
                          <span className="text-[var(--ink-secondary)]">
                            {projected.status === "Cooling Down" ? "Ready in" : "Resets in"}
                          </span>
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className="font-mono text-sm font-semibold tabular-nums text-[var(--ink-primary)]"
                              style={{ fontFamily: "var(--font-mono)" }}
                            >
                              {projected.countdown}
                            </span>
                            {resetDisplay ? (
                              <span className="tabular-nums text-[var(--ink-secondary)]">
                                ({resetDisplay})
                              </span>
                            ) : null}
                          </div>
                        </div>
                      ) : null}

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {fullQuota.type === "rolling" ? (
                          <button
                            type="button"
                            onClick={() => onStartSession?.(account, projected)}
                            disabled={busy || !onStartSession}
                            aria-label={`Start Session for ${fullQuota.name} on ${account.label}${
                              projected.countdown !== null
                                ? " (active countdown running; prompts before overwriting)"
                                : ""
                            }`}
                            title={
                              projected.countdown !== null
                                ? "Rolling window active — click to confirm restarting countdown"
                                : "Start a rolling session countdown from now"
                            }
                            className="inline-flex min-h-11 min-w-11 flex-1 items-center justify-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 text-xs font-semibold text-[var(--ink-primary)] transition-colors hover:border-[var(--status-available)] hover:text-[var(--status-available)] disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <Play className="h-3.5 w-3.5 text-[var(--status-available)]" aria-hidden="true" />
                            <span>Start Session</span>
                          </button>
                        ) : null}

                        <button
                          type="button"
                          onClick={() => onHitLimit?.(account, fullQuota)}
                          disabled={busy || !onHitLimit}
                          aria-label={`Hit Limit for ${fullQuota.name} on ${account.label}`}
                          title={
                            fullQuota.type === "rolling"
                              ? "Mark 0% remaining, start rolling cooldown, and log a manual snapshot"
                              : "Mark 0% remaining, keep scheduled reset, and log a manual snapshot"
                          }
                          className="inline-flex min-h-11 min-w-11 flex-1 items-center justify-center gap-1.5 rounded-lg bg-[var(--status-cooling-bg)] px-3 text-xs font-semibold text-[var(--status-cooling-ink)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <AlertOctagon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>Hit Limit</span>
                        </button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </article>
  );
}
