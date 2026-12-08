import { describe, expect, it } from "vitest";
import type {
  AccountRecord,
  CreateAccountInput,
  CreateQuotaInput,
  QuotaRecord,
  QuotaWithAccountIds,
  QuqooRepository,
  RecordQuotaUpdateWithSnapshotInput,
  SnapshotRecord,
  UpdateQuotaInput,
} from "@/data/repository";
import { createQuotasHandlers } from "./quotas";

function createInMemoryQuotaRepo() {
  const accounts = new Map<string, AccountRecord>();
  const quotas = new Map<string, QuotaRecord>();
  const links = new Set<string>();
  const snapshots: SnapshotRecord[] = [];
  let seq = 0;

  const key = (accountId: string, quotaId: string) => `${accountId}::${quotaId}`;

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
        created_at: new Date(Date.UTC(2026, 11, 7, 12, 0, seq)).toISOString(),
      };
      accounts.set(record.id, record);
      return record;
    },
    async listQuotas(): Promise<QuotaWithAccountIds[]> {
      return Array.from(quotas.values()).map((q) => ({
        ...q,
        account_ids: Array.from(accounts.keys()).filter((accId) =>
          links.has(key(accId, q.id)),
        ),
      }));
    },
    async getQuotaById(id: string): Promise<QuotaWithAccountIds | null> {
      const q = quotas.get(id);
      if (!q) {
        return null;
      }
      return {
        ...q,
        account_ids: Array.from(accounts.keys()).filter((accId) =>
          links.has(key(accId, q.id)),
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
        updated_at: new Date(Date.UTC(2026, 11, 7, 12, 0, seq)).toISOString(),
      };
      quotas.set(record.id, record);
      const uniqueAccountIds = Array.from(new Set(input.account_ids ?? []));
      for (const accId of uniqueAccountIds) {
        links.add(key(accId, record.id));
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
        name: input.name ?? existing.name,
        type: input.type ?? existing.type,
        window_minutes:
          input.window_minutes !== undefined
            ? input.window_minutes
            : existing.window_minutes,
        remaining_value: input.remaining_value ?? existing.remaining_value,
        max_value: input.max_value ?? existing.max_value,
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
          : new Date(Date.UTC(2026, 11, 7, 13, 0, 0)).toISOString(),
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
        : new Date(Date.UTC(2026, 11, 7, 14, 0, seq)).toISOString();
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
        notified_at: input.clear_notified_at
          ? null
          : input.notified_at !== undefined
            ? input.notified_at
              ? new Date(input.notified_at).toISOString()
              : null
            : existing.notified_at,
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
    getSnapshots() {
      return [...snapshots];
    },
    async deleteQuota(id: string): Promise<boolean> {
      if (!quotas.has(id)) {
        return false;
      }
      quotas.delete(id);
      for (const accId of accounts.keys()) {
        links.delete(key(accId, id));
      }
      return true;
    },
    async linkAccountToQuota(accountId: string, quotaId: string) {
      const link = key(accountId, quotaId);
      const created = !links.has(link);
      links.add(link);
      return { linked: true, created };
    },
    async unlinkAccountFromQuota(accountId: string, quotaId: string): Promise<boolean> {
      const link = key(accountId, quotaId);
      if (!links.has(link)) {
        return false;
      }
      links.delete(link);
      return true;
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

describe("quotas and shared pool API handlers", () => {
  it("validates quota meter creation with Zod", async () => {
    const repo = createInMemoryQuotaRepo();
    const handlers = createQuotasHandlers(async () => repo, TEST_AUTH);

    const invalidType = await handlers.createQuota(
      new Request("http://localhost/api/quotas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "",
          type: "hourly",
          remaining_value: -1,
          max_value: 0,
          resets_at: "invalid-date",
        }),
      }),
    );
    expect(invalidType.status).toBe(400);
    const errPayload = (await invalidType.json()) as {
      issues: Array<{ path: string; message: string }>;
    };
    expect(errPayload.issues.length).toBeGreaterThanOrEqual(4);

    const missingAccount = await handlers.createQuota(
      new Request("http://localhost/api/quotas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "5h Rolling",
          type: "rolling",
          remaining_value: 100,
          max_value: 100,
          account_ids: ["does-not-exist"],
        }),
      }),
    );
    expect(missingAccount.status).toBe(404);
  });

  it("links two Claude accounts to one shared 5h meter and preserves meter on unlink", async () => {
    const repo = createInMemoryQuotaRepo();
    const handlers = createQuotasHandlers(async () => repo, TEST_AUTH);

    const claudeWeb = await repo.createAccount({
      provider: "Claude",
      label: "Claude Web",
      profile_hint: "Chrome: Personal",
    });
    const claudeCode = await repo.createAccount({
      provider: "Claude",
      label: "Claude Code",
      profile_hint: "--profile personal",
    });

    const createRes = await handlers.createQuota(
      new Request("http://localhost/api/quotas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "5h Rolling Window",
          type: "rolling",
          window_minutes: 300,
          remaining_value: 100,
          max_value: 100,
          account_ids: [claudeWeb.id],
        }),
      }),
    );
    expect(createRes.status).toBe(201);
    const { quota } = (await createRes.json()) as { quota: QuotaWithAccountIds };
    expect(quota.account_ids).toEqual([claudeWeb.id]);

    const linkRes = await handlers.linkAccount(
      new Request(`http://localhost/api/quotas/${quota.id}/accounts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ account_id: claudeCode.id }),
      }),
      quota.id,
    );
    expect(linkRes.status).toBe(201);
    const linkedPayload = (await linkRes.json()) as {
      linked: boolean;
      created: boolean;
      quota: QuotaWithAccountIds;
    };
    expect(linkedPayload.linked).toBe(true);
    expect(linkedPayload.created).toBe(true);
    expect(linkedPayload.quota.account_ids).toEqual([claudeWeb.id, claudeCode.id]);

    // Idempotent re-link returns 200 with created: false.
    const relinkRes = await handlers.linkAccount(
      new Request(`http://localhost/api/quotas/${quota.id}/accounts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ account_id: claudeCode.id }),
      }),
      quota.id,
    );
    expect(relinkRes.status).toBe(200);
    const relinkPayload = (await relinkRes.json()) as { created: boolean };
    expect(relinkPayload.created).toBe(false);

    // Updating the shared meter updates the single record seen by both accounts.
    const updateRes = await handlers.updateQuota(
      new Request(`http://localhost/api/quotas/${quota.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          remaining_value: 0,
          resets_at: "2026-12-07T19:00:00.000Z",
        }),
      }),
      quota.id,
    );
    expect(updateRes.status).toBe(200);
    const updated = (await updateRes.json()) as { quota: QuotaWithAccountIds };
    expect(updated.quota.remaining_value).toBe(0);
    expect(updated.quota.resets_at).toBe("2026-12-07T19:00:00.000Z");
    expect(updated.quota.account_ids).toEqual([claudeWeb.id, claudeCode.id]);

    // Unlinking Claude Code leaves the meter intact for Claude Web.
    const unlinkRes = await handlers.unlinkAccount(
      new Request(
        `http://localhost/api/quotas/${quota.id}/accounts?account_id=${claudeCode.id}`,
        { method: "DELETE" },
      ),
      quota.id,
    );
    expect(unlinkRes.status).toBe(200);
    const unlinked = (await unlinkRes.json()) as {
      unlinked: boolean;
      quota: QuotaWithAccountIds;
    };
    expect(unlinked.unlinked).toBe(true);
    expect(unlinked.quota.account_ids).toEqual([claudeWeb.id]);

    // Unlinking an already unlinked account returns 404.
    const unlinkAgainRes = await handlers.unlinkAccount(
      new Request(`http://localhost/api/quotas/${quota.id}/accounts`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ account_id: claudeCode.id }),
      }),
      quota.id,
    );
    expect(unlinkAgainRes.status).toBe(404);
  });

  it("applies 1-click start_session and hit_limit actions with active-window check and manual snapshot logging", async () => {
    const repo = createInMemoryQuotaRepo();
    const typedRepo = repo as unknown as QuqooRepository & {
      getSnapshots: () => SnapshotRecord[];
    };
    const handlers = createQuotasHandlers(async () => repo, {
      ...TEST_AUTH,
      now: () => new Date("2026-12-07T14:00:00.000Z"),
    });

    const claudeWeb = await repo.createAccount({
      provider: "Claude",
      label: "Claude Web",
    });
    const claudeCode = await repo.createAccount({
      provider: "Claude",
      label: "Claude Code",
    });
    const otherAccount = await repo.createAccount({
      provider: "ChatGPT",
      label: "Plus",
    });

    const rolling = await repo.createQuota({
      name: "5h Shared Window",
      type: "rolling",
      window_minutes: 300,
      remaining_value: 100,
      max_value: 100,
      notified_at: "2026-12-07T12:00:00.000Z",
      account_ids: [claudeWeb.id, claudeCode.id],
    });

    const weekly = await repo.createQuota({
      name: "Weekly Cap",
      type: "weekly",
      window_minutes: null,
      remaining_value: 50,
      max_value: 100,
      resets_at: "2026-12-14T00:00:00.000Z",
      account_ids: [claudeWeb.id],
    });

    // Rejects Start Session on non-rolling meters.
    const weeklyStartRes = await handlers.applyAction(
      new Request(`http://localhost/api/quotas/${weekly.id}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "start_session" }),
      }),
      weekly.id,
    );
    expect(weeklyStartRes.status).toBe(400);

    // Rejects account_id not linked to this quota meter.
    const unlinkedAccountRes = await handlers.applyAction(
      new Request(`http://localhost/api/quotas/${rolling.id}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "start_session",
          account_id: otherAccount.id,
        }),
      }),
      rolling.id,
    );
    expect(unlinkedAccountRes.status).toBe(400);

    // Starts rolling session at 14:00 -> resets_at 19:00 without snapshot.
    const startRes = await handlers.applyAction(
      new Request(`http://localhost/api/quotas/${rolling.id}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "start_session",
          account_id: claudeWeb.id,
        }),
      }),
      rolling.id,
    );
    expect(startRes.status).toBe(200);
    const startPayload = (await startRes.json()) as {
      quota: QuotaWithAccountIds;
      snapshot: SnapshotRecord | null;
    };
    expect(startPayload.quota.resets_at).toBe("2026-12-07T19:00:00.000Z");
    expect(startPayload.quota.notified_at).toBeNull();
    expect(startPayload.snapshot).toBeNull();

    // Calling Start Session again while window is active requires confirmation (409).
    const conflictRes = await handlers.applyAction(
      new Request(`http://localhost/api/quotas/${rolling.id}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "start_session",
          now: "2026-12-07T15:00:00.000Z",
        }),
      }),
      rolling.id,
    );
    expect(conflictRes.status).toBe(409);
    const conflictPayload = (await conflictRes.json()) as {
      code: string;
      active_resets_at: string;
    };
    expect(conflictPayload.code).toBe("ACTIVE_WINDOW_CONFIRMATION_REQUIRED");
    expect(conflictPayload.active_resets_at).toBe("2026-12-07T19:00:00.000Z");

    // Passing overwrite_active_window: true updates resets_at to 15:00 + 5h = 20:00.
    const overwriteRes = await handlers.applyAction(
      new Request(`http://localhost/api/quotas/${rolling.id}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "start_session",
          now: "2026-12-07T15:00:00.000Z",
          overwrite_active_window: true,
        }),
      }),
      rolling.id,
    );
    expect(overwriteRes.status).toBe(200);
    const overwritePayload = (await overwriteRes.json()) as {
      quota: QuotaWithAccountIds;
    };
    expect(overwritePayload.quota.resets_at).toBe("2026-12-07T20:00:00.000Z");

    // Hit Limit from Claude Code updates shared rolling meter and logs manual snapshot.
    const hitRollingRes = await handlers.applyAction(
      new Request(`http://localhost/api/quotas/${rolling.id}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "hit_limit",
          account_id: claudeCode.id,
          now: "2026-12-07T16:00:00.000Z",
        }),
      }),
      rolling.id,
    );
    expect(hitRollingRes.status).toBe(200);
    const hitRollingPayload = (await hitRollingRes.json()) as {
      quota: QuotaWithAccountIds;
      snapshot: SnapshotRecord;
    };
    expect(hitRollingPayload.quota.remaining_value).toBe(0);
    expect(hitRollingPayload.quota.resets_at).toBe("2026-12-07T21:00:00.000Z");
    expect(hitRollingPayload.quota.account_ids).toEqual([claudeWeb.id, claudeCode.id]);
    expect(hitRollingPayload.snapshot).toMatchObject({
      quota_id: rolling.id,
      account_id: claudeCode.id,
      source: "manual",
      remaining_value: 0,
      resets_at: "2026-12-07T21:00:00.000Z",
      logged_at: "2026-12-07T16:00:00.000Z",
    });

    // Hit Limit on weekly meter keeps scheduled periodic resets_at and logs manual snapshot.
    const hitWeeklyRes = await handlers.applyAction(
      new Request(`http://localhost/api/quotas/${weekly.id}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "hit_limit",
          account_id: claudeWeb.id,
          now: "2026-12-07T16:30:00.000Z",
        }),
      }),
      weekly.id,
    );
    expect(hitWeeklyRes.status).toBe(200);
    const hitWeeklyPayload = (await hitWeeklyRes.json()) as {
      quota: QuotaWithAccountIds;
      snapshot: SnapshotRecord;
    };
    expect(hitWeeklyPayload.quota.remaining_value).toBe(0);
    expect(hitWeeklyPayload.quota.resets_at).toBe("2026-12-14T00:00:00.000Z");
    expect(hitWeeklyPayload.snapshot.source).toBe("manual");
    expect(typedRepo.getSnapshots()).toHaveLength(2);
  });

  it("confirms parsed screenshot updates, updates shared meters, and logs screenshot snapshots", async () => {
    const repo = createInMemoryQuotaRepo();
    const typedRepo = repo as ReturnType<typeof createInMemoryQuotaRepo> & QuqooRepository;
    const handlers = createQuotasHandlers(async () => typedRepo, {
      ...TEST_AUTH,
      now: () => new Date("2026-12-07T17:00:00.000Z"),
    });

    const claudeWeb = await repo.createAccount({ provider: "Claude", label: "Web" });
    const claudeCode = await repo.createAccount({ provider: "Claude", label: "Code" });
    const otherAcc = await repo.createAccount({ provider: "Antigravity", label: "Main" });

    const creditsPool = await repo.createQuota({
      name: "AI Credits",
      type: "credits",
      remaining_value: 100,
      max_value: 100,
      resets_at: null,
      notified_at: "2026-12-07T10:00:00.000Z",
      account_ids: [claudeWeb.id, claudeCode.id],
    });

    const rawParsed = {
      provider: "Claude",
      account_identifier: "Code",
      meter_type: "credits",
      remaining_value: 42,
      max_value: 200,
      quota_percent_remaining: 21,
      resets_at: "2026-12-08T00:00:00.000Z",
      relative_reset_text: null,
      confidence: "high",
      notes: null,
      captured_at: "2026-12-07T16:59:30.000Z",
    };

    const confirmRes = await handlers.confirmParsedQuota(
      new Request(`http://localhost/api/quotas/${creditsPool.id}/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          account_id: claudeCode.id,
          remaining_value: 38,
          max_value: 200,
          resets_at: "2026-12-08T00:00:00.000Z",
          raw_parsed_json: rawParsed,
          now: "2026-12-07T17:00:00.000Z",
        }),
      }),
      creditsPool.id,
    );

    expect(confirmRes.status).toBe(200);
    const confirmPayload = (await confirmRes.json()) as {
      quota: QuotaWithAccountIds;
      snapshot: SnapshotRecord;
    };

    expect(confirmPayload.quota).toMatchObject({
      id: creditsPool.id,
      remaining_value: 38,
      max_value: 200,
      resets_at: "2026-12-08T00:00:00.000Z",
      notified_at: null,
      account_ids: [claudeWeb.id, claudeCode.id],
    });
    expect(confirmPayload.snapshot).toMatchObject({
      quota_id: creditsPool.id,
      account_id: claudeCode.id,
      source: "screenshot",
      remaining_value: 38,
      resets_at: "2026-12-08T00:00:00.000Z",
      raw_parsed_json: rawParsed,
      logged_at: "2026-12-07T17:00:00.000Z",
    });

    // Rejects unlinked account_id with 400.
    const unlinkedRes = await handlers.confirmParsedQuota(
      new Request(`http://localhost/api/quotas/${creditsPool.id}/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          account_id: otherAcc.id,
          remaining_value: 10,
          resets_at: null,
        }),
      }),
      creditsPool.id,
    );
    expect(unlinkedRes.status).toBe(400);

    // Rejects missing quota with 404.
    const missingQuotaRes = await handlers.confirmParsedQuota(
      new Request("http://localhost/api/quotas/missing-q/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          remaining_value: 10,
          resets_at: null,
        }),
      }),
      "missing-q",
    );
    expect(missingQuotaRes.status).toBe(404);

    // Rejects negative remaining_value with 400.
    const invalidRes = await handlers.confirmParsedQuota(
      new Request(`http://localhost/api/quotas/${creditsPool.id}/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          remaining_value: -1,
          resets_at: null,
        }),
      }),
      creditsPool.id,
    );
    expect(invalidRes.status).toBe(400);

    // Returns 503 when database is not configured.
    const noDbHandlers = createQuotasHandlers(async () => null, TEST_AUTH);
    const noDbRes = await noDbHandlers.confirmParsedQuota(
      new Request(`http://localhost/api/quotas/${creditsPool.id}/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          remaining_value: 10,
          resets_at: null,
        }),
      }),
      creditsPool.id,
    );
    expect(noDbRes.status).toBe(503);

    // Delete quota removes it cleanly and returns 404 on repeat delete.
    const deleteRes = await handlers.deleteQuota(
      new Request(`http://localhost/api/quotas/${creditsPool.id}`, { method: "DELETE" }),
      creditsPool.id,
    );
    expect(deleteRes.status).toBe(200);
    expect(await deleteRes.json()).toEqual({ deleted: true });

    const repeatDeleteRes = await handlers.deleteQuota(
      new Request(`http://localhost/api/quotas/${creditsPool.id}`, { method: "DELETE" }),
      creditsPool.id,
    );
    expect(repeatDeleteRes.status).toBe(404);
  });
});
