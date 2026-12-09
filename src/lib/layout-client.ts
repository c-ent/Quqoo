import { useSyncExternalStore } from "react";
import type { StorageLike } from "./notifications-client";

export type AccountLayoutMode = "list" | "boxes";

export const ACCOUNT_LAYOUT_STORAGE_KEY = "quqoo:account-layout";
export const ACCOUNT_LAYOUT_EVENT = "quqoo-account-layout-change";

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

export function loadAccountLayoutPreference(
  storageOverride?: StorageLike | null,
): AccountLayoutMode {
  const storage = resolveStorage(storageOverride);
  if (!storage) {
    return "list";
  }
  try {
    return storage.getItem(ACCOUNT_LAYOUT_STORAGE_KEY) === "boxes" ? "boxes" : "list";
  } catch {
    return "list";
  }
}

export function setAccountLayoutPreference(
  layoutMode: AccountLayoutMode,
  storageOverride?: StorageLike | null,
): void {
  const storage = resolveStorage(storageOverride);
  if (storage) {
    try {
      storage.setItem(ACCOUNT_LAYOUT_STORAGE_KEY, layoutMode);
    } catch {
      // Ignore storage errors in private browsing.
    }
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(ACCOUNT_LAYOUT_EVENT));
  }
}

export function subscribeAccountLayout(callback: () => void): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }
  const handleStorage = (event: StorageEvent) => {
    if (event.key === ACCOUNT_LAYOUT_STORAGE_KEY) {
      callback();
    }
  };
  window.addEventListener(ACCOUNT_LAYOUT_EVENT, callback);
  window.addEventListener("storage", handleStorage);
  return () => {
    window.removeEventListener(ACCOUNT_LAYOUT_EVENT, callback);
    window.removeEventListener("storage", handleStorage);
  };
}

export function getAccountLayoutSnapshot(): AccountLayoutMode {
  return loadAccountLayoutPreference();
}

export function getAccountLayoutServerSnapshot(): AccountLayoutMode {
  return "list";
}

/**
 * Subscribes a React client component to the persisted account card layout (`list` vs `boxes`).
 */
export function useAccountLayout(): AccountLayoutMode {
  return useSyncExternalStore(
    subscribeAccountLayout,
    getAccountLayoutSnapshot,
    getAccountLayoutServerSnapshot,
  );
}
