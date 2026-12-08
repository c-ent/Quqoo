"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertOctagon,
  AlertTriangle,
  ArrowLeft,
  Camera,
  ChevronDown,
  Clock,
  Database,
  History,
  Loader2,
  MousePointerClick,
  RefreshCw,
  Webhook,
  X,
} from "lucide-react";
import type { AccountRecord, SnapshotHistoryEntry } from "@/data/repository";
import {
  HISTORY_SNAPSHOT_SOURCES,
  extractParsedSnapshotContext,
  formatSnapshotAccountDisplay,
  formatSnapshotRelativeAge,
  formatSnapshotRemainingValue,
  formatSnapshotSourceLabel,
  formatSnapshotUtcTimestamp,
  isLimitHitSnapshot,
  sortSnapshotsReverseChronological,
  summarizeSnapshotHistory,
  type HistorySnapshotSource,
} from "@/domain/history";
import { redactEmailText, resolveAccountDisplay } from "@/domain/privacy";
import { readApiError } from "@/lib/api-error";
import type { PublicUser } from "@/lib/auth";
import { readGuestWorkspace } from "@/lib/guest-store";
import { useHideEmails } from "@/lib/privacy-client";
import { AppShell } from "./AppShell";
import { AuthModal } from "./AuthGate";
import { HistoryListSkeleton } from "./LoadingSkeletons";
import { ProviderIcon } from "./ProviderIcon";

export interface HistoryViewProps {
  initialSnapshots: SnapshotHistoryEntry[];
  initialAccounts: AccountRecord[];
  dbConfigured: boolean;
  initialAccountId?: string | null;
  initialSource?: HistorySnapshotSource | null;
  initialError?: string | null;
  initialNowIso: string;
  initialUser?: PublicUser | null;
  isGuestMode?: boolean;
}

const SOURCE_BADGE_CLASSES: Record<HistorySnapshotSource, string> = {
  screenshot:
    "border border-[var(--accent-border)] bg-[var(--accent-subtle)] text-[var(--accent-text)]",
  manual:
    "border border-[var(--status-low-border)] bg-[var(--status-low-bg)] text-[var(--status-low-ink)]",
  webhook:
    "border border-[var(--status-available-border)] bg-[var(--status-available-bg)] text-[var(--status-available-ink)]",
};

