"use client";

import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";

export interface ProfileHintCopyButtonProps {
  profileHint: string | null | undefined;
  accountLabel: string;
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below when Clipboard API is blocked by context permissions.
    }
  }

  if (typeof document === "undefined") {
    return false;
  }

  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();

  let copied = false;
  try {
    copied = document.execCommand("copy");
  } catch {
    copied = false;
  } finally {
    document.body.removeChild(textarea);
  }
  return copied;
}

export function ProfileHintCopyButton({
  profileHint,
  accountLabel,
}: ProfileHintCopyButtonProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) {
      return;
    }
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const trimmedHint = profileHint?.trim() ?? "";
  if (!trimmedHint) {
    return null;
  }

  const handleCopy = async () => {
    const success = await copyTextToClipboard(trimmedHint);
    if (success) {
      setCopied(true);
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      aria-label={
        copied
          ? `Copied profile hint for ${accountLabel}`
          : `Copy profile hint ${trimmedHint} for ${accountLabel}`
      }
      title="Copy profile hint"
      className="inline-flex min-h-11 max-w-full items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-3 py-2 text-left text-xs text-[var(--ink-primary)] transition-colors hover:border-[var(--accent-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]"
    >
      <span
        className="truncate font-mono text-[var(--ink-secondary)]"
        style={{ fontFamily: "var(--font-mono)" }}
      >
        {trimmedHint}
      </span>
      {copied ? (
        <span className="inline-flex shrink-0 items-center gap-1 font-medium text-[var(--status-available)]">
          <Check className="h-3.5 w-3.5" aria-hidden="true" />
          Copied
        </span>
      ) : (
        <Copy className="h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />
      )}
    </button>
  );
}
