import type {
  AccountRecord,
  AccountWithQuotas,
  QuotaRecord,
  QuotaWithAccountIds,
  SnapshotHistoryEntry,
  SnapshotSource,
} from "@/data/repository";
import type { QuotaType } from "@/domain/quota";

export const GUEST_MODE_STORAGE_KEY = "quqoo:guest-mode:v1";
export const GUEST_WORKSPACE_STORAGE_KEY = "quqoo:guest-workspace:v1";

export interface GuestWorkspaceData {
  accounts: AccountWithQuotas[];
  quotas: QuotaWithAccountIds[];
  snapshots: SnapshotHistoryEntry[];
}

const EMPTY_GUEST_WORKSPACE: GuestWorkspaceData = {
  accounts: [],
  quotas: [],
  snapshots: [],
};

export function createGuestId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function readGuestModeFlag(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  try {
    return window.localStorage.getItem(GUEST_MODE_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function setGuestModeFlag(enabled: boolean): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    if (enabled) {
      window.localStorage.setItem(GUEST_MODE_STORAGE_KEY, "1");
    } else {
      window.localStorage.removeItem(GUEST_MODE_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota/access errors.
  }
}

export function readGuestWorkspace(): GuestWorkspaceData {
  if (typeof window === "undefined") {
    return EMPTY_GUEST_WORKSPACE;
  }
  try {
    const raw = window.localStorage.getItem(GUEST_WORKSPACE_STORAGE_KEY);
    if (!raw) {
      return EMPTY_GUEST_WORKSPACE;
    }
    const parsed = JSON.parse(raw) as Partial<GuestWorkspaceData>;
    return {
      accounts: Array.isArray(parsed.accounts) ? parsed.accounts : [],
      quotas: Array.isArray(parsed.quotas) ? parsed.quotas : [],
      snapshots: Array.isArray(parsed.snapshots) ? parsed.snapshots : [],
    };
  } catch {
    return EMPTY_GUEST_WORKSPACE;
  }
}

export function writeGuestWorkspace(data: GuestWorkspaceData): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.setItem(GUEST_WORKSPACE_STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota/access errors.
  }
}

export function clearGuestWorkspace(): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.removeItem(GUEST_WORKSPACE_STORAGE_KEY);
    window.localStorage.removeItem(GUEST_MODE_STORAGE_KEY);
  } catch {
    // Ignore storage quota/access errors.
  }
}

export function hasGuestWorkspaceData(data: GuestWorkspaceData): boolean {
  return data.accounts.length > 0 || data.quotas.length > 0 || data.snapshots.length > 0;
}

export function rebuildAccountsWithQuotas(
  accounts: readonly AccountRecord[],
  quotas: readonly QuotaWithAccountIds[],
): AccountWithQuotas[] {
  const quotaById = new Map<string, QuotaRecord>();
  for (const quota of quotas) {
    quotaById.set(quota.id, quota);
  }

  return accounts.map((account) => {
    const attached: QuotaRecord[] = [];
    for (const quota of quotas) {
      if (quota.account_ids.includes(account.id)) {
        attached.push(quota);
      }
    }
    return {
      id: account.id,
      provider: account.provider,
      label: account.label,
      profile_hint: account.profile_hint,
      notes: account.notes,
      created_at: account.created_at,
      quotas: attached,
    };
  });
}

export function appendGuestSnapshot(
  current: GuestWorkspaceData,
  input: {
    quota: Pick<QuotaRecord, "id" | "name" | "type">;
    account: Pick<AccountRecord, "id" | "provider" | "label"> | null;
    source: SnapshotSource;
    remaining_value: number;
    resets_at: string | null;
    raw_parsed_json?: Record<string, unknown> | null;
    logged_at: string;
  },
): SnapshotHistoryEntry[] {
  const entry: SnapshotHistoryEntry = {
    id: createGuestId("guest-snap"),
    quota_id: input.quota.id,
    account_id: input.account?.id ?? null,
    source: input.source,
    remaining_value: input.remaining_value,
    resets_at: input.resets_at,
    raw_parsed_json: input.raw_parsed_json ?? null,
    logged_at: input.logged_at,
    quota_name: input.quota.name,
    quota_type: input.quota.type as QuotaType,
    account_provider: input.account?.provider ?? null,
    account_label: input.account?.label ?? null,
  };
  return [entry, ...current.snapshots].slice(0, 500);
}
