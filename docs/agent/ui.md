# UI

Read this when touching UI, styling, layout, theme or icons. Token values live in `src/app/globals.css`. Keep the tables here in step with that file. Delete this file if the project has no interface.

## Theme

Styled with **Tailwind CSS** mapped to CSS custom properties in `src/app/globals.css`. Exact surface and brand accent hex values will be finalized during `T1` scaffold; never hardcode raw hex colors inside React components.

## Color tokens

Map semantic status roles to CSS variables (`--status-available`, `--status-low`, `--status-cooling`) in `src/app/globals.css`:

| Status Role | Meaning |
| --- | --- |
| Available | Meter has `>= 20%` remaining or its `resets_at` timestamp has passed |
| Low | Meter has `> 0%` and `< 20%` remaining before reset |
| Cooling Down | Meter has `0%` (`0` credits) remaining and is locked until `resets_at` |

## Type, spacing and radius

Use CSS font variables (`--font-sans`, `--font-mono` in `src/app/globals.css`) and Tailwind spacing/radius utilities configured in `T1`. Apply `tabular-nums` to all live countdown timers so ticking seconds do not cause layout jitter.

## Layout

- Primary view is the **Next Ready** dashboard organized into three status sections (**Available**, **Low**, **Cooling Down**) with a responsive card grid on desktop and single-column stack on mobile.
- Clicking, focusing, or hovering an account card scopes a `Ctrl+V` paste directly to that account (selected/focused card takes priority over hover); pasting with no card targeted triggers global auto-matching.

## Components

- **AccountsWorkspace:** Primary dashboard client shell defaulting to the **Next Ready** live view (**Available**, **Low (<20%)**, **Cooling Down**, plus **Needs Meter Setup** for unconfigured accounts) with a **By Provider** toggle, **History** route link (`/history`), **Alerts** modal trigger, 1-second `now` timer ticks (with `visibilitychange` resync), asynchronous reset-alert monitoring (claiming `notified_at` via `POST /api/notifications/reset`, firing opt-in browser notifications and webhooks once per reset window, and showing a dismissible reset-alert banner), global `Ctrl+V` paste listener (ignoring editable inputs, open modals, and non-image clipboards), active `Ctrl+V` paste-target banner/clear action, transient screenshot parse processing banner, `ParseConfirmToast` integration, setup/error banners when `DATABASE_URL` is missing or unreachable, and Account, Quota/Shared-Pool, Notifications, and Delete confirmation modals.
- **NotificationsModal:** Accessible modal (`Esc` and backdrop dismiss, `>= 44x44px` controls) for configuring opt-in browser notifications (with live permission badge, permission request button, and non-throwing denied/unsupported guidance), optional outbound Discord/Telegram/custom JSON webhook URLs (persisted in `localStorage`), and a **Send test alert** check.
- **HistoryView:** Dedicated `/history` client shell displaying summary metrics (logged snapshots, limit hits, screenshot parses, last 7 days), per-account and source filters backed by `GET /api/snapshots`, reverse-chronological immutable snapshot entries (`quota_id`, account/meter name, `source`, `remaining_value`, `resets_at`, `logged_at`), clear empty states (both global and filtered), missing-database setup banner, and a **Dashboard** navigation link (`/`).
- **AccountModal / AccountForm:** Accessible modal and form supporting presets (`Google AI Pro`, `Antigravity`, `Claude`, `ChatGPT`, `Gemini`, `GitHub Copilot`, `Cursor`) plus custom provider names, display label, optional `profile_hint`, notes, and optional initial shared-pool linking.
- **QuotaModal:** Dual-mode modal supporting creating/editing `rolling`, `weekly`, and `credits` meters (including multi-account pool creation) and linking existing shared meter pools to an account.
- **ProfileHintCopyButton:** 1-click copy control (`>= 44x44px` target) for `profile_hint` that stays hidden when `profile_hint` is empty.
- **ConfirmDialog:** Accessible confirmation dialog (`Esc` and backdrop dismiss) supporting danger/warning tones for deleting accounts/quota meters or confirming overwrite of an active rolling countdown window.
- **AccountCard:** Displays provider badge, account label, click/focus/hover/`Target` button to scope the active `Ctrl+V` paste target, 1-click copy button for `profile_hint`, and attached quota meters with semantic status/auto-reset badges, shared-pool sibling info, progress bars, live `tabular-nums` `HH:MM:SS` countdowns, and `>= 44x44px` **Start Session** (for `rolling` meters, prompting before overwriting an active countdown) and **Hit Limit** quick-action buttons.
- **ParseConfirmToast:** Non-blocking bottom-right overlay (`z-40`) triggered after `Ctrl+V` paste showing matched account & target meter selectors, inline-editable `remaining_value`, `max_value`, `quota_percent_remaining`, and local `resets_at` fields, automatic edit-mode fallback with an error/warning banner on parse failure or low confidence, and `Enter` (Confirm, ignoring selects/textareas/buttons) / `Esc` (Cancel) keyboard shortcuts.

## Icons and images

Use `lucide-react` for UI icons once installed in `T1`.

## Motion

- Respect `prefers-reduced-motion`: disable toast slide transitions and progress bar animations when reduced motion is requested.

## Accessibility

- Text contrast must be at least 4.5:1 against its background across all status badges.
- Every interactive control (including 1-click copy, Start Session, Hit Limit, and toast actions) must have an accessible label and a minimum 44x44px touch/click target.
