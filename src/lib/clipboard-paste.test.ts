import { describe, expect, it } from "vitest";
import { parseIsoTimestampWithOffset } from "@/domain/parse";
import {
  extractImageFromClipboardData,
  extractTextFromClipboardData,
  formatLocalIsoTimestamp,
  isEditablePasteTarget,
  resolvePasteTargetAccount,
  shouldHandleGlobalPaste,
  type ClipboardDataLike,
} from "./clipboard-paste";

function makeImageBlob(bytes = 128, type = "image/png"): Blob {
  return new Blob([new Uint8Array(bytes)], { type });
}

describe("isEditablePasteTarget", () => {
  it("returns true for input, textarea, select, and contentEditable elements", () => {
    expect(isEditablePasteTarget({ tagName: "input" })).toBe(true);
    expect(isEditablePasteTarget({ tagName: "TEXTAREA" })).toBe(true);
    expect(isEditablePasteTarget({ tagName: "SELECT" })).toBe(true);
    expect(isEditablePasteTarget({ tagName: "DIV", isContentEditable: true })).toBe(true);
    expect(
      isEditablePasteTarget({
        tagName: "DIV",
        getAttribute: (name: string) => (name === "contenteditable" ? "true" : null),
      }),
    ).toBe(true);
    expect(
      isEditablePasteTarget({
        tagName: "SPAN",
        closest: (selector: string) => (selector.includes("textarea") ? {} : null),
      }),
    ).toBe(true);
  });

  it("returns false for non-editable dashboard elements", () => {
    expect(isEditablePasteTarget(null)).toBe(false);
    expect(isEditablePasteTarget(undefined)).toBe(false);
    expect(isEditablePasteTarget({ tagName: "BODY" })).toBe(false);
    expect(isEditablePasteTarget({ tagName: "ARTICLE" })).toBe(false);
    expect(isEditablePasteTarget({ tagName: "BUTTON", closest: () => null })).toBe(false);
  });
});

describe("extractImageFromClipboardData", () => {
  it("extracts the first non-empty image file from clipboard items", () => {
    const png = makeImageBlob(256, "image/png");
    const clipboardData: ClipboardDataLike = {
      items: [
        { kind: "string", type: "text/plain", getAsFile: () => null },
        { kind: "file", type: "image/png", getAsFile: () => png },
      ],
    };

    expect(extractImageFromClipboardData(clipboardData)).toBe(png);
  });

  it("falls back to clipboardData.files when items does not yield an image", () => {
    const jpeg = makeImageBlob(512, "image/jpeg");
    const clipboardData: ClipboardDataLike = {
      items: [],
      files: [jpeg],
    };

    expect(extractImageFromClipboardData(clipboardData)).toBe(jpeg);
  });

  it("returns null gracefully for text-only, empty, or zero-byte clipboards", () => {
    expect(extractImageFromClipboardData(null)).toBeNull();
    expect(
      extractImageFromClipboardData({
        items: [{ kind: "string", type: "text/plain", getAsFile: () => null }],
      }),
    ).toBeNull();
    expect(
      extractImageFromClipboardData({
        items: [{ kind: "file", type: "image/png", getAsFile: () => makeImageBlob(0, "image/png") }],
      }),
    ).toBeNull();
  });
});

describe("extractTextFromClipboardData", () => {
  it("extracts trimmed plain text when present and returns null otherwise", () => {
    expect(
      extractTextFromClipboardData({
        getData: (type) => (type === "text/plain" ? "  75% used · Resets in 3h 20m  " : ""),
      }),
    ).toBe("75% used · Resets in 3h 20m");

    expect(
      extractTextFromClipboardData({
        getData: () => "   ",
      }),
    ).toBeNull();
  });
});

