import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AccountWithQuotas, QuotaWithAccountIds } from "@/data/repository";
import {
  ACCOUNT_LAYOUT_STORAGE_KEY,
  loadAccountLayoutPreference,
  setAccountLayoutPreference,
} from "@/lib/layout-client";
import * as privacyClient from "@/lib/privacy-client";
import { AccountForm } from "./AccountForm";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
    prefetch: vi.fn(),
  }),
  usePathname: () => "/",
}));

import { AccountsWorkspace } from "./AccountsWorkspace";
import { SettingsModal } from "./SettingsModal";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("AccountsWorkspace", () => {
  it("defaults to By Provider view on initial render", () => {
    const nowIso = "2026-12-08T10:00:00.000Z";
    const quota: QuotaWithAccountIds = {
      id: "quota-1",
      name: "Current session",
      type: "rolling",
      window_minutes: 300,
      remaining_value: 80,
      max_value: 100,
      resets_at: "2026-12-08T13:00:00.000Z",
      notified_at: null,
      updated_at: nowIso,
      account_ids: ["acct-1"],
    };
    const account: AccountWithQuotas = {
      id: "acct-1",
      provider: "Claude",
      label: "Work",
      profile_hint: "work@example.com",
      notes: null,
      created_at: nowIso,
      quotas: [quota],
    };

    const html = renderToStaticMarkup(
      createElement(AccountsWorkspace, {
        initialAccounts: [account],
        initialQuotas: [quota],
        dbConfigured: true,
        initialNowIso: nowIso,
      }),
    );

    expect(html).toContain('aria-pressed="true" aria-label="By Provider view"');
    expect(html).toContain('aria-pressed="false" aria-label="Ready First view"');
    expect(html.indexOf('aria-label="By Provider view"')).toBeLessThan(
      html.indexOf('aria-label="Ready First view"'),
    );
    expect(html).toContain('aria-pressed="true" aria-label="List view"');
    expect(html).toContain('aria-pressed="false" aria-label="Boxes view"');
    expect(html).toContain('id="provider-heading-Claude"');
    expect(html).not.toContain('id="next-ready-heading-available"');
    expect(html).toContain('id="mobile-quick-paste-text-input"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('Work overall limit 80%');
    expect(html).not.toContain('aria-label="Filter accounts by provider"');
    expect(html).toContain('aria-label="Show all providers"');
    expect(html).toContain("w-full basis-full sm:w-auto sm:basis-auto");
  });

  it("renders the inline provider filter bar when multiple providers exist", () => {
    const nowIso = "2026-12-08T10:00:00.000Z";
    const claudeQuota: QuotaWithAccountIds = {
      id: "quota-1",
      name: "Current session",
      type: "rolling",
      window_minutes: 300,
      remaining_value: 80,
      max_value: 100,
      resets_at: "2026-12-08T13:00:00.000Z",
      notified_at: null,
      updated_at: nowIso,
      account_ids: ["acct-1"],
    };
    const agQuota: QuotaWithAccountIds = {
      id: "quota-2",
      name: "Gemini Models · 5h limit",
      type: "rolling",
      window_minutes: 300,
      remaining_value: 100,
      max_value: 100,
      resets_at: "2026-12-08T14:00:00.000Z",
      notified_at: null,
      updated_at: nowIso,
      account_ids: ["acct-2"],
    };
    const accounts: AccountWithQuotas[] = [
      {
        id: "acct-1",
        provider: "Claude",
        label: "Main",
        profile_hint: null,
        notes: null,
        created_at: nowIso,
        quotas: [claudeQuota],
      },
      {
        id: "acct-2",
        provider: "Antigravity",
        label: "DachWade",
        profile_hint: null,
        notes: null,
        created_at: nowIso,
        quotas: [agQuota],
      },
    ];

    const html = renderToStaticMarkup(
      createElement(AccountsWorkspace, {
        initialAccounts: accounts,
        initialQuotas: [claudeQuota, agQuota],
        dbConfigured: true,
        initialNowIso: nowIso,
      }),
    );

    expect(html).toContain('aria-label="Filter accounts by provider"');
    expect(html).toContain('aria-label="Filter to Antigravity only"');
    expect(html).toContain('aria-label="Filter to Claude only"');
  });

  it("renders step-by-step create wizard and Name or email / Alias or profile hint in edit mode", () => {
    const createHtml = renderToStaticMarkup(
      createElement(AccountForm, {
        mode: "create",
        onSubmit: vi.fn(),
        onCancel: vi.fn(),
      }),
    );

    expect(createHtml).toContain("Account setup steps");
    expect(createHtml).toContain("Provider");
    expect(createHtml).toContain("Details");
    expect(createHtml).toContain("Starting limit");
    expect(createHtml).toContain("Next");

    const editHtml = renderToStaticMarkup(
      createElement(AccountForm, {
        mode: "edit",
        initialAccount: {
          id: "acc-edit",
          provider: "Claude",
          label: "Work",
          profile_hint: null,
          notes: null,
          created_at: "2026-12-08T10:00:00.000Z",
        },
        onSubmit: vi.fn(),
        onCancel: vi.fn(),
      }),
    );

    expect(editHtml).toContain("Name or email");
    expect(editHtml).toContain("Alias or profile hint");
  });

  it("renders Hide emails setting and promotes alias when hide emails is enabled", () => {
    const nowIso = "2026-12-08T10:00:00.000Z";
    const quota: QuotaWithAccountIds = {
      id: "quota-1",
      name: "Gemini Models · 5h limit",
      type: "rolling",
      window_minutes: 300,
      remaining_value: 1,
      max_value: 100,
      resets_at: "2026-12-08T13:00:00.000Z",
      notified_at: null,
      updated_at: nowIso,
      account_ids: ["acct-1"],
    };
    const account: AccountWithQuotas = {
      id: "acct-1",
      provider: "Antigravity",
      label: "haze74799@gmail.com",
      profile_hint: "Haze",
      notes: null,
      created_at: nowIso,
      quotas: [quota],
    };

    vi.spyOn(privacyClient, "useHideEmails").mockReturnValue(true);

    const html = renderToStaticMarkup(
      createElement(AccountsWorkspace, {
        initialAccounts: [account],
        initialQuotas: [quota],
        dbConfigured: true,
        initialNowIso: nowIso,
      }),
    );

    expect(html).toContain("Settings");
    expect(html).toContain("Haze");
    expect(html).toContain("blur-[5px]");
    expect(html).toContain("haze74799@gmail.com");

    const settingsHtml = renderToStaticMarkup(
      createElement(SettingsModal, {
        open: true,
        user: null,
        theme: "dark",
        onToggleTheme: vi.fn(),
        onClose: vi.fn(),
      }),
    );
    expect(settingsHtml).toContain("Hide emails");
    expect(settingsHtml).toContain("Appearance");
  });

  it("renders a 3-column Boxes layout and persists layout preference", () => {
    const nowIso = "2026-12-08T10:00:00.000Z";
    const quota: QuotaWithAccountIds = {
      id: "quota-1",
      name: "Gemini Models · Weekly limit",
      type: "weekly",
      window_minutes: null,
      remaining_value: 85,
      max_value: 100,
      resets_at: "2026-12-14T10:00:00.000Z",
      notified_at: null,
      updated_at: nowIso,
      account_ids: ["acct-1"],
    };
    const account: AccountWithQuotas = {
      id: "acct-1",
      provider: "Antigravity",
      label: "Main",
      profile_hint: "main@example.com",
      notes: null,
      created_at: nowIso,
      quotas: [quota],
    };

    const html = renderToStaticMarkup(
      createElement(AccountsWorkspace, {
        initialAccounts: [account],
        initialQuotas: [quota],
        dbConfigured: true,
        initialNowIso: nowIso,
        initialLayoutMode: "boxes",
      }),
    );

    expect(html).toContain('aria-pressed="false" aria-label="List view"');
    expect(html).toContain('aria-pressed="true" aria-label="Boxes view"');
    expect(html).toContain("md:grid-cols-2 lg:grid-cols-3");
    expect(html).toContain('data-account-layout="boxes"');
    expect(html).toContain("Gemini Models · Weekly limit");
    expect(html).toContain("85%");
    expect(html).toContain("85 / 100");
    expect(html).toContain("w-20 shrink-0 truncate text-right");
    expect(html).toContain("Hit limit");

    const store = new Map<string, string>();
    const mockStorage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
    };

    expect(loadAccountLayoutPreference(mockStorage)).toBe("list");
    setAccountLayoutPreference("boxes", mockStorage);
    expect(store.get(ACCOUNT_LAYOUT_STORAGE_KEY)).toBe("boxes");
    expect(loadAccountLayoutPreference(mockStorage)).toBe("boxes");
    setAccountLayoutPreference("list", mockStorage);
    expect(loadAccountLayoutPreference(mockStorage)).toBe("list");
  });

  it("renders the product-led onboarding state when no accounts exist", () => {
    const html = renderToStaticMarkup(
      createElement(AccountsWorkspace, {
        initialAccounts: [],
        initialQuotas: [],
        dbConfigured: true,
        initialNowIso: "2026-12-08T10:00:00.000Z",
      }),
    );

    expect(html).toContain("Track AI usage limits in one place");
    expect(html).toContain("Add account");
    expect(html).toContain("Upload or paste usage");
    expect(html).toContain("1. Add an account");
    expect(html).toContain("2. Paste usage");
    expect(html).toContain("3. Watch resets");
    expect(html).not.toContain('aria-label="Dashboard view mode"');
  });
});
