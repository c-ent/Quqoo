import { describe, expect, it } from "vitest";
import type {
  AccountRecord,
  AccountWithQuotas,
  CreateAccountInput,
  CreateQuotaInput,
  QuotaRecord,
  QuotaWithAccountIds,
  QuqooRepository,
  UpdateAccountInput,
} from "@/data/repository";
import { createAccountsHandlers } from "./accounts";

function createInMemoryAccountRepo() {
  const accounts = new Map<string, AccountRecord>();
  const quotas = new Map<string, QuotaRecord>();
  const links = new Set<string>();
  let seq = 0;

  const key = (accountId: string, quotaId: string) => `${accountId}::${quotaId}`;

  const repo = {
    async listAccountsWithQuotas(): Promise<AccountWithQuotas[]> {
      return Array.from(accounts.values()).map((account) => ({
        ...account,
        quotas: Array.from(quotas.values()).filter((q) => links.has(key(account.id, q.id))),
      }));
    },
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
    async updateAccount(id: string, input: UpdateAccountInput): Promise<AccountRecord | null> {
      const existing = accounts.get(id);
      if (!existing) {
        return null;
      }
      const updated: AccountRecord = {
        ...existing,
        provider: input.provider ?? existing.provider,
        label: input.label ?? existing.label,
        profile_hint:
          input.profile_hint !== undefined ? input.profile_hint : existing.profile_hint,
        notes: input.notes !== undefined ? input.notes : existing.notes,
      };
      accounts.set(id, updated);
      return updated;
    },
    async deleteAccount(id: string) {
      if (!accounts.has(id)) {
        return { deleted: false, deletedQuotaIds: [] };
      }
      const deletedQuotaIds: string[] = [];
      for (const quotaId of quotas.keys()) {
        if (!links.has(key(id, quotaId))) {
          continue;
        }
        const sharedElsewhere = Array.from(accounts.keys()).some(
          (otherId) => otherId !== id && links.has(key(otherId, quotaId)),
        );
        links.delete(key(id, quotaId));
        if (!sharedElsewhere) {
          quotas.delete(quotaId);
          deletedQuotaIds.push(quotaId);
        }
      }
      accounts.delete(id);
      return { deleted: true, deletedQuotaIds };
    },
    async getQuotaById(id: string): Promise<QuotaWithAccountIds | null> {
      const quota = quotas.get(id);
      if (!quota) {
        return null;
      }
      const accountIds = Array.from(accounts.keys()).filter((accId) =>
        links.has(key(accId, id)),
      );
      return { ...quota, account_ids: accountIds };
    },
    async createQuota(input: CreateQuotaInput): Promise<QuotaWithAccountIds> {
      seq += 1;
      const quota: QuotaRecord = {
        id: `quota-${seq}`,
        name: input.name,
        type: input.type,
        window_minutes: input.window_minutes ?? (input.type === "rolling" ? 300 : null),
        remaining_value: input.remaining_value,
        max_value: input.max_value,
        resets_at: input.resets_at ? String(input.resets_at) : null,
        notified_at: null,
        updated_at: new Date(Date.UTC(2026, 11, 7, 12, 0, seq)).toISOString(),
      };
      quotas.set(quota.id, quota);
      for (const accId of input.account_ids ?? []) {
        links.add(key(accId, quota.id));
      }
      return { ...quota, account_ids: [...(input.account_ids ?? [])] };
    },
    async linkAccountToQuota(accountId: string, quotaId: string) {
      const link = key(accountId, quotaId);
      const created = !links.has(link);
      links.add(link);
      return { linked: true, created };
    },
  };

  return {
    repo: repo as unknown as QuqooRepository,
    quotas,
  };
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

describe("accounts API handlers", () => {
  it("returns 503 when DATABASE_URL is not configured", async () => {
    const handlers = createAccountsHandlers(async () => null, TEST_AUTH);
    const res = await handlers.listAccounts(new Request("http://localhost/api/accounts"));
    expect(res.status).toBe(503);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe("DATABASE_NOT_CONFIGURED");
  });

  it("validates account creation payloads with Zod and normalizes optional fields", async () => {
    const { repo } = createInMemoryAccountRepo();
    const handlers = createAccountsHandlers(async () => repo, TEST_AUTH);

    const invalidJsonRes = await handlers.createAccount(
      new Request("http://localhost/api/accounts", {
        method: "POST",
        body: "{bad-json",
      }),
    );
    expect(invalidJsonRes.status).toBe(400);

    const invalidFieldsRes = await handlers.createAccount(
      new Request("http://localhost/api/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: "   ", label: "" }),
      }),
    );
    expect(invalidFieldsRes.status).toBe(400);
    const invalidPayload = (await invalidFieldsRes.json()) as {
      issues: Array<{ path: string; message: string }>;
    };
    expect(invalidPayload.issues.length).toBeGreaterThanOrEqual(2);

    const createRes = await handlers.createAccount(
      new Request("http://localhost/api/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: "Antigravity",
          label: "Work #1",
          profile_hint: "   ",
          notes: "  Primary IDE  ",
        }),
      }),
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { account: AccountWithQuotas };
    expect(created.account.provider).toBe("Antigravity");
    expect(created.account.label).toBe("Work #1");
    expect(created.account.profile_hint).toBeNull();
    expect(created.account.notes).toBe("Primary IDE");
  });

  it("supports duplicate labels under the same provider and editing accounts", async () => {
    const { repo } = createInMemoryAccountRepo();
    const handlers = createAccountsHandlers(async () => repo, TEST_AUTH);

    const first = await handlers.createAccount(
      new Request("http://localhost/api/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: "Claude",
          label: "Pro",
          profile_hint: "Chrome: Personal",
        }),
      }),
    );
    const second = await handlers.createAccount(
      new Request("http://localhost/api/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: "Claude",
          label: "Pro",
        }),
      }),
    );
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);

    const firstBody = (await first.json()) as { account: AccountWithQuotas };

    const emptyPatch = await handlers.updateAccount(
      new Request(`http://localhost/api/accounts/${firstBody.account.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }),
      firstBody.account.id,
    );
    expect(emptyPatch.status).toBe(400);

    const patchRes = await handlers.updateAccount(
      new Request(`http://localhost/api/accounts/${firstBody.account.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label: "Claude Web", profile_hint: "Chrome: Work" }),
      }),
      firstBody.account.id,
    );
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()) as { account: AccountWithQuotas };
    expect(patched.account.label).toBe("Claude Web");
    expect(patched.account.profile_hint).toBe("Chrome: Work");
  });

  it("deletes unshared meters on account delete while keeping shared pools intact", async () => {
    const { repo, quotas } = createInMemoryAccountRepo();
    const handlers = createAccountsHandlers(async () => repo, TEST_AUTH);

    const web = await repo.createAccount({ provider: "Claude", label: "Claude Web" });
    const code = await repo.createAccount({ provider: "Claude", label: "Claude Code" });

    const sharedPool = await repo.createQuota({
      name: "Claude 5h Rolling",
      type: "rolling",
      remaining_value: 100,
      max_value: 100,
      account_ids: [web.id, code.id],
    });
    const unsharedMeter = await repo.createQuota({
      name: "Web Weekly Extra",
      type: "weekly",
      remaining_value: 80,
      max_value: 100,
      account_ids: [web.id],
    });

    const delRes = await handlers.deleteAccount(
      new Request(`http://localhost/api/accounts/${web.id}`, { method: "DELETE" }),
      web.id,
    );
    expect(delRes.status).toBe(200);
    const delBody = (await delRes.json()) as { deleted: boolean; deletedQuotaIds: string[] };
    expect(delBody.deleted).toBe(true);
    expect(delBody.deletedQuotaIds).toEqual([unsharedMeter.id]);

    expect(quotas.has(unsharedMeter.id)).toBe(false);
    expect(quotas.has(sharedPool.id)).toBe(true);

    const remainingPool = await repo.getQuotaById(sharedPool.id);
    expect(remainingPool?.account_ids).toEqual([code.id]);
  });
});
