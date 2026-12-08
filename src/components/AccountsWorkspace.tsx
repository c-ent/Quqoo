"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Layers,
  LayoutGrid,
  ListChecks,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import type {
  AccountRecord,
  AccountWithQuotas,
  QuotaWithAccountIds,
} from "@/data/repository";
import { applyQuotaAction, type QuotaAction } from "@/domain/actions";
import {
  findEligibleResetNotifications,
  type ResetNotificationSettings,
} from "@/domain/notifications";
import { inferWindowMinutesForMeter, type ParsedQuotaResult } from "@/domain/parse";
import { redactEmailText, resolveAccountDisplay } from "@/domain/privacy";
import {
  groupAccountsByProvider,
  scopeAccountsAndQuotasByProvider,
} from "@/domain/providers";
import {
  applyMeterHierarchyToBuckets,
  groupAccountsNextReady,
  projectQuota,
  sortProjectedMetersByHierarchy,
  type NextReadyAccountBucket,
  type QuotaStatus,
} from "@/domain/quota";
import { readApiError } from "@/lib/api-error";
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
  submitParsedMeterBatchClient,
  submitScreenshotForParse,
  submitTextForParse,
} from "@/lib/parse-client";
import { useHideEmails } from "@/lib/privacy-client";
import { AccountCard, FLEET_MATRIX_GRID_CLASSES } from "./AccountCard";
import type { AccountFormSubmitValues } from "./AccountForm";
import { AccountModal } from "./AccountModal";
import { AppShell } from "./AppShell";
import { ConfirmDialog } from "./ConfirmDialog";
import { NotificationsModal } from "./NotificationsModal";
import {
  ParseConfirmToast,
  type ParseConfirmCreateAccountPayload,
  type ParseConfirmSubmitPayload,
} from "./ParseConfirmToast";
import { QuotaModal, type QuotaFormSubmitValues } from "./QuotaModal";
import type { PublicUser } from "@/lib/auth";
import {
  appendGuestSnapshot,
  createGuestId,
  readGuestWorkspace,
  rebuildAccountsWithQuotas,
  writeGuestWorkspace,
  type GuestWorkspaceData,
} from "@/lib/guest-store";
import { AuthModal } from "./AuthGate";
import { ProviderIcon } from "./ProviderIcon";
import { MobileQuickUpdateBar, ResetTimeline } from "./ResetTimeline";
import { ScreenshotPasteModal } from "./ScreenshotPasteModal";

export interface AccountsWorkspaceProps {
  initialAccounts: AccountWithQuotas[];
  initialQuotas: QuotaWithAccountIds[];
  dbConfigured: boolean;
  initialError?: string | null;
  initialNowIso: string;
  initialUser?: PublicUser | null;
  isGuestMode?: boolean;
}

type EnrichedAccount = Omit<AccountWithQuotas, "quotas"> & {
  quotas: QuotaWithAccountIds[];
};

type StatusFilter = "all" | QuotaStatus | "unconfigured";

