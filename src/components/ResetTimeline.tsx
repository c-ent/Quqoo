"use client";

import {
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type FormEvent,
} from "react";
import { ChevronDown, CornerDownLeft, ImageUp, Link2 } from "lucide-react";
import type { AccountWithQuotas, QuotaWithAccountIds } from "@/data/repository";
import {
  EMAIL_BLUR_CLASSES,
  resolveAccountDisplay,
  shouldBlurEmailText,
} from "@/domain/privacy";
import {
  computeResetHorizon,
  formatHumanCountdown,
  formatRemainingPercent,
  type QuotaStatus,
} from "@/domain/quota";
import { extractImageFromClipboardData } from "@/lib/clipboard-paste";
import { useHideEmails } from "@/lib/privacy-client";
import { ProviderIcon } from "./ProviderIcon";

export interface ResetTimelineProps {
  accounts: AccountWithQuotas[];
  quotas: QuotaWithAccountIds[];
  now: Date;
  activePasteAccount: AccountWithQuotas | null;
  hoveredPasteAccount: AccountWithQuotas | null;
  onSelectPasteTarget: (accountId: string) => void;
  onClearPasteTarget: () => void;
  onUploadFile: (file: Blob) => void;
  onSubmitText: (text: string) => void;
  busy?: boolean;
}

const STATUS_DOT_COLOR: Record<QuotaStatus, string> = {
  Available: "bg-[var(--status-available)]",
  Low: "bg-[var(--status-low)]",
  "Cooling Down": "bg-[var(--status-cooling)]",
};

const STATUS_TEXT_COLOR: Record<QuotaStatus, string> = {
  Available: "text-[var(--status-available-ink)]",
  Low: "text-[var(--status-low-ink)]",
  "Cooling Down": "text-[var(--status-cooling-ink)]",
};

