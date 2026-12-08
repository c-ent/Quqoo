import { looksLikeQuotaText } from "@/domain/text-extractor";

export interface ClipboardItemLike {
  kind: string;
  type: string;
  getAsFile: () => File | Blob | null;
}

export interface ClipboardDataLike {
  items?: ArrayLike<ClipboardItemLike> | null;
  files?: ArrayLike<File | Blob> | null;
  getData?: (format: string) => string;
}

export interface EditableTargetLike {
  tagName?: string;
  isContentEditable?: boolean;
  getAttribute?: (name: string) => string | null;
  closest?: (selector: string) => unknown;
}

export type GlobalPasteDecision =
  | { handle: true; kind: "image"; file: File | Blob }
  | { handle: true; kind: "text"; text: string }
  | {
      handle: false;
      reason: "dialog_open" | "editable_target" | "empty_clipboard" | "unrecognized_text";
    };

export type PasteTargetResolution<T extends { id: string }> = {
  account: T | null;
  source: "selected" | "hovered" | "auto";
};

const EDITABLE_TAG_NAMES = new Set(["INPUT", "TEXTAREA", "SELECT"]);
const EDITABLE_SELECTOR =
  "input, textarea, select, [contenteditable='true'], [contenteditable=''], [contenteditable='plaintext-only']";

/**
 * Returns true when a paste event originated inside a form control or editable surface
 * so normal text pasting is never intercepted by the global capture listener.
 */
export function isEditablePasteTarget(target: unknown): boolean {
  if (!target || typeof target !== "object") {
    return false;
  }

  const candidate = target as EditableTargetLike;
  const tagName = typeof candidate.tagName === "string" ? candidate.tagName.toUpperCase() : "";
  if (EDITABLE_TAG_NAMES.has(tagName)) {
    return true;
  }

  if (candidate.isContentEditable === true) {
    return true;
  }

  const contentEditableAttr = candidate.getAttribute?.("contenteditable");
  if (typeof contentEditableAttr === "string") {
    const normalized = contentEditableAttr.trim().toLowerCase();
    if (normalized === "" || normalized === "true" || normalized === "plaintext-only") {
      return true;
    }
  }

  if (typeof candidate.closest === "function" && candidate.closest(EDITABLE_SELECTOR)) {
    return true;
  }

  return false;
}

/**
 * Extracts the first non-empty `image/*` blob from `ClipboardEvent.clipboardData`.
 * Returns null for text-only or empty clipboards.
 */
export function extractImageFromClipboardData(
  clipboardData: ClipboardDataLike | null | undefined,
): File | Blob | null {
  if (!clipboardData) {
    return null;
  }

  const items = clipboardData.items;
  if (items) {
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      if (!item || item.kind !== "file") {
        continue;
      }
      if (!item.type.toLowerCase().startsWith("image/")) {
        continue;
      }
      const file = item.getAsFile();
      if (file && file.size > 0) {
        return file;
      }
    }
  }

  const files = clipboardData.files;
  if (files) {
    for (let i = 0; i < files.length; i += 1) {
      const file = files[i];
      if (!file) {
        continue;
      }
      if (file.type.toLowerCase().startsWith("image/") && file.size > 0) {
        return file;
      }
    }
  }

  return null;
}

/**
 * Extracts trimmed plain text from `ClipboardEvent.clipboardData` when available.
 */
export function extractTextFromClipboardData(
  clipboardData: ClipboardDataLike | null | undefined,
): string | null {
  if (!clipboardData || typeof clipboardData.getData !== "function") {
    return null;
  }
  const plain = clipboardData.getData("text/plain") || clipboardData.getData("text");
  const trimmed = typeof plain === "string" ? plain.trim() : "";
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Evaluates whether the global dashboard `paste` listener should intercept an event
 * for either a clipboard screenshot (OCR) or copied usage text.
 */
export function shouldHandleGlobalPaste(options: {
  target: unknown;
  hasOpenDialog: boolean;
  hasTargetedAccount?: boolean;
  clipboardData: ClipboardDataLike | null | undefined;
}): GlobalPasteDecision {
  if (options.hasOpenDialog) {
    return { handle: false, reason: "dialog_open" };
  }

  if (isEditablePasteTarget(options.target)) {
    return { handle: false, reason: "editable_target" };
  }

  const file = extractImageFromClipboardData(options.clipboardData);
  if (file) {
    return { handle: true, kind: "image", file };
  }

  const text = extractTextFromClipboardData(options.clipboardData);
  if (!text) {
    return { handle: false, reason: "empty_clipboard" };
  }

  if (options.hasTargetedAccount || looksLikeQuotaText(text)) {
    return { handle: true, kind: "text", text };
  }

  return { handle: false, reason: "unrecognized_text" };
}

/**
 * Resolves which account card (if any) a pasted screenshot or usage text targets:
 * explicit selected/focused card first, then currently hovered card, otherwise auto-match.
 */
export function resolvePasteTargetAccount<T extends { id: string }>(options: {
  selectedAccountId: string | null;
  hoveredAccountId: string | null;
  accounts: readonly T[];
}): PasteTargetResolution<T> {
  if (options.selectedAccountId) {
    const selected = options.accounts.find((acc) => acc.id === options.selectedAccountId);
    if (selected) {
      return { account: selected, source: "selected" };
    }
  }

  if (options.hoveredAccountId) {
    const hovered = options.accounts.find((acc) => acc.id === options.hoveredAccountId);
    if (hovered) {
      return { account: hovered, source: "hovered" };
    }
  }

  return { account: null, source: "auto" };
}

function pad2(value: number): string {
  return String(Math.trunc(Math.abs(value))).padStart(2, "0");
}

function pad3(value: number): string {
  return String(Math.trunc(Math.abs(value))).padStart(3, "0");
}

/**
 * Formats a `Date` as a client local ISO-8601 timestamp including explicit timezone offset
 * (e.g. `2026-12-07T23:18:36.123+08:00`) for `/api/parse` relative-duration anchoring.
 */
export function formatLocalIsoTimestamp(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = pad2(date.getMonth() + 1);
  const day = pad2(date.getDate());
  const hours = pad2(date.getHours());
  const minutes = pad2(date.getMinutes());
  const seconds = pad2(date.getSeconds());
  const millis = pad3(date.getMilliseconds());

  const offsetMinutesTotal = -date.getTimezoneOffset();
  const sign = offsetMinutesTotal >= 0 ? "+" : "-";
  const absOffset = Math.abs(offsetMinutesTotal);
  const offsetHours = pad2(Math.floor(absOffset / 60));
  const offsetMinutes = pad2(absOffset % 60);

  return `${year}-${month}-${day}T${hours}:${minutes}:${seconds}.${millis}${sign}${offsetHours}:${offsetMinutes}`;
}
