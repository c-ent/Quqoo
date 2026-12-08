"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { createPortal } from "react-dom";
import {
  AlertOctagon,
  Camera,
  ChevronDown,
  Crosshair,
  Link2,
  MoreHorizontal,
  MoreVertical,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  Unlink,
} from "lucide-react";
import type { AccountWithQuotas, QuotaWithAccountIds } from "@/data/repository";
import {
  formatHumanCountdown,
  formatRemainingPercent,
  pickSummaryMeterForAccount,
  type ProjectedQuota,
  type QuotaStatus,
} from "@/domain/quota";
import {
  EMAIL_BLUR_CLASSES,
  resolveAccountDisplay,
  shouldBlurEmailText,
} from "@/domain/privacy";
import { useHideEmails } from "@/lib/privacy-client";
import { CapacityGauge } from "./CapacityGauge";
import { ProviderIcon } from "./ProviderIcon";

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
  onUpdateFromScreenshot?: (account: AccountWithQuotas) => void;
  onHitLimit?: (account: AccountWithQuotas, quota: QuotaWithAccountIds) => void;
  busy?: boolean;
  emptyMessage?: string;
  hideProvider?: boolean;
}

export const FLEET_MATRIX_GRID_CLASSES =
  "md:grid-cols-[minmax(0,1.65fr)_minmax(0,1.25fr)_minmax(136px,1fr)_minmax(116px,0.85fr)_152px]";

interface MenuAnchorState {
  scope: "account" | "quota";
  quota: QuotaWithAccountIds | null;
  top?: number;
  bottom?: number;
  left?: number;
  right?: number;
  maxHeight: number;
}

const STATUS_BADGE_CLASSES: Record<QuotaStatus, string> = {
  Available:
    "border border-[var(--status-available-border)] bg-[var(--status-available-bg)] text-[var(--status-available-ink)]",
  Low: "border border-[var(--status-low-border)] bg-[var(--status-low-bg)] text-[var(--status-low-ink)]",
  "Cooling Down":
    "border border-[var(--status-cooling-border)] bg-[var(--status-cooling-bg)] text-[var(--status-cooling-ink)]",
};

function formatWindowSummary(minutes: number | null): string | null {
  if (minutes === null || minutes <= 0) {
    return null;
  }
  if (minutes % 60 === 0) {
    return `${minutes / 60}h`;
  }
  return `${minutes}m`;
}

