import { describe, expect, it, vi } from "vitest";
import type {
  AccountRecord,
  CreateAccountInput,
  CreateQuotaInput,
  QuotaRecord,
  QuotaWithAccountIds,
  QuqooRepository,
  RecordQuotaUpdateWithSnapshotInput,
  SnapshotRecord,
} from "@/data/repository";
import { createParseHandlers } from "@/lib/api/parse";
import { createQuotasHandlers } from "@/lib/api/quotas";
import {
  buildParseFormData,
  confirmParsedQuotaClient,
  submitParsedMeterBatchClient,
  submitScreenshotForParse,
  submitTextForParse,
} from "./parse-client";

const TINY_PNG_BYTES = Uint8Array.from(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64",
  ),
);

const TEST_OWNER = {
  id: "owner-1",
  email: "owner@example.com",
  name: "Owner",
  hasGeminiKey: false,
  isOwner: true,
  apiToken: "quqoo_test",
  geminiApiKey: null,
};

describe("parse-client", () => {
  it("builds multipart FormData with image blob, local ISO timestamp, and optional account context", () => {
    const blob = new Blob([TINY_PNG_BYTES], { type: "image/png" });
    const formData = buildParseFormData({
      image: blob,
      mimeType: "image/png",
      capturedAt: "2026-12-07T23:18:36.000+08:00",
      accountContext: {
        accountId: "acc-1",
        accountLabel: "Work #1",
        providerHint: "Antigravity",
      },
    });

    const imageEntry = formData.get("image");
    expect(imageEntry).toBeInstanceOf(Blob);
    expect((imageEntry as Blob).type).toBe("image/png");
    expect(formData.get("capturedAt")).toBe("2026-12-07T23:18:36.000+08:00");
    expect(formData.get("accountId")).toBe("acc-1");
    expect(formData.get("accountLabel")).toBe("Work #1");
    expect(formData.get("providerHint")).toBe("Antigravity");
  });

  it("submits compressed screenshot to /api/parse for Gemini Vision and returns parsed quota JSON", async () => {
    const generateContent = vi.fn(async (input) => {
      expect(input.mimeType).toBe("image/webp");
      expect(input.capturedAtIso).toBe("2026-12-07T23:18:36.000+08:00");
      expect(input.accountContext).toEqual({
        accountId: "acc-2",
        accountLabel: "Personal",
        providerHint: "Claude",
      });

      return JSON.stringify({
        provider: "Claude",
        account_identifier: "Personal",
        meter_type: "rolling",
        remaining_value: 0,
        max_value: 100,
        quota_percent_remaining: 0,
        resets_at: null,
        relative_reset_text: "resets in 3h 20m",
        confidence: "high",
        notes: null,
      });
    });

    const handlers = createParseHandlers({
      getUser: async () => TEST_OWNER,
      generateContent,
      getApiKey: () => "test-key",
    });

    const mockFetch: typeof fetch = async (input, init) => {
      expect(input).toBe("/api/parse");
      expect(init?.method).toBe("POST");
      const req = new Request("http://localhost/api/parse", {
        method: "POST",
        body: init?.body,
      });
      return handlers.parseScreenshot(req);
    };

    const result = await submitScreenshotForParse({
      image: new Blob([TINY_PNG_BYTES], { type: "image/webp" }),
      mimeType: "image/webp",
      capturedAt: "2026-12-07T23:18:36.000+08:00",
      accountContext: {
        accountId: "acc-2",
        accountLabel: "Personal",
        providerHint: "Claude",
      },
      fetchFn: mockFetch,
    });

    expect(result).toEqual({
      ok: true,
      parsed: {
        provider: "Claude",
        account_identifier: "Personal",
        meter_type: "rolling",
        remaining_value: 0,
        max_value: 100,
        quota_percent_remaining: 0,
        resets_at: "2026-12-07T18:38:36.000Z",
        relative_reset_text: "resets in 3h 20m",
        confidence: "high",
        notes: null,
        captured_at: "2026-12-07T15:18:36.000Z",
      },
    });
  });

  it("submits pasted text to /api/parse without requiring a Gemini key", async () => {
    const handlers = createParseHandlers({
      getUser: async () => TEST_OWNER,
      getApiKey: () => undefined,
    });

    const mockFetch: typeof fetch = async (_input, init) => {
      const req = new Request("http://localhost/api/parse", {
        method: "POST",
        headers: init?.headers,
        body: init?.body,
      });
      return handlers.parseScreenshot(req);
    };

    const result = await submitTextForParse({
      text: "Antigravity\nAI Credits: 42\nResets in 2h 15m",
      capturedAt: "2026-12-07T10:00:00-05:00",
      fetchFn: mockFetch,
    });

    expect(result).toMatchObject({
      ok: true,
      parsed: {
        provider: "Antigravity",
        meter_type: "credits",
        remaining_value: 42,
        resets_at: "2026-12-07T17:15:00.000Z",
        confidence: "high",
      },
    });
  });

  it("maps /api/parse error responses into structured fallback results", async () => {
    const handlers = createParseHandlers({
      getUser: async () => TEST_OWNER,
      getApiKey: () => undefined,
    });

    const mockFetch: typeof fetch = async (_input, init) => {
      const req = new Request("http://localhost/api/parse", {
        method: "POST",
        body: init?.body,
      });
      return handlers.parseScreenshot(req);
    };

    const result = await submitScreenshotForParse({
      image: new Blob([TINY_PNG_BYTES], { type: "image/png" }),
      mimeType: "image/png",
      capturedAt: "2026-12-07T23:18:36.000+08:00",
      fetchFn: mockFetch,
    });

    expect(result).toEqual({
      ok: false,
      status: 503,
      code: "GEMINI_API_KEY_MISSING",
      error: "GEMINI_API_KEY is not configured on the server. Enter quota values manually.",
      fallbackToManual: true,
    });
  });

  it("falls back automatically to local OCR + text extractor when Gemini is unavailable", async () => {
    const handlers = createParseHandlers({
      getUser: async () => TEST_OWNER,
      generateContent: async () => {
        throw Object.assign(new Error("UNAVAILABLE: high demand"), { status: 503 });
      },
      getApiKey: () => "test-key",
    });

    const mockFetch: typeof fetch = async (_input, init) => {
      const req = new Request("http://localhost/api/parse", {
        method: "POST",
        headers: init?.headers,
        body: init?.body,
      });
      return handlers.parseScreenshot(req);
    };

    const onOcrFallback = vi.fn();
    const ocrBackupFn = vi.fn(
      async () => "Claude\nCurrent session\n12% used\nResets in 2h 35m",
    );

    const result = await submitScreenshotForParse({
      image: new Blob([TINY_PNG_BYTES], { type: "image/png" }),
      mimeType: "image/png",
      capturedAt: "2026-12-08T10:25:00+08:00",
      onOcrFallback,
      ocrBackupFn,
      fetchFn: mockFetch,
    });

    expect(onOcrFallback).toHaveBeenCalledTimes(1);
    expect(ocrBackupFn).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({
      ok: true,
      usedOcrFallback: true,
      parsed: {
        provider: "Claude",
        meter_type: "rolling",
        remaining_value: 88,
        quota_percent_remaining: 88,
        relative_reset_text: "Resets in 2h 35m",
        confidence: "high",
      },
    });
    if (result.ok) {
      expect(result.parsed.notes).toContain("Parsed with local OCR backup (Gemini unavailable)");
    }

    // When OCR backup finds no text, returns the primary Gemini error for manual fallback.
    const failedBackupResult = await submitScreenshotForParse({
      image: new Blob([TINY_PNG_BYTES], { type: "image/png" }),
      mimeType: "image/png",
      capturedAt: "2026-12-08T10:25:00+08:00",
      ocrBackupFn: async () => "   ",
      fetchFn: mockFetch,
    });
    expect(failedBackupResult).toMatchObject({
      ok: false,
      status: 503,
      code: "GEMINI_UNAVAILABLE",
      fallbackToManual: true,
    });
  });

  it("persists confirmed parse updates via POST /api/quotas/[id]/confirm and writes a screenshot snapshot", async () => {
    const accounts = new Map<string, AccountRecord>();
    const quotas = new Map<string, QuotaRecord>();
    const links = new Set<string>();
    const snapshots: SnapshotRecord[] = [];
    let seq = 0;

    const repo = {
      async getAccountById(id: string) {
        return accounts.get(id) ?? null;
      },
      async createAccount(input: CreateAccountInput) {
        seq += 1;
        const record: AccountRecord = {
          id: `acc-${seq}`,
          provider: input.provider,
          label: input.label,
          profile_hint: input.profile_hint ?? null,
          notes: input.notes ?? null,
          created_at: "2026-12-07T12:00:00.000Z",
        };
        accounts.set(record.id, record);
        return record;
      },
      async getQuotaById(id: string): Promise<QuotaWithAccountIds | null> {
        const q = quotas.get(id);
        if (!q) return null;
        return {
          ...q,
          account_ids: Array.from(accounts.keys()).filter((accId) => links.has(`${accId}::${q.id}`)),
        };
      },
      async createQuota(input: CreateQuotaInput): Promise<QuotaWithAccountIds> {
        seq += 1;
        const record: QuotaRecord = {
          id: `quota-${seq}`,
          name: input.name,
          type: input.type,
          window_minutes: input.window_minutes ?? null,
          remaining_value: input.remaining_value,
          max_value: input.max_value,
          resets_at: input.resets_at ? new Date(input.resets_at).toISOString() : null,
          notified_at: null,
          updated_at: "2026-12-07T12:00:00.000Z",
        };
        quotas.set(record.id, record);
        for (const accId of input.account_ids ?? []) {
          links.add(`${accId}::${record.id}`);
        }
        return { ...record, account_ids: [...(input.account_ids ?? [])] };
      },
      async recordQuotaUpdateWithSnapshot(input: RecordQuotaUpdateWithSnapshotInput) {
        const q = quotas.get(input.quota_id);
        if (!q) return null;
        const updated: QuotaRecord = {
          ...q,
          remaining_value: input.remaining_value,
          max_value: input.max_value ?? q.max_value,
          resets_at: input.resets_at ? new Date(input.resets_at).toISOString() : null,
          notified_at: input.clear_notified_at ? null : q.notified_at,
          updated_at: "2026-12-07T17:00:00.000Z",
        };
        quotas.set(q.id, updated);
        const snapshot: SnapshotRecord = {
          id: "snap-1",
          quota_id: q.id,
          account_id: input.account_id ?? null,
          source: input.source,
          remaining_value: input.remaining_value,
          resets_at: updated.resets_at,
          raw_parsed_json: input.raw_parsed_json ?? null,
          logged_at: "2026-12-07T17:00:00.000Z",
        };
        snapshots.push(snapshot);
        return { quota: updated, snapshot };
      },
    } as unknown as QuqooRepository;

    const acc = await repo.createAccount({ provider: "Antigravity", label: "Work" });
    const quota = await repo.createQuota({
      name: "AI Credits",
      type: "credits",
      remaining_value: 100,
      max_value: 100,
      account_ids: [acc.id],
    });

    const quotaHandlers = createQuotasHandlers(async () => repo, {
      getUser: async () => TEST_OWNER,
      now: () => new Date("2026-12-07T17:00:00.000Z"),
    });

    const mockFetch: typeof fetch = async (input, init) => {
      expect(input).toBe(`/api/quotas/${quota.id}/confirm`);
      const req = new Request(`http://localhost/api/quotas/${quota.id}/confirm`, {
        method: init?.method,
        headers: init?.headers,
        body: init?.body,
      });
      return quotaHandlers.confirmParsedQuota(req, quota.id);
    };

    const rawParsed = {
      provider: "Antigravity",
      account_identifier: "Work",
      meter_type: "credits",
      remaining_value: 42,
      max_value: 100,
      quota_percent_remaining: 42,
      resets_at: null,
      relative_reset_text: null,
      confidence: "high",
      notes: null,
      captured_at: "2026-12-07T16:59:50.000Z",
    };

    const confirmed = await confirmParsedQuotaClient({
      quotaId: quota.id,
      accountId: acc.id,
      remainingValue: 40,
      maxValue: 100,
      resetsAt: null,
      rawParsedJson: rawParsed,
      fetchFn: mockFetch,
    });

    expect(confirmed.ok).toBe(true);
    if (confirmed.ok) {
      expect(confirmed.quota.remaining_value).toBe(40);
      expect(confirmed.snapshot.source).toBe("screenshot");
      expect(confirmed.snapshot.raw_parsed_json).toEqual(rawParsed);
    }
    expect(snapshots).toHaveLength(1);
  });

  it("submitParsedMeterBatchClient auto-creates new meters and logs screenshot snapshots", async () => {
    const calls: Array<{ url: string; method?: string; body?: unknown }> = [];
    let createdCounter = 0;

    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const parsedBody = init?.body ? JSON.parse(String(init.body)) : null;
      calls.push({ url, method: init?.method, body: parsedBody });

      if (url === "/api/quotas") {
        createdCounter += 1;
        return new Response(
          JSON.stringify({
            quota: {
              id: `q-new-${createdCounter}`,
              name: parsedBody.name,
              type: parsedBody.type,
              window_minutes: parsedBody.window_minutes,
              remaining_value: parsedBody.remaining_value,
              max_value: parsedBody.max_value,
              resets_at: parsedBody.resets_at,
              notified_at: null,
              updated_at: "2026-12-08T00:00:00.000Z",
              account_ids: parsedBody.account_ids,
            },
          }),
          { status: 201 },
        );
      }

      if (url.endsWith("/confirm")) {
        const quotaId = url.split("/")[3];
        return new Response(
          JSON.stringify({
            quota: { id: quotaId, remaining_value: parsedBody.remaining_value },
            snapshot: { id: `snap-${quotaId}`, source: "screenshot" },
          }),
          { status: 200 },
        );
      }

      return new Response("Not found", { status: 404 });
    };

    const result = await submitParsedMeterBatchClient({
      accountId: "acc-gemini",
      rawParsedJson: { provider: "Gemini" },
      fetchFn: mockFetch,
      items: [
        {
          mode: "create",
          name: "Gemini Models - 5h limit",
          meterType: "rolling",
          remainingValue: 61,
          maxValue: 100,
          resetsAtIso: "2026-12-07T19:28:54.000Z",
        },
        {
          mode: "update",
          quotaId: "q-existing-weekly",
          remainingValue: 30,
          maxValue: 100,
          resetsAtIso: "2026-12-13T13:11:54.000Z",
        },
      ],
    });

    expect(result).toEqual({
      ok: true,
      createdCount: 1,
      updatedCount: 1,
    });
    expect(calls.map((c) => c.url)).toEqual([
      "/api/quotas",
      "/api/quotas/q-new-1/confirm",
      "/api/quotas/q-existing-weekly/confirm",
    ]);
    expect(calls[0].body).toMatchObject({
      name: "Gemini Models - 5h limit",
      type: "rolling",
      window_minutes: 300,
      account_ids: ["acc-gemini"],
    });
  });
});
