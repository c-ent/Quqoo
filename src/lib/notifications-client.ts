import type { ResetNotificationSettings, WebhookProvider } from "@/domain/notifications";
import type { QuotaWithAccountIds } from "@/data/repository";

export const RESET_NOTIFICATION_SETTINGS_STORAGE_KEY = "quqoo:reset-notifications:v1";

export const DEFAULT_RESET_NOTIFICATION_SETTINGS: ResetNotificationSettings = {
  browserEnabled: false,
  webhookEnabled: false,
  webhookUrl: "",
};

export type BrowserNotificationPermissionState = NotificationPermission | "unsupported";

export interface BrowserNotificationConstructorLike {
  readonly permission: NotificationPermission;
  requestPermission?: () => Promise<NotificationPermission>;
  new (title: string, options?: NotificationOptions): unknown;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface BrowserDispatchResult {
  dispatched: boolean;
  reason: "sent" | "unsupported" | "denied" | "default" | "error";
}

export interface ResetNotificationApiItem {
  quota_id: string;
  claimed: boolean;
  reason: string;
  quota: QuotaWithAccountIds | null;
  notification: {
    title: string;
    body: string;
    summary: string;
  } | null;
  webhook: {
    attempted: boolean;
    sent: boolean;
    provider?: WebhookProvider;
    status?: number;
    error?: string;
    reason?: string;
  } | null;
}

export interface TriggerResetNotificationsResponse {
  results: ResetNotificationApiItem[];
  now: string;
}

export interface TestResetNotificationResponse {
  test: true;
  webhook: {
    attempted: boolean;
    sent: boolean;
    provider?: WebhookProvider;
    status?: number;
    error?: string;
    reason?: string;
  };
}

function resolveNotificationApi(
  override?: BrowserNotificationConstructorLike | null,
): BrowserNotificationConstructorLike | null {
  if (override !== undefined) {
    return override;
  }
  if (typeof window === "undefined") {
    return null;
  }
  const candidate = (window as unknown as { Notification?: BrowserNotificationConstructorLike })
    .Notification;
  return typeof candidate === "function" ? candidate : null;
}

function resolveStorage(override?: StorageLike | null): StorageLike | null {
  if (override !== undefined) {
    return override;
  }
  if (typeof window === "undefined") {
    return null;
  }
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Reads persisted opt-in notification settings safely without throwing on storage errors.
 */
export function loadResetNotificationSettings(
  storageOverride?: StorageLike | null,
): ResetNotificationSettings {
  const storage = resolveStorage(storageOverride);
  if (!storage) {
    return { ...DEFAULT_RESET_NOTIFICATION_SETTINGS };
  }

  try {
    const raw = storage.getItem(RESET_NOTIFICATION_SETTINGS_STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_RESET_NOTIFICATION_SETTINGS };
    }
    const parsed = JSON.parse(raw) as Partial<ResetNotificationSettings> | null;
    if (!parsed || typeof parsed !== "object") {
      return { ...DEFAULT_RESET_NOTIFICATION_SETTINGS };
    }
    return {
      browserEnabled: Boolean(parsed.browserEnabled),
      webhookEnabled: Boolean(parsed.webhookEnabled),
      webhookUrl: typeof parsed.webhookUrl === "string" ? parsed.webhookUrl : "",
    };
  } catch {
    return { ...DEFAULT_RESET_NOTIFICATION_SETTINGS };
  }
}

/**
 * Persists opt-in notification settings to localStorage safely without throwing.
 */
export function saveResetNotificationSettings(
  settings: ResetNotificationSettings,
  storageOverride?: StorageLike | null,
): boolean {
  const storage = resolveStorage(storageOverride);
  if (!storage) {
    return false;
  }

  try {
    storage.setItem(
      RESET_NOTIFICATION_SETTINGS_STORAGE_KEY,
      JSON.stringify({
        browserEnabled: Boolean(settings.browserEnabled),
        webhookEnabled: Boolean(settings.webhookEnabled),
        webhookUrl: settings.webhookUrl.trim(),
      }),
    );
    return true;
  } catch {
    return false;
  }
}

/**
 * Returns the current browser Notification API permission state, or "unsupported".
 */
export function getBrowserNotificationPermission(
  notificationApi?: BrowserNotificationConstructorLike | null,
): BrowserNotificationPermissionState {
  const api = resolveNotificationApi(notificationApi);
  if (!api) {
    return "unsupported";
  }
  try {
    return api.permission;
  } catch {
    return "unsupported";
  }
}

/**
 * Requests browser Notification permission gracefully without throwing when denied or unsupported.
 */
export async function requestBrowserNotificationPermission(
  notificationApi?: BrowserNotificationConstructorLike | null,
): Promise<BrowserNotificationPermissionState> {
  const api = resolveNotificationApi(notificationApi);
  if (!api || typeof api.requestPermission !== "function") {
    return getBrowserNotificationPermission(notificationApi);
  }

  try {
    return await api.requestPermission();
  } catch {
    return getBrowserNotificationPermission(notificationApi);
  }
}

/**
 * Dispatches a browser Notification only when supported and permission is "granted".
 * Gracefully handles denied/default/unsupported states and constructor throws without throwing.
 */
export function dispatchBrowserResetNotification(
  title: string,
  body: string,
  options: {
    tag?: string;
    notificationApi?: BrowserNotificationConstructorLike | null;
  } = {},
): BrowserDispatchResult {
  const api = resolveNotificationApi(options.notificationApi);
  if (!api) {
    return { dispatched: false, reason: "unsupported" };
  }

  let permission: BrowserNotificationPermissionState;
  try {
    permission = api.permission;
  } catch {
    return { dispatched: false, reason: "unsupported" };
  }

  if (permission === "denied") {
    return { dispatched: false, reason: "denied" };
  }
  if (permission === "default") {
    return { dispatched: false, reason: "default" };
  }
  if (permission !== "granted") {
    return { dispatched: false, reason: "unsupported" };
  }

  try {
    new api(title, {
      body,
      tag: options.tag,
    });
    return { dispatched: true, reason: "sent" };
  } catch {
    return { dispatched: false, reason: "error" };
  }
}

/**
 * Claims reset notification eligibility on the server and dispatches any configured outbound webhook.
 */
export async function triggerResetNotificationsClient(input: {
  quotaIds: readonly string[];
  webhookUrl?: string;
  fetchImpl?: typeof fetch;
}): Promise<
  | { ok: true; data: TriggerResetNotificationsResponse }
  | { ok: false; status: number; error: string }
> {
  const fetchFn = input.fetchImpl ?? fetch;
  try {
    const response = await fetchFn("/api/notifications/reset", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        quota_ids: input.quotaIds,
        ...(input.webhookUrl ? { webhook_url: input.webhookUrl } : {}),
      }),
    });

    const payload = (await response.json().catch(() => null)) as
      | (TriggerResetNotificationsResponse & { error?: string })
      | { error?: string }
      | null;

    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        error: payload?.error ?? "Unable to trigger reset notifications.",
      };
    }

    return {
      ok: true,
      data: payload as TriggerResetNotificationsResponse,
    };
  } catch (error) {
    return {
      ok: false,
      status: 0,
      error:
        error instanceof Error ? error.message : "Unable to reach reset notifications endpoint.",
    };
  }
}

/**
 * Sends a test reset alert through the server Route Handler without modifying any quota row.
 */
export async function sendTestResetNotificationClient(input: {
  webhookUrl?: string;
  fetchImpl?: typeof fetch;
}): Promise<
  | { ok: true; data: TestResetNotificationResponse }
  | { ok: false; status: number; error: string }
> {
  const fetchFn = input.fetchImpl ?? fetch;
  try {
    const response = await fetchFn("/api/notifications/reset", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        test: true,
        ...(input.webhookUrl ? { webhook_url: input.webhookUrl } : {}),
      }),
    });

    const payload = (await response.json().catch(() => null)) as
      | (TestResetNotificationResponse & { error?: string })
      | { error?: string }
      | null;

    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        error: payload?.error ?? "Unable to send test notification.",
      };
    }

    return {
      ok: true,
      data: payload as TestResetNotificationResponse,
    };
  } catch (error) {
    return {
      ok: false,
      status: 0,
      error: error instanceof Error ? error.message : "Unable to send test notification.",
    };
  }
}
