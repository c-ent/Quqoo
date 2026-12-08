import { useSyncExternalStore } from "react";
import type { StorageLike } from "./notifications-client";

export const HIDE_EMAILS_STORAGE_KEY = "quqoo:hide-emails";
export const HIDE_EMAILS_EVENT = "quqoo-hide-emails-change";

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

export function loadHideEmailsPreference(storageOverride?: StorageLike | null): boolean {
  const storage = resolveStorage(storageOverride);
  if (!storage) {
    return false;
  }
  try {
    return storage.getItem(HIDE_EMAILS_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

export function setHideEmailsPreference(
  hideEmails: boolean,
  storageOverride?: StorageLike | null,
): void {
  const storage = resolveStorage(storageOverride);
  if (storage) {
    try {
      storage.setItem(HIDE_EMAILS_STORAGE_KEY, hideEmails ? "true" : "false");
    } catch {
      // Ignore storage errors in private browsing.
    }
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(HIDE_EMAILS_EVENT));
  }
}

export function subscribeHideEmails(callback: () => void): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }
  const handleStorage = (event: StorageEvent) => {
    if (event.key === HIDE_EMAILS_STORAGE_KEY) {
      callback();
    }
  };
  window.addEventListener(HIDE_EMAILS_EVENT, callback);
  window.addEventListener("storage", handleStorage);
  return () => {
    window.removeEventListener(HIDE_EMAILS_EVENT, callback);
    window.removeEventListener("storage", handleStorage);
  };
}

export function getHideEmailsSnapshot(): boolean {
  return loadHideEmailsPreference();
}

export function getHideEmailsServerSnapshot(): boolean {
  return false;
}

/**
 * Subscribes a React client component to the persisted `Hide emails` setting.
 */
export function useHideEmails(): boolean {
  return useSyncExternalStore(
    subscribeHideEmails,
    getHideEmailsSnapshot,
    getHideEmailsServerSnapshot,
  );
}
