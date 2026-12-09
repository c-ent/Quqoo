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
import type { AccountLayoutMode } from "@/lib/layout-client";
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
  layout?: AccountLayoutMode;
}

export const FLEET_MATRIX_GRID_CLASSES =
  "lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1.4fr)_minmax(136px,1fr)_minmax(124px,0.9fr)_124px]";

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
    "border border-(--status-available-border) bg-(--status-available-bg) text-(--status-available-ink)",
  Low: "border border-(--status-low-border) bg-(--status-low-bg) text-(--status-low-ink)",
  "Cooling Down":
    "border border-(--status-cooling-border) bg-(--status-cooling-bg) text-(--status-cooling-ink)",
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
  layout = "list",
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

  const renderAccountIdentity = (isContinuation: boolean, compact = false) => {
    if (isContinuation) {
      return <div className="hidden lg:block" aria-hidden="true" />;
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
            className={`inline-flex shrink-0 items-center justify-center rounded-md text-(--ink-tertiary) transition-colors hover:bg-(--surface-elevated) hover:text-(--ink-primary) disabled:opacity-50 ${compact ? "min-h-11 min-w-11 lg:h-7 lg:w-6 lg:min-h-0 lg:min-w-0" : "min-h-11 min-w-11 lg:h-7 lg:w-6 lg:min-h-0 lg:min-w-0"
              }`}
          >
            <MoreVertical className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <span className="inline-flex shrink-0 items-center justify-center text-(--ink-primary)">
            <ProviderIcon
              provider={account.provider}
              className={compact ? "h-4 w-4" : "h-5 w-5"}
            />
          </span>

          <div className={`min-w-0 flex-1 ${compact ? "" : "space-y-0.5"}`}>
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`truncate font-semibold text-(--ink-primary) ${compact ? "text-[13px] leading-tight" : "text-sm"
                  } ${blurPrimary ? EMAIL_BLUR_CLASSES : ""}`}
              >
                {account.label}
              </span>
              {isPasteTarget ? (
                <span
                  title="Pressing Ctrl+V updates this account"
                  aria-label="Pinned for Ctrl+V paste"
                  className="inline-flex shrink-0 items-center gap-1 rounded-full bg-(--accent-subtle) px-2 py-0.5 font-mono text-[11px] font-medium text-(--accent-text)"
                >
                  <Crosshair className="h-2.5 w-2.5" aria-hidden="true" />
                  Paste target
                </span>
              ) : null}
            </div>

            {trimmedHint ? (
              <div
                className={`truncate text-[11px] text-(--ink-secondary) ${blurHint ? EMAIL_BLUR_CLASSES : ""
                  }`}
                title={blurHint ? undefined : trimmedHint}
              >
                {trimmedHint}
              </div>
            ) : null}

            {!hideProvider || trimmedNotes ? (
              <div className="flex min-w-0 items-center gap-1.5 text-[11px] text-(--ink-tertiary)">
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
            className={`dt-btn inline-flex shrink-0 items-center justify-center rounded-md text-(--ink-secondary) hover:bg-(--surface-elevated) hover:text-(--ink-primary) disabled:opacity-50 ${compact ? "min-h-11 min-w-11 lg:h-7 lg:w-7 lg:min-h-0 lg:min-w-0" : "min-h-11 min-w-11"
              }`}
          >
            <Camera className={compact ? "h-3.5 w-3.5" : "h-4 w-4"} aria-hidden="true" />
          </button>
        ) : null}
      </div>
    );
  };

  const renderHitLimitButton = (
    projected: ProjectedQuota<QuotaWithAccountIds>,
    fullQuota: QuotaWithAccountIds,
    size: "default" | "matrix" | "box" = "default",
  ) =>
    projected.status !== "Cooling Down" && onHitLimit ? (
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          onHitLimit(account, fullQuota);
        }}
        disabled={busy}
        title="Mark this limit as hit (0% left)"
        aria-label={`Hit limit for ${display.inlineLabel} ${fullQuota.name}`}
        className={`dt-btn inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-(--border-subtle) bg-(--surface-card) font-medium text-(--ink-secondary) hover:border-(--status-cooling-border) hover:bg-(--status-cooling-bg) hover:text-(--status-cooling-ink) disabled:opacity-50 ${size === "box"
            ? "min-h-11 px-2.5 text-xs lg:h-6 lg:min-h-0 lg:px-1.5 lg:text-[11px]"
            : size === "matrix"
              ? "h-7 px-2 text-[11px]"
              : "min-h-11 px-2.5 text-xs"
          }`}
      >
        <AlertOctagon
          className={`${size === "box" ? "h-3 w-3" : "h-3.5 w-3.5"} shrink-0 text-(--status-cooling-ink)`}
          aria-hidden="true"
        />
        <span>{size === "box" ? "Hit" : "Hit limit"}</span>
      </button>
    ) : null;

  const renderQuotaMenuButton = (
    fullQuota: QuotaWithAccountIds,
    extraClass = "",
    size: "default" | "matrix" | "box" = "default",
  ) => (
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
      className={`dt-btn inline-flex shrink-0 items-center justify-center rounded-md text-(--ink-secondary) hover:bg-(--surface-elevated) hover:text-(--ink-primary) disabled:opacity-50 ${size === "box"
          ? "min-h-11 min-w-11 lg:h-6 lg:w-6 lg:min-h-0 lg:min-w-0"
          : size === "matrix"
            ? "h-7 w-7"
            : "min-h-11 min-w-11"
        } ${extraClass}`}
    >
      <MoreHorizontal className={size === "default" ? "h-4 w-4" : "h-3.5 w-3.5"} aria-hidden="true" />
    </button>
  );

  const getQuotaMeta = (fullQuota: QuotaWithAccountIds) => {
    const siblingLabels = fullQuota.account_ids
      .filter((id) => id !== account.id)
      .map((id) => accountLabelById.get(id))
      .filter((name): name is string => Boolean(name));
    const isShared = fullQuota.account_ids.length > 1;
    const windowSummary = formatWindowSummary(fullQuota.window_minutes);
    const typeLabel = `${fullQuota.type}${windowSummary ? ` · ${windowSummary}` : ""}`;
    return { siblingLabels, isShared, windowSummary, typeLabel };
  };

  const renderResetTiming = (
    projected: ProjectedQuota<QuotaWithAccountIds>,
    fullQuota: QuotaWithAccountIds,
    compact = false,
  ) => {
    const resetDisplay = formatResetAtDisplay(projected.resetsAt);
    if (projected.remainingMs !== null) {
      return (
        <div className="min-w-0">
          <div
            className={`font-mono font-semibold leading-tight tabular-nums text-(--ink-primary) ${compact ? "text-xs" : "text-[13px]"
              }`}
          >
            {formatHumanCountdown(projected.remainingMs)}
          </div>
          {resetDisplay ? (
            <div className="truncate text-[11px] leading-tight tabular-nums text-(--ink-tertiary)">
              {projected.status === "Cooling Down" ? "Ready" : "Resets"} {resetDisplay}
            </div>
          ) : null}
        </div>
      );
    }

    if (resetDisplay) {
      return (
        <div className="truncate text-xs leading-tight tabular-nums text-(--ink-secondary)">
          Resets {resetDisplay}
        </div>
      );
    }

    return (
      <span className="text-[11px] text-(--ink-tertiary)">
        {fullQuota.type === "rolling" ? "Idle window" : "No reset set"}
      </span>
    );
  };

  return (
    <div
      tabIndex={0}
      data-account-id={account.id}
      data-account-layout={layout}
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
      className={
        layout === "boxes"
          ? `dt-card dt-card-interactive flex h-full cursor-pointer flex-col overflow-hidden rounded-xl border focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--accent-ring) ${isPasteTarget
            ? "border-(--accent-border) bg-(--accent-subtle)"
            : "border-(--border-subtle) bg-(--surface-card) hover:border-(--border-strong)"
          }`
          : `cursor-pointer transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--accent-ring) ${isPasteTarget
            ? "bg-(--accent-subtle)"
            : "lg:hover:bg-(--surface-elevated)/40"
          }`
      }
    >
      {layout === "boxes" ? (
        <>
          <div className="border-b border-(--border-subtle) px-3 py-2">
            {renderAccountIdentity(false, true)}
          </div>

          {projectedMeters.length === 0 ? (
            <div className="flex flex-1 items-center justify-between gap-2 px-3 py-2.5 text-xs text-(--ink-tertiary)">
              <span>{emptyMessage}</span>
              <button
                type="button"
                onClick={() => onAddQuota(account)}
                disabled={busy}
                aria-label={`Add or link quota meter for ${display.inlineLabel}`}
                className="dt-btn inline-flex min-h-11 items-center gap-1 whitespace-nowrap rounded-md px-2.5 text-xs font-medium text-(--accent-text) hover:bg-(--surface-elevated) disabled:opacity-50 lg:h-8 lg:min-h-0"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Add limit</span>
              </button>
            </div>
          ) : (
            <div className="flex flex-1 flex-col divide-y divide-(--border-subtle)/60">
              {projectedMeters.map((projected) => {
                const fullQuota = projected.meter;
                const { siblingLabels, isShared } = getQuotaMeta(fullQuota);
                const resetDisplay = formatResetAtDisplay(projected.resetsAt);
                const timingSummary =
                  projected.remainingMs !== null
                    ? formatHumanCountdown(projected.remainingMs)
                    : resetDisplay
                      ? resetDisplay
                      : fullQuota.type === "rolling"
                        ? "Idle"
                        : "No reset";
                const timingTitle = [
                  `${projected.remainingValue} / ${projected.maxValue}`,
                  resetDisplay
                    ? `${projected.status === "Cooling Down" ? "Ready" : "Resets"} ${resetDisplay}`
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ");

                return (
                  <div
                    key={`box-${fullQuota.id}`}
                    className="space-y-1.5 px-3 py-1.5"
                    title={timingTitle}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 lg:flex-nowrap lg:gap-1.5">
                      <div className="flex min-w-0 flex-1 items-center gap-1">
                        <span
                          className="text-xs font-medium leading-snug text-(--ink-primary) lg:truncate"
                          title={fullQuota.name}
                        >
                          {fullQuota.name}
                        </span>
                        {isShared ? (
                          <Link2
                            className="h-3 w-3 shrink-0 text-(--accent-text)"
                            aria-label={`Shared with: ${siblingLabels.join(", ")}`}
                          />
                        ) : null}
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        {projected.maxValue !== 100 ? (
                          <span className="font-mono text-[11px] tabular-nums text-(--ink-secondary)">
                            {projected.remainingValue}/{projected.maxValue}
                          </span>
                        ) : null}
                        <span
                          className={`whitespace-nowrap rounded-full px-1.5 py-0.5 font-mono text-[11px] font-medium leading-none tabular-nums ${STATUS_BADGE_CLASSES[projected.status]}`}
                        >
                          {formatRemainingPercent(projected.remainingPercent)}
                        </span>
                        {renderHitLimitButton(projected, fullQuota, "box")}
                        {renderQuotaMenuButton(fullQuota, "", "box")}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <div className="min-w-0 flex-1">
                        <CapacityGauge
                          percent={projected.remainingPercent}
                          status={projected.status}
                          label={`${display.inlineLabel} ${fullQuota.name} capacity`}
                          size="sm"
                        />
                      </div>
                      <span
                        className={`w-20 shrink-0 truncate text-right font-mono text-[11px] leading-none tabular-nums ${
                          projected.remainingMs !== null
                            ? "font-medium text-(--ink-primary)"
                            : "text-(--ink-tertiary)"
                          }`}
                      >
                        {timingSummary}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      ) : (
        <>
          {/* Mobile & Tablet (<lg): Compact summary-first card with tap-to-expand details */}
          <div className="lg:hidden">
            {projectedMeters.length === 0 || !summaryMeter ? (
              <div className="space-y-2 px-3.5 py-3">
                {renderAccountIdentity(false)}

                <div className="flex flex-wrap items-center justify-between gap-2 pl-12 text-xs text-(--ink-tertiary)">
                  <span>{emptyMessage}</span>
                  <button
                    type="button"
                    onClick={() => onAddQuota(account)}
                    disabled={busy}
                    aria-label={`Add or link quota meter for ${display.inlineLabel}`}
                    className="dt-btn inline-flex min-h-11 items-center gap-1 whitespace-nowrap rounded-md px-2 text-xs font-medium text-(--accent-text) hover:bg-(--surface-elevated) disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Add limit</span>
                  </button>
                </div>
              </div>
            ) : (
              <div>
                <button
                  type="button"
                  onClick={() => setMobileExpanded((prev) => !prev)}
                  aria-expanded={mobileExpanded}
                  aria-label={`${display.inlineLabel} overall limit ${formatRemainingPercent(summaryMeter.remainingPercent)}${projectedMeters.length > 1 ? `, ${projectedMeters.length} limits` : ""
                    }. ${mobileExpanded ? "Collapse" : "Expand"} details`}
                  className="w-full px-3.5 py-2.5 text-left transition-colors hover:bg-(--surface-elevated)/35 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--accent-ring)"
                >
                  <div className="flex items-center justify-between gap-2.5">
                    <div className="flex min-w-0 flex-1 items-center gap-2.5">
                      <span className="inline-flex shrink-0 items-center justify-center text-(--ink-primary)">
                        <ProviderIcon provider={account.provider} className="h-5 w-5" />
                      </span>

                      <div className="min-w-0 flex-1">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span
                            className={`truncate text-sm font-semibold text-(--ink-primary) ${blurPrimary ? EMAIL_BLUR_CLASSES : ""
                              }`}
                          >
                            {account.label}
                          </span>
                          {isPasteTarget ? (
                            <Crosshair
                              className="h-3 w-3 shrink-0 text-(--accent-text)"
                              aria-label="Pinned for Ctrl+V paste"
                            />
                          ) : null}
                          {!hideProvider ? (
                            <span className="truncate text-[11px] text-(--ink-tertiary)">
                              · {account.provider}
                            </span>
                          ) : null}
                        </div>
                        {trimmedHint ? (
                          <div
                            className={`truncate text-xs text-(--ink-secondary) ${blurHint ? EMAIL_BLUR_CLASSES : ""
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
                      >
                        {formatRemainingPercent(summaryMeter.remainingPercent)}
                      </span>
                      <ChevronDown
                        className={`h-4 w-4 text-(--ink-tertiary) transition-transform ${mobileExpanded ? "rotate-180" : ""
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

                  <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px]">
                    <div className="flex min-w-0 items-center gap-1.5 text-(--ink-tertiary)">
                      <span className="truncate">{summaryMeter.meter.name}</span>
                      {projectedMeters.length > 1 ? (
                        <span className="shrink-0">· {projectedMeters.length} limits</span>
                      ) : null}
                    </div>

                    <span className="shrink-0 font-mono font-medium tabular-nums text-(--ink-secondary)">
                      {summaryMeter.remainingMs !== null
                        ? formatHumanCountdown(summaryMeter.remainingMs)
                        : formatResetAtDisplay(summaryMeter.resetsAt) ??
                        (summaryMeter.meter.type === "rolling" ? "Idle" : "No reset")}
                    </span>
                  </div>
                </button>

                {mobileExpanded ? (
                  <div className="border-t border-(--border-subtle)/70 bg-(--surface-inset)/45">
                    <div className="flex items-center justify-between gap-2 border-b border-(--border-subtle)/60 px-3.5 py-1.5">
                      <div className="flex items-center gap-1.5">
                        {onUpdateFromScreenshot ? (
                          <button
                            type="button"
                            onClick={() => onUpdateFromScreenshot(account)}
                            disabled={busy}
                            aria-label={`Update ${display.inlineLabel} via text or screenshot`}
                            className="dt-btn inline-flex min-h-11 items-center gap-1.5 rounded-md border border-(--border-subtle) bg-(--surface-elevated) px-2.5 text-xs font-medium text-(--ink-primary) hover:border-(--border-strong) disabled:opacity-50"
                          >
                            <Camera className="h-3.5 w-3.5 text-(--ink-secondary)" aria-hidden="true" />
                            <span>Update</span>
                          </button>
                        ) : null}

                        <button
                          type="button"
                          onClick={() => onAddQuota(account)}
                          disabled={busy}
                          aria-label={`Add or link quota meter for ${display.inlineLabel}`}
                          className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-(--border-subtle) bg-(--surface-elevated) px-2.5 text-xs font-medium text-(--ink-secondary) transition-colors hover:border-(--border-strong) hover:text-(--ink-primary) disabled:opacity-50"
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
                        className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md border border-(--border-subtle) bg-(--surface-elevated) text-(--ink-secondary) transition-colors hover:border-(--border-strong) hover:text-(--ink-primary) disabled:opacity-50"
                      >
                        <MoreVertical className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>

                    <div className="divide-y divide-(--border-subtle)/60">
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
                                  <span className="truncate text-xs font-medium text-(--ink-primary)">
                                    {fullQuota.name}
                                  </span>
                                  {isShared ? (
                                    <Link2
                                      className="h-3 w-3 shrink-0 text-(--accent-text)"
                                      aria-label={`Shared across ${fullQuota.account_ids.length} accounts`}
                                    />
                                  ) : null}
                                </div>

                                <span
                                  className={`shrink-0 whitespace-nowrap rounded-full px-1.5 py-0.5 font-mono text-[11px] font-medium tabular-nums ${STATUS_BADGE_CLASSES[projected.status]}`}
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

                              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[11px] tabular-nums">
                                <span className="whitespace-nowrap text-(--ink-secondary)">
                                  <span className="font-mono font-medium text-(--ink-primary)">
                                    {projected.remainingValue} / {projected.maxValue}
                                  </span>
                                  <span className="text-(--ink-tertiary)">
                                    {windowSummary
                                      ? ` · ${windowSummary}`
                                      : fullQuota.type === "weekly"
                                        ? " · Weekly"
                                        : ""}
                                  </span>
                                </span>

                                <span className="text-(--ink-tertiary)">
                                  {projected.remainingMs !== null ? (
                                    <>
                                      <span className="font-mono font-medium text-(--ink-primary)">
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

                            {renderQuotaMenuButton(fullQuota)}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : null}
              </div>
            )}
          </div>

          {/* Desktop (lg+): Operational matrix rows */}
          <div className="hidden divide-y divide-(--border-subtle)/60 lg:block">
            {projectedMeters.length === 0 ? (
              <div
                className={`grid grid-cols-1 items-center gap-3 px-4 py-1.5 ${FLEET_MATRIX_GRID_CLASSES}`}
              >
                {renderAccountIdentity(false, true)}

                <div className="flex flex-wrap items-center gap-2 text-xs text-(--ink-tertiary)">
                  <span>{emptyMessage}</span>
                  <button
                    type="button"
                    onClick={() => onAddQuota(account)}
                    disabled={busy}
                    aria-label={`Add or link quota meter for ${display.inlineLabel}`}
                    className="dt-btn inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-md px-2 text-xs font-medium text-(--accent-text) hover:bg-(--surface-elevated) disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Add limit</span>
                  </button>
                </div>

                <div className="hidden text-xs text-(--ink-tertiary) lg:block">—</div>
                <div className="hidden text-xs text-(--ink-tertiary) lg:block">—</div>
                <div className="hidden lg:block" aria-hidden="true" />
              </div>
            ) : (
              projectedMeters.map((projected, index) => {
                const fullQuota = projected.meter;
                const { siblingLabels, isShared, typeLabel } = getQuotaMeta(fullQuota);

                return (
                  <div
                    key={fullQuota.id}
                    className={`grid grid-cols-1 items-center gap-3 px-4 py-1.5 ${FLEET_MATRIX_GRID_CLASSES}`}
                  >
                    {/* Col 1: Account & Quick-Switch Hint */}
                    {renderAccountIdentity(index > 0, true)}

                    {/* Col 2: Quota Meter & Shared Pool */}
                    <div
                      className="flex min-w-0 items-center gap-1.5"
                      title={`${fullQuota.name} (${typeLabel})`}
                    >
                      <span className="truncate text-xs font-medium text-(--ink-primary)">
                        {fullQuota.name}
                      </span>
                      {isShared ? (
                        <span
                          className="inline-flex shrink-0 items-center gap-1 text-[11px] text-(--accent-text)"
                          title={`Shared with: ${siblingLabels.join(", ")}`}
                        >
                          <Link2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                          <span>Shared ({fullQuota.account_ids.length})</span>
                        </span>
                      ) : null}
                    </div>

                    {/* Col 3: Calibrated Capacity Gauge & Ratio */}
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center justify-between gap-1.5 text-[11px] tabular-nums">
                        <span className="whitespace-nowrap font-mono font-medium text-(--ink-primary)">
                          {projected.remainingValue} / {projected.maxValue}
                        </span>
                        <span
                          className={`whitespace-nowrap rounded-full px-1.5 py-0 font-mono text-[11px] font-medium leading-4 ${STATUS_BADGE_CLASSES[projected.status]}`}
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
                    <div className="flex min-w-0 items-center justify-between gap-2 lg:block">
                      {renderResetTiming(projected, fullQuota, true)}
                    </div>

                    {/* Col 5: Per-Limit Actions + Overflow Menu */}
                    <div className="flex items-center justify-end gap-1.5">
                      {renderHitLimitButton(projected, fullQuota, "matrix")}
                      {renderQuotaMenuButton(fullQuota, "", "matrix")}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </>
      )}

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
            className="z-50 w-56 overflow-y-auto rounded-lg border border-(--border-strong) bg-(--surface-card) p-1.5 text-xs"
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
                    className="flex min-h-11 w-full items-center gap-2.5 rounded-md px-3 text-left font-medium text-(--ink-primary) transition-colors hover:bg-(--surface-elevated)"
                  >
                    <Camera className="h-3.5 w-3.5 text-(--ink-secondary)" aria-hidden="true" />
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
                  className="flex min-h-11 w-full items-center gap-2.5 rounded-md px-3 text-left font-medium text-(--ink-primary) transition-colors hover:bg-(--surface-elevated)"
                >
                  <Crosshair className="h-3.5 w-3.5 text-(--accent-text)" aria-hidden="true" />
                  <span>{isPasteTarget ? "Unpin Ctrl+V paste" : "Pin for Ctrl+V paste"}</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuAnchor(null);
                    onAddQuota(account);
                  }}
                  className="flex min-h-11 w-full items-center gap-2.5 rounded-md px-3 text-left font-medium text-(--ink-primary) transition-colors hover:bg-(--surface-elevated)"
                >
                  <Plus className="h-3.5 w-3.5 text-(--ink-secondary)" aria-hidden="true" />
                  <span>Add / share limit</span>
                </button>

                <div className="my-1 border-t border-(--border-subtle)" />

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuAnchor(null);
                    onEditAccount(account);
                  }}
                  className="flex min-h-11 w-full items-center gap-2.5 rounded-md px-3 text-left font-medium text-(--ink-primary) transition-colors hover:bg-(--surface-elevated)"
                >
                  <Pencil className="h-3.5 w-3.5 text-(--ink-secondary)" aria-hidden="true" />
                  <span>Edit account</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuAnchor(null);
                    onDeleteAccount(account);
                  }}
                  className="flex min-h-11 w-full items-center gap-2.5 rounded-md px-3 text-left font-medium text-(--status-cooling-ink) transition-colors hover:bg-(--surface-elevated)"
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
                    className="flex min-h-11 w-full items-center gap-2.5 rounded-md px-3 text-left font-medium text-(--status-cooling-ink) transition-colors hover:bg-(--surface-elevated)"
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
                  className="flex min-h-11 w-full items-center gap-2.5 rounded-md px-3 text-left font-medium text-(--ink-primary) transition-colors hover:bg-(--surface-elevated)"
                >
                  <Pencil className="h-3.5 w-3.5 text-(--ink-secondary)" aria-hidden="true" />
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
                    className="flex min-h-11 w-full items-center gap-2.5 rounded-md px-3 text-left font-medium text-(--status-low-ink) transition-colors hover:bg-(--surface-elevated)"
                  >
                    <Unlink className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Unlink shared limit</span>
                  </button>
                ) : null}

                <div className="my-1 border-t border-(--border-subtle)" />

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const targetQuota = menuAnchor.quota!;
                    setMenuAnchor(null);
                    onDeleteQuota(targetQuota);
                  }}
                  className="flex min-h-11 w-full items-center gap-2.5 rounded-md px-3 text-left font-medium text-(--status-cooling-ink) transition-colors hover:bg-(--surface-elevated)"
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
