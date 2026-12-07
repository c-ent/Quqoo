"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Bell,
  BellRing,
  CheckCircle2,
  Crosshair,
  Database,
  Gauge,
  History,
  Layers,
  LayoutGrid,
  ListChecks,
  Loader2,
  Plus,
  X,
} from "lucide-react";
import type {
  AccountRecord,
  AccountWithQuotas,
  QuotaWithAccountIds,
} from "@/data/repository";
import { hasActiveRollingWindow, type QuotaAction } from "@/domain/actions";
import {
  findEligibleResetNotifications,
  type ResetNotificationSettings,
} from "@/domain/notifications";
import type { ParsedQuotaResult } from "@/domain/parse";
import { groupAccountsByProvider } from "@/domain/providers";
import {
  groupAccountsNextReady,
  groupQuotasByStatus,
  projectQuota,
  type NextReadyAccountBucket,
  type ProjectedQuota,
  type QuotaStatus,
} from "@/domain/quota";
import {
  formatLocalIsoTimestamp,
  resolvePasteTargetAccount,
  shouldHandleGlobalPaste,
} from "@/lib/clipboard-paste";
import { compressImageForParse, formatByteSize } from "@/lib/image-compress";
import {
  DEFAULT_RESET_NOTIFICATION_SETTINGS,
  dispatchBrowserResetNotification,
  loadResetNotificationSettings,
  saveResetNotificationSettings,
  triggerResetNotificationsClient,
} from "@/lib/notifications-client";
import {
  confirmParsedQuotaClient,
  submitScreenshotForParse,
} from "@/lib/parse-client";
import { AccountCard } from "./AccountCard";
import type { AccountFormSubmitValues } from "./AccountForm";
import { AccountModal } from "./AccountModal";
import { ConfirmDialog } from "./ConfirmDialog";
import { NotificationsModal } from "./NotificationsModal";
import {
  ParseConfirmToast,
  type ParseConfirmSubmitPayload,
} from "./ParseConfirmToast";
import { QuotaModal, type QuotaFormSubmitValues } from "./QuotaModal";

export interface AccountsWorkspaceProps {
  initialAccounts: AccountWithQuotas[];
  initialQuotas: QuotaWithAccountIds[];
  dbConfigured: boolean;
  initialError?: string | null;
  initialNowIso: string;
}

type EnrichedAccount = Omit<AccountWithQuotas, "quotas"> & {
  quotas: QuotaWithAccountIds[];
};

type PasteStatusState =
  | { phase: "idle" }
  | {
      phase: "processing";
      pasteId: number;
      step: "compressing" | "parsing";
      targetAccountId: string | null;
      targetLabel: string;
      targetSource: "selected" | "hovered" | "auto";
      capturedAt: string;
      compressionSummary?: string;
    }
  | {
      phase: "parsed";
      pasteId: number;
      targetAccountId: string | null;
      targetLabel: string;
      targetSource: "selected" | "hovered" | "auto";
      capturedAt: string;
      compressionSummary: string;
      parsed: ParsedQuotaResult;
    }
  | {
      phase: "error";
      pasteId: number;
      targetAccountId: string | null;
      targetLabel: string;
      targetSource: "selected" | "hovered" | "auto";
      capturedAt: string;
      compressionSummary?: string;
      code?: string;
      error: string;
      fallbackToManual: boolean;
    };

const SECTION_STYLE: Record<
  QuotaStatus,
  { badgeClass: string; borderClass: string }
> = {
  Available: {
    badgeClass: "bg-[var(--status-available-bg)] text-[var(--status-available-ink)]",
    borderClass: "border-[var(--status-available)]/40",
  },
  Low: {
    badgeClass: "bg-[var(--status-low-bg)] text-[var(--status-low-ink)]",
    borderClass: "border-[var(--status-low)]/40",
  },
  "Cooling Down": {
    badgeClass: "bg-[var(--status-cooling-bg)] text-[var(--status-cooling-ink)]",
    borderClass: "border-[var(--status-cooling)]/40",
  },
};

async function readApiError(response: Response, fallback: string): Promise<string> {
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
    // Ignore non-JSON response bodies and use fallback message.
  }
  return fallback;
}

