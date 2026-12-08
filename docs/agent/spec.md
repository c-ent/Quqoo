# Spec: Quqoo

Read this when building or changing a feature. It is the requirements document: it defines what to build. The order of the work is in `roadmap.md`. If something is not here, do not invent it; add an open question to `progress.md`.

## Overview

Quqoo is a universal AI quota, rate-limit, and credit tracker web application for developers and power users who juggle multiple AI subscriptions and accounts (such as Google Antigravity CLI/IDE, Claude Pro and Claude Code, ChatGPT and Codex, Gemini, GitHub Copilot, and Cursor). Built with Next.js (App Router), PostgreSQL, and the Gemini API (plus free deterministic text extraction for copied text) on Vercel, Quqoo tracks rolling session windows, fixed periodic caps, and numeric credit pools through global `Ctrl+V` clipboard screenshot & copied-text parsing, 1-click manual triggers, and an optional webhook for local scripts—with zero ban risk.

## Users

- Developers and heavy AI users managing multiple accounts or plans who need to know at a glance which account has remaining quota and when locked accounts reset.

## Product principles

1. **Zero ban risk:** Never connect to unofficial provider OAuth endpoints, scrape consumer session cookies, or proxy live AI inference traffic.
2. **Universal by design:** Model every provider using three primitives—rolling session windows, fixed periodic resets, and numeric credit balances—so any AI tool fits without provider-specific scraping.
3. **Sub-3-second capture:** Logging a usage state via `Ctrl+V` screenshot paste or a 1-click button must take minimal friction.
4. **Accurate reset math:** Relative countdowns from screenshots must be anchored to the user's current local timestamp at capture time.

## Goals

1. A user can paste a usage screenshot anywhere on the dashboard with `Ctrl+V` and confirm the parsed quota update in 2 interactions (paste + confirm).
2. A user can identify which account is ready to use next and see exact countdown timers within 1 second of opening the dashboard.
3. A user can manage multiple accounts per provider and link shared quota pools across surfaces (e.g., Claude Web + Claude Code) without duplicate tracking.

## Non-goals

- Storing provider passwords, session cookies, or unofficial OAuth refresh tokens.
- Routing or proxying live AI API/CLI requests through Quqoo.
- Automated headless browser scraping of `gemini.google.com`, `claude.ai`, or `chatgpt.com`.

## Core user flow

1. User adds their AI accounts (e.g., `Gemini #1`, `Antigravity Personal`, `Claude Pro`) and configures one or more quota meters per account (or links an account to an existing shared meter pool).
2. During or after an AI session, the user copies usage text or takes a screenshot of a usage panel or limit banner and presses `Ctrl+V` anywhere in Quqoo (or opens **Update via text / screenshot** from an account's `···` menu), or triggers **Hit Limit** from the `···` menu.
3. For screenshots, Quqoo's Gemini vision parser extracts the provider, account hint, remaining quota/credits, and exact `resets_at` timestamp (and for copied usage text, Quqoo's deterministic text extractor handles it free with zero API call), presenting a 1-click **Confirm / Quick-Edit** toast.
4. Upon confirmation, the dashboard updates live countdowns and sorts meters into **Available**, **Low (<20%)**, and **Cooling Down** so the user knows which account to switch to next.

## Requirements

### Accounts and Quota Meters

#### R1. Provider and Account Management

- Behaviour: Users can create, edit, and delete accounts grouped by provider (with presets for Antigravity, Claude, ChatGPT, Gemini, GitHub Copilot, Cursor, plus custom provider names). Each account stores a primary **Name or email** (`label`, e.g., "Personal", "work@example.com") and optional **Alias or profile hint** (`profile_hint` such as an alias, email, Chrome profile name, or CLI profile flag) displayed as plain text directly below the primary field without a box or copy button. A client-side **Hide emails** setting (`localStorage` `quqoo:hide-emails`) hides all email addresses across account cards, timelines, quick-update selectors, modals, and history logs—promoting a non-email alias/profile hint when the primary field is an email, or showing `Email hidden` when no non-email alias is available.
- Edge cases: Duplicate labels under the same provider are allowed; deleting an account deletes its unshared meters and snapshots after confirmation; empty `profile_hint` omits the secondary line; enabling **Hide emails** preserves the underlying stored email so editing the account still shows the editable fields.
- Acceptance criteria:
  - Given a user submits a new account with provider `Antigravity`, label `Work #1`, and `profile_hint` `work@example.com`, when saved, then the account row appears on the dashboard with `Work #1` above `work@example.com` as plain text.

