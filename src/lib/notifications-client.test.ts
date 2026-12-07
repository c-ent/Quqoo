import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_RESET_NOTIFICATION_SETTINGS,
  dispatchBrowserResetNotification,
  getBrowserNotificationPermission,
  loadResetNotificationSettings,
  requestBrowserNotificationPermission,
  saveResetNotificationSettings,
  type BrowserNotificationConstructorLike,
  type StorageLike,
} from "./notifications-client";

describe("browser notification & settings client helpers", () => {
  it("handles unsupported, denied, default, and throwing Notification APIs without throwing", async () => {
    expect(getBrowserNotificationPermission(null)).toBe("unsupported");
    expect(await requestBrowserNotificationPermission(null)).toBe("unsupported");
    expect(dispatchBrowserResetNotification("Ready", "Body", { notificationApi: null })).toEqual({
      dispatched: false,
      reason: "unsupported",
    });

    const DeniedNotification = class {
      static permission: NotificationPermission = "denied";
      static requestPermission = vi.fn().mockResolvedValue("denied");
    } as unknown as BrowserNotificationConstructorLike;

    expect(getBrowserNotificationPermission(DeniedNotification)).toBe("denied");
    expect(await requestBrowserNotificationPermission(DeniedNotification)).toBe("denied");
    expect(
      dispatchBrowserResetNotification("Ready", "Body", { notificationApi: DeniedNotification }),
    ).toEqual({
      dispatched: false,
      reason: "denied",
    });

    const DefaultNotification = class {
      static permission: NotificationPermission = "default";
    } as unknown as BrowserNotificationConstructorLike;
    expect(
      dispatchBrowserResetNotification("Ready", "Body", {
        notificationApi: DefaultNotification,
      }),
    ).toEqual({
      dispatched: false,
      reason: "default",
    });

    const ThrowingCtor = class {
      static permission: NotificationPermission = "granted";
      constructor() {
        throw new Error("Mobile Notification requires ServiceWorker");
      }
    } as unknown as BrowserNotificationConstructorLike;

    expect(
      dispatchBrowserResetNotification("Ready", "Body", { notificationApi: ThrowingCtor }),
    ).toEqual({
      dispatched: false,
      reason: "error",
    });
  });

  it("constructs a browser Notification when permission is granted", () => {
    const calls: Array<{ title: string; options?: NotificationOptions }> = [];
    const GrantedNotification = class {
      static permission: NotificationPermission = "granted";
      constructor(title: string, options?: NotificationOptions) {
        calls.push({ title, options });
      }
    } as unknown as BrowserNotificationConstructorLike;

    const result = dispatchBrowserResetNotification("Quota Ready: 5h", "Available again", {
      tag: "quqoo-reset-q1",
      notificationApi: GrantedNotification,
    });

    expect(result).toEqual({ dispatched: true, reason: "sent" });
    expect(calls).toEqual([
      {
        title: "Quota Ready: 5h",
        options: { body: "Available again", tag: "quqoo-reset-q1" },
      },
    ]);
  });

  it("loads and saves notification settings safely even with corrupt or throwing storage", () => {
    const store = new Map<string, string>();
    const storage: StorageLike = {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => {
        store.set(key, value);
      },
    };

    expect(loadResetNotificationSettings(storage)).toEqual(DEFAULT_RESET_NOTIFICATION_SETTINGS);

    const saved = saveResetNotificationSettings(
      {
        browserEnabled: true,
        webhookEnabled: true,
        webhookUrl: "  https://discord.com/api/webhooks/1/abc  ",
      },
      storage,
    );
    expect(saved).toBe(true);
    expect(loadResetNotificationSettings(storage)).toEqual({
      browserEnabled: true,
      webhookEnabled: true,
      webhookUrl: "https://discord.com/api/webhooks/1/abc",
    });

    const corruptStorage: StorageLike = {
      getItem: () => "{not-json",
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
    };
    expect(loadResetNotificationSettings(corruptStorage)).toEqual(
      DEFAULT_RESET_NOTIFICATION_SETTINGS,
    );
    expect(saveResetNotificationSettings(DEFAULT_RESET_NOTIFICATION_SETTINGS, corruptStorage)).toBe(
      false,
    );
  });
});
