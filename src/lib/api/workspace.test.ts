import { describe, expect, it, vi } from "vitest";
import type { AccountWithQuotas, QuotaWithAccountIds, QuqooRepository } from "@/data/repository";
import type { AuthenticatedUser } from "@/lib/auth";
import { createWorkspaceHandlers } from "./workspace";

const TEST_USER: AuthenticatedUser = {
  id: "user-1",
  email: "owner@example.com",
  name: "Owner",
  hasGeminiKey: true,
  isOwner: true,
  apiToken: "quqoo_test_token",
  geminiApiKey: "secret-key",
};

describe("createWorkspaceHandlers", () => {
  it("returns null user and empty collections when unauthenticated", async () => {
    const resolveRepo = vi.fn();
    const handlers = createWorkspaceHandlers(resolveRepo, {
      getUser: async () => null,
    });

    const response = await handlers.getWorkspace(new Request("http://localhost/api/workspace"));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      user: null,
      accounts: [],
      quotas: [],
    });
    expect(resolveRepo).not.toHaveBeenCalled();
  });

  it("returns public user, accounts, and quotas in a single payload when authenticated", async () => {
    const accounts: AccountWithQuotas[] = [
      {
        id: "acc-1",
        provider: "claude",
        label: "Claude Pro",
        profile_hint: null,
        notes: null,
        created_at: "2026-12-08T00:00:00.000Z",
        quotas: [],
      },
    ];
    const quotas: QuotaWithAccountIds[] = [
      {
        id: "quota-1",
        name: "5h Rolling",
        type: "rolling",
        window_minutes: 300,
        remaining_value: 80,
        max_value: 100,
        resets_at: null,
        notified_at: null,
        updated_at: "2026-12-08T00:00:00.000Z",
        account_ids: ["acc-1"],
      },
    ];

    const listAccountsWithQuotas = vi.fn().mockResolvedValue(accounts);
    const listQuotas = vi.fn().mockResolvedValue(quotas);
    const repo = {
      listAccountsWithQuotas,
      listQuotas,
    } as unknown as QuqooRepository;

    const handlers = createWorkspaceHandlers(async () => repo, {
      getUser: async () => TEST_USER,
    });

    const response = await handlers.getWorkspace(new Request("http://localhost/api/workspace"));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toEqual({
      user: {
        id: "user-1",
        email: "owner@example.com",
        name: "Owner",
        hasGeminiKey: true,
        isOwner: true,
        apiToken: "quqoo_test_token",
      },
      accounts,
      quotas,
    });
    expect(body.user).not.toHaveProperty("geminiApiKey");
    expect(listAccountsWithQuotas).toHaveBeenCalledWith("user-1");
    expect(listQuotas).toHaveBeenCalledWith("user-1");
  });
});
