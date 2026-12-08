import { describe, expect, it } from "vitest";
import type {
  AccountRecord,
  CreateAccountInput,
  CreateQuotaInput,
  ListSnapshotsFilter,
  QuotaRecord,
  QuotaWithAccountIds,
  QuqooRepository,
  RecordQuotaUpdateWithSnapshotInput,
  SnapshotHistoryEntry,
  SnapshotRecord,
  UpdateQuotaInput,
} from "@/data/repository";
import { projectQuota } from "@/domain/quota";
import { createQuotasHandlers } from "./quotas";
import { createSnapshotsHandlers } from "./snapshots";

function createInMemoryHistoryRepo() {
  const accounts = new Map<string, AccountRecord>();
  const quotas = new Map<string, QuotaRecord>();
  const links = new Set<string>();
  const snapshots: SnapshotRecord[] = [];
  let seq = 0;

  const linkKey = (accountId: string, quotaId: string) => `${accountId}::${quotaId}`;

  const repo = {
    async getAccountById(id: string): Promise<AccountRecord | null> {
      return accounts.get(id) ?? null;
    },
    async createAccount(input: CreateAccountInput): Promise<AccountRecord> {
      seq += 1;
      const record: AccountRecord = {
        id: `acc-${seq}`,
        provider: input.provider,
        label: input.label,
        profile_hint: input.profile_hint ?? null,
        notes: input.notes ?? null,
        created_at: new Date(Date.UTC(2026, 11, 7, 10, 0, seq)).toISOString(),
      };
      accounts.set(record.id, record);
      return record;
    },
    async getQuotaById(id: string): Promise<QuotaWithAccountIds | null> {
      const q = quotas.get(id);
      if (!q) {
        return null;
      }
      return {
        ...q,
        account_ids: Array.from(accounts.keys()).filter((accId) =>
          links.has(linkKey(accId, q.id)),
        ),
      };
    },
    async createQuota(input: CreateQuotaInput): Promise<QuotaWithAccountIds> {
      seq += 1;
      const record: QuotaRecord = {
        id: `quota-${seq}`,
        name: input.name,
        type: input.type,
        window_minutes:
          input.window_minutes !== undefined
            ? input.window_minutes
            : input.type === "rolling"
              ? 300
              : null,
        remaining_value: input.remaining_value,
        max_value: input.max_value,
        resets_at: input.resets_at ? new Date(input.resets_at).toISOString() : null,
        notified_at: input.notified_at ? new Date(input.notified_at).toISOString() : null,
        updated_at: new Date(Date.UTC(2026, 11, 7, 10, 0, seq)).toISOString(),
      };
      quotas.set(record.id, record);
      const uniqueAccountIds = Array.from(new Set(input.account_ids ?? []));
      for (const accId of uniqueAccountIds) {
        links.add(linkKey(accId, record.id));
      }
      return { ...record, account_ids: uniqueAccountIds };
    },
    async updateQuota(id: string, input: UpdateQuotaInput): Promise<QuotaRecord | null> {
      const existing = quotas.get(id);
      if (!existing) {
        return null;
      }
      const updated: QuotaRecord = {
        ...existing,
        remaining_value: input.remaining_value ?? existing.remaining_value,
        resets_at:
          input.resets_at !== undefined
            ? input.resets_at
              ? new Date(input.resets_at).toISOString()
              : null
            : existing.resets_at,
        notified_at:
          input.notified_at !== undefined
            ? input.notified_at
              ? new Date(input.notified_at).toISOString()
              : null
            : existing.notified_at,
        updated_at: input.updated_at
          ? new Date(input.updated_at).toISOString()
          : new Date(Date.UTC(2026, 11, 7, 16, 0, 0)).toISOString(),
      };
      quotas.set(id, updated);
      return updated;
    },
    async recordQuotaUpdateWithSnapshot(
      input: RecordQuotaUpdateWithSnapshotInput,
    ): Promise<{ quota: QuotaRecord; snapshot: SnapshotRecord } | null> {
      const existing = quotas.get(input.quota_id);
      if (!existing) {
        return null;
      }
      seq += 1;
      const loggedAt = input.logged_at
        ? new Date(input.logged_at).toISOString()
        : new Date(Date.UTC(2026, 11, 7, 12, 0, seq)).toISOString();
      const resetsAt =
        input.resets_at !== undefined
          ? input.resets_at
            ? new Date(input.resets_at).toISOString()
            : null
          : existing.resets_at;

      const updated: QuotaRecord = {
        ...existing,
        remaining_value: input.remaining_value,
        max_value: input.max_value ?? existing.max_value,
        resets_at: resetsAt,
        notified_at: input.clear_notified_at ? null : existing.notified_at,
        updated_at: loggedAt,
      };
      quotas.set(existing.id, updated);

      const snapshot: SnapshotRecord = {
        id: `snap-${seq}`,
        quota_id: existing.id,
        account_id: input.account_id ?? null,
        source: input.source,
        remaining_value: input.remaining_value,
        resets_at: resetsAt,
        raw_parsed_json: input.raw_parsed_json ?? null,
        logged_at: loggedAt,
      };
      snapshots.push(snapshot);

      return { quota: updated, snapshot };
    },
    async listSnapshots(filter: ListSnapshotsFilter = {}): Promise<SnapshotHistoryEntry[]> {
      let filtered = [...snapshots];
      if (filter.accountId !== undefined) {
        filtered = filtered.filter((item) => item.account_id === filter.accountId);
      }
      if (filter.quotaId !== undefined) {
        filtered = filtered.filter((item) => item.quota_id === filter.quotaId);
      }
      if (filter.source !== undefined) {
        filtered = filtered.filter((item) => item.source === filter.source);
      }

      const sorted = filtered.sort(
        (a, b) =>
          new Date(b.logged_at).getTime() - new Date(a.logged_at).getTime() ||
          b.id.localeCompare(a.id),
      );
      const offset = filter.offset ?? 0;
      const limit = filter.limit ?? 100;

      return sorted.slice(offset, offset + limit).map((item) => {
        const quota = quotas.get(item.quota_id);
        const account = item.account_id ? accounts.get(item.account_id) : undefined;
        return {
          ...item,
          quota_name: quota?.name ?? null,
          quota_type: quota?.type ?? null,
          account_provider: account?.provider ?? null,
          account_label: account?.label ?? null,
        };
      });
    },
  };

  return repo as unknown as QuqooRepository;
}

