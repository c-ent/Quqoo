import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  anchorRelativeResetTime,
  parseIsoTimestampWithOffset,
  parseRelativeDurationMs,
  resolveParsedResetsAt,
} from "@/domain/parse";

const { generateContentMock, googleGenAIConstructorMock, getCurrentUserMock } = vi.hoisted(() => {
  const generateContent = vi.fn();
  const constructorSpy = vi.fn();
  const getCurrentUser = vi.fn();

  return {
    generateContentMock: generateContent,
    googleGenAIConstructorMock: constructorSpy,
    getCurrentUserMock: getCurrentUser,
  };
});

vi.mock("@/lib/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth")>();
  return {
    ...actual,
    getCurrentUserFromRequest: getCurrentUserMock,
  };
});

vi.mock("@google/genai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@google/genai")>();

  class MockGoogleGenAI {
    models = {
      generateContent: generateContentMock,
    };

    constructor(options?: unknown) {
      googleGenAIConstructorMock(options);
    }
  }

  return {
    ...actual,
    GoogleGenAI: MockGoogleGenAI,
  };
});

import { POST } from "./route";

const TINY_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const TINY_PNG_DATA_URL = `data:image/png;base64,${TINY_PNG_BASE64}`;

describe("relative-time anchoring domain helpers", () => {
  it("parses ISO-8601 timestamps with explicit timezone offsets and rejects ambiguous ones", () => {
    expect(parseIsoTimestampWithOffset("2026-12-07T23:12:08+08:00")?.toISOString()).toBe(
      "2026-12-07T15:12:08.000Z",
    );
    expect(parseIsoTimestampWithOffset("2026-12-07T10:00:00-0500")?.toISOString()).toBe(
      "2026-12-07T15:00:00.000Z",
    );
    expect(parseIsoTimestampWithOffset("2026-12-07T15:12:08Z")?.toISOString()).toBe(
      "2026-12-07T15:12:08.000Z",
    );

    expect(parseIsoTimestampWithOffset("2026-12-07T23:12:08")).toBeNull();
    expect(parseIsoTimestampWithOffset("2026-02-30T12:00:00Z")).toBeNull();
    expect(parseIsoTimestampWithOffset("not-a-timestamp")).toBeNull();
  });

  it("anchors relative reset phrases deterministically to client capturedAt", () => {
    const capturedAtPlus8 = new Date("2026-12-07T23:12:08+08:00");
    expect(anchorRelativeResetTime("resets in 3h 20m", capturedAtPlus8)).toBe(
      "2026-12-07T18:32:08.000Z",
    );

    const capturedAtMinus5 = new Date("2026-12-07T10:00:00-05:00");
    expect(anchorRelativeResetTime("Resets in 2h 15m", capturedAtMinus5)).toBe(
      "2026-12-07T17:15:00.000Z",
    );

    expect(anchorRelativeResetTime("3h20m", capturedAtPlus8)).toBe(
      "2026-12-07T18:32:08.000Z",
    );
    expect(anchorRelativeResetTime("1d 2 hours 30 mins 15s", capturedAtMinus5)).toBe(
      "2026-12-08T17:30:15.000Z",
    );
    expect(anchorRelativeResetTime("available in 45 minutes", capturedAtMinus5)).toBe(
      "2026-12-07T15:45:00.000Z",
    );
    expect(anchorRelativeResetTime("resets in 01:30:00", capturedAtMinus5)).toBe(
      "2026-12-07T16:30:00.000Z",
    );
  });

  it("ignores clock-time text and prefers deterministic anchoring over model math", () => {
    expect(parseRelativeDurationMs("Resets at 3:20 PM")).toBeNull();
    expect(parseRelativeDurationMs("Resets Dec 10")).toBeNull();

    const capturedAt = new Date("2026-12-07T23:12:08+08:00");
    expect(
      resolveParsedResetsAt({
        relativeResetText: "resets in 3h 20m",
        resetsAt: "2026-12-07T00:00:00.000Z",
        capturedAt,
      }),
    ).toBe("2026-12-07T18:32:08.000Z");

    expect(
      resolveParsedResetsAt({
        relativeResetText: "Resets at 5:00 PM",
        resetsAt: "2026-12-08T17:00:00+08:00",
        capturedAt,
      }),
    ).toBe("2026-12-08T09:00:00.000Z");
  });
});

