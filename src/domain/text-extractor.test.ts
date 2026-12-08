import { describe, expect, it } from "vitest";
import { extractQuotaFromText, looksLikeQuotaText } from "./text-extractor";

describe("looksLikeQuotaText", () => {
  it("recognizes quota percentages, reset timers, credits, and limit-reached banners", () => {
    expect(looksLikeQuotaText("75% used · Resets in 3h 20m")).toBe(true);
    expect(looksLikeQuotaText("AI Credits: 42")).toBe(true);
    expect(looksLikeQuotaText("142 / 500 remaining")).toBe(true);
    expect(looksLikeQuotaText("5-hour limit reached")).toBe(true);
    expect(looksLikeQuotaText("Resets at 5:00 PM")).toBe(true);
  });

  it("ignores unrelated short text or URLs", () => {
    expect(looksLikeQuotaText("")).toBe(false);
    expect(looksLikeQuotaText("hi")).toBe(false);
    expect(looksLikeQuotaText("https://example.com/docs")).toBe(false);
    expect(looksLikeQuotaText("Meeting notes for Tuesday")).toBe(false);
  });
});

describe("extractQuotaFromText", () => {
  it("extracts multi-meter Antigravity usage text with relative countdowns", () => {
    const capturedAtIso = "2026-12-08T01:11:54+08:00";
    const capturedAt = new Date(capturedAtIso);

    const text = [
      "Gemini Models",
      "Weekly limit",
      "30% left · Resets in 5d 20h",
      "5h limit",
      "61% left · Resets in 2h 17m",
      "Claude and GPT models",
      "Weekly limit",
      "100% left",
    ].join("\n");

    const parsed = extractQuotaFromText(text, {
      capturedAt,
      capturedAtIso,
    });

    expect(parsed.provider).toBe("Antigravity");
    expect(parsed.confidence).toBe("high");
    expect(parsed.meters).toHaveLength(3);
    expect(parsed.meters?.[0]).toMatchObject({
      name: "Gemini Models · Weekly limit",
      meter_type: "weekly",
      remaining_value: 30,
      max_value: 100,
      quota_percent_remaining: 30,
      relative_reset_text: "Resets in 5d 20h",
      resets_at: "2026-12-13T13:11:54.000Z",
    });
    expect(parsed.meters?.[1]).toMatchObject({
      name: "Gemini Models · 5h limit",
      meter_type: "rolling",
      remaining_value: 61,
      max_value: 100,
      quota_percent_remaining: 61,
      relative_reset_text: "Resets in 2h 17m",
      resets_at: "2026-12-07T19:28:54.000Z",
    });
    expect(parsed.meters?.[2]).toMatchObject({
      name: "Claude and GPT models · Weekly limit",
      meter_type: "weekly",
      remaining_value: 100,
      max_value: 100,
      quota_percent_remaining: 100,
      resets_at: null,
    });
  });

  it("converts percent used to remaining and resolves local clock/date resets for Claude", () => {
    const capturedAtIso = "2026-12-07T23:12:08+08:00";
    const capturedAt = new Date(capturedAtIso);

    const text = [
      "Claude Pro",
      "personal@example.com",
      "Current session",
      "75 % used",
      "Resets in 3 h 20 m",
      "",
      "Weekly limits",
      "All models",
      "42% used",
      "Resets Dec 10 at 5:00 PM",
    ].join("\n");

    const parsed = extractQuotaFromText(text, {
      capturedAt,
      capturedAtIso,
    });

    expect(parsed.provider).toBe("Claude");
    expect(parsed.account_identifier).toBe("personal@example.com");
    expect(parsed.confidence).toBe("high");
    expect(parsed.notes).toContain('Converted 2 "used" readings to remaining quota.');
    expect(parsed.meters).toHaveLength(2);
    expect(parsed.meters?.[0]).toMatchObject({
      name: "Current session",
      meter_type: "rolling",
      remaining_value: 25,
      max_value: 100,
      quota_percent_remaining: 25,
      relative_reset_text: "Resets in 3h 20m",
      resets_at: "2026-12-07T18:32:08.000Z",
    });
    expect(parsed.meters?.[1]).toMatchObject({
      name: "Weekly limits · All models",
      meter_type: "weekly",
      remaining_value: 58,
      max_value: 100,
      quota_percent_remaining: 58,
      resets_at: "2026-12-10T09:00:00.000Z",
    });
  });

  it("extracts Codex/ChatGPT statuslines with progress bars and clock-time rollover", () => {
    // Local time is 16:00 -05:00 (21:00 UTC); "resets 14:30" has already passed today so rolls to tomorrow.
    const capturedAtIso = "2026-12-07T16:00:00-05:00";
    const capturedAt = new Date(capturedAtIso);

    const text = [
      "ChatGPT Codex",
      "5h limit: [████████░░] 80% left (resets 14:30)",
      "Weekly limit: [██████████] 100% left (resets Dec 12)",
    ].join("\n");

    const parsed = extractQuotaFromText(text, {
      capturedAt,
      capturedAtIso,
    });

    expect(parsed.provider).toBe("ChatGPT");
    expect(parsed.confidence).toBe("high");
    expect(parsed.meters).toHaveLength(2);
    expect(parsed.meters?.[0]).toMatchObject({
      name: "5h limit",
      meter_type: "rolling",
      remaining_value: 80,
      max_value: 100,
      quota_percent_remaining: 80,
      resets_at: "2026-12-08T19:30:00.000Z",
    });
    expect(parsed.meters?.[1]).toMatchObject({
      name: "Weekly limit",
      meter_type: "weekly",
      remaining_value: 100,
      max_value: 100,
      quota_percent_remaining: 100,
      resets_at: "2026-12-12T05:00:00.000Z",
    });
  });

  it("extracts fractions and raw credit balances", () => {
    const capturedAtIso = "2026-12-07T10:00:00-05:00";
    const capturedAt = new Date(capturedAtIso);

    const cursorParsed = extractQuotaFromText(
      "Cursor Pro\nFast requests: 358 / 500 used\nResets on Dec 15",
      { capturedAt, capturedAtIso },
    );
    expect(cursorParsed.provider).toBe("Cursor");
    expect(cursorParsed.meters?.[0]).toMatchObject({
      name: "Fast requests",
      remaining_value: 142,
      max_value: 500,
      quota_percent_remaining: 28.4,
      resets_at: "2026-12-15T05:00:00.000Z",
    });

    const creditsParsed = extractQuotaFromText(
      "Antigravity\nAI Credits: 42\nResets in 2h 15m",
      { capturedAt, capturedAtIso },
    );
    expect(creditsParsed.provider).toBe("Antigravity");
    expect(creditsParsed.meter_type).toBe("credits");
    expect(creditsParsed.remaining_value).toBe(42);
    expect(creditsParsed.max_value).toBeNull();
    expect(creditsParsed.resets_at).toBe("2026-12-07T17:15:00.000Z");
  });

  it("extracts 0% cooling down from limit-reached banners and falls back to low confidence on noise", () => {
    const capturedAtIso = "2026-12-07T14:00:00+08:00";
    const capturedAt = new Date(capturedAtIso);

    const banner = extractQuotaFromText(
      "Claude\n5-hour limit reached · resets 4:00 PM",
      { capturedAt, capturedAtIso },
    );
    expect(banner.provider).toBe("Claude");
    expect(banner.confidence).toBe("high");
    expect(banner.remaining_value).toBe(0);
    expect(banner.quota_percent_remaining).toBe(0);
    expect(banner.resets_at).toBe("2026-12-07T08:00:00.000Z");

    const noise = extractQuotaFromText("Random screenshot without numbers", {
      capturedAt,
      capturedAtIso,
      providerHint: "Cursor",
    });
    expect(noise.provider).toBe("Cursor");
    expect(noise.confidence).toBe("low");
    expect(noise.remaining_value).toBeNull();
    expect(noise.notes).toContain("No quota numbers or reset timers");
  });

  it("normalizes common Tesseract OCR label misreads like Sh limit, Shim, and Weekly mit", () => {
    const capturedAtIso = "2026-12-08T10:10:00+08:00";
    const capturedAt = new Date(capturedAtIso);

    const ocrText = [
      "Gemini Models",
      "Weekly limit",
      "9% left · Resets in 5d 11h",
      "Sh limit",
      "29% left · Resets in 2h 56m",
      "Claude and GPT models",
      "Weekly mit",
      "100% left",
      "Shim",
      "100% left",
    ].join("\n");

    const parsed = extractQuotaFromText(ocrText, {
      capturedAt,
      capturedAtIso,
    });

    expect(parsed.provider).toBe("Antigravity");
    expect(parsed.meters?.map((m) => m.name)).toEqual([
      "Gemini Models · Weekly limit",
      "Gemini Models · 5h limit",
      "Claude and GPT models · Weekly limit",
      "Claude and GPT models · 5h limit",
    ]);
  });

  it("handles OCR zero/one glyph confusions (O%, 1OO%, l0%, split Resets in)", () => {
    const capturedAtIso = "2026-12-08T10:10:00+08:00";
    const capturedAt = new Date(capturedAtIso);

    const ocrText = [
      "Gemini Models",
      "Weekly limit",
      "O% left",
      "Resets in",
      "5d 11h",
      "5h limit",
      "l0% left · Resets in Sh 20m",
      "Claude and GPT models",
      "Weekly limit",
      "1OO% left",
    ].join("\n");

    const parsed = extractQuotaFromText(ocrText, {
      capturedAt,
      capturedAtIso,
    });

    expect(parsed.meters).toHaveLength(3);
    expect(parsed.meters?.[0]).toMatchObject({
      name: "Gemini Models · Weekly limit",
      quota_percent_remaining: 0,
      remaining_value: 0,
      relative_reset_text: "Resets in 5d 11h",
    });
    expect(parsed.meters?.[1]).toMatchObject({
      name: "Gemini Models · 5h limit",
      quota_percent_remaining: 10,
      remaining_value: 10,
      relative_reset_text: "Resets in 5h 20m",
    });
    expect(parsed.meters?.[2]).toMatchObject({
      name: "Claude and GPT models · Weekly limit",
      quota_percent_remaining: 100,
      remaining_value: 100,
    });
  });

  it("ignores punctuation-only labels and orphan OCR percentage noise alongside real meters", () => {
    const capturedAtIso = "2026-12-08T10:18:27+08:00";
    const capturedAt = new Date(capturedAtIso);

    const noisyScreenshotText = [
      "Model",
      "Gemini 4 Hydrogen High",
      "Usage",
      "Gemini Models",
      "· 3%",
      "Weekly limit",
      "9% left",
      "Resets in 5d 11h",
      "5h limit",
      "23% left",
      "Resets in 2h 48m",
      "Claude and GPT models",
      "Weekly limit",
      "100% left",
      "5h limit",
      "100% left",
    ].join("\n");

    const parsed = extractQuotaFromText(noisyScreenshotText, {
      capturedAt,
      capturedAtIso,
    });

    expect(parsed.meters).toHaveLength(4);
    expect(parsed.meters?.map((m) => [m.name, m.quota_percent_remaining])).toEqual([
      ["Gemini Models · Weekly limit", 9],
      ["Gemini Models · 5h limit", 23],
      ["Claude and GPT models · Weekly limit", 100],
      ["Claude and GPT models · 5h limit", 100],
    ]);
  });
});
