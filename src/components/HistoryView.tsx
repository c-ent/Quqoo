"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertOctagon,
  AlertTriangle,
  ArrowLeft,
  Camera,
  Clock,
  Database,
  Gauge,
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

export interface HistoryViewProps {
  initialSnapshots: SnapshotHistoryEntry[];
  initialAccounts: AccountRecord[];
  dbConfigured: boolean;
  initialAccountId?: string | null;
  initialSource?: HistorySnapshotSource | null;
  initialError?: string | null;
  initialNowIso: string;
}

const SOURCE_BADGE_CLASSES: Record<HistorySnapshotSource, string> = {
  screenshot:
    "border border-[var(--accent-primary)]/40 bg-[var(--surface-elevated)] text-[var(--accent-primary)]",
  manual:
    "border border-[var(--status-low)]/40 bg-[var(--status-low-bg)] text-[var(--status-low-ink)]",
  webhook:
    "border border-[var(--status-available)]/40 bg-[var(--status-available-bg)] text-[var(--status-available-ink)]",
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

async function readSnapshotsError(response: Response, fallback: string): Promise<string> {
  try {
    const payload = (await response.json()) as {
      error?: string;
      issues?: Array<{ message?: string }>;
    };
    if (payload.issues && payload.issues.length > 0) {
      const messages = payload.issues
        .map((issue) => issue.message)
        .filter((msg): msg is string => Boolean(msg));
      if (messages.length > 0) {
        return messages.join(" ");
      }
    }
    if (payload.error) {
      return payload.error;
    }
  } catch {
    // Ignore non-JSON error responses and fall back to default message.
  }
  return fallback;
}

export function HistoryView({
  initialSnapshots,
  initialAccounts,
  dbConfigured,
  initialAccountId = null,
  initialSource = null,
  initialError = null,
  initialNowIso,
}: HistoryViewProps) {
  const [snapshots, setSnapshots] = useState<SnapshotHistoryEntry[]>(() =>
    sortSnapshotsReverseChronological(initialSnapshots),
  );
  const [accountIdFilter, setAccountIdFilter] = useState<string>(initialAccountId ?? "");
  const [sourceFilter, setSourceFilter] = useState<string>(initialSource ?? "");
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(initialError);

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
          const message = await readSnapshotsError(response, "Unable to load snapshot history.");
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

  return (
    <main className="mx-auto flex min-h-screen max-w-6xl flex-col gap-6 px-4 py-8 sm:px-6">
      <header className="flex flex-col justify-between gap-4 border-b border-[var(--border-subtle)] pb-5 sm:flex-row sm:items-center">
        <div className="flex items-center gap-3">
          <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)]">
            <History className="h-6 w-6 text-[var(--accent-primary)]" aria-hidden="true" />
          </span>
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-[var(--ink-primary)]">
              Burn-Rate &amp; Limit-Hit History
            </h1>
            <p className="text-sm text-[var(--ink-secondary)]">
              Immutable reverse-chronological log of screenshot parses, manual limit hits, and
              webhook updates
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/"
            className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3.5 text-xs font-semibold text-[var(--ink-primary)] transition-colors hover:border-[var(--accent-primary)]"
          >
            <ArrowLeft className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
            <Gauge className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
            <span>Dashboard</span>
          </Link>

          <button
            type="button"
            onClick={() => void fetchSnapshots(accountIdFilter, sourceFilter)}
            disabled={!dbConfigured || loading}
            aria-label="Refresh snapshot history"
            className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-3.5 text-xs font-semibold text-[var(--ink-primary)] transition-colors hover:border-[var(--accent-primary)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin text-[var(--accent-primary)]" aria-hidden="true" />
            ) : (
              <RefreshCw className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
            )}
            <span>Refresh</span>
          </button>
        </div>
      </header>

      {!dbConfigured ? (
        <section
          role="status"
          className="rounded-xl border border-[var(--status-low)] bg-[var(--surface-card)] p-5"
        >
          <div className="flex items-start gap-3">
            <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-[var(--status-low-bg)] text-[var(--status-low-ink)]">
              <Database className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="space-y-1.5">
              <h2 className="text-sm font-semibold text-[var(--ink-primary)]">
                PostgreSQL database setup required
              </h2>
              <p className="text-sm text-[var(--ink-secondary)]">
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
          className="flex items-start gap-3 rounded-xl border border-[var(--status-cooling)] bg-[var(--status-cooling-bg)] px-4 py-3 text-sm text-[var(--status-cooling-ink)]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      ) : null}

      <section
        aria-label="History summary"
        className="grid grid-cols-2 gap-3 sm:grid-cols-4"
      >
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] px-4 py-3.5">
          <p className="text-xs font-medium text-[var(--ink-secondary)]">Logged snapshots</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-[var(--ink-primary)]">
            {summary.total}
          </p>
        </div>
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] px-4 py-3.5">
          <p className="text-xs font-medium text-[var(--ink-secondary)]">Limit hits (0 left)</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-[var(--status-cooling)]">
            {summary.limitHits}
          </p>
        </div>
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] px-4 py-3.5">
          <p className="text-xs font-medium text-[var(--ink-secondary)]">Screenshot parses</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-[var(--accent-primary)]">
            {summary.screenshotCount}
          </p>
        </div>
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] px-4 py-3.5">
          <p className="text-xs font-medium text-[var(--ink-secondary)]">Last 7 days</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-[var(--status-available)]">
            {summary.last7DaysCount}
          </p>
        </div>
      </section>

      <section
        aria-label="Snapshot filters"
        className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4"
      >
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="history-account-filter"
              className="text-xs font-medium text-[var(--ink-secondary)]"
            >
              Account
            </label>
            <select
              id="history-account-filter"
              value={accountIdFilter}
              disabled={!dbConfigured || loading}
              onChange={(event) => handleAccountFilterChange(event.target.value)}
              className="min-h-11 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-3 text-xs font-medium text-[var(--ink-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)] disabled:opacity-50"
            >
              <option value="">All accounts</option>
              {initialAccounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.provider} · {account.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="history-source-filter"
              className="text-xs font-medium text-[var(--ink-secondary)]"
            >
              Source
            </label>
            <select
              id="history-source-filter"
              value={sourceFilter}
              disabled={!dbConfigured || loading}
              onChange={(event) => handleSourceFilterChange(event.target.value)}
              className="min-h-11 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-3 text-xs font-medium text-[var(--ink-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)] disabled:opacity-50"
            >
              <option value="">All sources</option>
              {HISTORY_SNAPSHOT_SOURCES.map((source) => (
                <option key={source} value={source}>
                  {formatSnapshotSourceLabel(source)}
                </option>
              ))}
            </select>
          </div>

          {hasActiveFilter ? (
            <button
              type="button"
              onClick={handleResetFilters}
              disabled={loading}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-3 text-xs font-medium text-[var(--ink-primary)] transition-colors hover:border-[var(--accent-primary)] disabled:opacity-50"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              Clear filters
            </button>
          ) : null}
        </div>

        <p className="text-xs text-[var(--ink-secondary)]">
          Showing <span className="font-semibold tabular-nums text-[var(--ink-primary)]">{orderedSnapshots.length}</span>{" "}
          {orderedSnapshots.length === 1 ? "entry" : "entries"} (newest first; entries remain
          intact after meter resets)
        </p>
      </section>

      {orderedSnapshots.length === 0 ? (
        <section className="rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--surface-card)] p-8 text-center">
          <History className="mx-auto h-8 w-8 text-[var(--accent-primary)]" aria-hidden="true" />
          <h2 className="mt-3 text-base font-semibold text-[var(--ink-primary)]">
            {hasActiveFilter ? "No snapshots match the selected filter" : "No snapshot history logged yet"}
          </h2>
          <p className="mx-auto mt-1.5 max-w-lg text-sm text-[var(--ink-secondary)]">
            {hasActiveFilter
              ? "Try choosing another account or source, or clear filters to inspect all logged quota snapshots."
              : "Every confirmed Ctrl+V screenshot parse, manual Hit Limit click, and POST /api/usage webhook update appends an immutable snapshot here—and stays intact even after meters reset to Available."}
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            {hasActiveFilter ? (
              <button
                type="button"
                onClick={handleResetFilters}
                className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[var(--accent-primary)] px-4 text-sm font-semibold text-[var(--surface-canvas)] transition-opacity hover:opacity-90"
              >
                <X className="h-4 w-4" aria-hidden="true" />
                Clear filters
              </button>
            ) : (
              <Link
                href="/"
                className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[var(--accent-primary)] px-4 text-sm font-semibold text-[var(--surface-canvas)] transition-opacity hover:opacity-90"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                Back to Dashboard
              </Link>
            )}
          </div>
        </section>
      ) : (
        <section aria-label="Chronological snapshot log" className="space-y-3">
          <ul className="space-y-3">
            {orderedSnapshots.map((entry) => {
              const limitHit = isLimitHitSnapshot(entry);
              const loggedUtc = formatSnapshotUtcTimestamp(entry.logged_at) ?? entry.logged_at;
              const loggedAge = formatSnapshotRelativeAge(entry.logged_at, now);
              const resetsUtc = formatSnapshotUtcTimestamp(entry.resets_at);
              const parsedContext = extractParsedSnapshotContext(entry.raw_parsed_json);
              const accountDisplay = formatSnapshotAccountDisplay(entry);

              return (
                <li
                  key={entry.id}
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4 sm:p-5"
                >
                  <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                    <div className="min-w-0 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${SOURCE_BADGE_CLASSES[entry.source]}`}
                        >
                          {renderSourceIcon(entry.source)}
                          <span>{formatSnapshotSourceLabel(entry.source)}</span>
                        </span>

                        {limitHit ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--status-cooling-bg)] px-2.5 py-0.5 text-xs font-semibold text-[var(--status-cooling-ink)]">
                            <AlertOctagon className="h-3 w-3 shrink-0" aria-hidden="true" />
                            Limit Hit
                          </span>
                        ) : null}

                        {entry.quota_type ? (
                          <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-2 py-0.5 text-[11px] capitalize text-[var(--ink-secondary)]">
                            {entry.quota_type}
                          </span>
                        ) : null}

                        {loggedAge ? (
                          <span className="text-xs text-[var(--ink-secondary)]">{loggedAge}</span>
                        ) : null}
                      </div>

                      <div>
                        <h2 className="text-sm font-semibold text-[var(--ink-primary)] sm:text-base">
                          {accountDisplay}{" "}
                          <span className="font-normal text-[var(--ink-secondary)]">·</span>{" "}
                          <span>{entry.quota_name ?? "Quota meter"}</span>
                        </h2>
                        <p
                          className="mt-0.5 font-mono text-xs text-[var(--ink-secondary)]"
                          style={{ fontFamily: "var(--font-mono)" }}
                        >
                          quota_id: {entry.quota_id}
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-col items-start gap-1 sm:items-end">
                      <p className="text-xs font-medium text-[var(--ink-secondary)]">
                        Remaining value
                      </p>
                      <p
                        className={`font-mono text-base font-semibold tabular-nums ${
                          limitHit ? "text-[var(--status-cooling)]" : "text-[var(--ink-primary)]"
                        }`}
                        style={{ fontFamily: "var(--font-mono)" }}
                      >
                        {formatSnapshotRemainingValue(entry.remaining_value)}
                        {parsedContext?.maxValue !== null && parsedContext?.maxValue !== undefined
                          ? ` / ${formatSnapshotRemainingValue(parsedContext.maxValue)}`
                          : ""}
                        {parsedContext?.percentRemaining !== null &&
                        parsedContext?.percentRemaining !== undefined
                          ? ` (${Math.round(parsedContext.percentRemaining)}%)`
                          : ""}
                      </p>
                    </div>
                  </div>

                  <dl className="mt-3 grid grid-cols-1 gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-3.5 py-2.5 text-xs sm:grid-cols-3">
                    <div className="flex flex-col gap-0.5">
                      <dt className="text-[var(--ink-secondary)]">Logged at</dt>
                      <dd
                        className="font-mono tabular-nums text-[var(--ink-primary)]"
                        style={{ fontFamily: "var(--font-mono)" }}
                      >
                        {loggedUtc}
                      </dd>
                    </div>

                    <div className="flex flex-col gap-0.5">
                      <dt className="text-[var(--ink-secondary)]">Resets at</dt>
                      <dd
                        className="inline-flex items-center gap-1.5 font-mono tabular-nums text-[var(--ink-primary)]"
                        style={{ fontFamily: "var(--font-mono)" }}
                      >
                        {resetsUtc ? (
                          <>
                            <Clock className="h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />
                            <span>{resetsUtc}</span>
                          </>
                        ) : (
                          <span className="font-sans text-[var(--ink-secondary)]">
                            No reset scheduled
                          </span>
                        )}
                      </dd>
                    </div>

                    <div className="flex flex-col gap-0.5">
                      <dt className="text-[var(--ink-secondary)]">Source</dt>
                      <dd
                        className="font-mono text-[var(--ink-primary)]"
                        style={{ fontFamily: "var(--font-mono)" }}
                      >
                        {entry.source}
                        {parsedContext?.accountIdentifier
                          ? ` · ${parsedContext.accountIdentifier}`
                          : ""}
                      </dd>
                    </div>
                  </dl>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </main>
  );
}
