import { describe, expect, it } from "vitest";
import {
  PROVIDER_PRESETS,
  getDefaultMeterPreset,
  getDefaultStarterQuotaForProvider,
  getDefaultStarterQuotasForProvider,
  groupAccountsByProvider,
  isPresetProvider,
  resolveProviderIconKey,
  scopeAccountsAndQuotasByProvider,
  shouldAutoSelectStarterQuotas,
} from "./providers";

describe("provider presets and grouping", () => {
  it("includes all required built-in provider presets", () => {
    expect(PROVIDER_PRESETS).toEqual([
      "Antigravity",
      "Claude",
      "ChatGPT",
      "Gemini",
      "GitHub Copilot",
      "Cursor",
      "DeepSeek",
      "Muse",
    ]);
  });

  it("identifies preset vs custom providers", () => {
    expect(isPresetProvider("Claude")).toBe(true);
    expect(isPresetProvider("Gemini")).toBe(true);
    expect(isPresetProvider("Google AI Pro")).toBe(false);
    expect(isPresetProvider("Perplexity")).toBe(false);
  });

  it("resolves every built-in preset and common alias to its provider icon key", () => {
    expect(PROVIDER_PRESETS.map((preset) => resolveProviderIconKey(preset))).toEqual([
      "antigravity",
      "claude",
      "chatgpt",
      "gemini",
      "github-copilot",
      "cursor",
      "deepseek",
      "muse",
    ]);
    expect(resolveProviderIconKey("  claude  ")).toBe("claude");
    expect(resolveProviderIconKey("OpenAI")).toBe("chatgpt");
    expect(resolveProviderIconKey("Anthropic")).toBe("claude");
    expect(resolveProviderIconKey("Copilot")).toBe("github-copilot");
    expect(resolveProviderIconKey("Muse Wonder")).toBe("muse");
    expect(resolveProviderIconKey("UseWonder")).toBe("muse");
    expect(resolveProviderIconKey("Perplexity")).toBe("custom");
    expect(resolveProviderIconKey("__custom__")).toBe("custom");
  });

  it("groups accounts by provider with presets ordered first and custom providers alphabetical", () => {
    const grouped = groupAccountsByProvider([
      { id: "1", provider: "Windsurf", label: "Work" },
      { id: "2", provider: "Claude", label: "Claude Web" },
      { id: "3", provider: "Perplexity", label: "Personal" },
      { id: "4", provider: "Claude", label: "Claude Code" },
      { id: "5", provider: "Antigravity", label: "Main" },
    ]);

    expect(grouped.map((g) => g.provider)).toEqual([
      "Antigravity",
      "Claude",
      "Perplexity",
      "Windsurf",
    ]);
    expect(grouped[1]?.accounts.map((a) => a.label)).toEqual([
      "Claude Web",
      "Claude Code",
    ]);
  });

  it("provides sensible default meter presets for rolling, weekly, and credits", () => {
    expect(getDefaultMeterPreset("rolling")).toEqual({
      name: "5h Rolling Window",
      window_minutes: 300,
      remaining_value: 100,
      max_value: 100,
    });
    expect(getDefaultMeterPreset("weekly")).toEqual({
      name: "Weekly Cap",
      window_minutes: null,
      remaining_value: 100,
      max_value: 100,
    });
    expect(getDefaultMeterPreset("credits")).toEqual({
      name: "AI Credits",
      window_minutes: null,
      remaining_value: 100,
      max_value: 100,
    });
  });

  it("provides sensible starter quota defaults for built-in and custom providers", () => {
    for (const preset of PROVIDER_PRESETS) {
      expect(shouldAutoSelectStarterQuotas(preset)).toBe(true);
    }
    expect(shouldAutoSelectStarterQuotas("Perplexity")).toBe(false);

    expect(getDefaultStarterQuotasForProvider("Antigravity")).toEqual([
      {
        name: "Gemini Models · Weekly limit",
        type: "weekly",
        window_minutes: null,
        remaining_value: 100,
        max_value: 100,
      },
      {
        name: "Gemini Models · 5h limit",
        type: "rolling",
        window_minutes: 300,
        remaining_value: 100,
        max_value: 100,
      },
      {
        name: "Claude and GPT models · Weekly limit",
        type: "weekly",
        window_minutes: null,
        remaining_value: 100,
        max_value: 100,
      },
      {
        name: "Claude and GPT models · 5h limit",
        type: "rolling",
        window_minutes: 300,
        remaining_value: 100,
        max_value: 100,
      },
    ]);

    expect(getDefaultStarterQuotasForProvider("Claude")).toEqual([
      {
        name: "Weekly limit",
        type: "weekly",
        window_minutes: null,
        remaining_value: 100,
        max_value: 100,
      },
      {
        name: "5h Session",
        type: "rolling",
        window_minutes: 300,
        remaining_value: 100,
        max_value: 100,
      },
    ]);

    expect(getDefaultStarterQuotasForProvider("ChatGPT")).toEqual([
      {
        name: "Weekly limit",
        type: "weekly",
        window_minutes: null,
        remaining_value: 100,
        max_value: 100,
      },
      {
        name: "5h limit",
        type: "rolling",
        window_minutes: 300,
        remaining_value: 100,
        max_value: 100,
      },
    ]);
    expect(getDefaultStarterQuotasForProvider("Gemini")).toEqual([
      {
        name: "Weekly limit",
        type: "weekly",
        window_minutes: null,
        remaining_value: 100,
        max_value: 100,
      },
      {
        name: "5h limit",
        type: "rolling",
        window_minutes: 300,
        remaining_value: 100,
        max_value: 100,
      },
    ]);
    expect(getDefaultStarterQuotasForProvider("GitHub Copilot")).toEqual([
      {
        name: "Monthly AI Credits",
        type: "weekly",
        window_minutes: null,
        remaining_value: 100,
        max_value: 100,
      },
    ]);
    expect(getDefaultStarterQuotasForProvider("Cursor")).toEqual([
      {
        name: "Monthly Usage Pool",
        type: "weekly",
        window_minutes: null,
        remaining_value: 100,
        max_value: 100,
      },
    ]);
    expect(getDefaultStarterQuotasForProvider("DeepSeek")).toEqual([
      {
        name: "Daily limit",
        type: "rolling",
        window_minutes: 1440,
        remaining_value: 100,
        max_value: 100,
      },
    ]);
    expect(getDefaultStarterQuotasForProvider("Muse")).toEqual([
      {
        name: "Weekly limit",
        type: "weekly",
        window_minutes: null,
        remaining_value: 100,
        max_value: 100,
      },
    ]);

    expect(getDefaultStarterQuotaForProvider("Claude")).toEqual({
      name: "Weekly limit",
      type: "weekly",
      window_minutes: null,
      remaining_value: 100,
      max_value: 100,
    });
    expect(getDefaultStarterQuotaForProvider("ChatGPT")).toEqual({
      name: "Weekly limit",
      type: "weekly",
      window_minutes: null,
      remaining_value: 100,
      max_value: 100,
    });
    expect(getDefaultStarterQuotaForProvider("Cursor")).toEqual({
      name: "Monthly Usage Pool",
      type: "weekly",
      window_minutes: null,
      remaining_value: 100,
      max_value: 100,
    });
    expect(getDefaultStarterQuotaForProvider("GitHub Copilot")).toEqual({
      name: "Monthly AI Credits",
      type: "weekly",
      window_minutes: null,
      remaining_value: 100,
      max_value: 100,
    });
    expect(getDefaultStarterQuotaForProvider("DeepSeek")).toEqual({
      name: "Daily limit",
      type: "rolling",
      window_minutes: 1440,
      remaining_value: 100,
      max_value: 100,
    });
    expect(getDefaultStarterQuotaForProvider("Muse")).toEqual({
      name: "Weekly limit",
      type: "weekly",
      window_minutes: null,
      remaining_value: 100,
      max_value: 100,
    });
    expect(getDefaultStarterQuotaForProvider("Perplexity")).toEqual({
      name: "5h Session",
      type: "rolling",
      window_minutes: 300,
      remaining_value: 100,
      max_value: 100,
    });
  });

  it("scopes accounts and linked quotas to a selected provider and falls back to all when missing", () => {
    const accounts = [
      { id: "a1", provider: "Antigravity", label: "DachWade" },
      { id: "a2", provider: "Claude", label: "Main" },
      { id: "a3", provider: "Antigravity", label: "Haze" },
    ];
    const quotas = [
      { id: "q1", account_ids: ["a1"] },
      { id: "q2", account_ids: ["a2"] },
      { id: "q3", account_ids: ["a1", "a3"] },
    ];

    expect(scopeAccountsAndQuotasByProvider(accounts, quotas, "all")).toEqual({
      activeProvider: "all",
      accounts,
      quotas,
    });

    const antigravityOnly = scopeAccountsAndQuotasByProvider(accounts, quotas, "Antigravity");
    expect(antigravityOnly.activeProvider).toBe("Antigravity");
    expect(antigravityOnly.accounts.map((a) => a.id)).toEqual(["a1", "a3"]);
    expect(antigravityOnly.quotas.map((q) => q.id)).toEqual(["q1", "q3"]);

    const missingProvider = scopeAccountsAndQuotasByProvider(accounts, quotas, "Cursor");
    expect(missingProvider.activeProvider).toBe("all");
    expect(missingProvider.accounts).toEqual(accounts);
    expect(missingProvider.quotas).toEqual(quotas);
  });
});
