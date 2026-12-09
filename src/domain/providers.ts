import { DEFAULT_ROLLING_WINDOW_MINUTES, type QuotaType } from "./quota";

export const PROVIDER_PRESETS = [
  "Antigravity",
  "Claude",
  "ChatGPT",
  "Gemini",
  "GitHub Copilot",
  "Cursor",
  "DeepSeek",
  "Muse",
] as const;

export type ProviderPreset = (typeof PROVIDER_PRESETS)[number];

export type ProviderIconKey =
  | "antigravity"
  | "claude"
  | "chatgpt"
  | "gemini"
  | "github-copilot"
  | "cursor"
  | "deepseek"
  | "muse"
  | "custom";

export interface ProviderGroup<T> {
  provider: string;
  accounts: T[];
}

export interface ProviderScopedWorkspace<
  TAccount extends { id: string; provider: string },
  TQuota extends { account_ids: readonly string[] },
> {
  activeProvider: string;
  accounts: TAccount[];
  quotas: TQuota[];
}

export interface DefaultMeterPreset {
  name: string;
  window_minutes: number | null;
  remaining_value: number;
  max_value: number;
}

export interface StarterQuotaPreset extends DefaultMeterPreset {
  type: QuotaType;
}

const PRESET_ORDER = new Map<string, number>(
  PROVIDER_PRESETS.map((preset, index) => [preset.toLowerCase(), index]),
);

/**
 * Checks whether a provider name matches one of the built-in presets.
 */
export function isPresetProvider(provider: string): boolean {
  return PROVIDER_PRESETS.includes(provider as ProviderPreset);
}

const PROVIDER_ICON_ALIASES: Record<string, ProviderIconKey> = {
  antigravity: "antigravity",
  claude: "claude",
  anthropic: "claude",
  chatgpt: "chatgpt",
  openai: "chatgpt",
  gemini: "gemini",
  "github copilot": "github-copilot",
  copilot: "github-copilot",
  cursor: "cursor",
  deepseek: "deepseek",
  muse: "muse",
  "meta muse": "muse",
  "muse wonder": "muse",
  wonder: "muse",
  usewonder: "muse",
};

/**
 * Resolves a provider name (built-in preset or custom) to a deterministic icon key.
 */
export function resolveProviderIconKey(provider: string): ProviderIconKey {
  const normalized = provider.trim().toLowerCase().replace(/\s+/g, " ");
  return PROVIDER_ICON_ALIASES[normalized] ?? "custom";
}

/**
 * Groups accounts by provider name, ordering built-in presets first and custom providers alphabetically.
 */
export function groupAccountsByProvider<T extends { provider: string }>(
  accounts: readonly T[],
): ProviderGroup<T>[] {
  const buckets = new Map<string, T[]>();

  for (const account of accounts) {
    const key = account.provider.trim();
    const existing = buckets.get(key);
    if (existing) {
      existing.push(account);
    } else {
      buckets.set(key, [account]);
    }
  }

  return Array.from(buckets.entries())
    .sort(([a], [b]) => {
      const aIndex = PRESET_ORDER.get(a.toLowerCase());
      const bIndex = PRESET_ORDER.get(b.toLowerCase());
      if (aIndex !== undefined && bIndex !== undefined) {
        return aIndex - bIndex;
      }
      if (aIndex !== undefined) {
        return -1;
      }
      if (bIndex !== undefined) {
        return 1;
      }
      return a.localeCompare(b);
    })
    .map(([provider, groupedAccounts]) => ({
      provider,
      accounts: groupedAccounts,
    }));
}

/**
 * Filters accounts and linked quota meters to a single provider, or keeps all when `"all"`
 * or when the requested provider has no matching accounts.
 */
export function scopeAccountsAndQuotasByProvider<
  TAccount extends { id: string; provider: string },
  TQuota extends { account_ids: readonly string[] },
