import { describe, expect, it } from "vitest";
import type { StorageLike } from "./notifications-client";
import {
  HIDE_EMAILS_STORAGE_KEY,
  getHideEmailsServerSnapshot,
  loadHideEmailsPreference,
  setHideEmailsPreference,
} from "./privacy-client";

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem(key) {
      return map.get(key) ?? null;
    },
    setItem(key, value) {
      map.set(key, value);
    },
  };
}

describe("privacy-client", () => {
  it("defaults to false on server and when storage is empty", () => {
    expect(getHideEmailsServerSnapshot()).toBe(false);
    expect(loadHideEmailsPreference(createMemoryStorage())).toBe(false);
  });

  it("persists and loads the hide emails preference", () => {
    const storage = createMemoryStorage();
    setHideEmailsPreference(true, storage);
    expect(storage.getItem(HIDE_EMAILS_STORAGE_KEY)).toBe("true");
    expect(loadHideEmailsPreference(storage)).toBe(true);

    setHideEmailsPreference(false, storage);
    expect(storage.getItem(HIDE_EMAILS_STORAGE_KEY)).toBe("false");
    expect(loadHideEmailsPreference(storage)).toBe(false);
  });

  it("handles storage errors gracefully", () => {
    const brokenStorage: StorageLike = {
      getItem() {
        throw new Error("denied");
      },
      setItem() {
        throw new Error("denied");
      },
    };
    expect(() => setHideEmailsPreference(true, brokenStorage)).not.toThrow();
    expect(loadHideEmailsPreference(brokenStorage)).toBe(false);
  });
});
