import { afterEach, describe, expect, it } from "vitest";
import { handleApiError } from "./http";

describe("handleApiError", () => {
  const originalDatabaseUrl = process.env.DATABASE_URL;

  afterEach(() => {
    if (originalDatabaseUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = originalDatabaseUrl;
    }
  });

  it("returns 503 when DATABASE_URL is not configured", async () => {
    delete process.env.DATABASE_URL;
    const response = handleApiError(new Error("DATABASE_URL environment variable is required"));
    const body = (await response.json()) as { error: string; code?: string };

    expect(response.status).toBe(503);
    expect(body.code).toBe("DATABASE_NOT_CONFIGURED");
    expect(body.error).toContain("DATABASE_URL");
  });

  it("returns 503 with host guidance on ENOTFOUND", async () => {
    process.env.DATABASE_URL = "postgresql://user:pass@bad-host:5432/db";
    const err = Object.assign(new Error("getaddrinfo ENOTFOUND bad-host"), { code: "ENOTFOUND" });
    const response = handleApiError(err);
    const body = (await response.json()) as { error: string; code?: string };

    expect(response.status).toBe(503);
    expect(body.code).toBe("ENOTFOUND");
    expect(body.error).toContain("ENOTFOUND");
    expect(body.error).toContain("DATABASE_URL");
  });

  it("returns 500 with auth guidance on 28P01", async () => {
    process.env.DATABASE_URL = "postgresql://user:pass@localhost:5432/db";
    const err = Object.assign(new Error("password authentication failed for user"), {
      code: "28P01",
    });
    const response = handleApiError(err);
    const body = (await response.json()) as { error: string; code?: string };

    expect(response.status).toBe(500);
    expect(body.code).toBe("28P01");
    expect(body.error).toContain("authentication failed");
  });

  it("returns 500 with SSL guidance on TLS certificate errors", async () => {
    process.env.DATABASE_URL = "postgresql://user:pass@localhost:5432/db";
    const err = Object.assign(new Error("self-signed certificate in certificate chain"), {
      code: "SELF_SIGNED_CERT_IN_CHAIN",
    });
    const response = handleApiError(err);
    const body = (await response.json()) as { error: string; code?: string };

    expect(response.status).toBe(500);
    expect(body.code).toBe("SELF_SIGNED_CERT_IN_CHAIN");
    expect(body.error).toContain("SSL/TLS");
  });

  it("sanitizes postgres connection strings from unexpected error messages", async () => {
    process.env.DATABASE_URL = "postgresql://user:secret@localhost:5432/db";
    const err = new Error("Failed connecting to postgresql://user:secret@localhost:5432/db");
    const response = handleApiError(err);
    const body = (await response.json()) as { error: string };

    expect(response.status).toBe(500);
    expect(body.error).not.toContain("secret");
    expect(body.error).toContain("postgresql://***");
  });
});