>(
  accounts: readonly TAccount[],
  quotas: readonly TQuota[],
  providerFilter: string,
): ProviderScopedWorkspace<TAccount, TQuota> {
  const normalizedFilter = providerFilter.trim();
  if (!normalizedFilter || normalizedFilter === "all") {
    return {
      activeProvider: "all",
      accounts: [...accounts],
      quotas: [...quotas],
    };
  }

  const scopedAccounts = accounts.filter(
    (account) => account.provider.trim() === normalizedFilter,
  );
  if (scopedAccounts.length === 0) {
    return {
      activeProvider: "all",
      accounts: [...accounts],
      quotas: [...quotas],
    };
  }

  const scopedAccountIds = new Set(scopedAccounts.map((account) => account.id));
  const scopedQuotas = quotas.filter((quota) =>
    quota.account_ids.some((accountId) => scopedAccountIds.has(accountId)),
  );

  return {
    activeProvider: normalizedFilter,
    accounts: scopedAccounts,
    quotas: scopedQuotas,
  };
}

/**
 * Returns default meter settings for each supported quota type.
 */
export function getDefaultMeterPreset(type: QuotaType): DefaultMeterPreset {
  if (type === "rolling") {
    return {
      name: "5h Rolling Window",
      window_minutes: DEFAULT_ROLLING_WINDOW_MINUTES,
      remaining_value: 100,
      max_value: 100,
    };
  }
  if (type === "weekly") {
    return {
      name: "Weekly Cap",
      window_minutes: null,
      remaining_value: 100,
      max_value: 100,
    };
  }
  return {
    name: "AI Credits",
    window_minutes: null,
    remaining_value: 100,
    max_value: 100,
  };
}

/**
 * Returns whether a provider should pre-select its default starter limits automatically
 * during account creation.
 */
export function shouldAutoSelectStarterQuotas(provider: string): boolean {
  return resolveProviderIconKey(provider) !== "custom";
}

/**
 * Returns the full list of default starter quota trackers for a newly created account
 * so built-in providers start with their standard limits.
 */
export function getDefaultStarterQuotasForProvider(provider: string): StarterQuotaPreset[] {
  const iconKey = resolveProviderIconKey(provider);

  switch (iconKey) {
    case "antigravity":
      return [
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
          window_minutes: DEFAULT_ROLLING_WINDOW_MINUTES,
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
          window_minutes: DEFAULT_ROLLING_WINDOW_MINUTES,
          remaining_value: 100,
          max_value: 100,
        },
      ];
    case "claude":
      return [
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
          window_minutes: DEFAULT_ROLLING_WINDOW_MINUTES,
          remaining_value: 100,
          max_value: 100,
        },
      ];
    case "chatgpt":
      return [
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
          window_minutes: DEFAULT_ROLLING_WINDOW_MINUTES,
          remaining_value: 100,
          max_value: 100,
        },
      ];
    case "github-copilot":
      return [
        {
          name: "Monthly AI Credits",
          type: "weekly",
          window_minutes: null,
          remaining_value: 100,
          max_value: 100,
        },
      ];
    case "cursor":
      return [
        {
          name: "Monthly Usage Pool",
          type: "weekly",
          window_minutes: null,
          remaining_value: 100,
          max_value: 100,
        },
      ];
    case "deepseek":
      return [
        {
          name: "Daily limit",
          type: "rolling",
          window_minutes: 24 * 60,
          remaining_value: 100,
          max_value: 100,
        },
      ];
    case "muse":
      return [
        {
          name: "Weekly limit",
          type: "weekly",
          window_minutes: null,
          remaining_value: 100,
          max_value: 100,
        },
      ];
    case "gemini":
      return [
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
          window_minutes: DEFAULT_ROLLING_WINDOW_MINUTES,
          remaining_value: 100,
          max_value: 100,
        },
      ];
    default:
      return [
        {
          name: "5h Session",
          type: "rolling",
          window_minutes: DEFAULT_ROLLING_WINDOW_MINUTES,
          remaining_value: 100,
          max_value: 100,
        },
      ];
  }
}

/**
 * Returns the primary default starter quota tracker for a newly created account.
 */
export function getDefaultStarterQuotaForProvider(provider: string): StarterQuotaPreset {
  return getDefaultStarterQuotasForProvider(provider)[0];
}
