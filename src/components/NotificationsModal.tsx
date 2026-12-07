"use client";

import { useEffect, useState, type FormEvent } from "react";
import { AlertTriangle, Bell, CheckCircle2, Send, Webhook, X } from "lucide-react";
import {
  validateWebhookUrl,
  type ResetNotificationSettings,
  type WebhookProvider,
} from "@/domain/notifications";
import {
  dispatchBrowserResetNotification,
  getBrowserNotificationPermission,
  requestBrowserNotificationPermission,
  sendTestResetNotificationClient,
  type BrowserNotificationPermissionState,
} from "@/lib/notifications-client";

export interface NotificationsModalProps {
  open: boolean;
  initialSettings: ResetNotificationSettings;
  onSave: (settings: ResetNotificationSettings) => void;
  onClose: () => void;
}

const PROVIDER_LABELS: Record<WebhookProvider, string> = {
  discord: "Discord Webhook",
  telegram: "Telegram Bot API",
  generic: "Custom JSON Webhook",
};

function getPermissionBadge(permission: BrowserNotificationPermissionState): {
  label: string;
  className: string;
} {
  switch (permission) {
    case "granted":
      return {
        label: "Granted",
        className: "bg-[var(--status-available-bg)] text-[var(--status-available-ink)]",
      };
    case "denied":
      return {
        label: "Blocked in browser",
        className: "bg-[var(--status-cooling-bg)] text-[var(--status-cooling-ink)]",
      };
    case "default":
      return {
        label: "Permission needed",
        className: "bg-[var(--status-low-bg)] text-[var(--status-low-ink)]",
      };
    default:
      return {
        label: "Unsupported",
        className:
          "border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--ink-secondary)]",
      };
  }
}

