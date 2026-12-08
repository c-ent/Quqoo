import { describe, expect, it } from "vitest";
import {
  decryptSecret,
  encryptSecret,
  generateApiToken,
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  verifyPassword,
} from "./auth";

describe("auth crypto helpers", () => {
  it("hashes and verifies passwords with scrypt", () => {
    const hash = hashPassword("correct-horse-battery-staple");
    expect(hash).toContain(":");
    expect(verifyPassword("correct-horse-battery-staple", hash)).toBe(true);
    expect(verifyPassword("wrong-password", hash)).toBe(false);
    expect(verifyPassword("anything", "malformed")).toBe(false);
  });

  it("encrypts and decrypts personal Gemini API keys with AES-256-GCM", () => {
    const secret = "AIzaSyExamplePersonalKey12345";
    const encrypted = encryptSecret(secret);
    expect(encrypted).not.toContain(secret);
    expect(decryptSecret(encrypted)).toBe(secret);
    expect(decryptSecret("tampered.payload.value")).toBeNull();
    expect(decryptSecret(null)).toBeNull();
  });

  it("generates unique session and API tokens", () => {
    const t1 = generateSessionToken();
    const t2 = generateSessionToken();
    expect(t1).not.toBe(t2);
    expect(hashSessionToken(t1)).not.toBe(t1);
    expect(generateApiToken()).toMatch(/^quqoo_/);
  });
});