type PasteStatusState =
  | { phase: "idle" }
  | {
      phase: "processing";
      pasteId: number;
      step: "compressing" | "vision" | "ocr" | "parsing";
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
      compressionSummary?: string;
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

const SECTION_STYLE: Record<QuotaStatus, { dotClass: string }> = {
  Available: {
    dotClass: "bg-[var(--status-available)]",
  },
  Low: {
    dotClass: "bg-[var(--status-low)]",
  },
  "Cooling Down": {
    dotClass: "bg-[var(--status-cooling)]",
  },
};

export function AccountsWorkspace({
  initialAccounts,
  initialQuotas,
  dbConfigured,
  initialError = null,
  initialNowIso,
  initialUser = null,
  isGuestMode = false,
}: AccountsWorkspaceProps) {
  const router = useRouter();

  const [currentUser, setCurrentUser] = useState<PublicUser | null>(initialUser);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [accounts, setAccounts] = useState<AccountWithQuotas[]>(initialAccounts);
  const [quotas, setQuotas] = useState<QuotaWithAccountIds[]>(initialQuotas);
  const [bannerError, setBannerError] = useState<string | null>(initialError);
  const [busy, setBusy] = useState(false);
  const [viewMode, setViewMode] = useState<"next-ready" | "by-provider">("by-provider");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [providerFilter, setProviderFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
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
  const hideEmails = useHideEmails();
  const pasteSeqRef = useRef(0);
  const emptyUploadInputRef = useRef<HTMLInputElement | null>(null);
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
    | { kind: "delete-account"; account: AccountWithQuotas; error?: string | null }
    | { kind: "delete-quota"; quota: QuotaWithAccountIds; error?: string | null }
    | null
  >(null);
  const [screenshotModalAccount, setScreenshotModalAccount] =
    useState<AccountWithQuotas | null>(null);

  const hasOpenDialog =
    accountModalState.open ||
    quotaModalState.open ||
    confirmState !== null ||
    notificationsModalOpen ||
    screenshotModalAccount !== null;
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

  const processScreenshotFile = useCallback(
    (file: Blob, overrideAccount?: AccountWithQuotas | null) => {
      const capturedAt = formatLocalIsoTimestamp(new Date());
      const resolvedTarget = overrideAccount
        ? { account: overrideAccount, source: "selected" as const }
        : resolvePasteTargetAccount({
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
          const compressed = await compressImageForParse(file);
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
            step: "vision",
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
            guestMode: isGuestMode,
            preferLocalOcr: currentUser
              ? !currentUser.hasGeminiKey && !currentUser.isOwner
              : false,
            accountContext: targetAccount
              ? {
                  accountId: targetAccount.id,
                  accountLabel: targetAccount.label,
                  providerHint: targetAccount.provider,
                }
              : undefined,
            onOcrFallback: () => {
              if (requestSeq !== pasteSeqRef.current) {
                return;
              }
              setPasteState({
                phase: "processing",
                pasteId: requestSeq,
                step: "ocr",
                targetAccountId,
                targetLabel,
                targetSource: resolvedTarget.source,
                capturedAt,
                compressionSummary,
              });
            },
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
    },
    [accounts, hoveredPasteAccountId, selectedPasteAccountId],
  );

  const processPastedText = useCallback(
    (rawText: string, overrideAccount?: AccountWithQuotas | null) => {
      const capturedAt = formatLocalIsoTimestamp(new Date());
      const resolvedTarget = overrideAccount
        ? { account: overrideAccount, source: "selected" as const }
        : resolvePasteTargetAccount({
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
      const summary = `${rawText.trim().length} chars text`;

      setConfirmToastError(null);
      setPasteState({
        phase: "processing",
        pasteId: requestSeq,
        step: "parsing",
        targetAccountId,
        targetLabel,
        targetSource: resolvedTarget.source,
        capturedAt,
        compressionSummary: summary,
      });

      void (async () => {
        try {
          const result = await submitTextForParse({
            text: rawText,
            capturedAt,
            guestMode: isGuestMode,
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
              compressionSummary: summary,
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
            compressionSummary: summary,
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
            compressionSummary: summary,
            error:
              error instanceof Error
                ? error.message
                : "Unable to extract quota from pasted text.",
            fallbackToManual: true,
          });
        }
      })();
    },
    [accounts, hoveredPasteAccountId, selectedPasteAccountId],
  );

  useEffect(() => {
    const handleGlobalPaste = (event: ClipboardEvent) => {
      const decision = shouldHandleGlobalPaste({
        target: event.target,
        hasOpenDialog,
        hasTargetedAccount: Boolean(selectedPasteAccountId || hoveredPasteAccountId),
        clipboardData: event.clipboardData,
      });

      if (!decision.handle) {
        return;
      }

      event.preventDefault();
      if (decision.kind === "image") {
        processScreenshotFile(decision.file);
      } else {
        processPastedText(decision.text);
      }
    };

    window.addEventListener("paste", handleGlobalPaste);
    return () => window.removeEventListener("paste", handleGlobalPaste);
  }, [
    hasOpenDialog,
    hoveredPasteAccountId,
    processPastedText,
    processScreenshotFile,
    selectedPasteAccountId,
  ]);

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
    () =>
      new Map(
        accounts.map((acc) => [
          acc.id,
          `${acc.provider} · ${resolveAccountDisplay(acc, hideEmails).inlineLabel}`,
        ]),
      ),
    [accounts, hideEmails],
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

  // Fleet-wide provider groups & provider-scoped workspace counts
  const allProviderGroups = useMemo(
    () => groupAccountsByProvider(enrichedAccounts),
    [enrichedAccounts],
  );
  const providerScope = useMemo(
    () => scopeAccountsAndQuotasByProvider(enrichedAccounts, quotas, providerFilter),
    [enrichedAccounts, providerFilter, quotas],
  );
  const activeProviderFilter = providerScope.activeProvider;
  const providerScopedAccounts = providerScope.accounts;
  const providerScopedQuotas = providerScope.quotas;

  const statusNextReady = useMemo(
    () => groupAccountsNextReady(providerScopedAccounts, now),
    [providerScopedAccounts, now],
  );
  const sharedPoolCount = useMemo(
    () => providerScopedQuotas.filter((quota) => quota.account_ids.length > 1).length,
    [providerScopedQuotas],
  );

  const handleSelectProviderFilter = useCallback(
    (nextProvider: string) => {
      setProviderFilter(nextProvider);
      if (nextProvider !== "all") {
        setSelectedPasteAccountId((prev) => {
          if (!prev) {
            return null;
          }
          const target = accounts.find((acc) => acc.id === prev);
          return target && target.provider.trim() === nextProvider ? prev : null;
        });
        setHoveredPasteAccountId((prev) => {
          if (!prev) {
            return null;
          }
          const target = accounts.find((acc) => acc.id === prev);
          return target && target.provider.trim() === nextProvider ? prev : null;
        });
      }
    },
    [accounts],
  );

  // Filtered accounts for workspace display
  const filteredAccounts = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) {
      return providerScopedAccounts;
    }
    return providerScopedAccounts.filter(
      (account) =>
        account.provider.toLowerCase().includes(query) ||
        account.label.toLowerCase().includes(query) ||
        (account.profile_hint?.toLowerCase().includes(query) ?? false) ||
        (account.notes?.toLowerCase().includes(query) ?? false) ||
        account.quotas.some((meter) => meter.name.toLowerCase().includes(query)),
    );
  }, [providerScopedAccounts, searchQuery]);

  const nextReady = useMemo(() => {
    const grouped = groupAccountsNextReady(filteredAccounts, now);
    return {
      available: applyMeterHierarchyToBuckets(grouped.available, {
        sortBucketsByLeadingPercent: true,
      }),
      low: applyMeterHierarchyToBuckets(grouped.low),
      coolingDown: applyMeterHierarchyToBuckets(grouped.coolingDown),
      unconfigured: grouped.unconfigured,
    };
  }, [filteredAccounts, now]);
  const providerGroups = useMemo(
    () => groupAccountsByProvider(filteredAccounts),
    [filteredAccounts],
  );

  const hasInlineProviderBar = allProviderGroups.length > 1;
  const showActiveFilterBanner =
    statusFilter !== "all" ||
    searchQuery.trim() !== "" ||
    (!hasInlineProviderBar && activeProviderFilter !== "all");

  const clearWorkspaceFilters = () => {
    setStatusFilter("all");
    setProviderFilter("all");
    setSearchQuery("");
  };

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

  const commitGuestWorkspace = useCallback(
    (
      updater: (current: GuestWorkspaceData) => {
        accounts: AccountRecord[];
        quotas: QuotaWithAccountIds[];
        snapshots: GuestWorkspaceData["snapshots"];
      },
    ) => {
      const current = readGuestWorkspace();
      const next = updater(current);
      const nextAccountsWithQuotas = rebuildAccountsWithQuotas(next.accounts, next.quotas);
      const nextData: GuestWorkspaceData = {
        accounts: nextAccountsWithQuotas,
        quotas: next.quotas,
        snapshots: next.snapshots,
      };
      writeGuestWorkspace(nextData);
      setAccounts(nextAccountsWithQuotas);
      setQuotas(next.quotas);
      setNowMs(Date.now());
    },
    [],
  );

  const refreshData = useCallback(async () => {
    if (isGuestMode) {
      const guest = readGuestWorkspace();
      setAccounts(guest.accounts);
      setQuotas(guest.quotas);
      setNowMs(Date.now());
      return;
    }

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

  const openScreenshotPasteModal = useCallback((account: AccountWithQuotas) => {
    setSelectedPasteAccountId(account.id);
    setScreenshotModalAccount(account);
  }, []);

  const closeAccountModal = useCallback(() => {
    setAccountModalState({
      open: false,
      mode: "create",
      account: null,
      error: null,
    });
  }, []);

  const closeQuotaModal = useCallback(() => {
    setQuotaModalState({
      open: false,
      mode: "create",
      targetAccount: null,
      editingQuota: null,
      error: null,
    });
  }, []);

  const handleAccountSubmit = async (values: AccountFormSubmitValues) => {
    setBusy(true);
    setBannerError(null);
    try {
      const isEdit = accountModalState.mode === "edit" && accountModalState.account;
      const { initial_quota, ...accountPayload } = values;

      if (isGuestMode) {
        const nowIso = new Date().toISOString();
        commitGuestWorkspace((current) => {
          if (isEdit) {
            const targetId = accountModalState.account!.id;
            const nextAccounts = current.accounts.map((acc) =>
              acc.id === targetId
                ? {
                    ...acc,
                    provider: accountPayload.provider,
                    label: accountPayload.label,
                    profile_hint: accountPayload.profile_hint ?? null,
                    notes: accountPayload.notes ?? null,
                  }
                : acc,
            );
            return { accounts: nextAccounts, quotas: current.quotas, snapshots: current.snapshots };
          }

          const newAccountId = createGuestId("guest-acc");
          const newAccount: AccountRecord = {
            id: newAccountId,
            provider: accountPayload.provider,
            label: accountPayload.label,
            profile_hint: accountPayload.profile_hint ?? null,
            notes: accountPayload.notes ?? null,
            created_at: nowIso,
          };

          const linkedIds = new Set(accountPayload.link_quota_ids ?? []);
          let nextQuotas = current.quotas.map((q) =>
            linkedIds.has(q.id) && !q.account_ids.includes(newAccountId)
              ? { ...q, account_ids: [...q.account_ids, newAccountId] }
              : q,
          );

          if (initial_quota && linkedIds.size === 0) {
            nextQuotas = [
              {
                id: createGuestId("guest-quota"),
                name: initial_quota.name,
                type: initial_quota.type,
                window_minutes: initial_quota.window_minutes ?? null,
                remaining_value: initial_quota.remaining_value,
                max_value: initial_quota.max_value,
                resets_at: null,
                notified_at: null,
                updated_at: nowIso,
                account_ids: [newAccountId],
              },
              ...nextQuotas,
            ];
          }

          return {
            accounts: [...current.accounts, newAccount],
            quotas: nextQuotas,
            snapshots: current.snapshots,
          };
        });
        closeAccountModal();
        return;
      }

      const endpoint = isEdit
        ? `/api/accounts/${encodeURIComponent(accountModalState.account!.id)}`
        : "/api/accounts";
      const method = isEdit ? "PATCH" : "POST";

      const response = await fetch(endpoint, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(accountPayload),
      });

      if (!response.ok) {
        const message = await readApiError(response, "Unable to save account.");
        setAccountModalState((prev) => ({ ...prev, error: message }));
        return;
      }

      if (!isEdit && initial_quota && (!values.link_quota_ids || values.link_quota_ids.length === 0)) {
        const createdPayload = (await response.json()) as { account?: { id: string } };
        const createdAccountId = createdPayload.account?.id;
        if (createdAccountId) {
          const quotaResponse = await fetch("/api/quotas", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              ...initial_quota,
              resets_at: null,
              account_ids: [createdAccountId],
            }),
          });
          if (!quotaResponse.ok) {
            const quotaMessage = await readApiError(
              quotaResponse,
              "Account created, but default limit tracker could not be attached.",
            );
            setBannerError(quotaMessage);
          }
        }
      }

      await refreshData();
      closeAccountModal();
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
      if (isGuestMode) {
        const nowIso = new Date().toISOString();
        commitGuestWorkspace((current) => ({
          accounts: current.accounts,
          quotas: [
            {
              id: createGuestId("guest-quota"),
              name: values.name,
              type: values.type,
              window_minutes: values.window_minutes ?? null,
              remaining_value: values.remaining_value,
              max_value: values.max_value,
              resets_at: values.resets_at ?? null,
              notified_at: null,
              updated_at: nowIso,
              account_ids: [...(values.account_ids ?? [])],
            },
            ...current.quotas,
          ],
          snapshots: current.snapshots,
        }));
        closeQuotaModal();
        return;
      }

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
      closeQuotaModal();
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
      if (isGuestMode) {
        const nowIso = new Date().toISOString();
        commitGuestWorkspace((current) => ({
          accounts: current.accounts,
          quotas: current.quotas.map((q) =>
            q.id === quotaId
              ? {
                  ...q,
                  name: values.name,
                  type: values.type,
                  window_minutes: values.window_minutes ?? null,
                  remaining_value: values.remaining_value,
                  max_value: values.max_value,
                  resets_at: values.resets_at ?? null,
                  notified_at: values.resets_at !== undefined ? null : q.notified_at,
                  updated_at: nowIso,
                }
              : q,
          ),
          snapshots: current.snapshots,
        }));
        closeQuotaModal();
        return;
      }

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
      closeQuotaModal();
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
      if (isGuestMode) {
        commitGuestWorkspace((current) => ({
          accounts: current.accounts,
          quotas: current.quotas.map((q) =>
            q.id === quotaId && !q.account_ids.includes(accountId)
              ? { ...q, account_ids: [...q.account_ids, accountId] }
              : q,
          ),
          snapshots: current.snapshots,
        }));
        closeQuotaModal();
        return;
      }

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
      closeQuotaModal();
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
      if (isGuestMode) {
        commitGuestWorkspace((current) => ({
          accounts: current.accounts,
          quotas: current.quotas.map((q) =>
            q.id === quotaId
              ? { ...q, account_ids: q.account_ids.filter((id) => id !== accountId) }
              : q,
          ),
          snapshots: current.snapshots,
        }));
        return;
      }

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
  ) => {
    setBusy(true);
    setBannerError(null);
    try {
      if (isGuestMode) {
        const actionNow = new Date();
        const transition = applyQuotaAction(quota, action, { now: actionNow });
        if (!transition.ok) {
          setBannerError(transition.message);
          return;
        }
        const nowIso = actionNow.toISOString();
        commitGuestWorkspace((current) => {
          const nextQuotas = current.quotas.map((q) =>
            q.id === quota.id
              ? {
                  ...q,
                  remaining_value: transition.update.remaining_value,
                  resets_at: transition.update.resets_at ?? null,
                  notified_at: transition.update.clear_notified_at ? null : q.notified_at,
                  updated_at: nowIso,
                }
              : q,
          );
          const nextSnapshots = transition.update.shouldLogSnapshot
            ? appendGuestSnapshot(current, {
                quota,
                account,
                source: transition.update.snapshotSource ?? "manual",
                remaining_value: transition.update.remaining_value,
                resets_at: transition.update.resets_at ?? null,
                logged_at: nowIso,
              })
            : current.snapshots;
          return {
            accounts: current.accounts,
            quotas: nextQuotas,
            snapshots: nextSnapshots,
          };
        });
        setConfirmState(null);
        return;
      }

      const response = await fetch(`/api/quotas/${encodeURIComponent(quota.id)}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          account_id: account.id,
        }),
      });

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

  const handleHitLimit = (account: AccountWithQuotas, quota: QuotaWithAccountIds) => {
    void executeQuotaAction(account, quota, "hit_limit");
  };

  const applyGuestParsedBatch = useCallback(
    (
      accountId: string,
      items: ParseConfirmSubmitPayload["items"],
      rawParsedJson: ParseConfirmSubmitPayload["rawParsedJson"],
    ) => {
      const nowIso = new Date().toISOString();
      commitGuestWorkspace((current) => {
        const targetAccount = current.accounts.find((a) => a.id === accountId) ?? null;
        let nextQuotas = [...current.quotas];
        let nextSnapshots = [...current.snapshots];

        for (const item of items) {
          if (item.mode === "update") {
            const existing = nextQuotas.find((q) => q.id === item.quotaId);
            if (!existing) {
              continue;
            }
            nextQuotas = nextQuotas.map((q) =>
              q.id === existing.id
                ? {
                    ...q,
                    remaining_value: item.remainingValue,
                    max_value: item.maxValue,
                    resets_at: item.resetsAtIso,
                    notified_at: null,
                    updated_at: nowIso,
                  }
                : q,
            );
            nextSnapshots = appendGuestSnapshot(
              { ...current, snapshots: nextSnapshots },
              {
                quota: existing,
                account: targetAccount,
                source: "screenshot",
                remaining_value: item.remainingValue,
                resets_at: item.resetsAtIso,
                raw_parsed_json: rawParsedJson ?? null,
                logged_at: nowIso,
              },
            );
          } else {
            const createdQuota: QuotaWithAccountIds = {
              id: createGuestId("guest-quota"),
              name: item.name,
              type: item.meterType,
              window_minutes: inferWindowMinutesForMeter(item.name, item.meterType),
              remaining_value: item.remainingValue,
              max_value: item.maxValue,
              resets_at: item.resetsAtIso,
              notified_at: null,
              updated_at: nowIso,
              account_ids: [accountId],
            };
            nextQuotas = [createdQuota, ...nextQuotas];
            nextSnapshots = appendGuestSnapshot(
              { ...current, snapshots: nextSnapshots },
              {
                quota: createdQuota,
                account: targetAccount,
                source: "screenshot",
                remaining_value: item.remainingValue,
                resets_at: item.resetsAtIso,
                raw_parsed_json: rawParsedJson ?? null,
                logged_at: nowIso,
              },
            );
          }
        }

        return {
          accounts: current.accounts,
          quotas: nextQuotas,
          snapshots: nextSnapshots,
        };
      });
    },
    [commitGuestWorkspace],
  );

  const handleConfirmParsedScreenshot = async (payload: ParseConfirmSubmitPayload) => {
    setBusy(true);
    setConfirmToastError(null);
    setBannerError(null);
    try {
      if (isGuestMode) {
        applyGuestParsedBatch(payload.accountId, payload.items, payload.rawParsedJson);
        setPasteState({ phase: "idle" });
        setConfirmToastError(null);
        return;
      }

      const result = await submitParsedMeterBatchClient({
        accountId: payload.accountId,
        items: payload.items,
        rawParsedJson: payload.rawParsedJson,
      });

      if (!result.ok) {
        if (result.partialSuccess) {
          await refreshData();
        }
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

  const handleCreateAccountAndConfirmParsedScreenshot = async (
    payload: ParseConfirmCreateAccountPayload,
  ) => {
    setBusy(true);
    setConfirmToastError(null);
    setBannerError(null);
    try {
      if (isGuestMode) {
        const nowIso = new Date().toISOString();
        const newAccountId = createGuestId("guest-acc");
        commitGuestWorkspace((current) => ({
          accounts: [
            ...current.accounts,
            {
              id: newAccountId,
              provider: payload.provider,
              label: payload.label,
              profile_hint: null,
              notes: null,
              created_at: nowIso,
            },
          ],
          quotas: current.quotas,
          snapshots: current.snapshots,
        }));
        applyGuestParsedBatch(newAccountId, payload.items, payload.rawParsedJson);
        setPasteState({ phase: "idle" });
        setConfirmToastError(null);
        return;
      }

      const accountResponse = await fetch("/api/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: payload.provider,
          label: payload.label,
        }),
      });

      if (!accountResponse.ok) {
        const message = await readApiError(accountResponse, "Unable to create account.");
        setConfirmToastError(message);
        return;
      }

      const createdPayload = (await accountResponse.json()) as { account?: { id: string } };
      const accountId = createdPayload.account?.id;
      if (!accountId) {
        setConfirmToastError("Account was created, but its ID was missing in the response.");
        return;
      }

      const result = await submitParsedMeterBatchClient({
        accountId,
        items: payload.items,
        rawParsedJson: payload.rawParsedJson,
      });

      await refreshData();
      if (!result.ok) {
        setConfirmToastError(result.error);
        return;
      }

      setPasteState({ phase: "idle" });
      setConfirmToastError(null);
    } catch (error) {
      setConfirmToastError(
        error instanceof Error
          ? error.message
          : "Unable to create account and save screenshot update.",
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

    setBusy(true);
    setBannerError(null);
    setConfirmState((prev) => (prev ? { ...prev, error: null } : null));
    try {
      if (isGuestMode) {
        commitGuestWorkspace((current) => {
          if (confirmState.kind === "delete-account") {
            const targetId = confirmState.account.id;
            const nextAccounts = current.accounts.filter((a) => a.id !== targetId);
            const nextQuotas = current.quotas
              .map((q) => ({
                ...q,
                account_ids: q.account_ids.filter((id) => id !== targetId),
              }))
              .filter((q) => q.account_ids.length > 0);
            return {
              accounts: nextAccounts,
              quotas: nextQuotas,
              snapshots: current.snapshots,
            };
          }
          const targetQuotaId = confirmState.quota.id;
          return {
            accounts: current.accounts,
            quotas: current.quotas.filter((q) => q.id !== targetQuotaId),
            snapshots: current.snapshots.filter((s) => s.quota_id !== targetQuotaId),
          };
        });
        if (
          confirmState.kind === "delete-account" &&
          confirmState.account.id === selectedPasteAccountId
        ) {
          setSelectedPasteAccountId(null);
        }
        setConfirmState(null);
        return;
      }

      const endpoint =
        confirmState.kind === "delete-account"
          ? `/api/accounts/${encodeURIComponent(confirmState.account.id)}`
          : `/api/quotas/${encodeURIComponent(confirmState.quota.id)}`;

      const response = await fetch(endpoint, { method: "DELETE" });
      if (!response.ok) {
        const message = await readApiError(response, "Delete failed.");
        setConfirmState((prev) => (prev ? { ...prev, error: message } : null));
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
      const message = error instanceof Error ? error.message : "Delete failed.";
      setConfirmState((prev) => (prev ? { ...prev, error: message } : null));
    } finally {
      setBusy(false);
    }
  };

  const renderMatrixHeader = () => (
    <div
      aria-hidden="true"
      className={`hidden border-b border-[var(--border-subtle)] bg-[var(--surface-inset)]/70 px-4 py-2 text-[11px] font-medium uppercase tracking-wider text-[var(--ink-tertiary)] md:grid md:items-center md:gap-3 ${FLEET_MATRIX_GRID_CLASSES}`}
    >
      <span>Account</span>
      <span>Limit</span>
      <span>Remaining</span>
      <span>Resets</span>
      <span className="text-right">Actions</span>
    </div>
  );

  const renderAccountCard = (
    key: string,
    account: EnrichedAccount,
    projectedMeters: ReturnType<typeof sortProjectedMetersByHierarchy<QuotaWithAccountIds>>,
    hideProvider = false,
  ) => (
    <AccountCard
      key={key}
      account={account}
      projectedMeters={projectedMeters}
      accountLabelById={accountLabelById}
      isPasteTarget={activePasteAccount?.id === account.id}
      hideProvider={hideProvider}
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
      onUpdateFromScreenshot={openScreenshotPasteModal}
      onHitLimit={handleHitLimit}
      busy={busy}
    />
  );

  const renderNextReadySection = (
    id: string,
    title: string,
    subtitle: string,
    status: QuotaStatus,
    buckets: NextReadyAccountBucket<EnrichedAccount, QuotaWithAccountIds>[],
    emptyLabel: string,
  ) => {
    const styles = SECTION_STYLE[status];
    const meterCount = buckets.reduce((sum, bucket) => sum + bucket.meters.length, 0);

    return (
      <section
        key={id}
        aria-labelledby={`next-ready-heading-${id}`}
        className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)]"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`h-2 w-2 rounded-full ${styles.dotClass}`} aria-hidden="true" />
            <h2
              id={`next-ready-heading-${id}`}
              className="text-sm font-semibold text-[var(--ink-primary)]"
            >
              {title}
            </h2>
            <span className="text-xs text-[var(--ink-tertiary)]">{subtitle}</span>
          </div>

          <span className="text-xs tabular-nums text-[var(--ink-tertiary)]">
            {meterCount} {meterCount === 1 ? "limit" : "limits"} · {buckets.length}{" "}
            {buckets.length === 1 ? "account" : "accounts"}
          </span>
        </div>

        {buckets.length === 0 ? (
          <div className="px-4 py-5 text-xs text-[var(--ink-tertiary)]">{emptyLabel}</div>
        ) : (
          <div>
            {renderMatrixHeader()}
            <div className="divide-y divide-[var(--border-subtle)]">
              {buckets.map((bucket) =>
                renderAccountCard(
                  `${id}-${bucket.account.id}`,
                  bucket.account,
                  bucket.meters,
                ),
              )}
            </div>
          </div>
        )}
      </section>
    );
  };

  const sidebarContent =
    accounts.length > 0 ? (
      <div className="space-y-5">
        <div className="space-y-1">
          <p className="px-3 text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-tertiary)]">
            Status
          </p>
          {(
            [
              {
                id: "all" as const,
                label: "All",
                count: providerScopedAccounts.length,
                dotClass: "bg-[var(--accent-text)]",
              },
              {
                id: "Available" as const,
                label: "Available",
                count: statusNextReady.available.length,
                dotClass: "bg-[var(--status-available)]",
              },
              {
                id: "Low" as const,
                label: "Low (<20%)",
                count: statusNextReady.low.length,
                dotClass: "bg-[var(--status-low)]",
              },
              {
                id: "Cooling Down" as const,
                label: "Cooling Down",
                count: statusNextReady.coolingDown.length,
                dotClass: "bg-[var(--status-cooling)]",
              },
              ...(statusNextReady.unconfigured.length > 0
                ? [
                    {
                      id: "unconfigured" as const,
                      label: "No limit yet",
                      count: statusNextReady.unconfigured.length,
                      dotClass: "bg-[var(--ink-tertiary)]",
                    },
                  ]
                : []),
            ]
          ).map((item) => {
            const active = statusFilter === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setStatusFilter(item.id);
                  if (item.id !== "all") {
                    setViewMode("next-ready");
                  }
                }}
                aria-pressed={active}
                className={`flex min-h-11 w-full items-center justify-between rounded-lg px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-ring)] ${
                  active
                    ? "bg-[var(--surface-elevated)] text-[var(--ink-primary)]"
                    : "text-[var(--ink-secondary)] hover:bg-[var(--surface-elevated)]/60 hover:text-[var(--ink-primary)]"
                }`}
              >
                <span className="inline-flex items-center gap-2.5">
                  <span className={`h-2 w-2 rounded-full ${item.dotClass}`} aria-hidden="true" />
                  <span>{item.label}</span>
                </span>
                <span className="tabular-nums text-[11px] text-[var(--ink-tertiary)]">
                  {item.count}
                </span>
              </button>
            );
          })}
        </div>

        {allProviderGroups.length > 0 ? (
          <div className="space-y-1">
            <p className="px-3 text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-tertiary)]">
              Providers
            </p>

            <button
              type="button"
              onClick={() => handleSelectProviderFilter("all")}
              aria-pressed={activeProviderFilter === "all"}
              aria-label="Show all providers"
              className={`flex min-h-11 w-full items-center justify-between rounded-lg px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-ring)] ${
                activeProviderFilter === "all"
                  ? "bg-[var(--surface-elevated)] text-[var(--ink-primary)]"
                  : "text-[var(--ink-secondary)] hover:bg-[var(--surface-elevated)]/60 hover:text-[var(--ink-primary)]"
              }`}
            >
              <span className="inline-flex min-w-0 items-center gap-2.5">
                <Layers
                  className={`h-3.5 w-3.5 shrink-0 ${
                    activeProviderFilter === "all"
                      ? "text-[var(--accent-text)]"
                      : "text-[var(--ink-tertiary)]"
                  }`}
                  aria-hidden="true"
                />
                <span className="truncate">All</span>
              </span>
              <span className="tabular-nums text-[11px] text-[var(--ink-tertiary)]">
                {accounts.length}
              </span>
            </button>

            {allProviderGroups.map((group) => {
              const active = activeProviderFilter === group.provider;
              return (
                <button
                  key={group.provider}
                  type="button"
                  onClick={() =>
                    handleSelectProviderFilter(active ? "all" : group.provider)
                  }
                  aria-pressed={active}
                  aria-label={`Filter to ${group.provider} only`}
                  className={`flex min-h-11 w-full items-center justify-between rounded-lg px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-ring)] ${
                    active
                      ? "bg-[var(--surface-elevated)] text-[var(--ink-primary)]"
                      : "text-[var(--ink-secondary)] hover:bg-[var(--surface-elevated)]/60 hover:text-[var(--ink-primary)]"
                  }`}
                >
                  <span className="inline-flex min-w-0 items-center gap-2.5">
                    <ProviderIcon
                      provider={group.provider}
                      className={`h-3.5 w-3.5 shrink-0 ${
                        active ? "text-[var(--accent-text)]" : "text-[var(--ink-tertiary)]"
                      }`}
                    />
                    <span className="truncate">{group.provider}</span>
                  </span>
                  <span className="tabular-nums text-[11px] text-[var(--ink-tertiary)]">
                    {group.accounts.length}
                  </span>
                </button>
              );
            })}
          </div>
        ) : null}
      </div>
    ) : undefined;

  const headerMeta =
    accounts.length > 0 ? (
      <div
        aria-label="Live quota summary"
        className="hidden flex-wrap items-center gap-3 md:flex"
      >
        <span className="font-mono text-xs tabular-nums text-[var(--ink-tertiary)]">
          {activeProviderFilter !== "all" ? `${activeProviderFilter} · ` : ""}
          {providerScopedAccounts.length}{" "}
          {providerScopedAccounts.length === 1 ? "account" : "accounts"} ·{" "}
          {providerScopedQuotas.length}{" "}
          {providerScopedQuotas.length === 1 ? "limit" : "limits"}
          {sharedPoolCount > 0 ? ` · ${sharedPoolCount} shared` : ""}
        </span>

        {providerScopedQuotas.length > 0 ? (
          <div className="flex items-center gap-2.5 font-mono text-[11px] tabular-nums text-[var(--ink-secondary)]">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--status-available)]" aria-hidden="true" />
              {statusNextReady.available.length} ready
            </span>
            {statusNextReady.low.length > 0 ? (
              <span className="inline-flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--status-low)]" aria-hidden="true" />
                {statusNextReady.low.length} low
              </span>
            ) : null}
            {statusNextReady.coolingDown.length > 0 ? (
              <span className="inline-flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--status-cooling)]" aria-hidden="true" />
                {statusNextReady.coolingDown.length} cooling
              </span>
            ) : null}
          </div>
        ) : null}
      </div>
    ) : undefined;

  const headerActions = (
    <>
      {accounts.length > 0 ? (
        <>
          <div className="relative min-w-0 flex-1 sm:flex-initial">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ink-tertiary)]"
              aria-hidden="true"
            />
            <input
              id="fleet-search-input"
              name="q"
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Search accounts..."
              aria-label="Filter accounts, providers, or hints"
              className="h-11 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] pl-8 pr-3 text-xs text-[var(--ink-primary)] placeholder:text-[var(--ink-tertiary)] focus:border-[var(--accent-primary)] focus:outline-none sm:w-52"
            />
          </div>

          <div
            role="group"
            aria-label="Dashboard view mode"
            className="inline-flex h-11 overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)]"
          >
            <button
              type="button"
              onClick={() => setViewMode("next-ready")}
              aria-pressed={viewMode === "next-ready"}
              aria-label="Ready First view"
              className={`inline-flex h-full min-h-11 items-center gap-1.5 px-3 text-xs font-medium transition-colors ${
                viewMode === "next-ready"
                  ? "bg-[var(--surface-elevated)] text-[var(--ink-primary)]"
                  : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
              }`}
            >
              <ListChecks className="h-3.5 w-3.5 text-[var(--accent-text)]" aria-hidden="true" />
              <span className="hidden sm:inline">Ready First</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setViewMode("by-provider");
                setStatusFilter("all");
              }}
              aria-pressed={viewMode === "by-provider"}
              aria-label="By Provider view"
              className={`inline-flex h-full min-h-11 items-center gap-1.5 border-l border-[var(--border-subtle)] px-3 text-xs font-medium transition-colors ${
                viewMode === "by-provider"
                  ? "bg-[var(--surface-elevated)] text-[var(--ink-primary)]"
                  : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5 text-[var(--accent-text)]" aria-hidden="true" />
              <span className="hidden sm:inline">By Provider</span>
            </button>
          </div>
        </>
      ) : null}

      <button
        type="button"
        onClick={openCreateAccount}
        disabled={!dbConfigured || busy}
        className="inline-flex h-11 min-h-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--accent-primary)] px-3.5 text-xs font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-ring)]"
      >
        <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>Add account</span>
      </button>
    </>
  );

  const showAvailable =
    statusFilter === "Available" || (statusFilter === "all" && nextReady.available.length > 0);
  const showLow =
    statusFilter === "Low" || (statusFilter === "all" && nextReady.low.length > 0);
  const showCooling =
    statusFilter === "Cooling Down" ||
    (statusFilter === "all" && nextReady.coolingDown.length > 0);
  const showUnconfigured =
    (statusFilter === "all" || statusFilter === "unconfigured") &&
    nextReady.unconfigured.length > 0;

  return (
    <AppShell
      activeRoute="overview"
      title="Accounts"
      headerMeta={headerMeta}
      headerActions={headerActions}
      sidebarContent={sidebarContent}
      alertsEnabled={alertsEnabled}
      onOpenAlerts={() => setNotificationsModalOpen(true)}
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
            className="flex items-start gap-3 rounded-lg border border-[var(--status-cooling-border)] bg-[var(--status-cooling-bg)] px-4 py-3 text-xs text-[var(--status-cooling-ink)]"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{bannerError}</span>
          </div>
        ) : null}

        {resetAlertNotice ? (
          <div
            role="status"
            className="flex items-center justify-between gap-3 rounded-lg border border-[var(--status-available-border)] bg-[var(--status-available-bg)] px-4 py-2 text-xs text-[var(--status-available-ink)]"
          >
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{redactEmailText(resetAlertNotice, hideEmails) ?? resetAlertNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => setResetAlertNotice(null)}
              aria-label="Dismiss reset alert notice"
              className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md text-[var(--status-available-ink)] transition-opacity hover:opacity-80"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        ) : null}

        {pasteState.phase === "processing" ? (
          <div
            role="status"
            aria-live="polite"
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--accent-border)] bg-[var(--surface-card)] px-4 py-2.5 text-xs"
          >
            <div className="flex items-center gap-2.5">
              <Loader2
                className="h-4 w-4 shrink-0 animate-spin text-[var(--accent-text)]"
                aria-hidden="true"
              />
              <div>
                <span className="font-medium text-[var(--ink-primary)]">
                  {pasteState.step === "compressing"
                    ? "Compressing screenshot..."
                    : pasteState.step === "vision"
                      ? "Parsing screenshot with Gemini Vision..."
                      : pasteState.step === "ocr"
                        ? "Gemini unavailable — reading screenshot with local OCR backup..."
                        : "Extracting quota limits..."}
                </span>
                <span className="ml-2 text-[var(--ink-secondary)]">
                  Target:{" "}
                  {pasteState.targetAccountId
                    ? (accountLabelById.get(pasteState.targetAccountId) ??
                      redactEmailText(pasteState.targetLabel, hideEmails) ??
                      pasteState.targetLabel)
                    : (redactEmailText(pasteState.targetLabel, hideEmails) ??
                      pasteState.targetLabel)}
                  {pasteState.compressionSummary ? ` · ${pasteState.compressionSummary}` : ""}
                </span>
              </div>
            </div>
          </div>
        ) : null}

        {showActiveFilterBanner ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-4 py-2 text-xs">
            <div className="flex flex-wrap items-center gap-2 text-[var(--ink-secondary)]">
              <span>Active filters:</span>
              {statusFilter !== "all" ? (
                <span className="rounded bg-[var(--surface-elevated)] px-2 py-0.5 font-medium text-[var(--ink-primary)]">
                  Status: {statusFilter === "unconfigured" ? "Needs setup" : statusFilter}
                </span>
              ) : null}
              {activeProviderFilter !== "all" ? (
                <span className="rounded bg-[var(--surface-elevated)] px-2 py-0.5 font-medium text-[var(--ink-primary)]">
                  Provider: {activeProviderFilter}
                </span>
              ) : null}
              {searchQuery.trim() ? (
                <span className="rounded bg-[var(--surface-elevated)] px-2 py-0.5 font-medium text-[var(--ink-primary)]">
                  Query: &ldquo;{searchQuery.trim()}&rdquo;
                </span>
              ) : null}
            </div>
            <button
              type="button"
              onClick={clearWorkspaceFilters}
              className="inline-flex min-h-11 items-center gap-1 rounded-md px-2.5 font-medium text-[var(--accent-text)] hover:bg-[var(--surface-elevated)]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              Clear filters
            </button>
          </div>
        ) : null}

        <div
          className={
            accounts.length === 0
              ? "mx-auto max-w-3xl"
              : "grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_308px] xl:items-start"
          }
        >
          {/* Primary Accounts Pane */}
          <div className="min-w-0 space-y-4">
            {accounts.length > 0 ? (
              <MobileQuickUpdateBar
                accounts={providerScopedAccounts}
                activePasteAccount={activePasteAccount}
                onSelectPasteTarget={setSelectedPasteAccountId}
                onClearPasteTarget={() => setSelectedPasteAccountId(null)}
                onUploadFile={processScreenshotFile}
                onSubmitText={(text) => processPastedText(text)}
                busy={busy}
              />
            ) : null}

            {accounts.length > 0 && hasInlineProviderBar ? (
              <div
                role="group"
                aria-label="Filter accounts by provider"
                className="flex flex-wrap items-center gap-1.5"
              >
                <button
                  type="button"
                  onClick={() => handleSelectProviderFilter("all")}
                  aria-pressed={activeProviderFilter === "all"}
                  aria-label="Show all providers"
                  className={`inline-flex min-h-11 items-center gap-2 rounded-lg border px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-ring)] ${
                    activeProviderFilter === "all"
                      ? "border-[var(--accent-border)] bg-[var(--surface-elevated)] font-semibold text-[var(--ink-primary)]"
                      : "border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
                  }`}
                >
                  <span>All</span>
                  <span className="font-mono text-[11px] tabular-nums text-[var(--ink-secondary)]">
                    {accounts.length}
                  </span>
                </button>

                {allProviderGroups.map((group) => {
                  const active = activeProviderFilter === group.provider;
                  return (
                    <button
                      key={group.provider}
                      type="button"
                      onClick={() =>
                        handleSelectProviderFilter(active ? "all" : group.provider)
                      }
                      aria-pressed={active}
                      aria-label={`Filter to ${group.provider} only`}
                      className={`inline-flex min-h-11 items-center gap-2 rounded-lg border px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-ring)] ${
                        active
                          ? "border-[var(--accent-border)] bg-[var(--surface-elevated)] font-semibold text-[var(--ink-primary)]"
                          : "border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
                      }`}
                    >
                      <ProviderIcon
                        provider={group.provider}
                        className="h-3.5 w-3.5 shrink-0"
                      />
                      <span>{group.provider}</span>
                      <span className="font-mono text-[11px] tabular-nums text-[var(--ink-secondary)]">
                        {group.accounts.length}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : null}

            {accounts.length === 0 ? (
              <section
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                  event.preventDefault();
                  const file = event.dataTransfer.files?.[0];
                  if (file && file.type.startsWith("image/")) {
                    processScreenshotFile(file);
                  }
                }}
                className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)]"
              >
                <div className="border-b border-[var(--border-subtle)] px-6 py-12 text-center">
                  <span className="mx-auto inline-flex h-10 w-10 items-center justify-center rounded-lg bg-[var(--surface-elevated)] text-[var(--accent-text)]">
                    <Sparkles className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <h2 className="mt-4 text-lg font-semibold tracking-tight text-[var(--ink-primary)]">
                    Know which AI account to use next
                  </h2>
                  <p className="mx-auto mt-1.5 max-w-[54ch] text-xs leading-relaxed text-[var(--ink-secondary)]">
                    Track usage limits and reset timers across Claude, ChatGPT, Antigravity,
                    Cursor, and Copilot in one place — no logins or cookies needed.
                  </p>
                  {dbConfigured ? (
                    <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                      <button
                        type="button"
                        onClick={openCreateAccount}
                        disabled={busy}
                        className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:opacity-50"
                      >
                        <Plus className="h-4 w-4" aria-hidden="true" />
                        Add an account
                      </button>

                      <input
                        ref={emptyUploadInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/*"
                        className="sr-only"
                        aria-label="Upload usage screenshot to get started"
                        onChange={(event) => {
                          const file = event.target.files?.[0];
                          if (file) {
                            processScreenshotFile(file);
                            event.target.value = "";
                          }
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => emptyUploadInputRef.current?.click()}
                        disabled={busy}
                        className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-4 text-xs font-medium text-[var(--ink-primary)] transition-colors hover:border-[var(--accent-border)] disabled:opacity-50"
                      >
                        <Upload className="h-4 w-4 text-[var(--accent-text)]" aria-hidden="true" />
                        Paste (Ctrl+V) text or screenshot
                      </button>
                    </div>
                  ) : null}
                </div>
              </section>
            ) : filteredAccounts.length === 0 ? (
              <section className="rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--surface-card)] px-6 py-10 text-center">
                <p className="text-sm font-medium text-[var(--ink-primary)]">
                  No accounts match your search or filter
                </p>
                <p className="mt-1 text-xs text-[var(--ink-secondary)]">
                  Clear your filters to see all accounts.
                </p>
                <button
                  type="button"
                  onClick={clearWorkspaceFilters}
                  className="mt-4 inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-4 text-xs font-medium text-[var(--ink-primary)] hover:border-[var(--accent-border)]"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                  Reset filters
                </button>
              </section>
            ) : viewMode === "next-ready" ? (
              <div className="space-y-4">
                {showAvailable
                  ? renderNextReadySection(
                      "available",
                      "Available",
                      "Ready to use now",
                      "Available",
                      nextReady.available,
                      "No accounts currently have >= 20% left.",
                    )
                  : null}

                {showLow
                  ? renderNextReadySection(
                      "low",
                      "Low (<20%)",
                      "Running low",
                      "Low",
                      nextReady.low,
                      "No limits are currently below 20%.",
                    )
                  : null}

                {showCooling
                  ? renderNextReadySection(
                      "cooling-down",
                      "Cooling Down",
                      "Waiting for reset",
                      "Cooling Down",
                      nextReady.coolingDown,
                      "No limits are currently cooling down.",
                    )
                  : null}

                {showUnconfigured ? (
                  <section
                    aria-labelledby="next-ready-heading-unconfigured"
                    className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)]"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-3">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span
                          className="h-2 w-2 rounded-full bg-[var(--ink-tertiary)]"
                          aria-hidden="true"
                        />
                        <h2
                          id="next-ready-heading-unconfigured"
                          className="text-sm font-semibold text-[var(--ink-primary)]"
                        >
                          No Limit Set Up
                        </h2>
                        <span className="text-xs text-[var(--ink-tertiary)]">
                          Click Set up limit or paste text / screenshot
                        </span>
                      </div>
                      <span className="text-xs tabular-nums text-[var(--ink-tertiary)]">
                        {nextReady.unconfigured.length}{" "}
                        {nextReady.unconfigured.length === 1 ? "account" : "accounts"}
                      </span>
                    </div>

                    {renderMatrixHeader()}
                    <div className="divide-y divide-[var(--border-subtle)]">
                      {nextReady.unconfigured.map((account) =>
                        renderAccountCard(`unconfigured-${account.id}`, account, []),
                      )}
                    </div>
                  </section>
                ) : null}
              </div>
            ) : (
              <div className="space-y-4">
                {providerGroups.map((group) => (
                  <section
                    key={group.provider}
                    aria-labelledby={`provider-heading-${group.provider}`}
                    className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)]"
                  >
                    <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-3">
                      <div className="flex min-w-0 items-center gap-2">
                        <ProviderIcon
                          provider={group.provider}
                          className="h-4 w-4 shrink-0 text-[var(--accent-text)]"
                        />
                        <h2
                          id={`provider-heading-${group.provider}`}
                          className="truncate text-sm font-semibold text-[var(--ink-primary)]"
                        >
                          {group.provider}
                        </h2>
                      </div>
                      <span className="text-xs tabular-nums text-[var(--ink-tertiary)]">
                        {group.accounts.length}{" "}
                        {group.accounts.length === 1 ? "account" : "accounts"}
                      </span>
                    </div>

                    {renderMatrixHeader()}
                    <div className="divide-y divide-[var(--border-subtle)]">
                      {group.accounts.map((account) =>
                        renderAccountCard(
                          account.id,
                          account,
                          sortProjectedMetersByHierarchy(
                            account.quotas.map((meter) => projectQuota(meter, now)),
                          ),
                          true,
                        ),
                      )}
                    </div>
                  </section>
                ))}
              </div>
            )}
          </div>

          {/* Right Rail: Quick Capture & Reset Schedule Timeline (only shown once accounts exist) */}
          {accounts.length > 0 ? (
            <ResetTimeline
              accounts={providerScopedAccounts}
              quotas={providerScopedQuotas}
              now={now}
              activePasteAccount={activePasteAccount}
              hoveredPasteAccount={hoveredPasteAccount}
              onSelectPasteTarget={setSelectedPasteAccountId}
              onClearPasteTarget={() => setSelectedPasteAccountId(null)}
              onUploadFile={processScreenshotFile}
              onSubmitText={(text) => processPastedText(text)}
              busy={busy}
            />
          ) : null}
        </div>
      </div>

      <AccountModal
        open={accountModalState.open}
        mode={accountModalState.mode}
        initialAccount={accountModalState.account}
        availablePools={quotas}
        accountLabelById={accountLabelById}
        busy={busy}
        serverError={accountModalState.error}
        onSubmit={handleAccountSubmit}
        onClose={closeAccountModal}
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
        onClose={closeQuotaModal}
      />

      <ConfirmDialog
        open={confirmState !== null}
        title={
          confirmState?.kind === "delete-account"
            ? `Delete account "${resolveAccountDisplay(confirmState.account, hideEmails).inlineLabel}"?`
            : confirmState?.kind === "delete-quota"
              ? `Delete meter "${confirmState.quota.name}"?`
              : ""
        }
        description={
          confirmState?.kind === "delete-account"
            ? "Deleting this account permanently removes its unshared quota meters and snapshot history. Any shared meter pools linked to other accounts will stay intact."
            : confirmState?.kind === "delete-quota" &&
                confirmState.quota.account_ids.length > 1
              ? `This meter is shared across ${confirmState.quota.account_ids.length} accounts. Deleting it removes it from all linked accounts and clears its snapshot history. Use Unlink instead if you only want to disconnect one account.`
              : "Deleting this quota meter permanently removes it and its snapshot history."
        }
        confirmLabel={
          confirmState?.kind === "delete-account" ? "Delete account" : "Delete meter"
        }
        busyLabel="Deleting..."
        tone="danger"
        busy={busy}
        error={confirmState?.error ?? null}
        onConfirm={handleConfirmDialog}
        onCancel={() => setConfirmState(null)}
      />

      <ScreenshotPasteModal
        key={screenshotModalAccount?.id ?? "screenshot-closed"}
        open={screenshotModalAccount !== null}
        account={screenshotModalAccount}
        busy={busy}
        onSubmitImage={(file, account) => {
          setScreenshotModalAccount(null);
          processScreenshotFile(file, account);
        }}
        onSubmitText={(text, account) => {
          setScreenshotModalAccount(null);
          processPastedText(text, account);
        }}
        onClose={() => setScreenshotModalAccount(null)}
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
          onCreateAccountAndConfirm={handleCreateAccountAndConfirmParsedScreenshot}
          onCancel={handleCancelParsedScreenshot}
          onAddAccount={openCreateAccount}
          onAddMeter={openCreateQuota}
        />
      ) : null}

      <AuthModal
        open={authModalOpen}
        initialMode="signup"
        guestItemCount={accounts.length + quotas.length}
        onClose={() => setAuthModalOpen(false)}
      />
    </AppShell>
  );
}