#### R2. Flexible Quota Meters and Shared Pools

- Behaviour: Each account can attach one or more quota meters supporting three types:
  1. `rolling`: Countdown window (default `5` hours) triggered on session start, limit hit, or parsed reset time.
  2. `weekly`: Fixed periodic reset (day of week and time, or parsed `resets_at` timestamp) with percentage or numeric cap.
  3. `credits`: Numeric balance (`remaining_value` out of `max_value`, e.g., `42` AI credits remaining) with optional reset date.
  Multiple accounts or surfaces (e.g., Claude Web and Claude Code) can link to the same shared meter pool so an update from either surface updates the single shared meter.
- Edge cases: Editing a shared meter updates all linked account cards immediately; unlinking an account from a shared pool leaves the meter intact for remaining linked accounts.
- Acceptance criteria:
  - Given `Claude Web` and `Claude Code` share one `rolling` 5-hour meter, when `Claude Code` logs a limit hit, then both cards display `Cooling Down` with the identical `resets_at` countdown.

### Capture and Parsing

#### R3. Global Clipboard Screenshot & Text Parser (`Ctrl+V`)

- Behaviour: Pressing `Ctrl+V` with an image or copied usage text in the clipboard anywhere on the dashboard (or while hovering/selecting a specific account card, or inside the Quick Update / paste modal) parses quota details into `POST /api/parse`. Screenshot images are compressed client-side and parsed server-side with `@google/genai` using a strict JSON schema (falling back automatically across secondary Gemini Flash models on `503`/`404` availability errors). Copied usage text is parsed free via deterministic regex/heuristic extraction (`extractQuotaFromText`) without calling Gemini. Both return `provider`, `account_identifier`, `meter_type`, `remaining_value`, `max_value`, `quota_percent_remaining`, resolved `resets_at` ISO timestamp, and a `meters[]` list covering every visible quota meter.
- Edge cases: Pasting unrelated plain text when no card is targeted or while focused on a text input is ignored gracefully; images are resized/compressed client-side under 1.5 MB to stay well within Vercel's 4.5 MB serverless body limit; missing `account_identifier` defaults to the focused account card or prompts selection in the confirmation toast; relative reset strings (e.g., "resets in 3h 20m") are converted to an absolute timestamp using the client's local timestamp.
- Acceptance criteria:
  - Given a clipboard screenshot or copied usage text showing "AI Credits: 42" or "Resets in 2h 15m", when the user presses `Ctrl+V` on an account card, then the parser returns valid structured JSON with `remaining_value: 42` or `resets_at` equal to `captured_at + 135 minutes`.

#### R4. Parse Confirmation and Quick-Edit Toast

- Behaviour: Parsed screenshot results are never persisted silently; Quqoo displays a confirmation toast/modal showing the matched account, detected meter(s), parsed remaining value/percentage, and computed reset time. Users can confirm with one click (or `Enter`), edit any field inline, or auto-create missing meters on the selected account in one confirmation when a screenshot contains multiple meters or targets an account without matching meters yet.
- Edge cases: If the vision parser fails or returns low-confidence fields, the toast opens in edit mode with an error banner so the user can enter values manually without losing context.
- Acceptance criteria:
  - Given a screenshot parse succeeds, when the user clicks Confirm (or presses `Enter`), then the target meter updates and a snapshot record is saved; when the user clicks Cancel (or presses `Esc`), no meter data is modified.

#### R5. Inline Limit Actions & Overflow Menu

- Behaviour: Each meter row surfaces inline daily actions—**Hit limit** (when not already `Cooling Down`, setting `remaining_value` to `0` (`0%`) and setting `resets_at` to `now + window_duration` for rolling meters or keeping the scheduled periodic `resets_at` for weekly/monthly meters) and a screenshot update trigger—alongside a `···` overflow menu containing **Update via screenshot** (opening an account-scoped paste/drop modal), **Hit Limit**, `Ctrl+V` paste pinning, and limit/account management.
- Edge cases: Triggering **Hit Limit** logs a snapshot with `source: "manual"`.
- Acceptance criteria:
  - Given an available 5-hour rolling meter, when the user selects **Hit Limit** from `···` at `14:00`, then the meter transitions to `Cooling Down` with `resets_at` at `19:00`.

### Dashboard, History, and Automation

#### R6. Next Ready Live Dashboard

