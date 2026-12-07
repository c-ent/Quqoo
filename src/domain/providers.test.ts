import { describe, expect, it } from "vitest";
import {
  PROVIDER_PRESETS,
  getDefaultMeterPreset,
  groupAccountsByProvider,
  isPresetProvider,
} from "./providers";

describe("provider presets and grouping", () => {
  it("includes all required built-in provider presets", () => {
    expect(PROVIDER_PRESETS).toEqual([
      "Google AI Pro",
      "Antigravity",
      "Claude",
      "ChatGPT",
      "Gemini",
      "GitHub Copilot",
      "Cursor",
    ]);
  });

  it("identifies preset vs custom providers", () => {
    expect(isPresetProvider("Claude")).toBe(true);
    expect(isPresetProvider("Google AI Pro")).toBe(true);
    expect(isPresetProvider("Perplexity")).toBe(false);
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
});
