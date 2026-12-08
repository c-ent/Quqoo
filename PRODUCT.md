# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Developers and power users who juggle multiple AI subscriptions and accounts across tools (such as Google Antigravity CLI/IDE, Claude Web and Claude Code, ChatGPT and Codex, Gemini, GitHub Copilot, and Cursor) and need to know within seconds which account has remaining quota and when locked accounts reset.

## Product Purpose

Quqoo is a universal AI quota, rate-limit, and credit tracking workbench. Success means a user can open the dashboard, immediately identify which account is ready next, copy a quick-switch profile hint, trigger a rolling session or limit hit in one click, or paste a usage screenshot (`Ctrl+V`) and confirm the parsed update in two interactions.

## Positioning

Unlike unofficial tools that scrape provider session cookies, proxy live inference traffic, or rely on fragile OAuth hacks, Quqoo stays zero-ban-risk by modeling every provider through three universal primitives (`rolling` session windows, `weekly` fixed resets, and `credits` balances), shared cross-surface quota pools, client-side screenshot compression + server-side Gemini Vision parsing (plus free deterministic extraction for copied text), and an optional bearer-token webhook (`POST /api/usage`).

## Operating Context

Used primarily alongside dark IDEs and terminals during active coding or AI-assisted workflows, with an optional light theme for bright daylight workspaces. Users scan 8–12+ accounts and shared quota pools frequently, paste clipboard screenshots from usage panels or limit banners, and rely on exact `tabular-nums` local-time-anchored countdowns and optional browser/Discord/Telegram reset alerts.

## Capabilities and Constraints

- Responsive Next.js App Router + TypeScript + Tailwind CSS web application backed by PostgreSQL (`DATABASE_URL`) and deployed on Vercel.
- Primary views: Next Ready Fleet Matrix / By Provider (`/`) and Burn-Rate & Limit-Hit History (`/history`).
- Core primitives: accounts with non-sensitive `profile_hint` 1-click copy, shared multi-account quota pools, `Ctrl+V` global/targeted screenshot capture via `/api/parse`, interactive `ParseConfirmToast` with `Enter`/`Esc` shortcuts and manual fallback, 1-click `Start Session` and `Hit Limit` actions, reset notifications (`localStorage` + `notified_at` guard), and `POST /api/usage` webhook ingestion.
- Privacy & security: screenshots are parsed in memory and discarded immediately; no provider credentials or cookies are ever stored; `QUQOO_API_TOKEN` protects `POST /api/usage` only.
- Accessibility: WCAG AA (`>= 4.5:1`) contrast on all text and status indicators, keyboard navigation (`Ctrl+V`, `Enter`, `Esc`), and minimum `44x44px` interactive targets.

## Brand Commitments

- Name: **Quqoo**
- Voice: Direct, operational, zero hype, no invented benchmarks or fake telemetry.
- Visual preference (confirmed): Deep dark operational workbench by default with a working light mode toggle; persistent sidebar app shell with high-density Fleet Matrix and Live Reset Timeline; 1-click Start Session, Hit Limit, Copy Hint, and `Ctrl+V` capture kept immediate while edit/unlink/delete controls live in clean row menus.

## Evidence on Hand

- Working routes and API endpoints in `src/app/` and `src/lib/api/`.
- Domain logic and 111 passing unit tests across `src/domain/`, `src/lib/`, `src/data/`, and `src/app/api/`.
- Product specification in `docs/agent/spec.md` and architecture in `docs/agent/architecture.md`.

## Product Principles

1. **Zero ban risk:** Never integrate unofficial provider OAuth, session scraping, or inference proxying.
2. **Universal primitives:** Model every AI tool with `rolling`, `weekly`, and `credits` meters, shareable across surfaces.
3. **Sub-3-second capture:** `Ctrl+V` screenshot parsing + 1-click confirmation and 1-click manual triggers must minimize friction.
4. **Immediate operational scanability:** Next Ready sorting, soonest-reset ordering, and `tabular-nums` countdowns make switching decisions effortless.
5. **Explicit time & state:** All time-dependent quota projections accept explicit `now: Date`, and parsed screenshots always confirm before persisting.

## Accessibility & Inclusion

- Minimum 4.5:1 contrast ratio for all body text, secondary metadata, and status badges across both dark and light themes.
- Minimum 44x44px hit targets on all interactive buttons, row triggers, copy controls, and menu items.
- Full `prefers-reduced-motion` support.
