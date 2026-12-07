# Progress

Read at the start of every session. Rewrite before ending one. It is the only thing a new session knows about the last one, so keep it short and current: what is being built, what is open, and what still needs checking. Finished work goes in [completed.md](completed.md).

## Current task

None. All roadmap tasks (`T1`–`T12`) are `Done`.

## State of the current task

Nothing in progress.

## Resolved decisions

- **Stack & hosting:** Next.js (App Router) + TypeScript + Tailwind CSS + Vitest, backed by hosted PostgreSQL (Supabase or Neon via `DATABASE_URL`) and deployed on Vercel Hobby.
- **Vision parser:** Server-side Gemini API with structured JSON schema output in `src/app/api/parse/route.ts` using `GEMINI_API_KEY`.
- **Fonts:** System sans/mono CSS font variables (`--font-sans`, `--font-mono`) in `src/app/globals.css` so `next build` stays offline-safe and deterministic.
- **Auth:** Bearer-token protection (`QUQOO_API_TOKEN`) on `POST /api/usage` only for v1 (per R9); no dashboard login gate.
- **Dependencies & DB tests:** `pg`, `@types/pg`, `zod`, and `@google/genai` approved; `src/data/` uses `architecture.md` relational schema with mocked `pg` unit tests so CI runs without a live database.
- **API Route Handlers & Next.js build:** Route Handler validation schemas and handler factories live in `src/lib/api/` (leaving `src/app/api/**/route.ts` exporting only HTTP verbs and `dynamic`) so Next.js route type generation passes cleanly and handlers remain unit-testable without a live database.
- **Reset alerts & webhooks:** Opt-in browser Notification API and optional Discord/Telegram/generic webhook settings are stored client-side in `localStorage` (`quqoo:reset-notifications:v1`) with an optional `QUQOO_RESET_WEBHOOK_URL` server env fallback, avoiding schema changes while enforcing at-most-once delivery per reset window via `quotas.notified_at` and `repo.claimQuotaResetNotification`.

## Open questions

None.

## Still to check

- Live PostgreSQL verification of `T4` manual flow (create two Claude accounts sharing one 5h meter, copy `profile_hint`, reload page and confirm persistence), `T5` live browser verification (confirming **Available**, **Low (<20%)**, and **Cooling Down** grouping, soonest-reset ordering, 1s `tabular-nums` countdown ticks, and automatic transition back to **Available** on countdown expiry), and `T6` live browser verification (1-click **Start Session**, active-window overwrite confirmation, and **Hit Limit** updating shared pools and writing `source: "manual"` `snapshots` rows) once `DATABASE_URL` is provisioned in `.env`.
- Live Gemini Vision verification of `POST /api/parse` (`T7`), live browser `Ctrl+V` clipboard paste + client compression (`T8`), live browser `ParseConfirmToast` inline edit + `Enter`/`Esc` + `snapshots` persistence (`T9`), live `/history` + `GET /api/snapshots` browser verification (`T10`), live reset alert delivery (browser Notification + Discord/Telegram webhook firing once per reset cycle) (`T11`), and live `POST /api/usage` webhook ingestion with `QUQOO_API_TOKEN` + `DATABASE_URL` (`T12`) once `GEMINI_API_KEY`, `QUQOO_API_TOKEN`, and `DATABASE_URL` are configured in `.env`.
- Note on Windows sandbox builds: `pnpm build` (Turbopack) creates NTFS junction points under `.next/node_modules/` for external server package `pg`, which requires non-sandboxed filesystem permissions on Windows (`BypassSandbox: true`).

## Notes for the next session

- `T12` is complete:
  - `src/lib/api/usage.ts` (`usageIngestBodySchema`, `createUsageHandlers`) authenticates `Authorization: Bearer <token>` against `process.env.QUQOO_API_TOKEN` using `timingSafeEqual` (returning `401` on missing/invalid/unconfigured token), validates normalized usage payloads (`account_id` or `account_label`, optional `provider`, `meter_type`, `remaining_value`, optional `max_value`, optional `resets_at`) with Zod v4 (`400` with `issues` field errors), resolves the matching account and meter (`404` when unmatched, disambiguating duplicate labels by `provider`/`meter_type` and multiple same-type meters by `max_value`), updates the underlying meter via `repo.recordQuotaUpdateWithSnapshot` (clearing `notified_at` when `resets_at` changes), and logs a `snapshots` row with `source: "webhook"`.
  - `src/app/api/usage/route.ts` exposes `POST /api/usage` (`dynamic = "force-dynamic"`).
  - `src/app/api/usage/route.test.ts` verifies `200`, `400`, `401`, `404`, and `503` responses against `POST`.
- All queued tasks in `roadmap.md` (`T1`–`T12`) are `Done`; the only remaining items are live end-to-end checks once `.env` secrets (`DATABASE_URL`, `GEMINI_API_KEY`, `QUQOO_API_TOKEN`) are provisioned, or promoting items from `Later` in `roadmap.md`.