export function NotificationsModal({
  open,
  initialSettings,
  onSave,
  onClose,
}: NotificationsModalProps) {
  const [browserEnabled, setBrowserEnabled] = useState(initialSettings.browserEnabled);
  const [webhookEnabled, setWebhookEnabled] = useState(initialSettings.webhookEnabled);
  const [webhookUrl, setWebhookUrl] = useState(initialSettings.webhookUrl);
  const [permission, setPermission] = useState<BrowserNotificationPermissionState>(() =>
    getBrowserNotificationPermission(),
  );
  const [validationError, setValidationError] = useState<string | null>(null);
  const [testBusy, setTestBusy] = useState(false);
  const [testFeedback, setTestFeedback] = useState<{
    tone: "success" | "warning" | "error";
    message: string;
  } | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !testBusy) {
        onClose();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, testBusy, onClose]);

  if (!open) {
    return null;
  }

  const trimmedUrl = webhookUrl.trim();
  const webhookCheck = trimmedUrl ? validateWebhookUrl(trimmedUrl) : null;
  const permissionBadge = getPermissionBadge(permission);

  const handleRequestPermission = async () => {
    const nextPermission = await requestBrowserNotificationPermission();
    setPermission(nextPermission);
    return nextPermission;
  };

  const handleBrowserToggle = async (checked: boolean) => {
    setBrowserEnabled(checked);
    setTestFeedback(null);
    if (checked && permission === "default") {
      await handleRequestPermission();
    }
  };

  const validateBeforeAction = (): string | null => {
    if (!webhookEnabled) {
      return null;
    }
    const result = validateWebhookUrl(webhookUrl);
    if (!result.valid) {
      return result.error;
    }
    return null;
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const error = validateBeforeAction();
    if (error) {
      setValidationError(error);
      return;
    }

    onSave({
      browserEnabled,
      webhookEnabled,
      webhookUrl: webhookUrl.trim(),
    });
    onClose();
  };

  const handleSendTest = async () => {
    setValidationError(null);
    setTestFeedback(null);

    const error = validateBeforeAction();
    if (error) {
      setValidationError(error);
      return;
    }

    if (!browserEnabled && !webhookEnabled) {
      setTestFeedback({
        tone: "warning",
        message: "Enable browser notifications or an outbound webhook first to send a test alert.",
      });
      return;
    }

    setTestBusy(true);
    try {
      const notes: string[] = [];
      let hasWarning = false;
      let hasError = false;

      if (browserEnabled) {
        let currentPermission = getBrowserNotificationPermission();
        if (currentPermission === "default") {
          currentPermission = await handleRequestPermission();
        } else {
          setPermission(currentPermission);
        }

        const browserResult = dispatchBrowserResetNotification(
          "Quota Ready: Test Reset Alert",
          "Quqoo · Test Account is now Available (100/100).",
          { tag: "quqoo-reset-test" },
        );

        if (browserResult.dispatched) {
          notes.push("Browser notification shown");
        } else if (browserResult.reason === "denied") {
          hasWarning = true;
          notes.push("Browser permission is blocked (skipped safely)");
        } else if (browserResult.reason === "unsupported") {
          hasWarning = true;
          notes.push("Browser Notification API is unsupported here (skipped safely)");
        } else {
          hasWarning = true;
          notes.push("Browser notification did not fire");
        }
      }

      if (webhookEnabled) {
        const res = await sendTestResetNotificationClient({
          webhookUrl: webhookUrl.trim(),
        });
        if (!res.ok) {
          hasError = true;
          notes.push(`Webhook error: ${res.error}`);
        } else if (res.data.webhook.sent) {
          notes.push(
            `Webhook delivered (${PROVIDER_LABELS[res.data.webhook.provider ?? "generic"]})`,
          );
        } else {
          hasError = true;
          notes.push(
            `Webhook delivery failed: ${res.data.webhook.error ?? "No response"}`,
          );
        }
      }

      setTestFeedback({
        tone: hasError ? "error" : hasWarning ? "warning" : "success",
        message: `${notes.join(". ")}.`,
      });
    } finally {
      setTestBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/70 p-4"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !testBusy) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="notifications-modal-title"
        className="my-auto w-full max-w-xl rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6 shadow-2xl"
      >
        <div className="mb-5 flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)]">
              <Bell className="h-5 w-5 text-[var(--accent-primary)]" aria-hidden="true" />
            </span>
            <div>
              <h2
                id="notifications-modal-title"
                className="text-lg font-semibold text-[var(--ink-primary)]"
              >
                Reset alerts &amp; webhooks
              </h2>
              <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">
                Notify once per reset window when a Cooling Down meter becomes Available.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={testBusy}
            aria-label="Close reset alerts settings"
            className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--ink-secondary)] transition-colors hover:text-[var(--ink-primary)] disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          <section className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex min-h-11 cursor-pointer items-center gap-3">
                <input
                  type="checkbox"
                  checked={browserEnabled}
                  onChange={(event) => void handleBrowserToggle(event.target.checked)}
                  className="h-4 w-4 accent-[var(--accent-primary)]"
                />
                <span className="text-sm font-semibold text-[var(--ink-primary)]">
                  Browser notifications
                </span>
              </label>

              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${permissionBadge.className}`}
              >
                {permissionBadge.label}
              </span>
            </div>

            <p className="text-xs leading-relaxed text-[var(--ink-secondary)]">
              Shows a desktop notification when a Cooling Down meter resets while the dashboard is
              open. Denied or unsupported permissions fall back gracefully without errors.
            </p>

            {permission === "default" ? (
              <button
                type="button"
                onClick={() => void handleRequestPermission()}
                className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3.5 text-xs font-semibold text-[var(--ink-primary)] transition-colors hover:border-[var(--accent-primary)]"
              >
                <Bell className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
                Allow browser notifications
              </button>
            ) : null}

            {permission === "denied" ? (
              <p className="rounded-lg border border-[var(--status-cooling)]/40 bg-[var(--surface-card)] px-3 py-2 text-xs text-[var(--ink-secondary)]">
                Notifications are blocked for this site in your browser settings. Re-enable them in
                site permissions or use an outbound webhook below.
              </p>
            ) : null}
          </section>

          <section className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex min-h-11 cursor-pointer items-center gap-3">
                <input
                  type="checkbox"
                  checked={webhookEnabled}
                  onChange={(event) => {
                    setWebhookEnabled(event.target.checked);
                    setValidationError(null);
                    setTestFeedback(null);
                  }}
                  className="h-4 w-4 accent-[var(--accent-primary)]"
                />
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--ink-primary)]">
                  <Webhook className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
                  Outbound Discord / Telegram webhook
                </span>
              </label>

              {webhookCheck?.valid ? (
                <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--surface-card)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--accent-primary)]">
                  {PROVIDER_LABELS[webhookCheck.provider]}
                </span>
              ) : null}
            </div>

            <div>
              <label
                htmlFor="reset-webhook-url"
                className="block text-xs font-medium text-[var(--ink-secondary)]"
              >
                Webhook URL
              </label>
              <input
                id="reset-webhook-url"
                type="url"
                value={webhookUrl}
                onChange={(event) => {
                  setWebhookUrl(event.target.value);
                  setValidationError(null);
                  setTestFeedback(null);
                }}
                placeholder="https://discord.com/api/webhooks/..."
                className="mt-1.5 min-h-11 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-secondary)]/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]"
              />
              <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--ink-secondary)]">
                Supports Discord webhooks, Telegram Bot API{" "}
                <code className="font-mono text-[var(--ink-primary)]">
                  https://api.telegram.org/bot&lt;TOKEN&gt;/sendMessage?chat_id=&lt;ID&gt;
                </code>
                , or any JSON webhook endpoint. Stored in this browser only; failures are logged
                without blocking the dashboard.
              </p>
            </div>
          </section>

          {validationError ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-[var(--status-cooling)] bg-[var(--status-cooling-bg)] px-3.5 py-2.5 text-xs text-[var(--status-cooling-ink)]"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{validationError}</span>
            </div>
          ) : null}

          {testFeedback ? (
            <div
              role="status"
              className={`flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-xs ${
                testFeedback.tone === "error"
                  ? "border-[var(--status-cooling)] bg-[var(--status-cooling-bg)] text-[var(--status-cooling-ink)]"
                  : testFeedback.tone === "warning"
                    ? "border-[var(--status-low)] bg-[var(--status-low-bg)] text-[var(--status-low-ink)]"
                    : "border-[var(--status-available)] bg-[var(--status-available-bg)] text-[var(--status-available-ink)]"
              }`}
            >
              {testFeedback.tone === "success" ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>{testFeedback.message}</span>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-4">
            <button
              type="button"
              onClick={() => void handleSendTest()}
              disabled={testBusy}
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-3.5 text-xs font-semibold text-[var(--ink-primary)] transition-colors hover:border-[var(--accent-primary)] disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
              <span>{testBusy ? "Sending test..." : "Send test alert"}</span>
            </button>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={testBusy}
                className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-4 text-sm font-medium text-[var(--ink-primary)] transition-colors hover:border-[var(--accent-primary)] disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={testBusy}
                className="inline-flex min-h-11 items-center justify-center rounded-lg bg-[var(--accent-primary)] px-4 text-sm font-semibold text-[var(--surface-canvas)] transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                Save alerts
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
