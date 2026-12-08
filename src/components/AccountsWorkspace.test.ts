import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AccountWithQuotas, QuotaWithAccountIds } from "@/data/repository";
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
    expect(html).toContain('id="provider-heading-Claude"');
    expect(html).not.toContain('id="next-ready-heading-available"');
    expect(html).toContain('id="mobile-quick-paste-text-input"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('Work overall limit 80%');
    expect(html).not.toContain('aria-label="Filter accounts by provider"');
    expect(html).toContain('aria-label="Show all providers"');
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
});