const TEST_AUTH = {
  getUser: async () => ({
    id: "user-1",
    email: "user@example.com",
    name: "Test User",
    hasGeminiKey: false,
    isOwner: true,
    apiToken: "quqoo_test",
    geminiApiKey: null,
  }),
};

describe("snapshots API handlers", () => {
  it("returns 503 when DATABASE_URL is not configured", async () => {
    const handlers = createSnapshotsHandlers(async () => null, TEST_AUTH);
    const response = await handlers.listSnapshots(new Request("http://localhost/api/snapshots"));
    expect(response.status).toBe(503);
    const payload = (await response.json()) as { code: string };
    expect(payload.code).toBe("DATABASE_NOT_CONFIGURED");
  });

  it("validates query parameters with Zod and returns 400 with issues on invalid filters", async () => {
    const repo = createInMemoryHistoryRepo();
    const handlers = createSnapshotsHandlers(async () => repo, TEST_AUTH);

    const badSource = await handlers.listSnapshots(
      new Request("http://localhost/api/snapshots?source=invalid&limit=0&offset=-1"),
    );
    expect(badSource.status).toBe(400);
    const errPayload = (await badSource.json()) as {
      error: string;
      issues: Array<{ path: string; message: string }>;
    };
    expect(errPayload.issues.length).toBeGreaterThanOrEqual(3);
  });

  it("returns reverse-chronological snapshots across screenshot parses and manual limit hits, supports filtering, and stays intact after meter reset", async () => {
    const repo = createInMemoryHistoryRepo();
    const quotasHandlers = createQuotasHandlers(async () => repo, TEST_AUTH);
    const snapshotsHandlers = createSnapshotsHandlers(async () => repo, TEST_AUTH);

    const claude = await repo.createAccount({ provider: "Claude", label: "Claude Code" });
    const antigravity = await repo.createAccount({ provider: "Antigravity", label: "Work #1" });

    const rollingQuota = await repo.createQuota({
      name: "5h Rolling",
      type: "rolling",
      remaining_value: 100,
      max_value: 100,
      account_ids: [claude.id],
    });
    const creditsQuota = await repo.createQuota({
      name: "AI Credits",
      type: "credits",
      remaining_value: 100,
      max_value: 100,
      account_ids: [antigravity.id],
    });

    // 3 screenshot parses + 1 manual limit hit in non-sequential order
    await quotasHandlers.confirmParsedQuota(
      new Request(`http://localhost/api/quotas/${rollingQuota.id}/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          account_id: claude.id,
          remaining_value: 75,
          resets_at: "2026-12-07T15:00:00.000Z",
          now: "2026-12-07T10:00:00.000Z",
        }),
      }),
      rollingQuota.id,
    );

    await quotasHandlers.confirmParsedQuota(
      new Request(`http://localhost/api/quotas/${creditsQuota.id}/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          account_id: antigravity.id,
          remaining_value: 42,
          resets_at: null,
          now: "2026-12-08T09:00:00.000Z",
        }),
      }),
      creditsQuota.id,
    );

    await quotasHandlers.applyAction(
      new Request(`http://localhost/api/quotas/${rollingQuota.id}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "hit_limit",
          account_id: claude.id,
          now: "2026-12-09T14:00:00.000Z",
        }),
      }),
      rollingQuota.id,
    );

    await quotasHandlers.confirmParsedQuota(
      new Request(`http://localhost/api/quotas/${creditsQuota.id}/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          account_id: antigravity.id,
          remaining_value: 18,
          resets_at: "2026-12-11T00:00:00.000Z",
          now: "2026-12-10T11:30:00.000Z",
        }),
      }),
      creditsQuota.id,
    );

    // Even after the rolling meter resets to Available (both via time passing and Start Session),
    // all historical snapshots remain intact.
    const reloadedRolling = await repo.getQuotaById(rollingQuota.id);
    expect(reloadedRolling).not.toBeNull();
    const afterResetNow = new Date("2026-12-09T20:00:00.000Z");
    expect(projectQuota(reloadedRolling!, afterResetNow).status).toBe("Available");

    await quotasHandlers.applyAction(
      new Request(`http://localhost/api/quotas/${rollingQuota.id}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "start_session",
          account_id: claude.id,
          now: "2026-12-09T20:05:00.000Z",
        }),
      }),
      rollingQuota.id,
    );

    const allRes = await snapshotsHandlers.listSnapshots(
      new Request("http://localhost/api/snapshots"),
    );
    expect(allRes.status).toBe(200);
    const allPayload = (await allRes.json()) as { snapshots: SnapshotHistoryEntry[] };

    expect(allPayload.snapshots).toHaveLength(4);
    expect(
      allPayload.snapshots.map((item) => ({
        source: item.source,
        remaining_value: item.remaining_value,
        logged_at: item.logged_at,
        quota_id: item.quota_id,
      })),
    ).toEqual([
      {
        source: "screenshot",
        remaining_value: 18,
        logged_at: "2026-12-10T11:30:00.000Z",
        quota_id: creditsQuota.id,
      },
      {
        source: "manual",
        remaining_value: 0,
        logged_at: "2026-12-09T14:00:00.000Z",
        quota_id: rollingQuota.id,
      },
      {
        source: "screenshot",
        remaining_value: 42,
        logged_at: "2026-12-08T09:00:00.000Z",
        quota_id: creditsQuota.id,
      },
      {
        source: "screenshot",
        remaining_value: 75,
        logged_at: "2026-12-07T10:00:00.000Z",
        quota_id: rollingQuota.id,
      },
    ]);

    const filteredRes = await snapshotsHandlers.listSnapshots(
      new Request(`http://localhost/api/snapshots?account_id=${encodeURIComponent(claude.id)}`),
    );
    expect(filteredRes.status).toBe(200);
    const filteredPayload = (await filteredRes.json()) as { snapshots: SnapshotHistoryEntry[] };
    expect(filteredPayload.snapshots).toHaveLength(2);
    expect(filteredPayload.snapshots.map((item) => item.source)).toEqual(["manual", "screenshot"]);
    expect(filteredPayload.snapshots[0]).toMatchObject({
      account_provider: "Claude",
      account_label: "Claude Code",
      quota_name: "5h Rolling",
      resets_at: "2026-12-09T19:00:00.000Z",
    });

    const manualOnlyRes = await snapshotsHandlers.listSnapshots(
      new Request("http://localhost/api/snapshots?source=manual&limit=1&offset=0"),
    );
    expect(manualOnlyRes.status).toBe(200);
    const manualOnlyPayload = (await manualOnlyRes.json()) as { snapshots: SnapshotHistoryEntry[] };
    expect(manualOnlyPayload.snapshots).toHaveLength(1);
    expect(manualOnlyPayload.snapshots[0]?.remaining_value).toBe(0);
  });
});
