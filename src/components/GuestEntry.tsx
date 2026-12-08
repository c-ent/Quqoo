"use client";

import { useEffect, useSyncExternalStore } from "react";
import type { HistorySnapshotSource } from "@/domain/history";
import {
  GUEST_WORKSPACE_STORAGE_KEY,
  readGuestWorkspace,
  setGuestModeFlag,
  type GuestWorkspaceData,
} from "@/lib/guest-store";
import { AccountsWorkspace } from "./AccountsWorkspace";
import { HistoryView } from "./HistoryView";
import { AccountsDashboardSkeleton, HistoryPageSkeleton } from "./LoadingSkeletons";

const emptySubscribe = () => () => {};

let cachedRawJson: string | null | undefined;
let cachedWorkspace: GuestWorkspaceData | null = null;

function getClientGuestWorkspaceSnapshot(): GuestWorkspaceData {
  if (typeof window === "undefined") {
    return { accounts: [], quotas: [], snapshots: [] };
  }
  try {
    const raw = window.localStorage.getItem(GUEST_WORKSPACE_STORAGE_KEY);
    if (raw === cachedRawJson && cachedWorkspace) {
      return cachedWorkspace;
    }
    cachedRawJson = raw;
    cachedWorkspace = readGuestWorkspace();
    return cachedWorkspace;
  } catch {
    return readGuestWorkspace();
  }
}

function getServerGuestWorkspaceSnapshot(): GuestWorkspaceData | null {
  return null;
}

interface GuestWorkspaceEntryProps {
  dbConfigured: boolean;
  initialNowIso: string;
}

export function GuestWorkspaceEntry({ dbConfigured, initialNowIso }: GuestWorkspaceEntryProps) {
  const guestData = useSyncExternalStore(
    emptySubscribe,
    getClientGuestWorkspaceSnapshot,
    getServerGuestWorkspaceSnapshot,
  );

  useEffect(() => {
    setGuestModeFlag(true);
  }, []);

  if (!guestData) {
    return <AccountsDashboardSkeleton />;
  }

  return (
    <AccountsWorkspace
      initialAccounts={guestData.accounts}
      initialQuotas={guestData.quotas}
      dbConfigured={dbConfigured}
      initialNowIso={initialNowIso}
      isGuestMode
    />
  );
}

interface GuestHistoryEntryProps {
  dbConfigured: boolean;
  initialNowIso: string;
  initialAccountId?: string | null;
  initialSource?: HistorySnapshotSource | null;
}

export function GuestHistoryEntry({
  dbConfigured,
  initialNowIso,
  initialAccountId = null,
  initialSource = null,
}: GuestHistoryEntryProps) {
  const guestData = useSyncExternalStore(
    emptySubscribe,
    getClientGuestWorkspaceSnapshot,
    getServerGuestWorkspaceSnapshot,
  );

  useEffect(() => {
    setGuestModeFlag(true);
  }, []);

  if (!guestData) {
    return <HistoryPageSkeleton />;
  }

  return (
    <HistoryView
      initialSnapshots={guestData.snapshots}
      initialAccounts={guestData.accounts}
      dbConfigured={dbConfigured}
      initialAccountId={initialAccountId}
      initialSource={initialSource}
      initialNowIso={initialNowIso}
      isGuestMode
    />
  );
}