- Behaviour: The main dashboard displays all accounts and meters grouped into three status sections, keeping each configured account unified in a single card placed by its tightest meter status (`Cooling Down` > `Low (<20%)` > `Available`):
  1. **Available**: Accounts where all meters have `>= 20%` remaining (or past their `resets_at` timestamp).
  2. **Low (`<20%`)**: Accounts with no `Cooling Down` meters and at least one meter with `> 0%` and `< 20%` remaining and `resets_at` in the future.
  3. **Cooling Down**: Accounts with at least one meter at `0` remaining (`0%`) and `resets_at` in the future.
  Within **Cooling Down** and **Low**, accounts sort ascending by their gating meter's soonest `resets_at`. Within each account card, meters follow a threat hierarchy: primary `weekly` limits first (multi-day lockout threat), then primary `rolling` windows (e.g. 5h), then `credits`, with secondary `Claude and GPT` pools placed below primary meters; `Available` account buckets rank by their leading hierarchy meter's remaining percentage descending. Live countdowns tick every second without page reload, and a meter whose `resets_at` passes automatically resets to full capacity and moves back to **Available** once no tighter constraint remains.
- Edge cases: Meters without a `resets_at` timestamp (such as static numeric credit balances) sort by remaining percentage descending inside **Available** or **Low**.
- Acceptance criteria:
  - Given Account A resets in 12 minutes and Account B resets in 3 hours, when viewing **Cooling Down**, then Account A appears above Account B and automatically moves to **Available** once the 12-minute countdown reaches `00:00:00`.

#### R7. Burn-Rate and Limit-Hit History

- Behaviour: Every confirmed screenshot parse and manual limit hit writes an immutable entry to `snapshots` (`quota_id`, `source`, `remaining_value`, `resets_at`, `raw_parsed_json`, `logged_at`). Users can view a per-account or global chronological history log of limit hits and usage snapshots.
- Edge cases: Empty history displays a clear empty state; history entries remain intact even if a meter later resets to `Available`.
- Acceptance criteria:
  - Given a user confirms 3 screenshot parses and 1 manual limit hit over a week, when opening the History view, then all 4 events appear in reverse chronological order with timestamps and sources.

#### R8. Reset Notifications and Webhooks

- Behaviour: Users can opt into browser notifications and/or configure an outbound webhook URL (such as Discord or Telegram) to fire when a `Cooling Down` meter transitions back to `Available`.
- Edge cases: Browser notification permission denied falls back gracefully without throwing; duplicate notifications for the same reset cycle are prevented via a `notified_at` guard.
- Acceptance criteria:
  - Given a meter in `Cooling Down` reaches its `resets_at` timestamp with alerts enabled, when the reset triggers, then exactly one notification is dispatched for that reset window.

#### R9. Token-Authenticated Ingestion Endpoint (`POST /api/usage`)

- Behaviour: Quqoo exposes a bearer-token-authenticated `POST /api/usage` endpoint accepting the same normalized JSON schema produced by the screenshot parser (`account_id` or `account_label`, `meter_type`, `remaining_value`, `max_value`, `resets_at`), allowing local CLI or cron scripts (e.g., reading local Claude logs or Antigravity CLI status) to push updates directly.
- Edge cases: Missing or invalid bearer token returns `401 Unauthorized`; invalid payload schema returns `400 Bad Request` with field errors; unmatched `account_label` returns `404 Not Found`.
- Acceptance criteria:
  - Given a valid API token and JSON payload for `Antigravity #1` with `remaining_value: 18`, when `POST /api/usage` is called, then the meter updates to `18` and logs a snapshot with `source: "webhook"`.

## Constraints

- Platforms: Responsive web application (desktop-first for `Ctrl+V` workflow, mobile-usable for checking countdowns), hosted on Vercel.
- Performance: Dashboard initial render in under 1.5 seconds; countdown timers update smoothly at 1-second intervals without blocking input; compressed screenshot uploads stay under 1.5 MB (below Vercel's 4.5 MB function payload limit).
- Privacy and security: Uploaded screenshots are processed in memory inside `/api/parse` and discarded immediately after Gemini extraction (only structured JSON metadata is stored); no provider credentials are ever requested or stored.
- Accessibility: Keyboard-navigable dashboard (`Ctrl+V` global paste, `Enter` to confirm toast, `Esc` to dismiss), WCAG AA contrast (`>= 4.5:1`) on all status badges.

## Out of scope for this version

- Browser extension for automatic DOM scraping (deferred until core web `Ctrl+V` workflow is validated).
- Direct provider API key proxying or automatic request routing across accounts.