function formatResetAtDisplay(date: Date | null): string | null {
  if (!date) {
    return null;
  }
  return date.toLocaleTimeString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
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
  onUpdateFromScreenshot,
  onHitLimit,
  busy = false,
  emptyMessage = "No limit set up yet",
  hideProvider = false,
}: AccountCardProps) {
  const [menuAnchor, setMenuAnchor] = useState<MenuAnchorState | null>(null);
  const [mobileExpanded, setMobileExpanded] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const hideEmails = useHideEmails();
  const display = resolveAccountDisplay(account, hideEmails);
  const summaryMeter = pickSummaryMeterForAccount(projectedMeters);
  const trimmedHint = account.profile_hint?.trim() ?? "";
  const trimmedNotes = account.notes?.trim() ?? "";
  const blurPrimary = shouldBlurEmailText(account.label, hideEmails);
  const blurHint = shouldBlurEmailText(trimmedHint, hideEmails);
  const blurNotes = shouldBlurEmailText(trimmedNotes, hideEmails);

  useEffect(() => {
    if (!menuAnchor) {
      return;
    }

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (menuRef.current && target instanceof Node && menuRef.current.contains(target)) {
        return;
      }
      setMenuAnchor(null);
    };

    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuAnchor(null);
      }
    };

    const handleScrollOrResize = (event: Event) => {
      const target = event.target;
      if (menuRef.current && target instanceof Node && menuRef.current.contains(target)) {
        return;
      }
      setMenuAnchor(null);
    };

    document.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("scroll", handleScrollOrResize, true);
    window.addEventListener("resize", handleScrollOrResize);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("scroll", handleScrollOrResize, true);
      window.removeEventListener("resize", handleScrollOrResize);
    };
  }, [menuAnchor]);

  const togglePasteTarget = () => {
    if (isPasteTarget) {
      onClearPasteTarget?.();
    } else {
      onSelectPasteTarget(account.id);
    }
  };

  const handleRowClick = (event: MouseEvent<HTMLElement>) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest("button, a, input, select, textarea, [role='menu']")) {
      return;
    }
    togglePasteTarget();
  };

  const handleRowKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.target !== event.currentTarget) {
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      togglePasteTarget();
    }
  };

  const openMenu = (
    event: MouseEvent<HTMLButtonElement>,
    scope: "account" | "quota",
    quota: QuotaWithAccountIds | null,
  ) => {
    event.stopPropagation();
    const nextQuotaId = quota?.id ?? null;
    if (
      menuAnchor &&
      menuAnchor.scope === scope &&
      (menuAnchor.quota?.id ?? null) === nextQuotaId
    ) {
      setMenuAnchor(null);
      return;
    }

    const rect = event.currentTarget.getBoundingClientRect();
    const spaceBelow = Math.max(0, window.innerHeight - rect.bottom - 12);
    const spaceAbove = Math.max(0, rect.top - 12);
    const openUpward = spaceBelow < 280 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(160, openUpward ? spaceAbove - 6 : spaceBelow - 6);

    const horizontalAnchor =
      scope === "account"
        ? { left: Math.max(12, Math.min(rect.left, window.innerWidth - 236)) }
        : { right: Math.max(12, window.innerWidth - rect.right) };

    setMenuAnchor({
      scope,
      quota,
      ...(openUpward
        ? { bottom: Math.max(12, window.innerHeight - rect.top + 6) }
        : { top: Math.max(12, rect.bottom + 6) }),
      ...horizontalAnchor,
      maxHeight,
    });
  };

  const renderAccountIdentity = (isContinuation: boolean) => {
    if (isContinuation) {
      return <div className="hidden md:block" aria-hidden="true" />;
    }

    return (
      <div className="flex min-w-0 items-center justify-between gap-1.5">
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <button
            type="button"
            onClick={(event) => openMenu(event, "account", null)}
            disabled={busy}
            aria-haspopup="menu"
            aria-expanded={menuAnchor !== null && menuAnchor.scope === "account"}
            aria-label={`Account actions for ${display.inlineLabel}`}
            title={`Account actions for ${display.inlineLabel}`}
            className="inline-flex h-7 w-6 shrink-0 items-center justify-center rounded-md text-[var(--ink-tertiary)] transition-colors hover:bg-[var(--surface-elevated)] hover:text-[var(--ink-primary)] disabled:opacity-50"
          >
            <MoreVertical className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <span
            aria-hidden="true"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--surface-elevated)] text-[var(--ink-primary)]"
          >
            <ProviderIcon provider={account.provider} className="h-3.5 w-3.5" />
          </span>

          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`truncate text-sm font-semibold text-[var(--ink-primary)] ${
                  blurPrimary ? EMAIL_BLUR_CLASSES : ""
                }`}
              >
                {account.label}
              </span>
              {isPasteTarget ? (
                <span
                  title="Pressing Ctrl+V updates this account"
                  aria-label="Pinned for Ctrl+V paste"
                  className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--accent-subtle)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--accent-text)]"
                  style={{ fontFamily: "var(--font-mono)" }}
                >
                  <Crosshair className="h-3 w-3" aria-hidden="true" />
                  Paste target
                </span>
              ) : null}
            </div>

            {trimmedHint ? (
              <div
                className={`truncate text-xs text-[var(--ink-secondary)] ${
                  blurHint ? EMAIL_BLUR_CLASSES : ""
                }`}
                title={blurHint ? undefined : trimmedHint}
              >
                {trimmedHint}
              </div>
            ) : null}

            {!hideProvider || trimmedNotes ? (
              <div className="flex min-w-0 items-center gap-1.5 text-[11px] text-[var(--ink-tertiary)]">
                {!hideProvider ? <span className="truncate">{account.provider}</span> : null}
                {!hideProvider && trimmedNotes ? <span aria-hidden="true">·</span> : null}
                {trimmedNotes ? (
                  <span
                    className={`truncate ${blurNotes ? EMAIL_BLUR_CLASSES : ""}`}
                    title={blurNotes ? undefined : trimmedNotes}
                  >
                    {trimmedNotes}
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>

        {onUpdateFromScreenshot ? (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onUpdateFromScreenshot(account);
            }}
            disabled={busy}
            title={`Update ${display.inlineLabel} via text or screenshot`}
            aria-label={`Update ${display.inlineLabel} via text or screenshot`}
            className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--accent-text)] transition-colors hover:border-[var(--accent-border)] disabled:opacity-50"
          >
            <Camera className="h-4 w-4" aria-hidden="true" />
          </button>
        ) : null}
      </div>
    );
  };

  return (
    <div
      tabIndex={0}
      data-account-id={account.id}
      data-paste-target={isPasteTarget ? "true" : "false"}
      aria-label={`${account.provider} ${display.inlineLabel}${isPasteTarget ? " (active Ctrl+V paste target)" : ""}`}
      onClick={handleRowClick}
      onFocus={(event) => {
        if (
          event.target === event.currentTarget &&
          event.currentTarget.matches(":focus-visible")
        ) {
          onSelectPasteTarget(account.id);
        }
      }}
      onMouseEnter={() => onHoverStart?.(account.id)}
      onMouseLeave={() => onHoverEnd?.(account.id)}
      onKeyDown={handleRowKeyDown}
      className={`cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--accent-ring)] ${
        isPasteTarget
          ? "bg-[var(--accent-subtle)]"
          : "md:hover:bg-[var(--surface-elevated)]/45"
      }`}
    >
      {/* Mobile (<md): Compact summary-first card with tap-to-expand details */}
      <div className="md:hidden">
        {projectedMeters.length === 0 || !summaryMeter ? (
          <div className="space-y-2 px-3.5 py-3">
            {renderAccountIdentity(false)}

            <div className="flex flex-wrap items-center justify-between gap-2 pl-12 text-xs text-[var(--ink-tertiary)]">
              <span>{emptyMessage}</span>
              <button
                type="button"
                onClick={() => onAddQuota(account)}
                disabled={busy}
                aria-label={`Add or link quota meter for ${display.inlineLabel}`}
                className="inline-flex min-h-11 items-center gap-1 whitespace-nowrap rounded-md px-2 text-xs font-medium text-[var(--accent-text)] transition-colors hover:bg-[var(--surface-elevated)] disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Set up limit</span>
              </button>
            </div>
          </div>
        ) : (
          <div>
            <button
              type="button"
              onClick={() => setMobileExpanded((prev) => !prev)}
              aria-expanded={mobileExpanded}
              aria-label={`${display.inlineLabel} overall limit ${formatRemainingPercent(summaryMeter.remainingPercent)}${
                projectedMeters.length > 1 ? `, ${projectedMeters.length} limits` : ""
              }. ${mobileExpanded ? "Collapse" : "Expand"} details`}
              className="w-full px-3.5 py-2.5 text-left transition-colors hover:bg-[var(--surface-elevated)]/35 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--accent-ring)]"
            >
              <div className="flex items-center justify-between gap-2.5">
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <span
                    aria-hidden="true"
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--surface-elevated)] text-[var(--ink-primary)]"
                  >
                    <ProviderIcon provider={account.provider} className="h-3.5 w-3.5" />
                  </span>

                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span
                        className={`truncate text-sm font-semibold text-[var(--ink-primary)] ${
                          blurPrimary ? EMAIL_BLUR_CLASSES : ""
                        }`}
                      >
                        {account.label}
                      </span>
                      {isPasteTarget ? (
                        <Crosshair
                          className="h-3 w-3 shrink-0 text-[var(--accent-text)]"
                          aria-label="Pinned for Ctrl+V paste"
                        />
                      ) : null}
                      {!hideProvider ? (
                        <span className="truncate text-[11px] text-[var(--ink-tertiary)]">
                          · {account.provider}
                        </span>
                      ) : null}
                    </div>
                    {trimmedHint ? (
                      <div
                        className={`truncate text-xs text-[var(--ink-secondary)] ${
                          blurHint ? EMAIL_BLUR_CLASSES : ""
                        }`}
                        title={blurHint ? undefined : trimmedHint}
                      >
                        {trimmedHint}
                      </div>
                    ) : null}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <span
                    className={`whitespace-nowrap rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${STATUS_BADGE_CLASSES[summaryMeter.status]}`}
                    style={{ fontFamily: "var(--font-mono)" }}
                  >
                    {formatRemainingPercent(summaryMeter.remainingPercent)}
                  </span>
                  <ChevronDown
                    className={`h-4 w-4 text-[var(--ink-tertiary)] transition-transform ${
                      mobileExpanded ? "rotate-180" : ""
                    }`}
                    aria-hidden="true"
                  />
                </div>
              </div>

              <div className="mt-2">
                <CapacityGauge
                  percent={summaryMeter.remainingPercent}
                  status={summaryMeter.status}
                  label={`${display.inlineLabel} overall limit`}
                  size="sm"
                />
              </div>

              <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px]">
                <div className="flex min-w-0 items-center gap-1.5 text-[var(--ink-tertiary)]">
                  <span className="truncate">{summaryMeter.meter.name}</span>
                  {projectedMeters.length > 1 ? (
                    <span className="shrink-0">· {projectedMeters.length} limits</span>
                  ) : null}
                </div>

                <span
                  className="shrink-0 font-mono font-medium tabular-nums text-[var(--ink-secondary)]"
                  style={{ fontFamily: "var(--font-mono)" }}
                >
                  {summaryMeter.remainingMs !== null
                    ? formatHumanCountdown(summaryMeter.remainingMs)
                    : formatResetAtDisplay(summaryMeter.resetsAt) ??
                      (summaryMeter.meter.type === "rolling" ? "Idle" : "No reset")}
                </span>
              </div>
            </button>

            {mobileExpanded ? (
              <div className="border-t border-[var(--border-subtle)]/70 bg-[var(--surface-inset)]/45">
                <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)]/60 px-3.5 py-1.5">
                  <div className="flex items-center gap-1.5">
                    {onUpdateFromScreenshot ? (
                      <button
                        type="button"
                        onClick={() => onUpdateFromScreenshot(account)}
                        disabled={busy}
                        aria-label={`Update ${display.inlineLabel} via text or screenshot`}
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-2.5 text-xs font-medium text-[var(--accent-text)] transition-colors hover:border-[var(--accent-border)] disabled:opacity-50"
                      >
                        <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Update</span>
                      </button>
                    ) : null}

                    <button
                      type="button"
                      onClick={() => onAddQuota(account)}
                      disabled={busy}
                      aria-label={`Add or link quota meter for ${display.inlineLabel}`}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-2.5 text-xs font-medium text-[var(--ink-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)] disabled:opacity-50"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Add limit</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={(event) => openMenu(event, "account", null)}
                    disabled={busy}
                    aria-haspopup="menu"
                    aria-expanded={menuAnchor !== null && menuAnchor.scope === "account"}
                    aria-label={`Account actions for ${display.inlineLabel}`}
                    className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--ink-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)] disabled:opacity-50"
                  >
                    <MoreVertical className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>

                <div className="divide-y divide-[var(--border-subtle)]/60">
                  {projectedMeters.map((projected) => {
                    const fullQuota = projected.meter;
                    const isShared = fullQuota.account_ids.length > 1;
                    const windowSummary = formatWindowSummary(fullQuota.window_minutes);
                    const resetDisplay = formatResetAtDisplay(projected.resetsAt);

                    return (
                      <div
                        key={`mobile-${fullQuota.id}`}
                        className="flex items-center gap-2 px-3.5 py-2.5"
                      >
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-1.5">
                              <span className="truncate text-xs font-medium text-[var(--ink-primary)]">
                                {fullQuota.name}
                              </span>
                              {isShared ? (
                                <Link2
                                  className="h-3 w-3 shrink-0 text-[var(--accent-text)]"
                                  aria-label={`Shared across ${fullQuota.account_ids.length} accounts`}
                                />
                              ) : null}
                            </div>

                            <span
                              className={`shrink-0 whitespace-nowrap rounded-full px-1.5 py-0.5 font-mono text-[10px] font-medium tabular-nums ${STATUS_BADGE_CLASSES[projected.status]}`}
                              style={{ fontFamily: "var(--font-mono)" }}
                            >
                              {formatRemainingPercent(projected.remainingPercent)}
                            </span>
                          </div>

                          <CapacityGauge
                            percent={projected.remainingPercent}
                            status={projected.status}
                            label={`${display.inlineLabel} ${fullQuota.name} capacity`}
                            size="sm"
                          />

                          <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums">
                            <span className="text-[var(--ink-secondary)]">
                              <span
                                className="font-mono font-medium text-[var(--ink-primary)]"
                                style={{ fontFamily: "var(--font-mono)" }}
                              >
                                {projected.remainingValue} / {projected.maxValue}
                              </span>
                              <span className="text-[var(--ink-tertiary)]">
                                {windowSummary
                                  ? ` · ${windowSummary}`
                                  : fullQuota.type === "weekly"
                                    ? " · Weekly"
                                    : ""}
                              </span>
                            </span>

                            <span className="truncate text-[var(--ink-tertiary)]">
                              {projected.remainingMs !== null ? (
                                <>
                                  <span
                                    className="font-mono font-medium text-[var(--ink-primary)]"
                                    style={{ fontFamily: "var(--font-mono)" }}
                                  >
                                    {formatHumanCountdown(projected.remainingMs)}
                                  </span>
                                  {resetDisplay ? ` · ${resetDisplay}` : ""}
                                </>
                              ) : resetDisplay ? (
                                `Resets ${resetDisplay}`
                              ) : fullQuota.type === "rolling" ? (
                                "Idle window"
                              ) : (
                                "No reset set"
                              )}
                            </span>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={(event) => openMenu(event, "quota", fullQuota)}
                          disabled={busy}
                          aria-haspopup="menu"
                          aria-expanded={
                            menuAnchor !== null &&
                            menuAnchor.scope === "quota" &&
                            menuAnchor.quota?.id === fullQuota.id
                          }
                          aria-label={`Actions for ${display.inlineLabel} ${fullQuota.name}`}
                          className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--ink-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)] disabled:opacity-50"
                        >
                          <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>
        )}
      </div>

      {/* Desktop (md+): Operational matrix rows */}
      <div className="hidden divide-y divide-[var(--border-subtle)]/70 md:block">
        {projectedMeters.length === 0 ? (
          <div
            className={`grid grid-cols-1 items-center gap-3 px-4 py-3 ${FLEET_MATRIX_GRID_CLASSES}`}
          >
            {renderAccountIdentity(false)}

            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--ink-tertiary)]">
              <span>{emptyMessage}</span>
              <button
                type="button"
                onClick={() => onAddQuota(account)}
                disabled={busy}
                aria-label={`Add or link quota meter for ${display.inlineLabel}`}
                className="inline-flex min-h-11 items-center gap-1 whitespace-nowrap rounded-md px-2 text-xs font-medium text-[var(--accent-text)] transition-colors hover:bg-[var(--surface-elevated)] disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Set up limit</span>
              </button>
            </div>

            <div className="hidden text-xs text-[var(--ink-tertiary)] md:block">—</div>
            <div className="hidden text-xs text-[var(--ink-tertiary)] md:block">—</div>
            <div className="hidden md:block" aria-hidden="true" />
          </div>
        ) : (
          projectedMeters.map((projected, index) => {
            const fullQuota = projected.meter;
            const siblingLabels = fullQuota.account_ids
              .filter((id) => id !== account.id)
              .map((id) => accountLabelById.get(id))
              .filter((name): name is string => Boolean(name));
            const isShared = fullQuota.account_ids.length > 1;
            const windowSummary = formatWindowSummary(fullQuota.window_minutes);
            const resetDisplay = formatResetAtDisplay(projected.resetsAt);

            return (
              <div
                key={fullQuota.id}
                className={`grid grid-cols-1 items-center gap-3 px-4 py-3 ${FLEET_MATRIX_GRID_CLASSES}`}
              >
                {/* Col 1: Account & Quick-Switch Hint */}
                {renderAccountIdentity(index > 0)}

                {/* Col 2: Quota Meter & Shared Pool */}
                <div className="min-w-0 space-y-1">
                  <div className="text-[13px] font-medium leading-snug text-[var(--ink-primary)]">
                    {fullQuota.name}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--ink-tertiary)]">
                    <span className="capitalize">
                      {fullQuota.type}
                      {windowSummary ? ` · ${windowSummary}` : ""}
                    </span>

                    {isShared ? (
                      <span
                        className="inline-flex items-center gap-1 text-[var(--accent-text)]"
                        title={`Shared with: ${siblingLabels.join(", ")}`}
                      >
                        <span aria-hidden="true">·</span>
                        <Link2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span className="truncate">Shared ({fullQuota.account_ids.length})</span>
                      </span>
                    ) : null}

                    {projected.autoReset ? (
                      <span className="inline-flex items-center gap-1 text-[var(--status-available-ink)]">
                        <span aria-hidden="true">·</span>
                        <RotateCcw className="h-3 w-3" aria-hidden="true" />
                        Auto-reset
                      </span>
                    ) : null}
                  </div>
                </div>

                {/* Col 3: Calibrated Capacity Gauge & Ratio */}
                <div className="min-w-0 space-y-1.5">
                  <div className="flex items-center justify-between gap-1.5 text-xs tabular-nums">
                    <span
                      className="whitespace-nowrap font-mono font-medium text-[var(--ink-primary)]"
                      style={{ fontFamily: "var(--font-mono)" }}
                    >
                      {projected.remainingValue} / {projected.maxValue}
                    </span>
                    <span
                      className={`whitespace-nowrap rounded-full px-1.5 py-0.5 font-mono text-[10px] font-medium ${STATUS_BADGE_CLASSES[projected.status]}`}
                      style={{ fontFamily: "var(--font-mono)" }}
                    >
                      {formatRemainingPercent(projected.remainingPercent)}
                    </span>
                  </div>

                  <CapacityGauge
                    percent={projected.remainingPercent}
                    status={projected.status}
                    label={`${display.inlineLabel} ${fullQuota.name} capacity`}
                    size="sm"
                  />
                </div>

                {/* Col 4: Reset Window / Countdown */}
                <div className="flex min-w-0 items-center justify-between gap-2 md:block">
                  {projected.remainingMs !== null ? (
                    <div>
                      <div
                        className="font-mono text-[13px] font-semibold tabular-nums text-[var(--ink-primary)]"
                        style={{ fontFamily: "var(--font-mono)" }}
                      >
                        {formatHumanCountdown(projected.remainingMs)}
                      </div>
                      {resetDisplay ? (
                        <div className="text-[11px] leading-tight tabular-nums text-[var(--ink-tertiary)]">
                          {projected.status === "Cooling Down" ? "Ready" : "Resets"} {resetDisplay}
                        </div>
                      ) : null}
                    </div>
                  ) : resetDisplay ? (
                    <div className="text-xs leading-tight tabular-nums text-[var(--ink-secondary)]">
                      Resets {resetDisplay}
                    </div>
                  ) : (
                    <span className="text-xs text-[var(--ink-tertiary)]">
                      {fullQuota.type === "rolling" ? "Idle window" : "No reset set"}
                    </span>
                  )}
                </div>

                {/* Col 5: Per-Limit Actions + Overflow Menu */}
                <div className="flex items-center justify-end gap-1.5">
                  {projected.status !== "Cooling Down" && onHitLimit ? (
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        onHitLimit(account, fullQuota);
                      }}
                      disabled={busy}
                      title="Mark this limit as hit (0% left)"
                      aria-label={`Hit limit for ${display.inlineLabel} ${fullQuota.name}`}
                      className="inline-flex min-h-11 items-center gap-1 whitespace-nowrap rounded-md border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-2.5 text-[11px] font-medium text-[var(--ink-secondary)] transition-colors hover:border-[var(--status-cooling-border)] hover:text-[var(--status-cooling-ink)] disabled:opacity-50"
                    >
                      <AlertOctagon className="h-3.5 w-3.5 shrink-0 text-[var(--status-cooling-ink)]" aria-hidden="true" />
                      <span>Hit limit</span>
                    </button>
                  ) : null}

                  <button
                    type="button"
                    onClick={(event) => openMenu(event, "quota", fullQuota)}
                    disabled={busy}
                    aria-haspopup="menu"
                    aria-expanded={
                      menuAnchor !== null &&
                      menuAnchor.scope === "quota" &&
                      menuAnchor.quota?.id === fullQuota.id
                    }
                    aria-label={`Actions for ${display.inlineLabel} ${fullQuota.name}`}
                    className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--ink-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)] disabled:opacity-50"
                  >
                    <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Viewport-aware fixed overflow menu rendered in a portal so it never clips */}
      {menuAnchor && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={menuRef}
              role="menu"
              aria-label={
                menuAnchor.scope === "account"
                  ? `Account actions for ${display.inlineLabel}`
                  : `Actions for ${menuAnchor.quota?.name ?? display.inlineLabel}`
              }
              style={{
                position: "fixed",
                ...(menuAnchor.top !== undefined ? { top: `${menuAnchor.top}px` } : {}),
                ...(menuAnchor.bottom !== undefined ? { bottom: `${menuAnchor.bottom}px` } : {}),
                ...(menuAnchor.left !== undefined ? { left: `${menuAnchor.left}px` } : {}),
                ...(menuAnchor.right !== undefined ? { right: `${menuAnchor.right}px` } : {}),
                maxHeight: `${menuAnchor.maxHeight}px`,
                boxShadow: "var(--shadow-popover)",
              }}
              className="z-50 w-56 overflow-y-auto rounded-lg border border-[var(--border-strong)] bg-[var(--surface-card)] p-1.5 text-xs"
            >
              {menuAnchor.scope === "account" ? (
                <>
                  {onUpdateFromScreenshot ? (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuAnchor(null);
                        onUpdateFromScreenshot(account);
                      }}
                      className="flex min-h-11 w-full items-center gap-2.5 rounded-md px-3 text-left font-medium text-[var(--ink-primary)] transition-colors hover:bg-[var(--surface-elevated)]"
                    >
                      <Camera className="h-3.5 w-3.5 text-[var(--accent-text)]" aria-hidden="true" />
                      <span>Update via text / screenshot</span>
                    </button>
                  ) : null}

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuAnchor(null);
                      togglePasteTarget();
                    }}
                    className="flex min-h-11 w-full items-center gap-2.5 rounded-md px-3 text-left font-medium text-[var(--ink-primary)] transition-colors hover:bg-[var(--surface-elevated)]"
                  >
                    <Crosshair className="h-3.5 w-3.5 text-[var(--accent-text)]" aria-hidden="true" />
                    <span>{isPasteTarget ? "Unpin Ctrl+V paste" : "Pin for Ctrl+V paste"}</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuAnchor(null);
                      onAddQuota(account);
                    }}
                    className="flex min-h-11 w-full items-center gap-2.5 rounded-md px-3 text-left font-medium text-[var(--ink-primary)] transition-colors hover:bg-[var(--surface-elevated)]"
                  >
                    <Plus className="h-3.5 w-3.5 text-[var(--accent-text)]" aria-hidden="true" />
                    <span>Add / share limit</span>
                  </button>

                  <div className="my-1 border-t border-[var(--border-subtle)]" />

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuAnchor(null);
                      onEditAccount(account);
                    }}
                    className="flex min-h-11 w-full items-center gap-2.5 rounded-md px-3 text-left font-medium text-[var(--ink-primary)] transition-colors hover:bg-[var(--surface-elevated)]"
                  >
                    <Pencil className="h-3.5 w-3.5 text-[var(--ink-secondary)]" aria-hidden="true" />
                    <span>Edit account</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuAnchor(null);
                      onDeleteAccount(account);
                    }}
                    className="flex min-h-11 w-full items-center gap-2.5 rounded-md px-3 text-left font-medium text-[var(--status-cooling-ink)] transition-colors hover:bg-[var(--surface-elevated)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Delete account</span>
                  </button>
                </>
              ) : menuAnchor.quota ? (
                <>
                  {onHitLimit ? (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        const targetQuota = menuAnchor.quota!;
                        setMenuAnchor(null);
                        onHitLimit(account, targetQuota);
                      }}
                      className="flex min-h-11 w-full items-center gap-2.5 rounded-md px-3 text-left font-medium text-[var(--status-cooling-ink)] transition-colors hover:bg-[var(--surface-elevated)]"
                    >
                      <AlertOctagon className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Hit Limit</span>
                    </button>
                  ) : null}

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      const targetQuota = menuAnchor.quota!;
                      setMenuAnchor(null);
                      onEditQuota(account, targetQuota);
                    }}
                    className="flex min-h-11 w-full items-center gap-2.5 rounded-md px-3 text-left font-medium text-[var(--ink-primary)] transition-colors hover:bg-[var(--surface-elevated)]"
                  >
                    <Pencil className="h-3.5 w-3.5 text-[var(--ink-secondary)]" aria-hidden="true" />
                    <span>Edit limit</span>
                  </button>

                  {menuAnchor.quota.account_ids.length > 1 ? (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        const quotaId = menuAnchor.quota!.id;
                        setMenuAnchor(null);
                        onUnlinkQuota(quotaId, account.id);
                      }}
                      className="flex min-h-11 w-full items-center gap-2.5 rounded-md px-3 text-left font-medium text-[var(--status-low-ink)] transition-colors hover:bg-[var(--surface-elevated)]"
                    >
                      <Unlink className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Unlink shared limit</span>
                    </button>
                  ) : null}

                  <div className="my-1 border-t border-[var(--border-subtle)]" />

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      const targetQuota = menuAnchor.quota!;
                      setMenuAnchor(null);
                      onDeleteQuota(targetQuota);
                    }}
                    className="flex min-h-11 w-full items-center gap-2.5 rounded-md px-3 text-left font-medium text-[var(--status-cooling-ink)] transition-colors hover:bg-[var(--surface-elevated)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Delete limit</span>
                  </button>
                </>
              ) : null}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
