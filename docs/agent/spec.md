# Spec: Quqoo

Read this when building or changing a feature. It is the requirements document: it defines what to build. The order of the work is in `roadmap.md`. If something is not here, do not invent it; add an open question to `progress.md`.

## Overview

Quqoo is a universal AI quota, rate-limit, and credit tracker web application for developers and power users who juggle multiple AI subscriptions and accounts (such as Google AI Pro, Google Antigravity CLI/IDE, Claude Pro and Claude Code, ChatGPT and Codex, Gemini, GitHub Copilot, and Cursor). Built with Next.js (App Router), PostgreSQL, and the Gemini API on Vercel, Quqoo tracks rolling session windows, fixed periodic caps, and numeric credit pools through global `Ctrl+V` clipboard screenshot parsing, 1-click manual triggers, and an optional webhook for local scripts—with zero ban risk.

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

1. User adds their AI accounts (e.g., `Google AI Pro #1`, `Antigravity Personal`, `Claude Pro`) and configures one or more quota meters per account (or links an account to an existing shared meter pool).
2. During or after an AI session, the user takes a screenshot of a usage panel or limit banner and presses `Ctrl+V` anywhere in Quqoo (or directly on an account card), or clicks **Start Session** / **Hit Limit**.
3. Quqoo's Gemini vision parser extracts the provider, account hint, remaining quota/credits, and exact `resets_at` timestamp, presenting a 1-click **Confirm / Quick-Edit** toast.
4. Upon confirmation, the dashboard updates live countdowns and sorts meters into **Available**, **Low (<20%)**, and **Cooling Down** so the user knows which account to switch to next.

## Requirements

### Accounts and Quota Meters

#### R1. Provider and Account Management

- Behaviour: Users can create, edit, and delete accounts grouped by provider (with presets for Google AI Pro, Antigravity, Claude, ChatGPT, Gemini, GitHub Copilot, Cursor, plus custom provider names). Each account stores a display label (e.g., "Personal #2") and optional non-sensitive quick-switch hints (`profile_hint` such as Chrome profile name, email alias, or CLI profile flag) with a 1-click copy button.
- Edge cases: Duplicate labels under the same provider are allowed; deleting an account deletes its unshared meters and snapshots after confirmation; empty `profile_hint` hides the copy button.
- Acceptance criteria:
  - Given a user submits a new account with provider `Antigravity` and label `Work #1`, when saved, then the account card appears on the dashboard with a 1-click copy control for its `profile_hint` if provided.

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

#### R3. Global Clipboard Screenshot Parser (`Ctrl+V`)

- Behaviour: Pressing `Ctrl+V` with an image in the clipboard anywhere on the dashboard (or while hovering/selecting a specific account card) compresses the image client-side and uploads it along with the user's current local ISO-8601 timestamp to `POST /api/parse`. The parser uses `@google/genai` with a strict JSON schema to return `provider`, `account_identifier`, `meter_type`, `remaining_value`, `max_value`, `quota_percent_remaining`, and resolved `resets_at` ISO timestamp.
- Edge cases: Pasting non-image clipboard data while not focused on a text input is ignored gracefully; images are resized/compressed client-side under 1.5 MB to stay well within Vercel's 4.5 MB serverless body limit; missing `account_identifier` defaults to the focused account card or prompts selection in the confirmation toast; relative reset strings (e.g., "resets in 3h 20m") are converted to an absolute timestamp using the client's local timestamp.
- Acceptance criteria:
  - Given a clipboard screenshot showing "AI Credits: 42" or "Resets in 2h 15m", when the user presses `Ctrl+V` on an account card, then the parser returns valid structured JSON with `remaining_value: 42` or `resets_at` equal to `captured_at + 135 minutes`.

#### R4. Parse Confirmation and Quick-Edit Toast

- Behaviour: Parsed screenshot results are never persisted silently; Quqoo displays a confirmation toast/modal showing the matched account, meter, parsed remaining value/percentage, and computed reset time. Users can confirm with one click (or `Enter`) or edit any field inline before saving.
- Edge cases: If the vision parser fails or returns low-confidence fields, the toast opens in edit mode with an error banner so the user can enter values manually without losing context.
- Acceptance criteria:
  - Given a screenshot parse succeeds, when the user clicks Confirm (or presses `Enter`), then the target meter updates and a snapshot record is saved; when the user clicks Cancel (or presses `Esc`), no meter data is modified.

#### R5. 1-Click Manual Session and Limit Triggers

- Behaviour: Every meter card provides two 1-click actions:
  - **Start Session** (for `rolling` meters without an active window): Sets `resets_at` to `now + window_duration` (default 5 hours).
  - **Hit Limit** (for any meter): Sets `remaining_value` to `0` (`0%`) and sets `resets_at` to `now + window_duration` for rolling meters (or keeps the scheduled periodic `resets_at` for weekly/monthly meters).
- Edge cases: Clicking **Start Session** when a rolling window is already active prompts before overwriting the existing countdown; clicking **Hit Limit** logs a snapshot with `source: "manual"`.
- Acceptance criteria:
  - Given an available 5-hour rolling meter, when the user clicks **Hit Limit** at `14:00`, then the meter transitions to `Cooling Down` with `resets_at` at `19:00`.

### Dashboard, History, and Automation

#### R6. Next Ready Live Dashboard

- Behaviour: The main dashboard displays all accounts and meters grouped into three status sections:
  1. **Available**: Meters with `>= 20%` remaining (or past their `resets_at` timestamp).
  2. **Low (`<20%`)**: Meters with `> 0%` and `< 20%` remaining and `resets_at` in the future.
  3. **Cooling Down**: Meters with `0` remaining (`0%`) and `resets_at` in the future.
  Within **Cooling Down** and **Low**, items sort ascending by soonest `resets_at`. Live countdowns tick every second without page reload, and a meter whose `resets_at` passes automatically resets to full capacity and moves back to **Available**.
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
