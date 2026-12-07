# Roadmap

Read this when picking the next task, planning, or asked what comes next. It is the task queue: every requirement in `spec.md` broken into tasks that are built one per session, in order.

## Rules for a task

- One task is one change that can be verified end to end in one session. If it needs "and" to describe, split it.
- Every task names the requirement it serves (`R1`) and a Verify check: a command to run, or a manual step with the expected result.
- Status is `Todo`, `Done` or `Blocked`. The task being built is named in `progress.md`, not here.
- A task starts only when every task in its Depends on column is `Done`.
- Rows are not permission to build ahead. Build the current task only, even when the next one looks easy.
- A new idea becomes a requirement in `spec.md` first, then rows here.

## Queue

| # | Task | Requirement | Depends on | Verify | Status |
| --- | --- | --- | --- | --- | --- |
| T1 | Scaffold Quqoo Next.js (App Router) + TypeScript + Tailwind CSS + Vitest project with passing build, typecheck, and sample test | — | — | `pnpm build`, `pnpm typecheck`, and `pnpm test` pass | Done |
| T2 | Implement pure quota status, sorting, and reset-countdown domain engine (`Available`, `Low`, `Cooling Down`, auto-reset) | R2, R6 | T1 | `pnpm vitest run src/domain/quota.test.ts` passes | Done |
| T3 | Create PostgreSQL schema and repository layer for `accounts`, `quotas`, `account_quotas` (shared pools), and `snapshots` | R1, R2 | T1 | `pnpm vitest run src/data/repository.test.ts` passes | Done |
| T4 | Build Account & Provider CRUD UI with shared meter pool linking and 1-click `profile_hint` copy | R1, R2 | T3 | Manual: create two Claude accounts sharing one 5h meter, copy profile hint, reload page and confirm persistence | Done |
| T5 | Build Next Ready live dashboard view with status grouping, soonest-reset sorting, and 1-second ticking countdowns | R6 | T2, T4 | Manual: verify meters group into Available, Low (<20%), and Cooling Down and auto-transition when countdown hits zero | Done |
| T6 | Add 1-click **Start Session** and **Hit Limit** actions on meter cards with snapshot logging | R5, R7 | T5 | `pnpm vitest run src/domain/actions.test.ts` passes and manual click updates dashboard state | Done |
| T7 | Build Gemini vision screenshot parsing Route Handler (`POST /api/parse`) accepting image + local ISO timestamp and returning validated structured JSON | R3 | T1 | `pnpm vitest run src/app/api/parse/route.test.ts` passes with mocked Gemini response and relative-time anchoring | Done |
| T8 | Implement global `Ctrl+V` clipboard paste listener and per-card paste target with client-side image compression (`< 4.5 MB`) | R3 | T5, T7 | Manual: copy a screenshot to clipboard, press `Ctrl+V` on dashboard and on a specific card, confirm compressed payload reaches `/api/parse` | Done |
| T9 | Build Parse Confirmation & Quick-Edit toast (`Enter` to confirm, `Esc` to cancel, inline edits, error fallback) | R4, R7 | T8 | Manual: paste screenshot, edit parsed remaining credits in toast, confirm update persists and writes snapshot | Done |
| T10 | Build Burn-Rate & Limit-Hit History view displaying reverse-chronological snapshot logs | R7 | T6, T9 | Manual: open History view and verify manual limit hits and confirmed screenshot parses appear in order | Done |
| T11 | Implement reset alerts (browser Notification API and outbound Discord/Telegram webhook with duplicate guard) | R8 | T5 | `pnpm vitest run src/domain/notifications.test.ts` passes and manual reset fires one alert | Done |
| T12 | Implement bearer-token-authenticated `POST /api/usage` ingestion Route Handler using the normalized usage schema | R9 | T3, T7 | `pnpm vitest run src/app/api/usage/route.test.ts` passes for `200`, `400`, `401`, and `404` cases | Done |

## Blocked

| # | Reason | What unblocks it |
| --- | --- | --- |
| — | — | — |

## Later

Ideas that are not requirements yet. Nothing here is built until it moves into `spec.md` and the queue.

- Companion Chrome extension for 1-click capture of active browser tab quota banners (`gemini.google.com`, `claude.ai`, `chatgpt.com`).
- Preset parser hints for popular CLI statuslines (Antigravity `AI Credits`, Claude Code `/usage`).