export function AccountsWorkspace({
  initialAccounts,
  initialQuotas,
  dbConfigured,
  initialError = null,
  initialNowIso,
}: AccountsWorkspaceProps) {
  const router = useRouter();

  const [accounts, setAccounts] = useState<AccountWithQuotas[]>(initialAccounts);
  const [quotas, setQuotas] = useState<QuotaWithAccountIds[]>(initialQuotas);
  const [bannerError, setBannerError] = useState<string | null>(initialError);
  const [busy, setBusy] = useState(false);
  const [viewMode, setViewMode] = useState<"next-ready" | "by-provider">("next-ready");
  const [selectedPasteAccountId, setSelectedPasteAccountId] = useState<string | null>(null);
  const [hoveredPasteAccountId, setHoveredPasteAccountId] = useState<string | null>(null);
  const [pasteState, setPasteState] = useState<PasteStatusState>({ phase: "idle" });
  const [confirmToastError, setConfirmToastError] = useState<string | null>(null);
  const [notificationsModalOpen, setNotificationsModalOpen] = useState(false);
  const [notificationSettings, setNotificationSettings] = useState<ResetNotificationSettings>(
    DEFAULT_RESET_NOTIFICATION_SETTINGS,
  );
  const [notificationSettingsLoaded, setNotificationSettingsLoaded] = useState(false);
  const [resetAlertNotice, setResetAlertNotice] = useState<string | null>(null);
  const pasteSeqRef = useRef(0);
  const inFlightResetIdsRef = useRef<Set<string>>(new Set());
  const retryAfterByQuotaIdRef = useRef<Map<string, number>>(new Map());

  const [nowMs, setNowMs] = useState<number>(() => {
    const parsed = Date.parse(initialNowIso);
    return Number.isNaN(parsed) ? Date.now() : parsed;
  });

  useEffect(() => {
    const syncNow = () => setNowMs(Date.now());
    const timer = window.setInterval(syncNow, 1000);
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        syncNow();
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, []);

  const [accountModalState, setAccountModalState] = useState<{
    open: boolean;
    mode: "create" | "edit";
    account: AccountRecord | null;
    error: string | null;
  }>({
    open: false,
    mode: "create",
    account: null,
    error: null,
  });

  const [quotaModalState, setQuotaModalState] = useState<{
    open: boolean;
    mode: "create" | "edit";
    targetAccount: AccountWithQuotas | null;
    editingQuota: QuotaWithAccountIds | null;
    error: string | null;
  }>({
    open: false,
    mode: "create",
    targetAccount: null,
    editingQuota: null,
    error: null,
  });

  const [confirmState, setConfirmState] = useState<
    | { kind: "delete-account"; account: AccountWithQuotas }
    | { kind: "delete-quota"; quota: QuotaWithAccountIds }
    | {
        kind: "overwrite-rolling-window";
        account: AccountWithQuotas;
        quota: QuotaWithAccountIds;
        activeCountdown: string | null;
        activeResetIso: string;
      }
    | null
  >(null);

  const hasOpenDialog =
    accountModalState.open ||
    quotaModalState.open ||
    confirmState !== null ||
    notificationsModalOpen;
  const hasConfirmToastOpen =
    pasteState.phase === "parsed" || pasteState.phase === "error";

  useEffect(() => {
    setNotificationSettings(loadResetNotificationSettings());
    setNotificationSettingsLoaded(true);
  }, []);

  useEffect(() => {
    if (hasOpenDialog || hasConfirmToastOpen || !selectedPasteAccountId) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSelectedPasteAccountId(null);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [selectedPasteAccountId, hasOpenDialog, hasConfirmToastOpen]);

  useEffect(() => {
    const handleGlobalPaste = (event: ClipboardEvent) => {
      const decision = shouldHandleGlobalPaste({
        target: event.target,
        hasOpenDialog,
        clipboardData: event.clipboardData,
      });

      if (!decision.handle) {
        return;
      }

      event.preventDefault();

      const capturedAt = formatLocalIsoTimestamp(new Date());
      const resolvedTarget = resolvePasteTargetAccount({
        selectedAccountId: selectedPasteAccountId,
        hoveredAccountId: hoveredPasteAccountId,
        accounts,
      });

      const targetAccount = resolvedTarget.account;
      const targetAccountId = targetAccount?.id ?? null;
      const targetLabel = targetAccount
        ? `${targetAccount.provider} · ${targetAccount.label}`
        : "Auto-match";

      const requestSeq = pasteSeqRef.current + 1;
      pasteSeqRef.current = requestSeq;

      setConfirmToastError(null);
      setPasteState({
        phase: "processing",
        pasteId: requestSeq,
        step: "compressing",
        targetAccountId,
        targetLabel,
        targetSource: resolvedTarget.source,
        capturedAt,
      });

      void (async () => {
        let compressionSummary: string | undefined;
        try {
          const compressed = await compressImageForParse(decision.file);
          if (requestSeq !== pasteSeqRef.current) {
            return;
          }

          const shortMime = compressed.mimeType.replace("image/", "");
          compressionSummary = compressed.wasCompressed
            ? `${formatByteSize(compressed.originalBytes)} → ${formatByteSize(compressed.compressedBytes)} · ${compressed.width}×${compressed.height} (${shortMime})`
            : `${formatByteSize(compressed.compressedBytes)} · ${compressed.width}×${compressed.height} (${shortMime})`;

          setPasteState({
            phase: "processing",
            pasteId: requestSeq,
            step: "parsing",
            targetAccountId,
            targetLabel,
            targetSource: resolvedTarget.source,
            capturedAt,
            compressionSummary,
          });

          const result = await submitScreenshotForParse({
            image: compressed.blob,
            mimeType: compressed.mimeType,
            capturedAt,
            accountContext: targetAccount
              ? {
                  accountId: targetAccount.id,
                  accountLabel: targetAccount.label,
                  providerHint: targetAccount.provider,
                }
              : undefined,
          });

          if (requestSeq !== pasteSeqRef.current) {
            return;
          }

          if (!result.ok) {
            setPasteState({
              phase: "error",
              pasteId: requestSeq,
              targetAccountId,
              targetLabel,
              targetSource: resolvedTarget.source,
              capturedAt,
              compressionSummary,
              code: result.code,
              error: result.error,
              fallbackToManual: result.fallbackToManual,
            });
            return;
          }

          setPasteState({
            phase: "parsed",
            pasteId: requestSeq,
            targetAccountId,
            targetLabel,
            targetSource: resolvedTarget.source,
            capturedAt,
            compressionSummary,
            parsed: result.parsed,
          });
        } catch (error) {
          if (requestSeq !== pasteSeqRef.current) {
            return;
          }
          setPasteState({
            phase: "error",
            pasteId: requestSeq,
            targetAccountId,
            targetLabel,
            targetSource: resolvedTarget.source,
            capturedAt,
            compressionSummary,
            error:
              error instanceof Error
                ? error.message
                : "Unable to process pasted clipboard screenshot.",
            fallbackToManual: true,
          });
        }
      })();
    };

    window.addEventListener("paste", handleGlobalPaste);
    return () => window.removeEventListener("paste", handleGlobalPaste);
  }, [accounts, hasOpenDialog, hoveredPasteAccountId, selectedPasteAccountId]);

  const now = useMemo(() => new Date(nowMs), [nowMs]);

  const alertsEnabled =
    notificationSettings.browserEnabled || notificationSettings.webhookEnabled;

  useEffect(() => {
    if (!dbConfigured || !notificationSettingsLoaded || !alertsEnabled) {
      return;
    }

    const eligible = findEligibleResetNotifications(quotas, now);
    if (eligible.length === 0) {
      return;
    }

    const currentEpochMs = Date.now();
    const toTrigger = eligible
      .map((item) => item.meter.id)
      .filter((quotaId) => {
        if (inFlightResetIdsRef.current.has(quotaId)) {
          return false;
        }
        const retryAfter = retryAfterByQuotaIdRef.current.get(quotaId);
        return retryAfter === undefined || currentEpochMs >= retryAfter;
      });

    if (toTrigger.length === 0) {
      return;
    }

    for (const quotaId of toTrigger) {
      inFlightResetIdsRef.current.add(quotaId);
    }

    let cancelled = false;
    void (async () => {
      try {
        const result = await triggerResetNotificationsClient({
          quotaIds: toTrigger,
          webhookUrl: notificationSettings.webhookEnabled
            ? notificationSettings.webhookUrl
            : undefined,
        });

        if (!result.ok) {
          const backoffUntil = Date.now() + 30_000;
          for (const quotaId of toTrigger) {
            retryAfterByQuotaIdRef.current.set(quotaId, backoffUntil);
          }
          console.error("Reset notification dispatch failed:", result.error);
          return;
        }

        if (cancelled) {
          return;
        }

        const updatedQuotaMap = new Map<string, QuotaWithAccountIds>();
        const claimedSummaries: string[] = [];

        for (const item of result.data.results) {
          if (item.quota) {
            updatedQuotaMap.set(item.quota.id, item.quota);
          }

          if (item.claimed && item.notification) {
            retryAfterByQuotaIdRef.current.delete(item.quota_id);
            claimedSummaries.push(item.notification.summary);
            if (notificationSettings.browserEnabled) {
              dispatchBrowserResetNotification(
                item.notification.title,
                item.notification.body,
                { tag: `quqoo-reset-${item.quota_id}` },
              );
            }
          } else if (item.reason === "not_reset_yet") {
            retryAfterByQuotaIdRef.current.set(item.quota_id, Date.now() + 2000);
          } else if (item.reason === "not_found") {
            retryAfterByQuotaIdRef.current.set(item.quota_id, Date.now() + 30_000);
          } else {
            retryAfterByQuotaIdRef.current.delete(item.quota_id);
          }
        }

        if (updatedQuotaMap.size > 0) {
          setQuotas((prev) =>
            prev.map((quota) => updatedQuotaMap.get(quota.id) ?? quota),
          );
        }

        if (claimedSummaries.length > 0) {
          setResetAlertNotice(
            `Reset alert sent: ${claimedSummaries.join(", ")} ${
              claimedSummaries.length === 1 ? "is" : "are"
            } now Available.`,
          );
        }
      } finally {
        for (const quotaId of toTrigger) {
          inFlightResetIdsRef.current.delete(quotaId);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    alertsEnabled,
    dbConfigured,
    notificationSettings.browserEnabled,
    notificationSettings.webhookEnabled,
    notificationSettings.webhookUrl,
    notificationSettingsLoaded,
    now,
    quotas,
  ]);

  const handleSaveNotificationSettings = useCallback((nextSettings: ResetNotificationSettings) => {
    saveResetNotificationSettings(nextSettings);
    setNotificationSettings(nextSettings);
    retryAfterByQuotaIdRef.current.clear();
  }, []);

  const quotaById = useMemo(() => new Map(quotas.map((q) => [q.id, q])), [quotas]);
  const accountLabelById = useMemo(
    () => new Map(accounts.map((acc) => [acc.id, `${acc.provider} · ${acc.label}`])),
    [accounts],
  );
  const enrichedAccounts = useMemo<EnrichedAccount[]>(
    () =>
      accounts.map((account) => ({
        ...account,
        quotas: account.quotas.map(
          (meter) =>
            quotaById.get(meter.id) ?? {
              ...meter,
              account_ids: [account.id],
            },
        ),
      })),
    [accounts, quotaById],
  );

  const nextReady = useMemo(
    () => groupAccountsNextReady(enrichedAccounts, now),
    [enrichedAccounts, now],
  );
  const groupedMeters = useMemo(() => groupQuotasByStatus(quotas, now), [quotas, now]);
  const providerGroups = useMemo(
    () => groupAccountsByProvider(enrichedAccounts),
    [enrichedAccounts],
  );
  const sharedPoolCount = useMemo(
    () => quotas.filter((quota) => quota.account_ids.length > 1).length,
    [quotas],
  );
  const activePasteTarget = useMemo(
    () =>
      resolvePasteTargetAccount({
        selectedAccountId: selectedPasteAccountId,
        hoveredAccountId: hoveredPasteAccountId,
        accounts,
      }),
    [accounts, hoveredPasteAccountId, selectedPasteAccountId],
  );
  const activePasteAccount =
    activePasteTarget.source === "selected" ? activePasteTarget.account : null;
  const hoveredPasteAccount =
    activePasteTarget.source === "hovered" ? activePasteTarget.account : null;

  const handleCardHoverStart = useCallback((accountId: string) => {
    setHoveredPasteAccountId(accountId);
  }, []);

  const handleCardHoverEnd = useCallback((accountId: string) => {
    setHoveredPasteAccountId((prev) => (prev === accountId ? null : prev));
  }, []);

  const refreshData = useCallback(async () => {
    const [accountsRes, quotasRes] = await Promise.all([
      fetch("/api/accounts", { cache: "no-store" }),
      fetch("/api/quotas", { cache: "no-store" }),
    ]);

    if (!accountsRes.ok) {
      throw new Error(await readApiError(accountsRes, "Failed to reload accounts."));
    }
    if (!quotasRes.ok) {
      throw new Error(await readApiError(quotasRes, "Failed to reload quota meters."));
    }

    const accountsPayload = (await accountsRes.json()) as { accounts: AccountWithQuotas[] };
    const quotasPayload = (await quotasRes.json()) as { quotas: QuotaWithAccountIds[] };
    setAccounts(accountsPayload.accounts);
    setQuotas(quotasPayload.quotas);
    setNowMs(Date.now());
    router.refresh();
  }, [router]);

  const openCreateAccount = () => {
    setAccountModalState({
      open: true,
      mode: "create",
      account: null,
      error: null,
    });
  };

  const openEditAccount = (account: AccountWithQuotas) => {
    setAccountModalState({
      open: true,
      mode: "edit",
      account,
      error: null,
    });
  };

  const openCreateQuota = (account: AccountWithQuotas) => {
    setQuotaModalState({
      open: true,
      mode: "create",
      targetAccount: account,
      editingQuota: null,
      error: null,
    });
  };

  const openEditQuota = (account: AccountWithQuotas, quota: QuotaWithAccountIds) => {
    setQuotaModalState({
      open: true,
      mode: "edit",
      targetAccount: account,
      editingQuota: quota,
      error: null,
    });
  };

  const handleAccountSubmit = async (values: AccountFormSubmitValues) => {
    setBusy(true);
    setBannerError(null);
    try {
      const isEdit = accountModalState.mode === "edit" && accountModalState.account;
      const endpoint = isEdit
        ? `/api/accounts/${encodeURIComponent(accountModalState.account!.id)}`
        : "/api/accounts";
      const method = isEdit ? "PATCH" : "POST";

      const response = await fetch(endpoint, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
      });

      if (!response.ok) {
        const message = await readApiError(response, "Unable to save account.");
        setAccountModalState((prev) => ({ ...prev, error: message }));
        return;
      }

      await refreshData();
      setAccountModalState({
        open: false,
        mode: "create",
        account: null,
        error: null,
      });
    } catch (error) {
      setAccountModalState((prev) => ({
        ...prev,
        error: error instanceof Error ? error.message : "Unable to save account.",
      }));
    } finally {
      setBusy(false);
    }
  };

  const handleCreateQuota = async (values: QuotaFormSubmitValues) => {
    setBusy(true);
    setBannerError(null);
    try {
      const response = await fetch("/api/quotas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
      });

      if (!response.ok) {
        const message = await readApiError(response, "Unable to create quota meter.");
        setQuotaModalState((prev) => ({ ...prev, error: message }));
        return;
      }

      await refreshData();
      setQuotaModalState({
        open: false,
        mode: "create",
        targetAccount: null,
        editingQuota: null,
        error: null,
      });
    } catch (error) {
      setQuotaModalState((prev) => ({
        ...prev,
        error: error instanceof Error ? error.message : "Unable to create quota meter.",
      }));
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateQuota = async (quotaId: string, values: QuotaFormSubmitValues) => {
    setBusy(true);
    setBannerError(null);
    try {
      const response = await fetch(`/api/quotas/${encodeURIComponent(quotaId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: values.name,
          type: values.type,
          window_minutes: values.window_minutes,
          remaining_value: values.remaining_value,
          max_value: values.max_value,
          resets_at: values.resets_at,
        }),
      });

      if (!response.ok) {
        const message = await readApiError(response, "Unable to update quota meter.");
        setQuotaModalState((prev) => ({ ...prev, error: message }));
        return;
      }

      await refreshData();
      setQuotaModalState({
        open: false,
        mode: "create",
        targetAccount: null,
        editingQuota: null,
        error: null,
      });
    } catch (error) {
      setQuotaModalState((prev) => ({
        ...prev,
        error: error instanceof Error ? error.message : "Unable to update quota meter.",
      }));
    } finally {
      setBusy(false);
    }
  };

  const handleLinkExistingQuota = async (quotaId: string, accountId: string) => {
    setBusy(true);
    setBannerError(null);
    try {
      const response = await fetch(`/api/quotas/${encodeURIComponent(quotaId)}/accounts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ account_id: accountId }),
      });

      if (!response.ok) {
        const message = await readApiError(response, "Unable to link shared meter pool.");
        setQuotaModalState((prev) => ({ ...prev, error: message }));
        return;
      }

      await refreshData();
      setQuotaModalState({
        open: false,
        mode: "create",
        targetAccount: null,
        editingQuota: null,
        error: null,
      });
    } catch (error) {
      setQuotaModalState((prev) => ({
        ...prev,
        error: error instanceof Error ? error.message : "Unable to link shared meter pool.",
      }));
    } finally {
      setBusy(false);
    }
  };

  const handleUnlinkQuota = async (quotaId: string, accountId: string) => {
    setBusy(true);
    setBannerError(null);
    try {
      const response = await fetch(
        `/api/quotas/${encodeURIComponent(quotaId)}/accounts?account_id=${encodeURIComponent(accountId)}`,
        { method: "DELETE" },
      );

      if (!response.ok) {
        const message = await readApiError(response, "Unable to unlink account from pool.");
        setBannerError(message);
        return;
      }

      await refreshData();
    } catch (error) {
      setBannerError(
        error instanceof Error ? error.message : "Unable to unlink account from pool.",
      );
    } finally {
      setBusy(false);
    }
  };

  const executeQuotaAction = async (
    account: AccountWithQuotas,
    quota: QuotaWithAccountIds,
    action: QuotaAction,
    overwriteActiveWindow = false,
  ) => {
    setBusy(true);
    setBannerError(null);
    try {
      const response = await fetch(`/api/quotas/${encodeURIComponent(quota.id)}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          account_id: account.id,
          overwrite_active_window: overwriteActiveWindow,
        }),
      });

      if (response.status === 409) {
        const conflictPayload = (await response.json()) as {
          code?: string;
          active_resets_at?: string;
        };
        if (
          conflictPayload.code === "ACTIVE_WINDOW_CONFIRMATION_REQUIRED" &&
          conflictPayload.active_resets_at
        ) {
          const projected = projectQuota(
            { ...quota, resets_at: conflictPayload.active_resets_at },
            new Date(),
          );
          setConfirmState({
            kind: "overwrite-rolling-window",
            account,
            quota,
            activeCountdown: projected.countdown,
            activeResetIso: conflictPayload.active_resets_at,
          });
          return;
        }
      }

      if (!response.ok) {
        const message = await readApiError(response, "Unable to apply quota action.");
        setBannerError(message);
        return;
      }

      await refreshData();
      setConfirmState(null);
    } catch (error) {
      setBannerError(
        error instanceof Error ? error.message : "Unable to apply quota action.",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleStartSession = (
    account: AccountWithQuotas,
    projected: ProjectedQuota<QuotaWithAccountIds>,
  ) => {
    if (hasActiveRollingWindow(projected.meter, now) && projected.resetsAt) {
      setConfirmState({
        kind: "overwrite-rolling-window",
        account,
        quota: projected.meter,
        activeCountdown: projected.countdown,
        activeResetIso: projected.resetsAt.toISOString(),
      });
      return;
    }

    void executeQuotaAction(account, projected.meter, "start_session", false);
  };

  const handleHitLimit = (account: AccountWithQuotas, quota: QuotaWithAccountIds) => {
    void executeQuotaAction(account, quota, "hit_limit", false);
  };

  const handleConfirmParsedScreenshot = async (payload: ParseConfirmSubmitPayload) => {
    setBusy(true);
    setConfirmToastError(null);
    setBannerError(null);
    try {
      const result = await confirmParsedQuotaClient({
        quotaId: payload.quotaId,
        accountId: payload.accountId,
        remainingValue: payload.remainingValue,
        maxValue: payload.maxValue,
        resetsAt: payload.resetsAt,
        rawParsedJson: payload.rawParsedJson,
      });

      if (!result.ok) {
        setConfirmToastError(result.error);
        return;
      }

      await refreshData();
      setPasteState({ phase: "idle" });
      setConfirmToastError(null);
    } catch (error) {
      setConfirmToastError(
        error instanceof Error
          ? error.message
          : "Unable to save confirmed screenshot update.",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleCancelParsedScreenshot = useCallback(() => {
    setPasteState({ phase: "idle" });
    setConfirmToastError(null);
  }, []);

  const handleConfirmDialog = async () => {
    if (!confirmState) {
      return;
    }

    if (confirmState.kind === "overwrite-rolling-window") {
      await executeQuotaAction(
        confirmState.account,
        confirmState.quota,
        "start_session",
        true,
      );
      return;
    }

    setBusy(true);
    setBannerError(null);
    try {
      const endpoint =
        confirmState.kind === "delete-account"
          ? `/api/accounts/${encodeURIComponent(confirmState.account.id)}`
          : `/api/quotas/${encodeURIComponent(confirmState.quota.id)}`;

      const response = await fetch(endpoint, { method: "DELETE" });
      if (!response.ok) {
        const message = await readApiError(response, "Delete failed.");
        setBannerError(message);
        return;
      }

      if (
        confirmState.kind === "delete-account" &&
        confirmState.account.id === selectedPasteAccountId
      ) {
        setSelectedPasteAccountId(null);
      }

      await refreshData();
      setConfirmState(null);
    } catch (error) {
      setBannerError(error instanceof Error ? error.message : "Delete failed.");
    } finally {
      setBusy(false);
    }
  };

  const renderNextReadySection = (
    id: string,
    title: string,
    status: QuotaStatus,
    subtitle: string,
    buckets: NextReadyAccountBucket<EnrichedAccount, QuotaWithAccountIds>[],
    emptyLabel: string,
  ) => {
    const styles = SECTION_STYLE[status];
    const meterCount = buckets.reduce((sum, bucket) => sum + bucket.meters.length, 0);

    return (
      <section
        key={id}
        aria-labelledby={`next-ready-heading-${id}`}
        className="space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${styles.badgeClass}`}
            >
              {status}
            </span>
            <h2
              id={`next-ready-heading-${id}`}
              className="text-base font-semibold text-[var(--ink-primary)]"
            >
              {title}
            </h2>
            <span className="text-xs text-[var(--ink-secondary)]">{subtitle}</span>
          </div>
          <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--surface-card)] px-2.5 py-0.5 text-xs tabular-nums text-[var(--ink-secondary)]">
            {meterCount} {meterCount === 1 ? "meter" : "meters"} · {buckets.length}{" "}
            {buckets.length === 1 ? "card" : "cards"}
          </span>
        </div>

        {buckets.length === 0 ? (
          <div
            className={`rounded-xl border border-dashed bg-[var(--surface-card)] px-4 py-4 text-xs text-[var(--ink-secondary)] ${styles.borderClass}`}
          >
            {emptyLabel}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {buckets.map((bucket) => (
              <AccountCard
                key={`${id}-${bucket.account.id}`}
                account={bucket.account}
                projectedMeters={bucket.meters}
                accountLabelById={accountLabelById}
                isPasteTarget={activePasteAccount?.id === bucket.account.id}
                onSelectPasteTarget={setSelectedPasteAccountId}
                onClearPasteTarget={() => setSelectedPasteAccountId(null)}
                onHoverStart={handleCardHoverStart}
                onHoverEnd={handleCardHoverEnd}
                onEditAccount={openEditAccount}
                onDeleteAccount={(acc) =>
                  setConfirmState({ kind: "delete-account", account: acc })
                }
                onAddQuota={openCreateQuota}
                onEditQuota={openEditQuota}
                onUnlinkQuota={handleUnlinkQuota}
                onDeleteQuota={(quota) =>
                  setConfirmState({ kind: "delete-quota", quota })
                }
                onStartSession={handleStartSession}
                onHitLimit={handleHitLimit}
                busy={busy}
              />
            ))}
          </div>
        )}
      </section>
    );
  };

  return (
    <main className="mx-auto flex min-h-screen max-w-6xl flex-col gap-6 px-4 py-8 sm:px-6">
      <header className="flex flex-col justify-between gap-4 border-b border-[var(--border-subtle)] pb-5 sm:flex-row sm:items-center">
        <div className="flex items-center gap-3">
          <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)]">
            <Gauge className="h-6 w-6 text-[var(--accent-primary)]" aria-hidden="true" />
          </span>
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-[var(--ink-primary)]">
              Quqoo
            </h1>
            <p className="text-sm text-[var(--ink-secondary)]">
              Next Ready AI quota, rate-limit, and reset dashboard
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Dashboard view mode"
            className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] p-1"
          >
            <button
              type="button"
              onClick={() => setViewMode("next-ready")}
              aria-pressed={viewMode === "next-ready"}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition-colors ${
                viewMode === "next-ready"
                  ? "bg-[var(--surface-elevated)] text-[var(--ink-primary)]"
                  : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
              }`}
            >
              <ListChecks className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
              Next Ready
            </button>
            <button
              type="button"
              onClick={() => setViewMode("by-provider")}
              aria-pressed={viewMode === "by-provider"}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition-colors ${
                viewMode === "by-provider"
                  ? "bg-[var(--surface-elevated)] text-[var(--ink-primary)]"
                  : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
              }`}
            >
              <LayoutGrid className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
              By Provider
            </button>
          </div>

          <Link
            href="/history"
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3.5 text-xs font-semibold text-[var(--ink-primary)] transition-colors hover:border-[var(--accent-primary)]"
          >
            <History className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
            <span>History</span>
          </Link>

          <button
            type="button"
            onClick={() => setNotificationsModalOpen(true)}
            aria-label="Configure reset alerts and webhooks"
            className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3.5 text-xs font-semibold transition-colors ${
              alertsEnabled
                ? "border-[var(--status-available)]/60 bg-[var(--surface-card)] text-[var(--ink-primary)] hover:border-[var(--accent-primary)]"
                : "border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--ink-primary)] hover:border-[var(--accent-primary)]"
            }`}
          >
            {alertsEnabled ? (
              <BellRing className="h-4 w-4 text-[var(--status-available)]" aria-hidden="true" />
            ) : (
              <Bell className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
            )}
            <span>Alerts</span>
            {alertsEnabled ? (
              <span className="rounded-full bg-[var(--status-available-bg)] px-2 py-0.5 text-[10px] font-semibold text-[var(--status-available-ink)]">
                On
              </span>
            ) : null}
          </button>

          <button
            type="button"
            onClick={openCreateAccount}
            disabled={!dbConfigured || busy}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-[var(--accent-primary)] px-4 text-sm font-semibold text-[var(--surface-canvas)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add account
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
                Vercel project environment variables (Supabase or Neon PostgreSQL) and reload to
                create and persist accounts and shared quota pools.
              </p>
            </div>
          </div>
        </section>
      ) : null}

      {bannerError ? (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-[var(--status-cooling)] bg-[var(--status-cooling-bg)] px-4 py-3 text-sm text-[var(--status-cooling-ink)]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{bannerError}</span>
        </div>
      ) : null}

      {resetAlertNotice ? (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-xl border border-[var(--status-available)] bg-[var(--status-available-bg)] px-4 py-2.5 text-xs text-[var(--status-available-ink)]"
        >
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{resetAlertNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setResetAlertNotice(null)}
            aria-label="Dismiss reset alert notice"
            className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-[var(--status-available-ink)] transition-opacity hover:opacity-80"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      <section
        aria-label="Live quota summary"
        className="grid grid-cols-2 gap-3 sm:grid-cols-4"
      >
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] px-4 py-3.5">
          <p className="text-xs font-medium text-[var(--ink-secondary)]">Available</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-[var(--status-available)]">
            {groupedMeters.available.length}
          </p>
        </div>
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] px-4 py-3.5">
          <p className="text-xs font-medium text-[var(--ink-secondary)]">Low (&lt;20%)</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-[var(--status-low)]">
            {groupedMeters.low.length}
          </p>
        </div>
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] px-4 py-3.5">
          <p className="text-xs font-medium text-[var(--ink-secondary)]">Cooling Down</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-[var(--status-cooling)]">
            {groupedMeters.coolingDown.length}
          </p>
        </div>
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] px-4 py-3.5">
          <p className="text-xs font-medium text-[var(--ink-secondary)]">
            Accounts / Shared pools
          </p>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-[var(--ink-primary)]">
            {accounts.length} / {sharedPoolCount}
          </p>
        </div>
      </section>

      <div
        role="status"
        aria-live="polite"
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] px-4 py-2.5 text-xs"
      >
        <div className="flex items-center gap-2 text-[var(--ink-secondary)]">
          <Crosshair
            className="h-4 w-4 shrink-0 text-[var(--accent-primary)]"
            aria-hidden="true"
          />
          {activePasteAccount ? (
            <span>
              Active paste target:{" "}
              <strong className="font-semibold text-[var(--ink-primary)]">
                {activePasteAccount.provider} · {activePasteAccount.label}
              </strong>{" "}
              (press <kbd className="font-mono text-[var(--ink-primary)]">Ctrl+V</kbd> to parse,
              or <kbd className="font-mono text-[var(--ink-primary)]">Esc</kbd> to clear)
            </span>
          ) : hoveredPasteAccount ? (
            <span>
              Active paste target:{" "}
              <strong className="font-semibold text-[var(--ink-primary)]">
                Hover · {hoveredPasteAccount.provider} · {hoveredPasteAccount.label}
              </strong>{" "}
              (press <kbd className="font-mono text-[var(--ink-primary)]">Ctrl+V</kbd> to parse
              for this card)
            </span>
          ) : (
            <span>
              Active paste target:{" "}
              <strong className="font-semibold text-[var(--ink-primary)]">Auto-match</strong>{" "}
              (press <kbd className="font-mono text-[var(--ink-primary)]">Ctrl+V</kbd> anywhere
              {accounts.length > 0
                ? ", or click, focus, or hover a card to target it"
                : " to parse a screenshot"}
              )
            </span>
          )}
        </div>

        {activePasteAccount ? (
          <button
            type="button"
            onClick={() => setSelectedPasteAccountId(null)}
            aria-label="Clear active Ctrl+V paste target"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-3 text-xs font-medium text-[var(--ink-primary)] transition-colors hover:border-[var(--accent-primary)]"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            Clear target
          </button>
        ) : null}
      </div>

      {pasteState.phase === "processing" ? (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--accent-primary)]/50 bg-[var(--surface-card)] px-4 py-3 text-xs"
        >
          <div className="flex items-center gap-2.5">
            <Loader2
              className="h-4 w-4 shrink-0 animate-spin text-[var(--accent-primary)]"
              aria-hidden="true"
            />
            <div className="space-y-0.5">
              <p className="font-medium text-[var(--ink-primary)]">
                {pasteState.step === "compressing"
                  ? "Compressing clipboard screenshot..."
                  : "Parsing screenshot with Gemini Vision..."}
              </p>
              <p className="text-[var(--ink-secondary)]">
                Target: {pasteState.targetLabel}
                {pasteState.compressionSummary ? ` · ${pasteState.compressionSummary}` : ""}
              </p>
            </div>
          </div>
        </div>
      ) : null}

      {accounts.length === 0 ? (
        <section className="rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--surface-card)] p-8 text-center">
          <Layers className="mx-auto h-8 w-8 text-[var(--accent-primary)]" aria-hidden="true" />
          <h2 className="mt-3 text-base font-semibold text-[var(--ink-primary)]">
            No AI accounts added yet
          </h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-[var(--ink-secondary)]">
            Add accounts for Google AI Pro, Antigravity, Claude, ChatGPT, Gemini, GitHub
            Copilot, Cursor, or any custom provider, then attach individual or shared quota
            meters.
          </p>
          {dbConfigured ? (
            <button
              type="button"
              onClick={openCreateAccount}
              disabled={busy}
              className="mt-5 inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-[var(--accent-primary)] px-5 text-sm font-semibold text-[var(--surface-canvas)] transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add your first account
            </button>
          ) : null}
        </section>
      ) : viewMode === "next-ready" ? (
        <div className="space-y-8">
          {renderNextReadySection(
            "available",
            "Available",
            "Available",
            ">= 20% remaining or past reset time",
            nextReady.available,
            "No meters currently have >= 20% remaining.",
          )}

          {renderNextReadySection(
            "low",
            "Low (<20%)",
            "Low",
            "Sorted by soonest reset first",
            nextReady.low,
            "No meters are currently below 20% remaining.",
          )}

          {renderNextReadySection(
            "cooling-down",
            "Cooling Down",
            "Cooling Down",
            "Sorted by soonest reset first",
            nextReady.coolingDown,
            "No meters are currently cooling down.",
          )}

          {nextReady.unconfigured.length > 0 ? (
            <section
              aria-labelledby="next-ready-heading-unconfigured"
              className="space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-2.5 py-0.5 text-xs font-semibold text-[var(--ink-secondary)]">
                    Setup
                  </span>
                  <h2
                    id="next-ready-heading-unconfigured"
                    className="text-base font-semibold text-[var(--ink-primary)]"
                  >
                    Needs Meter Setup
                  </h2>
                  <span className="text-xs text-[var(--ink-secondary)]">
                    Accounts without an attached quota meter
                  </span>
                </div>
                <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--surface-card)] px-2.5 py-0.5 text-xs tabular-nums text-[var(--ink-secondary)]">
                  {nextReady.unconfigured.length}{" "}
                  {nextReady.unconfigured.length === 1 ? "account" : "accounts"}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {nextReady.unconfigured.map((account) => (
                  <AccountCard
                    key={`unconfigured-${account.id}`}
                    account={account}
                    projectedMeters={[]}
                    accountLabelById={accountLabelById}
                    isPasteTarget={activePasteAccount?.id === account.id}
                    onSelectPasteTarget={setSelectedPasteAccountId}
                    onClearPasteTarget={() => setSelectedPasteAccountId(null)}
                    onHoverStart={handleCardHoverStart}
                    onHoverEnd={handleCardHoverEnd}
                    onEditAccount={openEditAccount}
                    onDeleteAccount={(acc) =>
                      setConfirmState({ kind: "delete-account", account: acc })
                    }
                    onAddQuota={openCreateQuota}
                    onEditQuota={openEditQuota}
                    onUnlinkQuota={handleUnlinkQuota}
                    onDeleteQuota={(quota) =>
                      setConfirmState({ kind: "delete-quota", quota })
                    }
                    onStartSession={handleStartSession}
                    onHitLimit={handleHitLimit}
                    busy={busy}
                  />
                ))}
              </div>
            </section>
          ) : null}
        </div>
      ) : (
        <div className="space-y-8">
          {providerGroups.map((group) => (
            <section
              key={group.provider}
              aria-labelledby={`provider-heading-${group.provider}`}
              className="space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <h2
                  id={`provider-heading-${group.provider}`}
                  className="text-sm font-semibold uppercase tracking-wider text-[var(--ink-secondary)]"
                >
                  {group.provider}
                </h2>
                <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--surface-card)] px-2.5 py-0.5 text-xs tabular-nums text-[var(--ink-secondary)]">
                  {group.accounts.length}{" "}
                  {group.accounts.length === 1 ? "account" : "accounts"}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {group.accounts.map((account) => (
                  <AccountCard
                    key={account.id}
                    account={account}
                    projectedMeters={account.quotas.map((meter) => projectQuota(meter, now))}
                    accountLabelById={accountLabelById}
                    isPasteTarget={activePasteAccount?.id === account.id}
                    onSelectPasteTarget={setSelectedPasteAccountId}
                    onClearPasteTarget={() => setSelectedPasteAccountId(null)}
                    onHoverStart={handleCardHoverStart}
                    onHoverEnd={handleCardHoverEnd}
                    onEditAccount={openEditAccount}
                    onDeleteAccount={(acc) =>
                      setConfirmState({ kind: "delete-account", account: acc })
                    }
                    onAddQuota={openCreateQuota}
                    onEditQuota={openEditQuota}
                    onUnlinkQuota={handleUnlinkQuota}
                    onDeleteQuota={(quota) =>
                      setConfirmState({ kind: "delete-quota", quota })
                    }
                    onStartSession={handleStartSession}
                    onHitLimit={handleHitLimit}
                    busy={busy}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      <AccountModal
        open={accountModalState.open}
        mode={accountModalState.mode}
        initialAccount={accountModalState.account}
        availablePools={quotas}
        accountLabelById={accountLabelById}
        busy={busy}
        serverError={accountModalState.error}
        onSubmit={handleAccountSubmit}
        onClose={() =>
          setAccountModalState({
            open: false,
            mode: "create",
            account: null,
            error: null,
          })
        }
      />

      <QuotaModal
        key={`${quotaModalState.open}-${quotaModalState.mode}-${quotaModalState.targetAccount?.id ?? "none"}-${quotaModalState.editingQuota?.id ?? "new"}`}
        open={quotaModalState.open}
        mode={quotaModalState.mode}
        targetAccount={quotaModalState.targetAccount}
        editingQuota={quotaModalState.editingQuota}
        allAccounts={accounts}
        allQuotas={quotas}
        busy={busy}
        serverError={quotaModalState.error}
        onCreateQuota={handleCreateQuota}
        onUpdateQuota={handleUpdateQuota}
        onLinkExistingQuota={handleLinkExistingQuota}
        onClose={() =>
          setQuotaModalState({
            open: false,
            mode: "create",
            targetAccount: null,
            editingQuota: null,
            error: null,
          })
        }
      />

      <ConfirmDialog
        open={confirmState !== null}
        title={
          confirmState?.kind === "delete-account"
            ? `Delete account "${confirmState.account.label}"?`
            : confirmState?.kind === "delete-quota"
              ? `Delete meter "${confirmState.quota.name}"?`
              : confirmState?.kind === "overwrite-rolling-window"
                ? `Overwrite active window for "${confirmState.quota.name}"?`
                : ""
        }
        description={
          confirmState?.kind === "delete-account"
            ? "Deleting this account permanently removes its unshared quota meters and snapshot history. Any shared meter pools linked to other accounts will stay intact."
            : confirmState?.kind === "delete-quota" &&
                confirmState.quota.account_ids.length > 1
              ? `This meter is shared across ${confirmState.quota.account_ids.length} accounts. Deleting it removes it from all linked accounts and clears its snapshot history. Use Unlink instead if you only want to disconnect one account.`
              : confirmState?.kind === "overwrite-rolling-window"
                ? `A rolling countdown is already active${
                    confirmState.activeCountdown
                      ? ` (${confirmState.activeCountdown} remaining, resets ${confirmState.activeResetIso.replace("T", " ").slice(0, 16)} UTC)`
                      : ""
                  }. Starting a new session will replace that timer with a fresh window starting now${
                    confirmState.quota.account_ids.length > 1
                      ? ` across all ${confirmState.quota.account_ids.length} linked accounts`
                      : ""
                  }.`
                : "Deleting this quota meter permanently removes it and its snapshot history."
        }
        confirmLabel={
          confirmState?.kind === "delete-account"
            ? "Delete account"
            : confirmState?.kind === "overwrite-rolling-window"
              ? "Overwrite window"
              : "Delete meter"
        }
        busyLabel={
          confirmState?.kind === "overwrite-rolling-window"
            ? "Updating..."
            : "Deleting..."
        }
        tone={confirmState?.kind === "overwrite-rolling-window" ? "warning" : "danger"}
        busy={busy}
        onConfirm={handleConfirmDialog}
        onCancel={() => setConfirmState(null)}
      />

      <NotificationsModal
        key={notificationsModalOpen ? "notifications-open" : "notifications-closed"}
        open={notificationsModalOpen}
        initialSettings={notificationSettings}
        onSave={handleSaveNotificationSettings}
        onClose={() => setNotificationsModalOpen(false)}
      />

      {pasteState.phase === "parsed" || pasteState.phase === "error" ? (
        <ParseConfirmToast
          key={pasteState.pasteId}
          accounts={enrichedAccounts}
          targetedAccountId={pasteState.targetAccountId}
          targetLabel={pasteState.targetLabel}
          capturedAt={pasteState.capturedAt}
          compressionSummary={pasteState.compressionSummary}
          parsed={pasteState.phase === "parsed" ? pasteState.parsed : null}
          parseError={
            pasteState.phase === "error"
              ? { code: pasteState.code, error: pasteState.error }
              : null
          }
          now={now}
          busy={busy}
          hasModalOpen={hasOpenDialog}
          serverError={confirmToastError}
          onConfirm={handleConfirmParsedScreenshot}
          onCancel={handleCancelParsedScreenshot}
          onAddAccount={openCreateAccount}
          onAddMeter={openCreateQuota}
        />
      ) : null}
    </main>
  );
}