describe("shouldHandleGlobalPaste", () => {
  it("does not intercept normal pastes inside inputs/textareas or open dialogs", () => {
    const png = makeImageBlob(256, "image/png");
    const clipboardData: ClipboardDataLike = {
      items: [{ kind: "file", type: "image/png", getAsFile: () => png }],
    };

    expect(
      shouldHandleGlobalPaste({
        target: { tagName: "INPUT" },
        hasOpenDialog: false,
        clipboardData,
      }),
    ).toEqual({ handle: false, reason: "editable_target" });

    expect(
      shouldHandleGlobalPaste({
        target: { tagName: "TEXTAREA" },
        hasOpenDialog: false,
        clipboardData,
      }),
    ).toEqual({ handle: false, reason: "editable_target" });

    expect(
      shouldHandleGlobalPaste({
        target: { tagName: "BODY" },
        hasOpenDialog: true,
        clipboardData,
      }),
    ).toEqual({ handle: false, reason: "dialog_open" });
  });

  it("handles clipboard images, usage text, and targeted-card text while ignoring unrelated text", () => {
    const png = makeImageBlob(256, "image/png");
    expect(
      shouldHandleGlobalPaste({
        target: { tagName: "ARTICLE" },
        hasOpenDialog: false,
        clipboardData: {
          items: [{ kind: "file", type: "image/png", getAsFile: () => png }],
        },
      }),
    ).toEqual({ handle: true, kind: "image", file: png });

    expect(
      shouldHandleGlobalPaste({
        target: { tagName: "ARTICLE" },
        hasOpenDialog: false,
        clipboardData: {
          getData: () => "Claude\n75% used\nResets in 3h 20m",
        },
      }),
    ).toEqual({
      handle: true,
      kind: "text",
      text: "Claude\n75% used\nResets in 3h 20m",
    });

    expect(
      shouldHandleGlobalPaste({
        target: { tagName: "ARTICLE" },
        hasOpenDialog: false,
        hasTargetedAccount: false,
        clipboardData: {
          getData: () => "https://example.com",
        },
      }),
    ).toEqual({ handle: false, reason: "unrecognized_text" });

    expect(
      shouldHandleGlobalPaste({
        target: { tagName: "ARTICLE" },
        hasOpenDialog: false,
        hasTargetedAccount: true,
        clipboardData: {
          getData: () => "something custom",
        },
      }),
    ).toEqual({ handle: true, kind: "text", text: "something custom" });
  });
});

describe("resolvePasteTargetAccount", () => {
  const accounts = [
    { id: "acc-1", label: "Claude Personal" },
    { id: "acc-2", label: "Antigravity Work" },
  ];

  it("prioritizes selected account over hovered account, falling back to hovered then auto", () => {
    expect(
      resolvePasteTargetAccount({
        selectedAccountId: "acc-1",
        hoveredAccountId: "acc-2",
        accounts,
      }),
    ).toEqual({ account: accounts[0], source: "selected" });

    expect(
      resolvePasteTargetAccount({
        selectedAccountId: null,
        hoveredAccountId: "acc-2",
        accounts,
      }),
    ).toEqual({ account: accounts[1], source: "hovered" });

    expect(
      resolvePasteTargetAccount({
        selectedAccountId: "missing-id",
        hoveredAccountId: null,
        accounts,
      }),
    ).toEqual({ account: null, source: "auto" });
  });
});

describe("formatLocalIsoTimestamp", () => {
  it("formats local date/time with explicit ±HH:MM offset accepted by parseIsoTimestampWithOffset", () => {
    const fakeDate = {
      getFullYear: () => 2026,
      getMonth: () => 11,
      getDate: () => 7,
      getHours: () => 23,
      getMinutes: () => 18,
      getSeconds: () => 36,
      getMilliseconds: () => 45,
      getTimezoneOffset: () => -480,
    } as unknown as Date;

    const formattedPlus8 = formatLocalIsoTimestamp(fakeDate);
    expect(formattedPlus8).toBe("2026-12-07T23:18:36.045+08:00");
    expect(parseIsoTimestampWithOffset(formattedPlus8)?.toISOString()).toBe(
      "2026-12-07T15:18:36.045Z",
    );

    const fakeUtcMinus5 = {
      getFullYear: () => 2026,
      getMonth: () => 11,
      getDate: () => 7,
      getHours: () => 10,
      getMinutes: () => 5,
      getSeconds: () => 9,
      getMilliseconds: () => 0,
      getTimezoneOffset: () => 300,
    } as unknown as Date;

    const formattedMinus5 = formatLocalIsoTimestamp(fakeUtcMinus5);
    expect(formattedMinus5).toBe("2026-12-07T10:05:09.000-05:00");
    expect(parseIsoTimestampWithOffset(formattedMinus5)?.toISOString()).toBe(
      "2026-12-07T15:05:09.000Z",
    );

    const realNow = formatLocalIsoTimestamp(new Date("2026-12-07T15:00:00.000Z"));
    expect(parseIsoTimestampWithOffset(realNow)?.toISOString()).toBe(
      "2026-12-07T15:00:00.000Z",
    );
  });
});