function renderSourceIcon(source: HistorySnapshotSource) {
  switch (source) {
    case "screenshot":
      return <Camera className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case "manual":
      return <MousePointerClick className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case "webhook":
      return <Webhook className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
}

export function HistoryView({
  initialSnapshots,
  initialAccounts,
  dbConfigured,
  initialAccountId = null,
  initialSource = null,
  initialError = null,
  initialNowIso,
  initialUser = null,
  isGuestMode = false,
}: HistoryViewProps) {
  const [currentUser, setCurrentUser] = useState<PublicUser | null>(initialUser);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [snapshots, setSnapshots] = useState<SnapshotHistoryEntry[]>(() =>
    sortSnapshotsReverseChronological(initialSnapshots),
  );
  const [accountIdFilter, setAccountIdFilter] = useState<string>(initialAccountId ?? "");
  const [sourceFilter, setSourceFilter] = useState<string>(initialSource ?? "");
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(initialError);
  const hideEmails = useHideEmails();

  const accountById = useMemo(
    () => new Map(initialAccounts.map((acc) => [acc.id, acc])),
    [initialAccounts],
  );

  const [nowMs, setNowMs] = useState<number>(() => {
    const parsed = Date.parse(initialNowIso);
    return Number.isNaN(parsed) ? Date.now() : parsed;
  });

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const now = useMemo(() => new Date(nowMs), [nowMs]);

  const orderedSnapshots = useMemo(
    () => sortSnapshotsReverseChronological(snapshots),
    [snapshots],
  );
  const summary = useMemo(
    () => summarizeSnapshotHistory(orderedSnapshots, now),
    [orderedSnapshots, now],
  );

  const hasActiveFilter = accountIdFilter !== "" || sourceFilter !== "";

  const fetchSnapshots = useCallback(
    async (nextAccountId: string, nextSource: string) => {
      if (isGuestMode) {
        const guest = readGuestWorkspace();
        const filtered = guest.snapshots.filter((snap) => {
          if (nextAccountId && snap.account_id !== nextAccountId) {
            return false;
          }
          if (nextSource && snap.source !== nextSource) {
            return false;
          }
          return true;
        });
        setSnapshots(sortSnapshotsReverseChronological(filtered));
        setNowMs(Date.now());
        return;
      }

      if (!dbConfigured) {
        return;
      }

      setLoading(true);
      setErrorMessage(null);

      try {
        const params = new URLSearchParams();
        if (nextAccountId) {
          params.set("account_id", nextAccountId);
        }
        if (nextSource) {
          params.set("source", nextSource);
        }

        const query = params.toString();
        const url = query ? `/api/snapshots?${query}` : "/api/snapshots";

        const nextPageUrl = query ? `/history?${query}` : "/history";
        if (typeof window !== "undefined") {
          window.history.replaceState(null, "", nextPageUrl);
        }

        const response = await fetch(url, { cache: "no-store" });
        if (!response.ok) {
          const message = await readApiError(response, "Unable to load snapshot history.");
          setErrorMessage(message);
          return;
        }

        const payload = (await response.json()) as { snapshots: SnapshotHistoryEntry[] };
        setSnapshots(sortSnapshotsReverseChronological(payload.snapshots));
        setNowMs(Date.now());
      } catch (error) {
        setErrorMessage(
          error instanceof Error ? error.message : "Unable to load snapshot history.",
        );
      } finally {
        setLoading(false);
      }
    },
    [dbConfigured],
  );

  const handleAccountFilterChange = (nextAccountId: string) => {
    setAccountIdFilter(nextAccountId);
    void fetchSnapshots(nextAccountId, sourceFilter);
  };

  const handleSourceFilterChange = (nextSource: string) => {
    setSourceFilter(nextSource);
    void fetchSnapshots(accountIdFilter, nextSource);
  };

  const handleResetFilters = () => {
    setAccountIdFilter("");
    setSourceFilter("");
    void fetchSnapshots("", "");
  };

  const headerMeta = (
    <div
      aria-label="History summary"
      className="hidden flex-wrap items-center gap-3 md:flex"
    >
      <span className="font-mono text-xs tabular-nums text-[var(--ink-tertiary)]">
        {summary.total} {summary.total === 1 ? "snapshot" : "snapshots"} · {summary.last7DaysCount}{" "}
        in 7d
      </span>
      {summary.limitHits > 0 ? (
        <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-medium tabular-nums text-[var(--status-cooling-ink)]">
          <span className="h-1.5 w-1.5 rounded-full bg-[var(--status-cooling)]" aria-hidden="true" />
          {summary.limitHits} {summary.limitHits === 1 ? "limit hit" : "limit hits"}
        </span>
      ) : null}
    </div>
  );

  const headerActions = (
    <button
      type="button"
      onClick={() => void fetchSnapshots(accountIdFilter, sourceFilter)}
      disabled={!dbConfigured || loading}
      aria-label="Refresh snapshot history"
      className="inline-flex h-11 min-h-11 items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-3.5 text-xs font-medium text-[var(--ink-primary)] transition-colors hover:border-[var(--accent-border)] disabled:cursor-not-allowed disabled:opacity-50"
    >
      {loading ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent-text)]" aria-hidden="true" />
      ) : (
        <RefreshCw className="h-3.5 w-3.5 text-[var(--accent-text)]" aria-hidden="true" />
      )}
      <span>Refresh</span>
    </button>
  );

  return (
    <AppShell
      activeRoute="history"
      title="History"
      headerMeta={headerMeta}
      headerActions={headerActions}
      currentUser={currentUser}
      onUserUpdated={setCurrentUser}
      isGuestMode={isGuestMode}
      onOpenAuthModal={() => setAuthModalOpen(true)}
    >
      <div className="space-y-4">
        {!dbConfigured ? (
          <section
            role="status"
            className="rounded-lg border border-[var(--status-low-border)] bg-[var(--surface-card)] p-4"
          >
            <div className="flex items-start gap-3">
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-[var(--status-low-bg)] text-[var(--status-low-ink)]">
                <Database className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="space-y-1">
                <h2 className="text-sm font-semibold text-[var(--ink-primary)]">
                  PostgreSQL database setup required
                </h2>
                <p className="text-xs leading-relaxed text-[var(--ink-secondary)]">
                  Set <code className="font-mono text-[var(--ink-primary)]">DATABASE_URL</code> in
                  your <code className="font-mono text-[var(--ink-primary)]">.env</code> file or
                  Vercel project environment variables to store and query snapshot history logs.
                </p>
              </div>
            </div>
          </section>
        ) : null}

        {errorMessage ? (
          <div
            role="alert"
            className="flex items-start gap-3 rounded-lg border border-[var(--status-cooling-border)] bg-[var(--status-cooling-bg)] px-4 py-3 text-xs text-[var(--status-cooling-ink)]"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
        ) : null}

        {orderedSnapshots.length > 0 ? (
          <section
            aria-label="Snapshot cadence and capture sources"
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] px-5 py-3.5"
          >
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
                <div className="flex items-baseline gap-1.5">
                  <span className="text-[var(--ink-tertiary)]">Logged</span>
                  <span
                    className="font-mono text-sm font-semibold tabular-nums text-[var(--ink-primary)]"
                    style={{ fontFamily: "var(--font-mono)" }}
                  >
                    {summary.total}
                  </span>
                </div>
                <div className="flex items-baseline gap-1.5">
                  <span className="text-[var(--ink-tertiary)]">24h</span>
                  <span
                    className="font-mono text-sm font-semibold tabular-nums text-[var(--ink-primary)]"
                    style={{ fontFamily: "var(--font-mono)" }}
                  >
                    {summary.last24HoursCount}
                  </span>
                </div>
                <div className="flex items-baseline gap-1.5">
                  <span className="text-[var(--ink-tertiary)]">7d</span>
                  <span
                    className="font-mono text-sm font-semibold tabular-nums text-[var(--ink-primary)]"
                    style={{ fontFamily: "var(--font-mono)" }}
                  >
                    {summary.last7DaysCount}
                  </span>
                </div>
                <div className="flex items-baseline gap-1.5">
                  <span className="text-[var(--ink-tertiary)]">Limit hits</span>
                  <span
                    className={`font-mono text-sm font-semibold tabular-nums ${
                      summary.limitHits > 0
                        ? "text-[var(--status-cooling-ink)]"
                        : "text-[var(--ink-primary)]"
                    }`}
                    style={{ fontFamily: "var(--font-mono)" }}
                  >
                    {summary.limitHits}
                  </span>
                </div>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4 lg:min-w-[340px]">
                <div
                  aria-hidden="true"
                  className="flex h-1.5 flex-1 gap-0.5 overflow-hidden rounded-full bg-[var(--surface-inset)]"
                >
                  {summary.screenshotCount > 0 ? (
                    <span
                      style={{
                        width: `${(summary.screenshotCount / summary.total) * 100}%`,
                        backgroundColor: "var(--accent-text)",
                      }}
                      className="h-full rounded-full"
                    />
                  ) : null}
                  {summary.manualCount > 0 ? (
                    <span
                      style={{
                        width: `${(summary.manualCount / summary.total) * 100}%`,
                        backgroundColor: "var(--status-low)",
                      }}
                      className="h-full rounded-full"
                    />
                  ) : null}
                  {summary.webhookCount > 0 ? (
                    <span
                      style={{
                        width: `${(summary.webhookCount / summary.total) * 100}%`,
                        backgroundColor: "var(--status-available)",
                      }}
                      className="h-full rounded-full"
                    />
                  ) : null}
                </div>

                <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums">
                  <button
                    type="button"
                    disabled={!dbConfigured || loading}
                    onClick={() =>
                      handleSourceFilterChange(sourceFilter === "screenshot" ? "" : "screenshot")
                    }
                    className={`inline-flex min-h-11 items-center gap-1.5 rounded-md border px-2 text-[11px] transition-colors ${
                      sourceFilter === "screenshot"
                        ? "border-[var(--accent-border)] bg-[var(--accent-subtle)] text-[var(--accent-text)]"
                        : "border-transparent text-[var(--ink-secondary)] hover:border-[var(--border-subtle)] hover:bg-[var(--surface-elevated)]"
                    }`}
                  >
                    <span className="h-2 w-2 rounded-full bg-[var(--accent-text)]" aria-hidden="true" />
                    <span>Screenshot {summary.screenshotCount}</span>
                  </button>
                  <button
                    type="button"
                    disabled={!dbConfigured || loading}
                    onClick={() =>
                      handleSourceFilterChange(sourceFilter === "manual" ? "" : "manual")
                    }
                    className={`inline-flex min-h-11 items-center gap-1.5 rounded-md border px-2 text-[11px] transition-colors ${
                      sourceFilter === "manual"
                        ? "border-[var(--status-low-border)] bg-[var(--status-low-bg)] text-[var(--status-low-ink)]"
                        : "border-transparent text-[var(--ink-secondary)] hover:border-[var(--border-subtle)] hover:bg-[var(--surface-elevated)]"
                    }`}
                  >
                    <span className="h-2 w-2 rounded-full bg-[var(--status-low)]" aria-hidden="true" />
                    <span>Manual {summary.manualCount}</span>
                  </button>
                  <button
                    type="button"
                    disabled={!dbConfigured || loading}
                    onClick={() =>
                      handleSourceFilterChange(sourceFilter === "webhook" ? "" : "webhook")
                    }
                    className={`inline-flex min-h-11 items-center gap-1.5 rounded-md border px-2 text-[11px] transition-colors ${
                      sourceFilter === "webhook"
                        ? "border-[var(--status-available-border)] bg-[var(--status-available-bg)] text-[var(--status-available-ink)]"
                        : "border-transparent text-[var(--ink-secondary)] hover:border-[var(--border-subtle)] hover:bg-[var(--surface-elevated)]"
                    }`}
                  >
                    <span className="h-2 w-2 rounded-full bg-[var(--status-available)]" aria-hidden="true" />
                    <span>Webhook {summary.webhookCount}</span>
                  </button>
                </div>
              </div>
            </div>
          </section>
        ) : null}

        <section
          aria-label="Chronological snapshot ledger"
          className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)]"
        >
          {/* Filter bar */}
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[var(--border-subtle)] px-4 py-3">
            <div className="flex flex-wrap items-end gap-3">
              <div className="flex flex-col gap-1">
                <label
                  htmlFor="history-account-filter"
                  className="text-[11px] font-medium uppercase tracking-wider text-[var(--ink-tertiary)]"
                >
                  Account
                </label>
                <div className="relative">
                  <select
                    id="history-account-filter"
                    name="account_id"
                    value={accountIdFilter}
                    disabled={!dbConfigured || loading}
                    onChange={(event) => handleAccountFilterChange(event.target.value)}
                    className="min-h-11 appearance-none rounded-md border border-[var(--border-subtle)] bg-[var(--surface-inset)] pl-3 pr-8 text-xs font-medium text-[var(--ink-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-ring)] disabled:opacity-50"
                  >
                    <option value="">All accounts</option>
                    {initialAccounts.map((account) => (
                      <option key={account.id} value={account.id}>
                        {account.provider} · {resolveAccountDisplay(account, hideEmails).inlineLabel}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ink-tertiary)]"
                    aria-hidden="true"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <label
                  htmlFor="history-source-filter"
                  className="text-[11px] font-medium uppercase tracking-wider text-[var(--ink-tertiary)]"
                >
                  Source
                </label>
                <div className="relative">
                  <select
                    id="history-source-filter"
                    name="source"
                    value={sourceFilter}
                    disabled={!dbConfigured || loading}
                    onChange={(event) => handleSourceFilterChange(event.target.value)}
                    className="min-h-11 appearance-none rounded-md border border-[var(--border-subtle)] bg-[var(--surface-inset)] pl-3 pr-8 text-xs font-medium text-[var(--ink-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-ring)] disabled:opacity-50"
                  >
                    <option value="">All sources</option>
                    {HISTORY_SNAPSHOT_SOURCES.map((source) => (
                      <option key={source} value={source}>
                        {formatSnapshotSourceLabel(source)}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ink-tertiary)]"
                    aria-hidden="true"
                  />
                </div>
              </div>

              {hasActiveFilter ? (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  disabled={loading}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 text-xs font-medium text-[var(--ink-primary)] transition-colors hover:border-[var(--accent-border)] disabled:opacity-50"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                  Clear filters
                </button>
              ) : null}
            </div>

            <p className="text-xs text-[var(--ink-tertiary)]">
              <span className="font-semibold tabular-nums text-[var(--ink-primary)]">
                {orderedSnapshots.length}
              </span>{" "}
              {orderedSnapshots.length === 1 ? "entry" : "entries"} · newest first
            </p>
          </div>

          {loading ? (
            <HistoryListSkeleton />
          ) : orderedSnapshots.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <span className="mx-auto inline-flex h-10 w-10 items-center justify-center rounded-lg bg-[var(--surface-elevated)] text-[var(--accent-text)]">
                <History className="h-5 w-5" aria-hidden="true" />
              </span>
              <h2 className="mt-3.5 text-sm font-semibold text-[var(--ink-primary)]">
                {hasActiveFilter
                  ? "No updates match your filter"
                  : "No usage updates logged yet"}
              </h2>
              <p className="mx-auto mt-1.5 max-w-[54ch] text-xs leading-relaxed text-[var(--ink-secondary)]">
                {hasActiveFilter
                  ? "Try choosing another account or source, or clear filters to see everything."
                  : "Every confirmed screenshot paste (Ctrl+V), Hit limit click, and webhook update is saved here."}
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                {hasActiveFilter ? (
                  <button
                    type="button"
                    onClick={handleResetFilters}
                    className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-primary-hover)]"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                    Clear filters
                  </button>
                ) : (
                  <Link
                    href="/"
                    className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-primary-hover)]"
                  >
                    <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                    Back to Accounts
                  </Link>
                )}
              </div>
            </div>
          ) : (
            <div>
              {/* Ledger column header */}
              <div
                aria-hidden="true"
                className="hidden border-b border-[var(--border-subtle)] bg-[var(--surface-inset)]/70 px-4 py-2 text-[11px] font-medium uppercase tracking-wider text-[var(--ink-tertiary)] lg:grid lg:grid-cols-[minmax(160px,0.9fr)_minmax(130px,0.75fr)_minmax(210px,1.4fr)_minmax(140px,0.9fr)_minmax(160px,1fr)] lg:items-center lg:gap-3"
              >
                <span>Logged</span>
                <span>Source</span>
                <span>Account &amp; Meter</span>
                <span>Remaining</span>
                <span>Reset Window</span>
              </div>

              <ul className="divide-y divide-[var(--border-subtle)]">
                {orderedSnapshots.map((entry) => {
                  const limitHit = isLimitHitSnapshot(entry);
                  const loggedUtc = formatSnapshotUtcTimestamp(entry.logged_at) ?? entry.logged_at;
                  const loggedAge = formatSnapshotRelativeAge(entry.logged_at, now);
                  const resetsUtc = formatSnapshotUtcTimestamp(entry.resets_at);
                  const parsedContext = extractParsedSnapshotContext(entry.raw_parsed_json);
                  const matchedAccount = entry.account_id
                    ? accountById.get(entry.account_id)
                    : undefined;
                  const resolvedAccountLabel = matchedAccount
                    ? resolveAccountDisplay(matchedAccount, hideEmails).inlineLabel
                    : entry.account_label
                      ? (redactEmailText(entry.account_label, hideEmails) ?? entry.account_label)
                      : null;
                  const accountDisplay = formatSnapshotAccountDisplay({
                    account_id: entry.account_id,
                    account_provider: entry.account_provider,
                    account_label: resolvedAccountLabel,
                  });
                  const visibleAccountIdentifier = parsedContext?.accountIdentifier
                    ? redactEmailText(parsedContext.accountIdentifier, hideEmails, "")
                    : null;
                  const computedPercent =
                    parsedContext?.maxValue !== null &&
                    parsedContext?.maxValue !== undefined &&
                    parsedContext.maxValue > 0
                      ? Math.min(
                          100,
                          Math.max(
                            0,
                            Math.round((entry.remaining_value / parsedContext.maxValue) * 100),
                          ),
                        )
                      : parsedContext?.percentRemaining !== null &&
                          parsedContext?.percentRemaining !== undefined
                        ? Math.round(parsedContext.percentRemaining)
                        : null;

                  return (
                    <li
                      key={entry.id}
                      className="grid grid-cols-1 items-center gap-2.5 px-4 py-3 text-xs transition-colors hover:bg-[var(--surface-elevated)]/40 lg:grid-cols-[minmax(160px,0.9fr)_minmax(130px,0.75fr)_minmax(210px,1.4fr)_minmax(140px,0.9fr)_minmax(160px,1fr)] lg:gap-3"
                    >
                      {/* Col 1: Logged time */}
                      <div className="space-y-0.5">
                        <div className="font-medium text-[var(--ink-primary)]">
                          {loggedAge ?? loggedUtc}
                        </div>
                        <div
                          className="font-mono text-[11px] tabular-nums text-[var(--ink-tertiary)]"
                          style={{ fontFamily: "var(--font-mono)" }}
                        >
                          {loggedUtc}
                        </div>
                      </div>

                      {/* Col 2: Source & limit-hit indicator */}
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold ${SOURCE_BADGE_CLASSES[entry.source]}`}
                        >
                          {renderSourceIcon(entry.source)}
                          <span>{formatSnapshotSourceLabel(entry.source)}</span>
                        </span>

                        {limitHit ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-[var(--status-cooling-border)] bg-[var(--status-cooling-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--status-cooling-ink)]">
                            <AlertOctagon className="h-3 w-3 shrink-0" aria-hidden="true" />
                            Limit
                          </span>
                        ) : null}
                      </div>

                      {/* Col 3: Account & Meter */}
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex min-w-0 items-center gap-1.5 font-semibold text-[var(--ink-primary)]">
                          {entry.account_provider ? (
                            <ProviderIcon
                              provider={entry.account_provider}
                              className="h-3.5 w-3.5 shrink-0 text-[var(--ink-secondary)]"
                            />
                          ) : null}
                          <span className="truncate">{accountDisplay}</span>
                        </div>
                        <div className="flex min-w-0 items-center gap-1.5 text-[11px] text-[var(--ink-secondary)]">
                          <span className="truncate">{entry.quota_name ?? "Quota meter"}</span>
                          {entry.quota_type ? (
                            <span className="shrink-0 capitalize text-[var(--ink-tertiary)]">
                              · {entry.quota_type}
                            </span>
                          ) : null}
                          {visibleAccountIdentifier ? (
                            <span className="truncate text-[var(--ink-tertiary)]">
                              · {visibleAccountIdentifier}
                            </span>
                          ) : null}
                        </div>
                      </div>

                      {/* Col 4: Remaining value */}
                      <div
                        className={`font-mono text-sm font-semibold tabular-nums ${
                          limitHit
                            ? "text-[var(--status-cooling-ink)]"
                            : "text-[var(--ink-primary)]"
                        }`}
                        style={{ fontFamily: "var(--font-mono)" }}
                      >
                        {formatSnapshotRemainingValue(entry.remaining_value)}
                        {parsedContext?.maxValue !== null && parsedContext?.maxValue !== undefined
                          ? ` / ${formatSnapshotRemainingValue(parsedContext.maxValue)}`
                          : ""}
                        {computedPercent !== null ? ` (${computedPercent}%)` : ""}
                      </div>

                      {/* Col 5: Resets at */}
                      <div>
                        {resetsUtc ? (
                          <span
                            className="inline-flex items-center gap-1.5 font-mono text-[11px] tabular-nums text-[var(--ink-secondary)]"
                            style={{ fontFamily: "var(--font-mono)" }}
                          >
                            <Clock
                              className="h-3.5 w-3.5 shrink-0 text-[var(--accent-text)]"
                              aria-hidden="true"
                            />
                            <span>{resetsUtc}</span>
                          </span>
                        ) : (
                          <span className="text-[11px] text-[var(--ink-tertiary)]">
                            No reset scheduled
                          </span>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </section>
      </div>

      <AuthModal
        open={authModalOpen}
        initialMode="signup"
        guestItemCount={
          isGuestMode && authModalOpen
            ? readGuestWorkspace().accounts.length + readGuestWorkspace().quotas.length
            : 0
        }
        onClose={() => setAuthModalOpen(false)}
      />
    </AppShell>
  );
}
