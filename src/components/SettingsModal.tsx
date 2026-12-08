"use client";

import { useState, type FormEvent } from "react";
import {
  Bell,
  BellRing,
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Moon,
  RefreshCw,
  Sun,
  Trash2,
} from "lucide-react";
import type { PublicUser } from "@/lib/auth";
import { readApiError } from "@/lib/api-error";
import { setHideEmailsPreference, useHideEmails } from "@/lib/privacy-client";
import { MODAL_BODY_CLASSES, ModalFrame } from "./ModalFrame";

interface SettingsModalProps {
  open: boolean;
  user: PublicUser | null;
  theme: "dark" | "light";
  onToggleTheme: () => void;
  alertsEnabled?: boolean;
  onOpenAlerts?: () => void;
  onClose: () => void;
  onUserUpdated?: (user: PublicUser) => void;
}

export function SettingsModal({
  open,
  user,
  theme,
  onToggleTheme,
  alertsEnabled = false,
  onOpenAlerts,
  onClose,
  onUserUpdated,
}: SettingsModalProps) {
  const hideEmails = useHideEmails();
  const [geminiKeyInput, setGeminiKeyInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [rotatingToken, setRotatingToken] = useState(false);
  const [copiedToken, setCopiedToken] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  if (!open) {
    return null;
  }

  async function handleSaveGeminiKey(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || !geminiKeyInput.trim()) {
      return;
    }

    setError(null);
    setStatusMessage(null);
    setSaving(true);

    try {
      const response = await fetch("/api/auth/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ geminiApiKey: geminiKeyInput.trim() }),
      });

      if (!response.ok) {
        setError(await readApiError(response, "Failed to save Gemini API key."));
        return;
      }

      const payload = (await response.json()) as { user: PublicUser };
      onUserUpdated?.(payload.user);
      setGeminiKeyInput("");
      setStatusMessage("Personal Gemini API key saved.");
    } catch {
      setError("Network error while saving settings.");
    } finally {
      setSaving(false);
    }
  }

  async function handleClearGeminiKey() {
    if (saving) {
      return;
    }

    setError(null);
    setStatusMessage(null);
    setSaving(true);

    try {
      const response = await fetch("/api/auth/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ geminiApiKey: null }),
      });

      if (!response.ok) {
        setError(await readApiError(response, "Failed to remove Gemini API key."));
        return;
      }

      const payload = (await response.json()) as { user: PublicUser };
      onUserUpdated?.(payload.user);
      setStatusMessage("Personal Gemini API key removed. Screenshots will use local OCR.");
    } catch {
      setError("Network error while updating settings.");
    } finally {
      setSaving(false);
    }
  }

  async function handleRotateToken() {
    if (rotatingToken) {
      return;
    }

    setError(null);
    setStatusMessage(null);
    setRotatingToken(true);

    try {
      const response = await fetch("/api/auth/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rotateApiToken: true }),
      });

      if (!response.ok) {
        setError(await readApiError(response, "Failed to rotate webhook token."));
        return;
      }

      const payload = (await response.json()) as { user: PublicUser };
      onUserUpdated?.(payload.user);
      setStatusMessage("Webhook API token rotated.");
    } catch {
      setError("Network error while rotating token.");
    } finally {
      setRotatingToken(false);
    }
  }

  async function handleCopyToken() {
    if (!user) {
      return;
    }
    try {
      await navigator.clipboard.writeText(user.apiToken);
      setCopiedToken(true);
      setTimeout(() => setCopiedToken(false), 1800);
    } catch {
      setError("Unable to copy token to clipboard.");
    }
  }

  const visionStatus = user
    ? user.hasGeminiKey
      ? "Personal Gemini API key active for screenshot parsing."
      : user.isOwner
        ? "Owner server Gemini API key active (with local OCR backup)."
        : "No Gemini API key set — screenshots use free local browser OCR by default."
    : "";

  return (
    <ModalFrame
      open={open}
      onClose={onClose}
      titleId="settings-modal-title"
      title="Settings"
      subtitle={user ? user.email : "Browser preferences"}
      closeLabel="Close settings"
      maxWidthClass="max-w-lg"
    >
      <div className={`${MODAL_BODY_CLASSES} space-y-4`}>
        <div className="divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)]">
          <button
            type="button"
            onClick={() => setHideEmailsPreference(!hideEmails)}
            aria-pressed={hideEmails}
            className="flex min-h-12 w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-[var(--surface-card)]/60"
          >
            <span className="flex items-center gap-3">
              {hideEmails ? (
                <EyeOff className="h-4 w-4 text-[var(--accent-text)]" aria-hidden="true" />
              ) : (
                <Eye className="h-4 w-4 text-[var(--ink-tertiary)]" aria-hidden="true" />
              )}
              <span>
                <span className="block text-xs font-medium text-[var(--ink-primary)]">
                  Hide emails
                </span>
                <span className="block text-[11px] text-[var(--ink-tertiary)]">
                  Mask email addresses across cards and history
                </span>
              </span>
            </span>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                hideEmails
                  ? "bg-[var(--accent-subtle)] text-[var(--accent-text)]"
                  : "bg-[var(--surface-card)] text-[var(--ink-tertiary)]"
              }`}
            >
              {hideEmails ? "On" : "Off"}
            </span>
          </button>

          {onOpenAlerts ? (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenAlerts();
              }}
              className="flex min-h-12 w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-[var(--surface-card)]/60"
            >
              <span className="flex items-center gap-3">
                {alertsEnabled ? (
                  <BellRing className="h-4 w-4 text-[var(--status-available)]" aria-hidden="true" />
                ) : (
                  <Bell className="h-4 w-4 text-[var(--ink-tertiary)]" aria-hidden="true" />
                )}
                <span>
                  <span className="block text-xs font-medium text-[var(--ink-primary)]">
                    Reset Alerts
                  </span>
                  <span className="block text-[11px] text-[var(--ink-tertiary)]">
                    Browser notifications and Discord/Telegram webhooks
                  </span>
                </span>
              </span>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                  alertsEnabled
                    ? "bg-[var(--status-available-bg)] text-[var(--status-available-ink)]"
                    : "bg-[var(--surface-card)] text-[var(--ink-tertiary)]"
                }`}
              >
                {alertsEnabled ? "On" : "Off"}
              </span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={onToggleTheme}
            className="flex min-h-12 w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-[var(--surface-card)]/60"
          >
            <span className="flex items-center gap-3">
              {theme === "dark" ? (
                <Moon className="h-4 w-4 text-[var(--accent-text)]" aria-hidden="true" />
              ) : (
                <Sun className="h-4 w-4 text-[var(--status-low)]" aria-hidden="true" />
              )}
              <span>
                <span className="block text-xs font-medium text-[var(--ink-primary)]">
                  Appearance
                </span>
                <span className="block text-[11px] text-[var(--ink-tertiary)]">
                  Switch between dark and light studio theme
                </span>
              </span>
            </span>
            <span className="rounded-md bg-[var(--surface-card)] px-2.5 py-0.5 text-[11px] font-medium capitalize text-[var(--ink-secondary)]">
              {theme}
            </span>
          </button>
        </div>

        {user ? (
          <>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-4">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--ink-primary)]">
                  <KeyRound className="h-4 w-4 text-[var(--ink-secondary)]" />
                  Screenshot Parsing (Gemini BYOK)
                </span>
                {user.hasGeminiKey ? (
                  <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
                    Key saved
                  </span>
                ) : user.isOwner ? (
                  <span className="rounded-full border border-[var(--accent-border)] bg-[var(--accent-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent-text)]">
                    Owner
                  </span>
                ) : null}
              </div>
              <p className="mb-3 text-[11px] text-[var(--ink-secondary)]">{visionStatus}</p>

              <form onSubmit={handleSaveGeminiKey} className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="password"
                  value={geminiKeyInput}
                  onChange={(e) => setGeminiKeyInput(e.target.value)}
                  placeholder={
                    user.hasGeminiKey
                      ? "Enter new key to replace..."
                      : "Paste your Gemini API key (AIza...)"
                  }
                  className="flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-2 text-xs text-[var(--ink-primary)] placeholder:text-[var(--ink-tertiary)] focus:border-[var(--border-strong)] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={saving || !geminiKeyInput.trim()}
                  className="rounded-xl bg-[var(--accent-primary)] px-3.5 py-2 text-xs font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-primary-hover)] disabled:opacity-50"
                >
                  {saving ? "Saving..." : "Save key"}
                </button>
              </form>

              {user.hasGeminiKey ? (
                <button
                  type="button"
                  onClick={handleClearGeminiKey}
                  disabled={saving}
                  className="mt-2.5 inline-flex items-center gap-1.5 text-xs text-rose-400 hover:text-rose-300 disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Remove personal key (use local OCR)
                </button>
              ) : null}
            </div>

            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-4">
              <div className="mb-1 text-xs font-medium text-[var(--ink-primary)]">
                Personal Webhook Token
              </div>
              <p className="mb-3 text-[11px] text-[var(--ink-secondary)]">
                Use as <code className="font-mono">Authorization: Bearer ...</code> when pushing
                updates to <code className="font-mono">POST /api/usage</code>.
              </p>
              <div className="flex items-center gap-2">
                <code className="flex-1 truncate rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-2 font-mono text-xs text-[var(--ink-secondary)]">
                  {user.apiToken}
                </code>
                <button
                  type="button"
                  onClick={handleCopyToken}
                  className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-2 text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--surface-elevated)]"
                >
                  {copiedToken ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {copiedToken ? "Copied" : "Copy"}
                </button>
                <button
                  type="button"
                  onClick={handleRotateToken}
                  disabled={rotatingToken}
                  title="Rotate webhook token"
                  className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-2 text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${rotatingToken ? "animate-spin" : ""}`} />
                </button>
              </div>
            </div>
          </>
        ) : null}

        {error ? (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
            {error}
          </div>
        ) : null}
        {statusMessage ? (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-300">
            {statusMessage}
          </div>
        ) : null}
      </div>
    </ModalFrame>
  );
}
