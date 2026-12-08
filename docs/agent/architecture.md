# Architecture

Read this when changing data flow, storage, auth, or module boundaries. Only what the code cannot show on its own: the rules between modules, where data lives, and why a choice was made. No folder tree; read the code for that.

## Module boundaries

- `src/domain/`: Pure TypeScript quota math, status classification (`Available`, `Low`, `Cooling Down`), countdown calculation, 1-click action transitions (`actions.ts`), reset alert eligibility, `notified_at` duplicate guarding, webhook URL validation, and outbound payload formatting (`notifications.ts`), deterministic screenshot relative-time anchoring and parse normalization (`parse.ts`), deterministic regex/heuristic text quota extraction (`text-extractor.ts`), parse-confirmation account/meter matching, draft syncing, and shortcut guards (`parse-confirm.ts`), snapshot history sorting, filtering, burn-rate summarization, and formatting (`history.ts`), provider presets/grouping (`providers.ts`), and shared-pool resolution. Must have zero Next.js, network, or database imports.
- `src/data/`: Server-only PostgreSQL repository layer; the only module allowed to talk to PostgreSQL (`accounts`, `quotas`, `account_quotas`, and `snapshots`).
- `src/lib/`: Client-safe capture, formatting, notification, and upload utilities: clipboard image/text paste filtering, target resolution, and local ISO timestamp formatting (`clipboard-paste.ts`), canvas-based client image resize/compression (`image-compress.ts`), `datetime-local` conversion (`datetime-local.ts`), opt-in browser Notification API / `localStorage` alert settings / `/api/notifications/reset` client helpers (`notifications-client.ts`), and `/api/parse` + `/api/quotas/[id]/confirm` client submission (`parse-client.ts`).
- `src/lib/api/`: Zod v4 request schemas, HTTP error/JSON helpers, Gemini vision screenshot + deterministic text parse handler (`parse.ts`), and testable Route Handler factories (`accounts.ts`, `quotas.ts`, `snapshots.ts`, `notifications.ts`, `usage.ts`, `http.ts`) shared by `src/app/api/`.
- `src/app/api/`: Thin Next.js App Router Route Handlers (`accounts/**`, `quotas/**` including `quotas/[id]/confirm/route.ts`, `notifications/reset/route.ts`, `snapshots/route.ts`, `parse/route.ts`, `usage/route.ts`, etc.) that delegate to `src/lib/api/` and return typed JSON responses.
- `src/app/` and `src/components/`: Next.js pages (`/` dashboard and `/history` Burn-Rate & Limit-Hit History view), layouts, presentation components, and clipboard paste listeners. Never performs raw database queries or direct Gemini API calls from the browser.

## Data flow

1. **Clipboard / Quick Capture (`Ctrl+V` or Input):** The global paste handler or Quick Update / modal captures either copied usage text or a clipboard screenshot image along with the client's local ISO timestamp. Oversized screenshots are compressed client-side (keeping payloads well below Vercel's 4.5 MB body limit) and POSTed to `/api/parse`.
2. **Vision & Text Extraction:** `src/app/api/parse/route.ts` sends uploaded images to the Gemini API (`GEMINI_API_KEY`) with a strict JSON schema, or runs `extractQuotaFromText` (`src/domain/text-extractor.ts`) directly for copied text, and returns a normalized draft quota update (`ParsedQuotaResult`) to the client.
3. **Confirmation & Persistence:** The UI renders the draft in the Confirmation/Quick-Edit toast. On user confirmation, the client submits the update to the quota mutation route, which writes the updated `quotas` row and appends an immutable `snapshots` row via `src/data/`.
4. **Live Status Projection:** The dashboard passes current `now` ticks into `src/domain/` selectors to group meters into `Available`, `Low (<20%)`, and `Cooling Down` and auto-reset expired windows.

## Storage model

- Hosted PostgreSQL (Supabase or Neon) connected via `DATABASE_URL` in `.env` / Vercel environment variables.
- Core relational entities:
  - `users`: `id`, `email`, `name`, `password_hash`, `gemini_api_key_enc`, `api_token`, `is_owner`, `created_at`
  - `sessions`: `id` (SHA-256 token hash), `user_id`, `expires_at`, `created_at`
  - `accounts`: `id`, `user_id`, `provider`, `label`, `profile_hint`, `notes`, `created_at`
  - `quotas`: `id`, `user_id`, `name`, `type` (`rolling` | `weekly` | `credits`), `window_minutes`, `remaining_value`, `max_value`, `resets_at`, `notified_at`, `updated_at`
  - `account_quotas`: `account_id`, `quota_id` (many-to-many join table enabling shared quota pools across multiple surfaces)
  - `snapshots`: `id`, `user_id`, `quota_id`, `account_id`, `source` (`screenshot` | `manual` | `webhook`), `remaining_value`, `resets_at`, `raw_parsed_json`, `logged_at`
- Raw clipboard images are held in memory only during `/api/parse` execution and are never persisted to disk or object storage.

## External services

- **Gemini API + Local OCR Backup:** Gemini Vision is used on the server inside `src/app/api/parse/route.ts` with structured JSON schema outputs for pasted screenshots. Copied usage text is parsed free on `/api/parse` via `extractQuotaFromText`. When Gemini is unavailable, missing, or rate-limited, the client automatically falls back to local `tesseract.js` OCR (`src/lib/ocr-client.ts`) + `extractQuotaFromText`, and opens the Quick-Edit toast in manual mode if extraction still fails.
- **Outbound Webhooks (Optional, Discord/Telegram):** Dispatched asynchronously when a `Cooling Down` meter resets. Failures are logged without blocking dashboard rendering.

## Decisions

### D1. Zero-scraping, zero-proxy boundary

- Context: Consumer AI plans (Gemini, Antigravity, Claude Pro, ChatGPT) lack official public quota APIs, and polling unofficial OAuth endpoints or proxying traffic risks account suspension.
- Decision: Quqoo MUST NOT implement provider OAuth scraping, cookie extraction, or LLM request proxying. All usage data enters via user-pasted screenshots, manual 1-click triggers, or explicit user-owned webhook pushes (`POST /api/usage`).
- Consequences: Zero risk of provider Terms of Service bans and universal compatibility across every AI UI/CLI, at the trade-off of snapshot-based rather than continuous background polling.

### D2. Shared quota pools via `account_quotas` join table

- Context: Subscriptions like Claude Pro or ChatGPT Plus share one rate-limit pool across multiple interfaces (e.g., Web UI and CLI/IDE).
- Decision: Quota meters (`quotas`) are first-class entities linked to `accounts` through `account_quotas` rather than owned 1-to-1 by a single account.
- Consequences: Updating a shared meter from any linked surface immediately updates all linked account cards without duplicate timers.

### D3. Next.js App Router + hosted Postgres on Vercel Hobby

- Context: Vercel Hobby runs serverless functions on a read-only filesystem with a 4.5 MB payload cap and provides native Next.js routing without custom runtime cold-compile overhead.
- Decision: Build UI and API Route Handlers together in Next.js (App Router) with Tailwind CSS, backed by hosted PostgreSQL (Supabase or Neon) and client-side image compression before `/api/parse`.
- Consequences: Single-repository full-stack deployment on Vercel's free tier with persistent storage and fast builds.
