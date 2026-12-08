import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  AccountRecord,
  AccountWithQuotas,
  CreateAccountInput,
  CreateQuotaInput,
  QuotaRecord,
  QuotaWithAccountIds,
  QuqooRepository,
  RecordQuotaUpdateWithSnapshotInput,
  SnapshotRecord,
} from "@/data/repository";

const { resolveRepoMock } = vi.hoisted(() => ({
  resolveRepoMock: vi.fn<() => Promise<QuqooRepository | null>>(),
}));

vi.mock("@/lib/api/http", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api/http")>();
  return {
    ...actual,
    resolveConfiguredRepository: resolveRepoMock,
  };
});

import { POST } from "./route";

function createInMemoryUsageRepo(initial?: {
  accounts?: AccountRecord[];
  quotas?: Array<QuotaRecord & { account_ids?: string[] }>;
}) {
  const accounts = new Map<string, AccountRecord>();
  const quotas = new Map<string, QuotaRecord>();
  const links = new Set<string>();
  const snapshots: SnapshotRecord[] = [];
  let seq = 0;

  const linkKey = (accountId: string, quotaId: string) => `${accountId}::${quotaId}`;

  for (const account of initial?.accounts ?? []) {
    accounts.set(account.id, account);
  }
  for (const quota of initial?.quotas ?? []) {
    const { account_ids = [], ...record } = quota;
    quotas.set(record.id, record);
    for (const accountId of account_ids) {
      links.add(linkKey(accountId, record.id));
    }
  }

  const repo = {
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
      const accountIds = Array.from(new Set(input.account_ids ?? []));
      for (const accountId of accountIds) {
        links.add(linkKey(accountId, record.id));
      }
      return { ...record, account_ids: accountIds };
    },
    async listAccountsWithQuotas(): Promise<AccountWithQuotas[]> {
      return Array.from(accounts.values()).map((account) => ({
        ...account,
        quotas: Array.from(quotas.values()).filter((quota) =>
          links.has(linkKey(account.id, quota.id)),
        ),
      }));
    },
    async getQuotaById(id: string): Promise<QuotaWithAccountIds | null> {
      const quota = quotas.get(id);
      if (!quota) {
        return null;
      }
      return {
        ...quota,
        account_ids: Array.from(accounts.keys()).filter((accountId) =>
          links.has(linkKey(accountId, quota.id)),
        ),
      };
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
        : new Date().toISOString();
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
    async getUserByApiToken() {
      return null;
    },
    async getOwnerUser() {
      return null;
    },
    getSnapshots(): SnapshotRecord[] {
      return [...snapshots];
    },
  };

  return repo as unknown as QuqooRepository & {
    getSnapshots: () => SnapshotRecord[];
  };
}