describe("POST /api/parse", () => {
  const originalGeminiKey = process.env.GEMINI_API_KEY;
  const originalGeminiModel = process.env.GEMINI_MODEL;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.GEMINI_API_KEY = "test-gemini-key";
    delete process.env.GEMINI_MODEL;
    getCurrentUserMock.mockResolvedValue({
      id: "owner-1",
      email: "owner@example.com",
      name: "Owner",
      hasGeminiKey: false,
      isOwner: true,
      apiToken: "quqoo_test_token",
      geminiApiKey: null,
    });
  });

  afterEach(() => {
    if (originalGeminiKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = originalGeminiKey;
    }

    if (originalGeminiModel === undefined) {
      delete process.env.GEMINI_MODEL;
    } else {
      process.env.GEMINI_MODEL = originalGeminiModel;
    }
  });

  it("parses JSON base64 data URL screenshot with Gemini Vision and anchors relative reset text to UTC ISO", async () => {
    generateContentMock.mockResolvedValue({
      text: JSON.stringify({
        provider: "Claude",
        account_identifier: "personal@example.com",
        meter_type: "rolling",
        remaining_value: 25,
        max_value: 100,
        quota_percent_remaining: null,
        resets_at: "2026-12-07T01:00:00.000Z",
        relative_reset_text: "resets in 3h 20m",
        confidence: "high",
        notes: "Converted 75% used to 25% remaining.",
      }),
    });

    const response = await POST(
      new Request("http://localhost/api/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          image: TINY_PNG_DATA_URL,
          capturedAt: "2026-12-07T23:12:08+08:00",
          providerHint: "Claude",
          accountLabel: "Personal",
        }),
      }),
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body).toEqual({
      provider: "Claude",
      account_identifier: "personal@example.com",
      meter_type: "rolling",
      remaining_value: 25,
      max_value: 100,
      quota_percent_remaining: 25,
      resets_at: "2026-12-07T18:32:08.000Z",
      relative_reset_text: "resets in 3h 20m",
      confidence: "high",
      notes: "Converted 75% used to 25% remaining.",
      captured_at: "2026-12-07T15:12:08.000Z",
    });

    expect(googleGenAIConstructorMock).toHaveBeenCalledWith({
      apiKey: "test-gemini-key",
    });
    expect(generateContentMock).toHaveBeenCalledTimes(1);
    const callArgs = generateContentMock.mock.calls[0]?.[0] as {
      model: string;
      contents: Array<{ parts: Array<{ inlineData?: { mimeType: string; data: string }; text?: string }> }>;
      config: { responseMimeType: string; responseSchema: unknown };
    };
    expect(callArgs.model).toBe("gemini-3.5-flash-lite");
    expect(callArgs.contents[0].parts[0].inlineData).toEqual({
      mimeType: "image/png",
      data: TINY_PNG_BASE64,
    });
    expect(callArgs.contents[0].parts[1].text).toContain("2026-12-07T23:12:08+08:00");
    expect(callArgs.config.responseMimeType).toBe("application/json");
    expect(callArgs.config.responseSchema).toBeDefined();
  });

  it("extracts copied usage text deterministically without calling Gemini", async () => {
    delete process.env.GEMINI_API_KEY;

    const response = await POST(
      new Request("http://localhost/api/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: "Claude\nCurrent session\n12% used\nResets in 2h 35m",
          capturedAt: "2026-12-08T10:25:00+08:00",
        }),
      }),
    );

    expect(response.status).toBe(200);
    expect(generateContentMock).not.toHaveBeenCalled();
    expect(await response.json()).toMatchObject({
      provider: "Claude",
      meter_type: "rolling",
      remaining_value: 88,
      quota_percent_remaining: 88,
      relative_reset_text: "Resets in 2h 35m",
      confidence: "high",
    });
  });

  it("parses multipart FormData uploads with credits and relative countdown", async () => {
    generateContentMock.mockResolvedValue({
      text: JSON.stringify({
        provider: "Antigravity",
        account_identifier: "Work #1",
        meter_type: "credits",
        remaining_value: 42,
        max_value: null,
        quota_percent_remaining: null,
        resets_at: null,
        relative_reset_text: "Resets in 2h 15m",
        confidence: "high",
        notes: null,
      }),
    });

    const formData = new FormData();
    const imageBytes = Buffer.from(TINY_PNG_BASE64, "base64");
    const file = new File([imageBytes], "quota.webp", { type: "image/webp" });
    formData.append("image", file);
    formData.append("capturedAt", "2026-12-07T10:00:00-05:00");

    const response = await POST(
      new Request("http://localhost/api/parse", {
        method: "POST",
        body: formData,
      }),
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body).toEqual({
      provider: "Antigravity",
      account_identifier: "Work #1",
      meter_type: "credits",
      remaining_value: 42,
      max_value: null,
      quota_percent_remaining: null,
      resets_at: "2026-12-07T17:15:00.000Z",
      relative_reset_text: "Resets in 2h 15m",
      confidence: "high",
      notes: null,
      captured_at: "2026-12-07T15:00:00.000Z",
    });

    const callArgs = generateContentMock.mock.calls[0]?.[0] as {
      contents: Array<{ parts: Array<{ inlineData?: { mimeType: string; data: string } }> }>;
    };
    expect(callArgs.contents[0].parts[0].inlineData?.mimeType).toBe("image/webp");
  });

  it("returns 503 GEMINI_API_KEY_MISSING with manual fallback flag when key is missing for images", async () => {
    delete process.env.GEMINI_API_KEY;

    const response = await POST(
      new Request("http://localhost/api/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          image: TINY_PNG_DATA_URL,
          capturedAt: "2026-12-07T23:12:08+08:00",
        }),
      }),
    );

    expect(response.status).toBe(503);
    const body = (await response.json()) as {
      code: string;
      fallbackToManual: boolean;
      error: string;
    };
    expect(body.code).toBe("GEMINI_API_KEY_MISSING");
    expect(body.fallbackToManual).toBe(true);
    expect(generateContentMock).not.toHaveBeenCalled();
  });

  it("validates capturedAt timezone offset, image type, and payload size", async () => {
    const missingOffsetRes = await POST(
      new Request("http://localhost/api/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          image: TINY_PNG_DATA_URL,
          capturedAt: "2026-12-07T23:12:08",
        }),
      }),
    );
    expect(missingOffsetRes.status).toBe(400);
    expect(((await missingOffsetRes.json()) as { code: string }).code).toBe("VALIDATION_ERROR");

    const badMimeRes = await POST(
      new Request("http://localhost/api/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          image: `data:image/svg+xml;base64,${Buffer.from("<svg/>").toString("base64")}`,
          capturedAt: "2026-12-07T23:12:08+08:00",
        }),
      }),
    );
    expect(badMimeRes.status).toBe(400);
    expect(((await badMimeRes.json()) as { code: string }).code).toBe("UNSUPPORTED_IMAGE_TYPE");

    const oversizedForm = new FormData();
    const oversizedBytes = new Uint8Array(4 * 1024 * 1024 + 1);
    oversizedForm.append("image", new File([oversizedBytes], "huge.png", { type: "image/png" }));
    oversizedForm.append("capturedAt", "2026-12-07T23:12:08+08:00");
    const oversizedRes = await POST(
      new Request("http://localhost/api/parse", {
        method: "POST",
        body: oversizedForm,
      }),
    );
    expect(oversizedRes.status).toBe(413);
    const oversizedBody = (await oversizedRes.json()) as {
      code: string;
      fallbackToManual: boolean;
    };
    expect(oversizedBody.code).toBe("IMAGE_TOO_LARGE");
    expect(oversizedBody.fallbackToManual).toBe(true);
  });

  it("returns structured fallback errors when Gemini fails or returns invalid structured output", async () => {
    const makeRequest = () =>
      new Request("http://localhost/api/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          image: TINY_PNG_DATA_URL,
          capturedAt: "2026-12-07T23:12:08+08:00",
        }),
      });

    generateContentMock.mockRejectedValueOnce(Object.assign(new Error("RESOURCE_EXHAUSTED"), { status: 429 }));
    const rateLimited = await POST(makeRequest());
    expect(rateLimited.status).toBe(429);
    expect(await rateLimited.json()).toMatchObject({
      code: "GEMINI_RATE_LIMITED",
      fallbackToManual: true,
    });

    generateContentMock.mockRejectedValueOnce(Object.assign(new Error("API_KEY_INVALID"), { status: 403 }));
    const authError = await POST(makeRequest());
    expect(authError.status).toBe(502);
    const authBody = (await authError.json()) as { code: string; error: string; fallbackToManual: boolean };
    expect(authBody.code).toBe("GEMINI_AUTH_ERROR");
    expect(authBody.fallbackToManual).toBe(true);
    expect(authBody.error).not.toContain("test-gemini-key");

    const notFoundErr = Object.assign(new Error("NOT_FOUND: This model is no longer available"), {
      status: 404,
    });
    generateContentMock
      .mockRejectedValueOnce(notFoundErr)
      .mockRejectedValueOnce(notFoundErr)
      .mockRejectedValueOnce(notFoundErr);
    const modelNotFound = await POST(makeRequest());
    expect(modelNotFound.status).toBe(502);
    expect(await modelNotFound.json()).toMatchObject({
      code: "GEMINI_MODEL_NOT_FOUND",
      fallbackToManual: true,
    });

    const unavailableErr = Object.assign(new Error("UNAVAILABLE: high demand"), { status: 503 });
    generateContentMock
      .mockRejectedValueOnce(unavailableErr)
      .mockRejectedValueOnce(unavailableErr)
      .mockRejectedValueOnce(unavailableErr);
    const unavailable = await POST(makeRequest());
    expect(unavailable.status).toBe(503);
    expect(await unavailable.json()).toMatchObject({
      code: "GEMINI_UNAVAILABLE",
      fallbackToManual: true,
    });

    generateContentMock.mockResolvedValueOnce({ text: "" });
    const emptyRes = await POST(makeRequest());
    expect(emptyRes.status).toBe(422);
    expect(await emptyRes.json()).toMatchObject({
      code: "GEMINI_EMPTY_RESPONSE",
      fallbackToManual: true,
    });

    generateContentMock.mockResolvedValueOnce({ text: "Not valid JSON" });
    const invalidJsonRes = await POST(makeRequest());
    expect(invalidJsonRes.status).toBe(422);
    expect(await invalidJsonRes.json()).toMatchObject({
      code: "GEMINI_INVALID_JSON",
      fallbackToManual: true,
    });

    generateContentMock.mockResolvedValueOnce({
      text: JSON.stringify({
        provider: "Claude",
        account_identifier: null,
        meter_type: "invalid_type",
        remaining_value: -10,
        max_value: 100,
        quota_percent_remaining: 150,
        resets_at: null,
        relative_reset_text: null,
        confidence: "certain",
        notes: null,
      }),
    });
    const schemaErrRes = await POST(makeRequest());
    expect(schemaErrRes.status).toBe(422);
    const schemaErrBody = (await schemaErrRes.json()) as {
      code: string;
      fallbackToManual: boolean;
      issues: Array<{ path: string }>;
    };
    expect(schemaErrBody.code).toBe("GEMINI_SCHEMA_VALIDATION_FAILED");
    expect(schemaErrBody.fallbackToManual).toBe(true);
    expect(schemaErrBody.issues.length).toBeGreaterThanOrEqual(3);
  });

  it("falls back to secondary Gemini models on 503 UNAVAILABLE and extracts multi-meter arrays", async () => {
    generateContentMock
      .mockRejectedValueOnce(Object.assign(new Error("UNAVAILABLE: high demand"), { status: 503 }))
      .mockResolvedValueOnce({
        text: JSON.stringify({
          provider: "Antigravity",
          account_identifier: null,
          meter_type: "weekly",
          remaining_value: null,
          max_value: null,
          quota_percent_remaining: 30,
          resets_at: null,
          relative_reset_text: "Resets in 5d 20h",
          confidence: "high",
          notes: null,
          meters: [
            {
              name: "Gemini Models - Weekly limit",
              meter_type: "weekly",
              remaining_value: null,
              max_value: null,
              quota_percent_remaining: 30,
              resets_at: null,
              relative_reset_text: "Resets in 5d 20h",
            },
            {
              name: "Gemini Models - 5h limit",
              meter_type: "rolling",
              remaining_value: null,
              max_value: null,
              quota_percent_remaining: 61,
              resets_at: null,
              relative_reset_text: "Resets in 2h 17m",
            },
          ],
        }),
      });

    const response = await POST(
      new Request("http://localhost/api/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          image: TINY_PNG_DATA_URL,
          capturedAt: "2026-12-08T01:11:54+08:00",
        }),
      }),
    );

    expect(response.status).toBe(200);
    expect(generateContentMock).toHaveBeenCalledTimes(2);
    expect((generateContentMock.mock.calls[0]?.[0] as { model: string }).model).toBe(
      "gemini-3.5-flash-lite",
    );
    expect((generateContentMock.mock.calls[1]?.[0] as { model: string }).model).toBe(
      "gemini-3.5-flash",
    );

    const body = (await response.json()) as {
      meters: Array<{ name: string; quota_percent_remaining: number; resets_at: string | null }>;
    };
    expect(body.meters).toHaveLength(2);
    expect(body.meters[0]).toMatchObject({
      name: "Gemini Models - Weekly limit",
      quota_percent_remaining: 30,
      resets_at: "2026-12-13T13:11:54.000Z",
    });
    expect(body.meters[1]).toMatchObject({
      name: "Gemini Models - 5h limit",
      quota_percent_remaining: 61,
      resets_at: "2026-12-07T19:28:54.000Z",
    });
  });

  it("returns 401 when unauthenticated and 403 GEMINI_KEY_REQUIRED for non-owner users without a key", async () => {
    getCurrentUserMock.mockResolvedValueOnce(null);
    const unauthRes = await POST(
      new Request("http://localhost/api/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          image: TINY_PNG_DATA_URL,
          capturedAt: "2026-12-08T10:00:00+08:00",
        }),
      }),
    );
    expect(unauthRes.status).toBe(401);

    getCurrentUserMock.mockResolvedValueOnce({
      id: "user-2",
      email: "guest@example.com",
      name: "Guest",
      hasGeminiKey: false,
      isOwner: false,
      apiToken: "quqoo_guest_token",
      geminiApiKey: null,
    });
    const noKeyRes = await POST(
      new Request("http://localhost/api/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          image: TINY_PNG_DATA_URL,
          capturedAt: "2026-12-08T10:00:00+08:00",
        }),
      }),
    );
    expect(noKeyRes.status).toBe(403);
    expect(await noKeyRes.json()).toMatchObject({
      code: "GEMINI_KEY_REQUIRED",
      fallbackToManual: true,
    });
  });
});
