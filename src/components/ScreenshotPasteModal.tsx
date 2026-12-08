"use client";

import { useEffect, useRef, useState, type DragEvent, type FormEvent } from "react";
import { CornerDownLeft, ImageUp } from "lucide-react";
import type { AccountWithQuotas } from "@/data/repository";
import { resolveAccountDisplay } from "@/domain/privacy";
import {
  extractImageFromClipboardData,
  extractTextFromClipboardData,
  isEditablePasteTarget,
} from "@/lib/clipboard-paste";
import { useHideEmails } from "@/lib/privacy-client";
import { MODAL_BODY_CLASSES, ModalFrame } from "./ModalFrame";

export interface ScreenshotPasteModalProps {
  open: boolean;
  account: AccountWithQuotas | null;
  busy?: boolean;
  onSubmitImage: (file: Blob, account: AccountWithQuotas) => void;
  onSubmitText: (text: string, account: AccountWithQuotas) => void;
  onClose: () => void;
}

export function ScreenshotPasteModal({
  open,
  account,
  busy = false,
  onSubmitImage,
  onSubmitText,
  onClose,
}: ScreenshotPasteModalProps) {
  const dropzoneRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [textInput, setTextInput] = useState("");
  const [pasteFeedback, setPasteFeedback] = useState<string | null>(null);

  const hideEmails = useHideEmails();

  useEffect(() => {
    if (!open || !account) {
      return;
    }

    dropzoneRef.current?.focus();

    const handlePaste = (event: ClipboardEvent) => {
      if (busy) {
        return;
      }

      const image = extractImageFromClipboardData(event.clipboardData);
      if (image) {
        event.preventDefault();
        setPasteFeedback(null);
        onSubmitImage(image, account);
        return;
      }

      if (isEditablePasteTarget(event.target)) {
        return;
      }

      const text = extractTextFromClipboardData(event.clipboardData);
      if (text) {
        event.preventDefault();
        setPasteFeedback(null);
        onSubmitText(text, account);
        return;
      }

      setPasteFeedback(
        "Nothing readable found in clipboard. Paste usage text or copy a screenshot first.",
      );
    };

    window.addEventListener("paste", handlePaste);
    return () => {
      window.removeEventListener("paste", handlePaste);
    };
  }, [account, busy, onSubmitImage, onSubmitText, open]);

  if (!open || !account) {
    return null;
  }

  const display = resolveAccountDisplay(account, hideEmails);
  const trimmedHint = display.secondary ?? "";
  const hasText = textInput.trim().length > 0;

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (!dragActive) {
      setDragActive(true);
    }
  };

  const handleDragLeave = () => {
    setDragActive(false);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
    const file = event.dataTransfer.files?.[0];
    if (!file || !file.type.startsWith("image/")) {
      setPasteFeedback("Please drop an image file (PNG, JPEG, or WebP).");
      return;
    }
    setPasteFeedback(null);
    onSubmitImage(file, account);
  };

  const handleTextSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = textInput.trim();
    if (!trimmed) {
      setPasteFeedback("Paste usage text first, or drop/paste a screenshot.");
      return;
    }
    setPasteFeedback(null);
    onSubmitText(trimmed, account);
  };

  return (
    <ModalFrame
      open={open}
      title={`Update ${display.inlineLabel}`}
      subtitle={trimmedHint ? `${account.provider} · ${trimmedHint}` : account.provider}
      titleId="screenshot-paste-modal-title"
      closeLabel="Close update modal"
      busy={busy}
      maxWidthClass="max-w-md"
      onClose={onClose}
    >
      <div className={`${MODAL_BODY_CLASSES} space-y-3`}>
        <form onSubmit={handleTextSubmit}>
          <div
            ref={dropzoneRef}
            tabIndex={0}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            className={`overflow-hidden rounded-lg border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-ring)] focus-within:border-[var(--border-strong)] ${
              dragActive
                ? "border-dashed border-[var(--accent-border)] bg-[var(--accent-subtle)]"
                : "border-[var(--border-subtle)] bg-[var(--surface-inset)]"
            }`}
          >
            <label htmlFor="modal-usage-text-input" className="sr-only">
              Paste copied usage text
            </label>
            <textarea
              id="modal-usage-text-input"
              rows={4}
              value={textInput}
              onChange={(event) => {
                setTextInput(event.target.value);
                if (pasteFeedback) {
                  setPasteFeedback(null);
                }
              }}
              onKeyDown={(event) => {
                if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
                  event.preventDefault();
                  const trimmed = textInput.trim();
                  if (trimmed && !busy) {
                    setPasteFeedback(null);
                    onSubmitText(trimmed, account);
                  }
                }
              }}
              disabled={busy}
              placeholder={
                dragActive
                  ? "Drop screenshot to parse…"
                  : "Paste usage text (e.g. 75% used · Resets in 3h 20m), or drop an image…"
              }
              className="block w-full resize-none bg-transparent px-3 pt-2.5 pb-2 text-xs leading-relaxed text-[var(--ink-primary)] placeholder:text-[var(--ink-tertiary)] focus:outline-none disabled:opacity-50"
            />

            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/*"
              className="sr-only"
              aria-label={`Upload usage screenshot for ${display.inlineLabel}`}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) {
                  setPasteFeedback(null);
                  onSubmitImage(file, account);
                  event.target.value = "";
                }
              }}
            />

            <div className="flex items-center justify-between gap-2 border-t border-[var(--border-subtle)]/80 px-2 py-1.5">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={busy}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-[var(--ink-secondary)] transition-colors hover:bg-[var(--surface-elevated)] hover:text-[var(--ink-primary)] disabled:opacity-50"
              >
                <ImageUp className="h-3.5 w-3.5 text-[var(--ink-tertiary)]" aria-hidden="true" />
                <span>Upload image</span>
              </button>

              <button
                type="submit"
                disabled={busy || !hasText}
                className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md px-3.5 text-xs font-semibold transition-colors ${
                  hasText && !busy
                    ? "bg-[var(--accent-primary)] text-[var(--accent-ink)] hover:bg-[var(--accent-primary-hover)]"
                    : "cursor-not-allowed text-[var(--ink-tertiary)]"
                }`}
              >
                <span>Apply</span>
                <CornerDownLeft className="h-3 w-3 opacity-75" aria-hidden="true" />
              </button>
            </div>
          </div>
        </form>

        <p className="text-[11px] leading-relaxed text-[var(--ink-tertiary)]">
          Press{" "}
          <kbd
            className="rounded border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-1 py-0.5 font-mono text-[10px] text-[var(--ink-secondary)]"
            style={{ fontFamily: "var(--font-mono)" }}
          >
            Ctrl+V
          </kbd>{" "}
          anytime while this dialog is open to paste a screenshot or copied usage text.
        </p>

        {pasteFeedback ? (
          <div
            role="status"
            className="rounded-lg border border-[var(--status-low-border)] bg-[var(--status-low-bg)] px-3 py-2 text-xs text-[var(--status-low-ink)]"
          >
            {pasteFeedback}
          </div>
        ) : null}
      </div>
    </ModalFrame>
  );
}
