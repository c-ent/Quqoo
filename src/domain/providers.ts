import { DEFAULT_ROLLING_WINDOW_MINUTES, type QuotaType } from "./quota";

export const PROVIDER_PRESETS = [
  "Google AI Pro",
  "Antigravity",
  "Claude",
  "ChatGPT",
  "Gemini",
  "GitHub Copilot",
  "Cursor",
] as const;

export type ProviderPreset = (typeof PROVIDER_PRESETS)[number];

export interface ProviderGroup<T> {
  provider: string;
  accounts: T[];
}

export interface DefaultMeterPreset {
  name: string;
  window_minutes: number | null;
  remaining_value: number;
  max_value: number;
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
