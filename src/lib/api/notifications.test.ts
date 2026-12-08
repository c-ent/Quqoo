import { describe, expect, it, vi } from "vitest";
import type {
  AccountRecord,
  CreateQuotaInput,
  QuotaRecord,
  QuotaWithAccountIds,
  QuqooRepository,
} from "@/data/repository";
import { createNotificationsHandlers } from "./notifications";

function createInMemoryNotificationRepo(initial?: {
  accounts?: AccountRecord[];
  quotas?: Array<QuotaRecord & { account_ids?: string[] }>;
}) {
  const accounts = new Map<string, AccountRecord>();
  const quotas = new Map<string, QuotaRecord>();
  const links = new Map<string, string[]>();

  for (const acc of initial?.accounts ?? []) {
    accounts.set(acc.id, acc);
  }
  for (const q of initial?.quotas ?? []) {
    const { account_ids = [], ...record } = q;
    quotas.set(record.id, record);
    links.set(record.id, [...account_ids]);
  }

  let claimCount = 0;

  const repo = {
    async listAccounts(): Promise<AccountRecord[]> {
      return Array.from(accounts.values());
    },
    async getQuotaById(id: string): Promise<QuotaWithAccountIds | null> {
      const quota = quotas.get(id);
      if (!quota) {
        return null;
      }
      return {
        ...quota,
        account_ids: links.get(id) ?? [],
      };
    },
    async claimQuotaResetNotification(
      quotaId: string,
      notifiedAt: string | Date,
    ): Promise<QuotaRecord | null> {
      const existing = quotas.get(quotaId);
      if (!existing) {
        return null;
      }
      const eligible =
        existing.notified_at === null ||
        (existing.resets_at !== null &&
          new Date(existing.notified_at).getTime() < new Date(existing.resets_at).getTime());
      if (!eligible) {
        return null;
      }

      claimCount += 1;
      const notifiedIso =
        notifiedAt instanceof Date ? notifiedAt.toISOString() : new Date(notifiedAt).toISOString();
      const updated: QuotaRecord = {
        ...existing,
        notified_at: notifiedIso,
        updated_at: notifiedIso,
      };
      quotas.set(quotaId, updated);
      return updated;
    },
    async createQuota(input: CreateQuotaInput): Promise<QuotaWithAccountIds> {
      throw new Error(`Not implemented in test stub: ${input.name}`);
    },
    getClaimCount() {
      return claimCount;
    },
  };

  return repo as unknown as QuqooRepository & { getClaimCount: () => number };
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

describe("POST /api/notifications/reset handler", () => {
  it("claims a reset window atomically and dispatches at most one outbound webhook", async () => {
    const repo = createInMemoryNotificationRepo({
      accounts: [
        {
          id: "acc-1",
          provider: "Claude",
          label: "Web",
          profile_hint: null,
          notes: null,
          created_at: "2026-12-07T10:00:00.000Z",
        },
        {
          id: "acc-2",
          provider: "Claude",
          label: "Code",
          profile_hint: null,
          notes: null,
          created_at: "2026-12-07T10:01:00.000Z",
        },
      ],
      quotas: [
        {
          id: "q-shared",
          name: "5h Rolling",
          type: "rolling",
          window_minutes: 300,
          remaining_value: 0,
          max_value: 100,
          resets_at: "2026-12-07T19:00:00.000Z",
          notified_at: null,
          updated_at: "2026-12-07T14:00:00.000Z",
          account_ids: ["acc-1", "acc-2"],
        },
      ],
    });

    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    const now = new Date("2026-12-07T19:00:05.000Z");
    const handlers = createNotificationsHandlers(async () => repo, {
      ...TEST_AUTH,
      now: () => now,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const firstRes = await handlers.triggerResetAlerts(
      new Request("http://localhost/api/notifications/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          quota_ids: ["q-shared"],
          webhook_url: "https://discord.com/api/webhooks/12345/token",
        }),
      }),
    );

    expect(firstRes.status).toBe(200);
    const firstJson = (await firstRes.json()) as {
      results: Array<{
        quota_id: string;
        claimed: boolean;
        reason: string;
        quota: QuotaWithAccountIds | null;
        webhook: { attempted: boolean; sent: boolean; provider?: string } | null;
      }>;
    };
    expect(firstJson.results).toHaveLength(1);
    expect(firstJson.results[0]).toMatchObject({
      quota_id: "q-shared",
      claimed: true,
      reason: "cooling_down_reset",
      webhook: {
        attempted: true,
        sent: true,
        provider: "discord",
      },
    });
    expect(firstJson.results[0].quota?.notified_at).toBe("2026-12-07T19:00:05.000Z");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const sentBody = JSON.parse(String(fetchMock.mock.calls[0][1]?.body)) as {
      content: string;
    };
    expect(sentBody.content).toContain("Claude · Web, Claude · Code");

    // Second call for the same reset window is duplicate-guarded and dispatches nothing.
    const secondRes = await handlers.triggerResetAlerts(
      new Request("http://localhost/api/notifications/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          quota_ids: ["q-shared"],
          webhook_url: "https://discord.com/api/webhooks/12345/token",
        }),
      }),
    );

    expect(secondRes.status).toBe(200);
    const secondJson = (await secondRes.json()) as {
      results: Array<{ claimed: boolean; reason: string }>;
    };
    expect(secondJson.results[0]).toMatchObject({
      claimed: false,
      reason: "already_notified",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(repo.getClaimCount()).toBe(1);
  });

  it("logs and returns webhook delivery failure without failing the HTTP response", async () => {
    const repo = createInMemoryNotificationRepo({
      quotas: [
        {
          id: "q-1",
          name: "Weekly",
          type: "weekly",
          window_minutes: null,
          remaining_value: 0,
          max_value: 100,
          resets_at: "2026-12-07T19:00:00.000Z",
          notified_at: null,
          updated_at: "2026-12-07T14:00:00.000Z",
          account_ids: [],
        },
      ],
    });

    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const fetchMock = vi.fn().mockRejectedValue(new Error("ECONNREFUSED"));
    const handlers = createNotificationsHandlers(async () => repo, {
      ...TEST_AUTH,
      now: () => new Date("2026-12-07T19:00:00.000Z"),
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const res = await handlers.triggerResetAlerts(
      new Request("http://localhost/api/notifications/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          quota_ids: ["q-1"],
          webhook_url: "https://api.telegram.org/bot123:ABC/sendMessage?chat_id=999",
        }),
      }),
    );

    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      results: Array<{
        claimed: boolean;
        webhook: { attempted: boolean; sent: boolean; provider?: string; error?: string };
      }>;
    };
    expect(json.results[0].claimed).toBe(true);
    expect(json.results[0].webhook).toEqual({
      attempted: true,
      sent: false,
      provider: "telegram",
      error: "ECONNREFUSED",
    });
    expect(consoleSpy).toHaveBeenCalled();
    consoleSpy.mockRestore();
  });

  it("validates payload and webhook URLs with Zod v4 and supports test mode", async () => {
    const repo = createInMemoryNotificationRepo();
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    const handlers = createNotificationsHandlers(async () => repo, {
      ...TEST_AUTH,
      now: () => new Date("2026-12-07T19:00:00.000Z"),
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const missingIds = await handlers.triggerResetAlerts(
      new Request("http://localhost/api/notifications/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }),
    );
    expect(missingIds.status).toBe(400);

    const invalidWebhook = await handlers.triggerResetAlerts(
      new Request("http://localhost/api/notifications/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          test: true,
          webhook_url: "https://api.telegram.org/bot123:ABC/sendMessage",
        }),
      }),
    );
    expect(invalidWebhook.status).toBe(400);

    const testOk = await handlers.triggerResetAlerts(
      new Request("http://localhost/api/notifications/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          test: true,
          webhook_url: "https://hooks.example.com/quqoo",
        }),
      }),
    );
    expect(testOk.status).toBe(200);
    const testJson = (await testOk.json()) as {
      test: boolean;
      webhook: { sent: boolean; provider?: string };
    };
    expect(testJson.test).toBe(true);
    expect(testJson.webhook.sent).toBe(true);
    expect(testJson.webhook.provider).toBe("generic");
  });

  it("returns 503 when database is not configured for non-test reset claims", async () => {
    const handlers = createNotificationsHandlers(async () => null, TEST_AUTH);
    const res = await handlers.triggerResetAlerts(
      new Request("http://localhost/api/notifications/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ quota_ids: ["q-1"] }),
      }),
    );
    expect(res.status).toBe(503);
  });
});