describe("POST /api/usage", () => {
  const originalApiToken = process.env.QUQOO_API_TOKEN;
  let repo: ReturnType<typeof createInMemoryUsageRepo>;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.QUQOO_API_TOKEN = "quqoo-secret-token";
    repo = createInMemoryUsageRepo({
      accounts: [
        {
          id: "acc-antigravity-1",
          provider: "Antigravity",
          label: "Antigravity #1",
          profile_hint: "work@example.com",
          notes: null,
          created_at: "2026-12-07T09:00:00.000Z",
        },
        {
          id: "acc-claude-web",
          provider: "Claude",
          label: "Personal",
          profile_hint: "Chrome: Personal",
          notes: null,
          created_at: "2026-12-07T09:05:00.000Z",
        },
        {
          id: "acc-claude-code",
          provider: "Claude",
          label: "Claude Code",
          profile_hint: "--profile personal",
          notes: null,
          created_at: "2026-12-07T09:06:00.000Z",
        },
        {
          id: "acc-cursor-personal",
          provider: "Cursor",
          label: "Personal",
          profile_hint: null,
          notes: null,
          created_at: "2026-12-07T09:07:00.000Z",
        },
      ],
      quotas: [
        {
          id: "quota-ag-credits",
          name: "AI Credits",
          type: "credits",
          window_minutes: null,
          remaining_value: 50,
          max_value: 100,
          resets_at: "2026-12-10T00:00:00.000Z",
          notified_at: "2026-12-07T08:00:00.000Z",
          updated_at: "2026-12-07T09:00:00.000Z",
          account_ids: ["acc-antigravity-1"],
        },
        {
          id: "quota-claude-5h",
          name: "5h Rolling Window",
          type: "rolling",
          window_minutes: 300,
          remaining_value: 80,
          max_value: 100,
          resets_at: "2026-12-07T18:00:00.000Z",
          notified_at: "2026-12-07T12:00:00.000Z",
          updated_at: "2026-12-07T09:05:00.000Z",
          account_ids: ["acc-claude-web", "acc-claude-code"],
        },
        {
          id: "quota-cursor-credits-base",
          name: "Included Credits",
          type: "credits",
          window_minutes: null,
          remaining_value: 400,
          max_value: 500,
          resets_at: null,
          notified_at: null,
          updated_at: "2026-12-07T09:07:00.000Z",
          account_ids: ["acc-cursor-personal"],
        },
        {
          id: "quota-cursor-credits-bonus",
          name: "Fast Requests",
          type: "credits",
          window_minutes: null,
          remaining_value: 90,
          max_value: 100,
          resets_at: null,
          notified_at: null,
          updated_at: "2026-12-07T09:08:00.000Z",
          account_ids: ["acc-cursor-personal"],
        },
      ],
    });
    resolveRepoMock.mockImplementation(async () => repo);
  });

  afterEach(() => {
    if (originalApiToken === undefined) {
      delete process.env.QUQOO_API_TOKEN;
    } else {
      process.env.QUQOO_API_TOKEN = originalApiToken;
    }
  });

  it("returns 401 when bearer token is missing, invalid, or unconfigured", async () => {
    const makePayload = () =>
      JSON.stringify({
        account_label: "Antigravity #1",
        meter_type: "credits",
        remaining_value: 18,
      });

    // Missing Authorization header
    const missingAuth = await POST(
      new Request("http://localhost/api/usage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: makePayload(),
      }),
    );
    expect(missingAuth.status).toBe(401);

    // Wrong auth scheme
    const basicAuth = await POST(
      new Request("http://localhost/api/usage", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Basic quqoo-secret-token",
        },
        body: makePayload(),
      }),
    );
    expect(basicAuth.status).toBe(401);

    // Empty Bearer token
    const emptyBearer = await POST(
      new Request("http://localhost/api/usage", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer    ",
        },
        body: makePayload(),
      }),
    );
    expect(emptyBearer.status).toBe(401);

    // Wrong token (same length and different length)
    const wrongSameLen = await POST(
      new Request("http://localhost/api/usage", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer quqoo-secret-tokex",
        },
        body: makePayload(),
      }),
    );
    expect(wrongSameLen.status).toBe(401);

    const wrongDiffLen = await POST(
      new Request("http://localhost/api/usage", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer wrong",
        },
        body: makePayload(),
      }),
    );
    expect(wrongDiffLen.status).toBe(401);

    // Unconfigured QUQOO_API_TOKEN on server
    delete process.env.QUQOO_API_TOKEN;
    const unconfigured = await POST(
      new Request("http://localhost/api/usage", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer quqoo-secret-token",
        },
        body: makePayload(),
      }),
    );
    expect(unconfigured.status).toBe(401);

    process.env.QUQOO_API_TOKEN = "   ";
    const whitespaceToken = await POST(
      new Request("http://localhost/api/usage", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer    ",
        },
        body: makePayload(),
      }),
    );
    expect(whitespaceToken.status).toBe(401);
    expect(resolveRepoMock).not.toHaveBeenCalled();
  });

  it("returns 400 with field errors for malformed JSON or invalid Zod payloads", async () => {
    const authHeaders = {
      "Content-Type": "application/json",
      Authorization: "Bearer quqoo-secret-token",
    };

    const malformedJson = await POST(
      new Request("http://localhost/api/usage", {
        method: "POST",
        headers: authHeaders,
        body: "{not-json",
      }),
    );
    expect(malformedJson.status).toBe(400);

    const missingAccountRef = await POST(
      new Request("http://localhost/api/usage", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          meter_type: "credits",
          remaining_value: 18,
        }),
      }),
    );
    expect(missingAccountRef.status).toBe(400);
    const missingRefBody = (await missingAccountRef.json()) as {
      issues: Array<{ path: string; message: string }>;
    };
    expect(missingRefBody.issues.some((issue) => issue.path === "account_id")).toBe(true);

    const invalidFields = await POST(
      new Request("http://localhost/api/usage", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          account_label: "   ",
          meter_type: "daily",
          remaining_value: -5,
          max_value: 0,
          resets_at: "not-a-timestamp",
        }),
      }),
    );
    expect(invalidFields.status).toBe(400);
    const invalidFieldsBody = (await invalidFields.json()) as {
      code: string;
      issues: Array<{ path: string; message: string }>;
    };
    expect(invalidFieldsBody.code).toBe("VALIDATION_ERROR");
    const paths = invalidFieldsBody.issues.map((issue) => issue.path);
    expect(paths).toContain("account_label");
    expect(paths).toContain("meter_type");
    expect(paths).toContain("remaining_value");
    expect(paths).toContain("max_value");
    expect(paths).toContain("resets_at");
    expect(resolveRepoMock).not.toHaveBeenCalled();
  });

  it("returns 404 when account or matching meter type cannot be resolved", async () => {
    const authHeaders = {
      "Content-Type": "application/json",
      Authorization: "Bearer quqoo-secret-token",
    };

    const unknownLabel = await POST(
      new Request("http://localhost/api/usage", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          account_label: "Nonexistent #9",
          meter_type: "credits",
          remaining_value: 10,
        }),
      }),
    );
    expect(unknownLabel.status).toBe(404);
    expect(((await unknownLabel.json()) as { code: string }).code).toBe("ACCOUNT_NOT_FOUND");

    const unknownId = await POST(
      new Request("http://localhost/api/usage", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          account_id: "acc-does-not-exist",
          meter_type: "rolling",
          remaining_value: 0,
        }),
      }),
    );
    expect(unknownId.status).toBe(404);
    expect(((await unknownId.json()) as { code: string }).code).toBe("ACCOUNT_NOT_FOUND");

    // Account exists ("Antigravity #1") but has only a `credits` meter, not `weekly`.
    const missingMeterType = await POST(
      new Request("http://localhost/api/usage", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          account_label: "Antigravity #1",
          meter_type: "weekly",
          remaining_value: 25,
        }),
      }),
    );
    expect(missingMeterType.status).toBe(404);
    expect(((await missingMeterType.json()) as { code: string }).code).toBe("METER_NOT_FOUND");

    // Unmatched provider filter alongside valid label
    const mismatchedProvider = await POST(
      new Request("http://localhost/api/usage", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          account_label: "Antigravity #1",
          provider: "Claude",
          meter_type: "credits",
          remaining_value: 18,
        }),
      }),
    );
    expect(mismatchedProvider.status).toBe(404);
    expect(repo.getSnapshots()).toHaveLength(0);
  });

  it("returns 200, updates meter by account_label, and logs a webhook snapshot", async () => {
    const response = await POST(
      new Request("http://localhost/api/usage", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer quqoo-secret-token",
        },
        body: JSON.stringify({
          account_label: "antigravity #1",
          meter_type: "credits",
          remaining_value: 18,
        }),
      }),
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      account: { id: string; provider: string; label: string };
      quota: QuotaWithAccountIds;
      snapshot: SnapshotRecord;
    };

    expect(body.account).toEqual({
      id: "acc-antigravity-1",
      provider: "Antigravity",
      label: "Antigravity #1",
    });
    expect(body.quota).toMatchObject({
      id: "quota-ag-credits",
      remaining_value: 18,
      max_value: 100,
      resets_at: "2026-12-10T00:00:00.000Z",
      notified_at: "2026-12-07T08:00:00.000Z",
      account_ids: ["acc-antigravity-1"],
    });
    expect(body.snapshot).toMatchObject({
      quota_id: "quota-ag-credits",
      account_id: "acc-antigravity-1",
      source: "webhook",
      remaining_value: 18,
      resets_at: "2026-12-10T00:00:00.000Z",
    });
    expect(repo.getSnapshots()).toHaveLength(1);
  });

  it("returns 200 when updating a shared pool by account_id, normalizes resets_at to UTC, and clears notified_at", async () => {
    const response = await POST(
      new Request("http://localhost/api/usage", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "bearer quqoo-secret-token",
        },
        body: JSON.stringify({
          account_id: "acc-claude-code",
          meter_type: "rolling",
          remaining_value: 0,
          max_value: 100,
          resets_at: "2026-12-08T04:00:00+08:00",
        }),
      }),
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      account: { id: string; provider: string; label: string };
      quota: QuotaWithAccountIds;
      snapshot: SnapshotRecord;
    };

    expect(body.account.id).toBe("acc-claude-code");
    expect(body.quota).toMatchObject({
      id: "quota-claude-5h",
      remaining_value: 0,
      max_value: 100,
      resets_at: "2026-12-07T20:00:00.000Z",
      notified_at: null,
      account_ids: ["acc-claude-web", "acc-claude-code"],
    });
    expect(body.snapshot).toMatchObject({
      quota_id: "quota-claude-5h",
      account_id: "acc-claude-code",
      source: "webhook",
      remaining_value: 0,
      resets_at: "2026-12-07T20:00:00.000Z",
    });
  });

  it("disambiguates duplicate account labels by meter_type/provider and matches multiple meters by max_value", async () => {
    // Two accounts are labeled "Personal": Claude ("rolling") and Cursor ("credits").
    const response = await POST(
      new Request("http://localhost/api/usage", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer quqoo-secret-token",
        },
        body: JSON.stringify({
          account_label: "Personal",
          meter_type: "credits",
          remaining_value: 350,
          max_value: 500,
        }),
      }),
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      account: { id: string; provider: string; label: string };
      quota: QuotaWithAccountIds;
      snapshot: SnapshotRecord;
    };

    expect(body.account.id).toBe("acc-cursor-personal");
    expect(body.quota.id).toBe("quota-cursor-credits-base");
    expect(body.quota.remaining_value).toBe(350);
    expect(body.snapshot.source).toBe("webhook");
  });

  it("returns 503 when database is not configured", async () => {
    resolveRepoMock.mockResolvedValueOnce(null);

    const response = await POST(
      new Request("http://localhost/api/usage", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer quqoo-secret-token",
        },
        body: JSON.stringify({
          account_label: "Antigravity #1",
          meter_type: "credits",
          remaining_value: 18,
        }),
      }),
    );

    expect(response.status).toBe(503);
    expect(((await response.json()) as { code: string }).code).toBe("DATABASE_NOT_CONFIGURED");
  });
});