function formatLocalClock(date: Date): string {
  return date.toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

export function ResetTimeline({
  accounts,
  quotas,
  now,
  activePasteAccount,
  hoveredPasteAccount,
  onSelectPasteTarget,
  onClearPasteTarget,
  onUploadFile,
  onSubmitText,
  busy = false,
}: ResetTimelineProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [quickText, setQuickText] = useState("");
  const hideEmails = useHideEmails();

  const accountById = useMemo(
    () => new Map(accounts.map((account) => [account.id, account])),
    [accounts],
  );

  const horizon = useMemo(() => computeResetHorizon(quotas, now), [now, quotas]);
  const upcomingResets = horizon.points;

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (!dragActive) {
      setDragActive(true);
    }
  };

  const handleDragLeave = () => {
    setDragActive(false);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
    const file = event.dataTransfer.files?.[0];
    if (file && file.type.startsWith("image/")) {
      onUploadFile(file);
    }
  };

  const handleQuickTextSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = quickText.trim();
    if (!trimmed || busy) {
      return;
    }
    onSubmitText(trimmed);
    setQuickText("");
  };

  const hasText = quickText.trim().length > 0;

  return (
    <aside aria-label="Reset schedule and quick capture" className="space-y-4">
      {/* Quick Update (desktop right rail; mobile/tablet uses compact top bar) */}
      <section
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`hidden rounded-xl border transition-colors xl:block ${
          dragActive
            ? "border-[var(--accent-border)] bg-[var(--accent-subtle)]"
            : "border-[var(--border-subtle)] bg-[var(--surface-card)]"
        }`}
      >
        <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-3">
          <h2 className="text-[13px] font-semibold tracking-tight text-[var(--ink-primary)]">
            Quick Update
          </h2>

          <kbd
            title="Press Ctrl+V anywhere to paste usage text or a screenshot"
            className="hidden rounded border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--ink-tertiary)] sm:inline-flex"
            style={{ fontFamily: "var(--font-mono)" }}
          >
            Ctrl+V
          </kbd>
        </div>

        <div className="space-y-3 p-3.5">
          <div>
            <label htmlFor="paste-target-account-select" className="sr-only">
              Account to update
            </label>
            <div className="relative">
              <select
                id="paste-target-account-select"
                value={activePasteAccount?.id ?? ""}
                onChange={(event) => {
                  const nextId = event.target.value;
                  if (!nextId) {
                    onClearPasteTarget();
                  } else {
                    onSelectPasteTarget(nextId);
                  }
                }}
                disabled={busy}
                className="min-h-11 w-full appearance-none rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] pl-3 pr-9 text-xs font-medium text-[var(--ink-primary)] transition-colors hover:border-[var(--border-strong)] focus:border-[var(--accent-ring)] focus:outline-none disabled:opacity-50"
              >
                <option value="">
                  {hoveredPasteAccount && !activePasteAccount
                    ? `Hovered: ${hoveredPasteAccount.provider} · ${resolveAccountDisplay(hoveredPasteAccount, hideEmails).inlineLabel}`
                    : "Auto-detect account"}
                </option>
                {accounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.provider} · {resolveAccountDisplay(account, hideEmails).inlineLabel}
                  </option>
                ))}
              </select>
              <ChevronDown
                className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ink-tertiary)]"
                aria-hidden="true"
              />
            </div>
          </div>

          <form onSubmit={handleQuickTextSubmit}>
            <div
              className={`overflow-hidden rounded-lg border transition-colors focus-within:border-[var(--border-strong)] ${
                dragActive
                  ? "border-dashed border-[var(--accent-border)] bg-[var(--surface-card)]"
                  : "border-[var(--border-subtle)] bg-[var(--surface-inset)]"
              }`}
            >
              <label htmlFor="quick-paste-text-input" className="sr-only">
                Paste usage text to extract
              </label>
              <textarea
                id="quick-paste-text-input"
                rows={3}
                value={quickText}
                onChange={(event) => setQuickText(event.target.value)}
                onKeyDown={(event) => {
                  if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
                    event.preventDefault();
                    const trimmed = quickText.trim();
                    if (trimmed && !busy) {
                      onSubmitText(trimmed);
                      setQuickText("");
                    }
                  }
                }}
                disabled={busy}
                placeholder={
                  dragActive
                    ? "Drop screenshot to parse…"
                    : "Paste usage text, or drop/paste an image…"
                }
                className="block w-full resize-none bg-transparent px-3 pt-2.5 pb-1.5 text-xs leading-relaxed text-[var(--ink-primary)] placeholder:text-[var(--ink-tertiary)] focus:outline-none disabled:opacity-50"
              />

              <input
                ref={fileInputRef}
                id="screenshot-upload-input"
                name="screenshot"
                type="file"
                accept="image/png,image/jpeg,image/webp,image/*"
                className="sr-only"
                aria-label="Upload usage screenshot"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) {
                    onUploadFile(file);
                    event.target.value = "";
                  }
                }}
              />

              <div className="flex items-center justify-between gap-2 border-t border-[var(--border-subtle)]/80 px-1.5 py-1">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={busy}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-[var(--ink-secondary)] transition-colors hover:bg-[var(--surface-elevated)] hover:text-[var(--ink-primary)] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-ring)]"
                >
                  <ImageUp className="h-3.5 w-3.5 text-[var(--ink-tertiary)]" aria-hidden="true" />
                  <span>Upload image</span>
                </button>

                <button
                  type="submit"
                  disabled={busy || !hasText}
                  className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md px-3 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-ring)] ${
                    hasText && !busy
                      ? "bg-[var(--accent-primary)] text-[var(--accent-ink)] hover:bg-[var(--accent-primary-hover)]"
                      : "cursor-not-allowed text-[var(--ink-tertiary)]"
                  }`}
                >
                  <span>Apply</span>
                  <CornerDownLeft className="h-3 w-3 opacity-75" aria-hidden="true" />
                </button>
              </div>
            </div>
          </form>
        </div>
      </section>

      {/* Reset Schedule Timeline & Horizon Strip */}
      <section className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)]">
        <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-3">
          <h2 className="text-[13px] font-semibold tracking-tight text-[var(--ink-primary)]">
            Upcoming Resets
          </h2>
          <span
            className="font-mono text-[11px] font-medium tabular-nums text-[var(--ink-tertiary)]"
            style={{ fontFamily: "var(--font-mono)" }}
          >
            {upcomingResets.length} active
          </span>
        </div>

        {/* Minimal Reset Horizon Track */}
        {upcomingResets.length > 0 ? (
          <div
            aria-hidden="true"
            className="border-b border-[var(--border-subtle)] bg-[var(--surface-inset)]/60 px-4 py-3"
          >
            <div className="relative h-4">
              <div className="absolute inset-x-0 top-1/2 h-[1px] -translate-y-1/2 bg-[var(--border-strong)]" />
              <div className="absolute left-0 top-1/2 h-1.5 w-[1px] -translate-y-1/2 bg-[var(--ink-tertiary)]" />
              <div className="absolute left-1/2 top-1/2 h-1.5 w-[1px] -translate-y-1/2 bg-[var(--border-strong)]" />
              <div className="absolute right-0 top-1/2 h-1.5 w-[1px] -translate-y-1/2 bg-[var(--ink-tertiary)]" />

              {upcomingResets.map(({ quota, projected, positionPercent }) => {
                const isSelected =
                  activePasteAccount !== null &&
                  quota.account_ids.includes(activePasteAccount.id);
                const primaryAccount = quota.account_ids
                  .map((id) => accountById.get(id))
                  .find((acc): acc is AccountWithQuotas => Boolean(acc));

                return (
                  <span
                    key={quota.id}
                    title={`${primaryAccount ? `${primaryAccount.provider} · ${resolveAccountDisplay(primaryAccount, hideEmails).inlineLabel}` : quota.name} — ${formatHumanCountdown(projected.remainingMs ?? 0)}`}
                    style={{ left: `${positionPercent}%` }}
                    className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full transition-transform ${
                      isSelected
                        ? "z-10 h-2.5 w-2.5 scale-110 ring-2 ring-[var(--accent-ring)] ring-offset-2 ring-offset-[var(--surface-card)]"
                        : "h-2 w-2 ring-2 ring-[var(--surface-card)]"
                    } ${STATUS_DOT_COLOR[projected.status]}`}
                  />
                );
              })}
            </div>

            <div
              className="mt-1 flex items-center justify-between font-mono text-[10px] tabular-nums text-[var(--ink-tertiary)]"
              style={{ fontFamily: "var(--font-mono)" }}
            >
              <span>Now</span>
              <span>{horizon.midpointLabel}</span>
              <span>{horizon.horizonLabel}</span>
            </div>
          </div>
        ) : null}

        {upcomingResets.length === 0 ? (
          <div className="px-4 py-7 text-center text-xs leading-relaxed text-[var(--ink-tertiary)]">
            No active timers yet. Paste usage text or a screenshot, or click{" "}
            <span className="font-medium text-[var(--ink-secondary)]">Hit limit</span> on an account.
          </div>
        ) : (
          <ol className="divide-y divide-[var(--border-subtle)]">
            {upcomingResets.map(({ quota, projected }) => {
              const linkedAccounts = quota.account_ids
                .map((id) => accountById.get(id))
                .filter((acc): acc is AccountWithQuotas => Boolean(acc));
              const primaryAccount = linkedAccounts[0] ?? null;
              const isSelected =
                activePasteAccount !== null &&
                quota.account_ids.includes(activePasteAccount.id);

              return (
                <li key={quota.id}>
                  <button
                    type="button"
                    disabled={!primaryAccount}
                    onClick={() => {
                      if (!primaryAccount) {
                        return;
                      }
                      if (isSelected) {
                        onClearPasteTarget();
                      } else {
                        onSelectPasteTarget(primaryAccount.id);
                      }
                    }}
                    className={`flex min-h-11 w-full items-start gap-3 px-4 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--accent-ring)] ${
                      isSelected
                        ? "bg-[var(--accent-subtle)]"
                        : "hover:bg-[var(--surface-elevated)]/45"
                    }`}
                  >
                    <span
                      className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${STATUS_DOT_COLOR[projected.status]}`}
                      aria-hidden="true"
                    />

                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-baseline justify-between gap-2">
                        <span
                          className="font-mono text-[13px] font-semibold tabular-nums text-[var(--ink-primary)]"
                          style={{ fontFamily: "var(--font-mono)" }}
                        >
                          {formatHumanCountdown(projected.remainingMs ?? 0)}
                        </span>
                        <span
                          className="font-mono text-[11px] tabular-nums text-[var(--ink-tertiary)]"
                          style={{ fontFamily: "var(--font-mono)" }}
                        >
                          {formatLocalClock(projected.resetsAt)}
                        </span>
                      </div>

                      <p className="flex items-center gap-1.5 text-xs font-medium text-[var(--ink-primary)]">
                        {primaryAccount ? (
                          <>
                            <ProviderIcon
                              provider={primaryAccount.provider}
                              className="h-3.5 w-3.5 shrink-0 text-[var(--ink-secondary)]"
                            />
                            <span className="truncate">
                              {primaryAccount.provider} ·{" "}
                              <span
                                className={
                                  shouldBlurEmailText(primaryAccount.label, hideEmails)
                                    ? EMAIL_BLUR_CLASSES
                                    : ""
                                }
                              >
                                {primaryAccount.label}
                              </span>
                            </span>
                          </>
                        ) : (
                          <span className="truncate">{quota.name}</span>
                        )}
                      </p>

                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="truncate text-[var(--ink-secondary)]">
                          {quota.name}
                        </span>
                        <span
                          className={`font-mono font-medium tabular-nums ${STATUS_TEXT_COLOR[projected.status]}`}
                          style={{ fontFamily: "var(--font-mono)" }}
                        >
                          · {formatRemainingPercent(projected.remainingPercent)}
                        </span>
                        {linkedAccounts.length > 1 ? (
                          <span className="inline-flex items-center gap-1 text-[var(--accent-text)]">
                            <Link2 className="h-3 w-3" aria-hidden="true" />
                            +{linkedAccounts.length - 1}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </button>
                </li>
              );
            })}
          </ol>
        )}
      </section>
    </aside>
  );
}

export interface MobileQuickUpdateBarProps {
  accounts: AccountWithQuotas[];
  activePasteAccount: AccountWithQuotas | null;
  onSelectPasteTarget: (accountId: string) => void;
  onClearPasteTarget: () => void;
  onUploadFile: (file: Blob) => void;
  onSubmitText: (text: string) => void;
  busy?: boolean;
}

/**
 * Compact Quick Update strip rendered above the accounts list on mobile and tablet (<xl).
 */
export function MobileQuickUpdateBar({
  accounts,
  activePasteAccount,
  onSelectPasteTarget,
  onClearPasteTarget,
  onUploadFile,
  onSubmitText,
  busy = false,
}: MobileQuickUpdateBarProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [quickText, setQuickText] = useState("");
  const [dragActive, setDragActive] = useState(false);
  const hideEmails = useHideEmails();
  const hasText = quickText.trim().length > 0;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = quickText.trim();
    if (!trimmed || busy) {
      return;
    }
    onSubmitText(trimmed);
    setQuickText("");
  };

  const handlePaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const imageFile = extractImageFromClipboardData(event.clipboardData);
    if (imageFile) {
      event.preventDefault();
      onUploadFile(imageFile);
    }
  };

  return (
    <section
      aria-label="Quick update"
      onDragOver={(event) => {
        event.preventDefault();
        if (!dragActive) {
          setDragActive(true);
        }
      }}
      onDragLeave={() => setDragActive(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragActive(false);
        const file = event.dataTransfer.files?.[0];
        if (file && file.type.startsWith("image/")) {
          onUploadFile(file);
        }
      }}
      className={`rounded-xl border p-2.5 transition-colors xl:hidden ${
        dragActive
          ? "border-[var(--accent-border)] bg-[var(--accent-subtle)]"
          : "border-[var(--border-subtle)] bg-[var(--surface-card)]"
      }`}
    >
      <div className="mb-2 flex items-center justify-between gap-2 px-0.5">
        <span className="whitespace-nowrap text-xs font-semibold tracking-tight text-[var(--ink-primary)]">
          Quick Update
        </span>

        <div className="relative min-w-0 max-w-[180px]">
          <label htmlFor="mobile-paste-target-account-select" className="sr-only">
            Account to update
          </label>
          <select
            id="mobile-paste-target-account-select"
            value={activePasteAccount?.id ?? ""}
            onChange={(event) => {
              const nextId = event.target.value;
              if (!nextId) {
                onClearPasteTarget();
              } else {
                onSelectPasteTarget(nextId);
              }
            }}
            disabled={busy}
            className="h-9 w-full appearance-none truncate rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] pl-2.5 pr-7 text-[11px] font-medium text-[var(--ink-secondary)] transition-colors hover:border-[var(--border-strong)] focus:border-[var(--accent-ring)] focus:outline-none disabled:opacity-50"
          >
            <option value="">Auto-detect</option>
            {accounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.provider} · {resolveAccountDisplay(account, hideEmails).inlineLabel}
              </option>
            ))}
          </select>
          <ChevronDown
            className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ink-tertiary)]"
            aria-hidden="true"
          />
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-2">
        <label htmlFor="mobile-quick-paste-text-input" className="sr-only">
          Paste usage text or screenshot
        </label>
        <textarea
          id="mobile-quick-paste-text-input"
          rows={2}
          value={quickText}
          onChange={(event) => setQuickText(event.target.value)}
          onPaste={handlePaste}
          onKeyDown={(event) => {
            if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
              event.preventDefault();
              const trimmed = quickText.trim();
              if (trimmed && !busy) {
                onSubmitText(trimmed);
                setQuickText("");
              }
            }
          }}
          disabled={busy}
          placeholder="Paste usage text or screenshot…"
          className="w-full resize-none rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-2 text-xs leading-5 text-[var(--ink-primary)] placeholder:text-[var(--ink-tertiary)] focus:border-[var(--border-strong)] focus:outline-none disabled:opacity-50"
        />

        <div className="flex items-center justify-between gap-2">
          <input
            ref={fileInputRef}
            id="mobile-screenshot-upload-input"
            name="mobile-screenshot"
            type="file"
            accept="image/png,image/jpeg,image/webp,image/*"
            className="sr-only"
            aria-label="Upload usage screenshot"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) {
                onUploadFile(file);
                event.target.value = "";
              }
            }}
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={busy}
            title="Upload usage screenshot"
            aria-label="Upload usage screenshot"
            className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-3 text-xs font-medium text-[var(--ink-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <ImageUp className="h-3.5 w-3.5 text-[var(--accent-text)]" aria-hidden="true" />
            <span>Upload screenshot</span>
          </button>

          <button
            type="submit"
            disabled={busy || !hasText}
            aria-label="Apply pasted usage text"
            className={`inline-flex h-10 shrink-0 items-center justify-center gap-1 rounded-lg px-4 text-xs font-semibold transition-colors ${
              hasText && !busy
                ? "bg-[var(--accent-primary)] text-[var(--accent-ink)] hover:bg-[var(--accent-primary-hover)]"
                : "cursor-not-allowed border border-[var(--border-subtle)] bg-[var(--surface-inset)] text-[var(--ink-tertiary)]"
            }`}
          >
            <span>Apply</span>
            <CornerDownLeft className="h-3 w-3 opacity-75" aria-hidden="true" />
          </button>
        </div>
      </form>
    </section>
  );
}
