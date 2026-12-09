# UI

Read this when touching UI, styling, layout, theme or icons. Token values live in `src/app/globals.css` and are documented in `DESIGN.md`. Keep the tables here in step with those files. Delete this file if the project has no interface.

## Theme

Styled with **Tailwind CSS** mapped to CSS custom properties in `src/app/globals.css`. Defaults to a modern minimal obsidian dark workbench (`:root`) with a crisp studio white/alabaster light theme (`:root[data-theme="light"]`) persisted in `localStorage` (`quqoo:theme`). Never hardcode raw hex colors inside React components.

## Color tokens

Map semantic status roles to CSS variables (`--status-available`, `--status-low`, `--status-cooling`, plus `-bg`, `-border`, and `-ink` variants) in `src/app/globals.css`:

| Status Role | Meaning |
| --- | --- |
| Available | Meter has `>= 20%` remaining or its `resets_at` timestamp has passed |
| Low | Meter has `> 0%` and `< 20%` remaining before reset |
| Cooling Down | Meter has `0%` (`0` credits) remaining and is locked until `resets_at` |

Primary interactive controls use high-contrast monochrome `--accent-primary` (`#f4f4f6` dark / `#111216` light) with `--accent-ink` (`#09090b` dark / `#ffffff` light) for filled buttons, and Electric Indigo `--accent-text` (`#818cf8` dark / `#4f46e5` light) for inline links/icons, shared-pool badges, and active `Ctrl+V` targets.

## Type, spacing and radius

Use CSS font variables (`--font-sans`, `--font-mono` in `src/app/globals.css`) and Tailwind spacing/radius utilities. Apply `tabular-nums` to all live countdown timers, remaining values, and summary counts so ticking seconds do not cause layout jitter.

## Layout

- Shared **AppShell** (`src/components/AppShell.tsx`) with a persistent left navigation rail (`224px` on `lg+`, slide-over drawer `<lg`), sticky workspace header bar with inline status telemetry counts (`ready`, `low`, `cooling`), and a sidebar **Settings** footer containing the **Hide emails** toggle, Reset Alerts trigger, and Dark/Light Appearance toggle.
- Primary dashboard (`/`) shows a focused 1-column onboarding card with both **Add an account** and **Paste (Ctrl+V) text or screenshot** when no accounts exist, and switches to the full workspace once accounts are configured: a compact **MobileQuickUpdateBar** above the accounts list on `<xl`, an inline **Provider filter bar** (`All`, plus one pill per configured provider when 2+ providers exist, synced with the sidebar `Providers` filter and scoping account cards, status counts, `Quick Update`, and `Upcoming Resets`), high-density status/provider panels (defaulting to `By Provider`, with `Ready First` toggle, aligned 5-column operational rows on `md+`, and collapsed summary-first tap-to-expand cards on `<md`) paired with the right-hand **ResetTimeline** (`Quick Update` selector/text box on `xl+` + `Upcoming Resets` hairline track and queue, `xl:grid-cols-[minmax(0,1fr)_308px]`).
- Clicking, focusing, or hovering an account row scopes a `Ctrl+V` paste directly to that account (selected/focused row takes priority over hover); pasting with no row targeted triggers global auto-matching.
- History (`/history`) renders inside the same `AppShell` with a top **Snapshot Cadence & Source Distribution** strip (24h/7d/limit-hit counts + interactive source filters) above a chronological ledger table.

## Components

- **AppShell:** Shared persistent sidebar navigation rail, mobile drawer, sticky workspace header, and **Settings** footer with **Hide emails** (`localStorage` `quqoo:hide-emails`), Reset Alerts trigger, and Dark/Light theme switcher (`localStorage` `quqoo:theme`).
- **CapacityGauge:** Sleek continuous capsule progress bar (`role="progressbar"`) mapped to semantic status tokens.
- **AccountsWorkspace:** Primary dashboard client shell defaulting to `By Provider` view (with `Ready First` toggle), focused empty-state onboarding card (with direct screenshot upload/drag-drop/paste and 3-step guide), inline provider-only filter pills (when 2+ providers exist) synced with sidebar `Providers` (`All` + per-provider buttons) and `Status` filters to scope account lists, `Quick Update`, and `Upcoming Resets`, header search input and inline summary, 1-second `now` timer ticks (with `visibilitychange` resync), asynchronous reset-alert monitoring (`POST /api/notifications/reset`), global `Ctrl+V` paste + file upload + drag-and-drop capture + `ScreenshotPasteModal`, `ParseConfirmToast`, setup/error banners, and Account, Quota/Shared-Pool, Notifications, and Delete confirmation modals.
- **AccountCard:** Renders a compact summary-first card on mobile (`<md`, showing account identity, tightest/overall limit percentage via `pickSummaryMeterForAccount`, `CapacityGauge`, limit count, and countdown, tapping to expand individual limit rows and account/limit menus with **Hit Limit** inside the `···` menu) and a dense 5-column operational matrix on `md+` sharing `FLEET_MATRIX_GRID_CLASSES` (`md:grid-cols-[minmax(0,1.4fr)_minmax(0,1.35fr)_minmax(136px,1fr)_minmax(116px,0.85fr)_152px]`) with the matrix header, rendering a left-side vertical `⋮` account menu (**Update via text / screenshot**, **Pin for Ctrl+V paste**, **Add / share limit**, **Edit account**, **Delete account**) alongside the account name above plain-text `profile_hint` and a quick-update camera button, attached quota meters ordered by hierarchy (`weekly` -> `rolling` -> `credits`, with secondary `Claude and GPT` pools below primary meters), `CapacityGauge`, live `tabular-nums` countdowns, direct inline **Hit limit** button per limit row, and a per-limit `···` overflow menu (**Hit Limit**, **Edit limit**, **Unlink shared limit**, **Delete limit**).
- **ScreenshotPasteModal:** Account-scoped modal (`ModalFrame`) opened from the account `⋮` menu (**Update via text / screenshot**) or row camera icon with a unified paste/drop/upload composer for copied usage text and screenshots.
- **ResetTimeline & MobileQuickUpdateBar:** `MobileQuickUpdateBar` renders a compact top **Quick Update** strip above the accounts list on `<xl` (auto-detect/account target selector, 1-row paste input supporting text and pasted images, image upload, and Apply), while `ResetTimeline` renders the full right-rail **Quick Update** card (`xl+`), an adaptive hairline **Reset Horizon** timeline track (`computeResetHorizon` in `src/domain/quota.ts`), and a live chronological **Upcoming Resets** list sorted soonest-first.
- **NotificationsModal:** Accessible modal (`ModalFrame`, `Esc` and backdrop dismiss, `>= 44x44px` controls) for configuring opt-in browser notifications and outbound Discord/Telegram/custom JSON webhooks (`localStorage`), plus **Send test**.
- **HistoryView:** `/history` client shell inside `AppShell` displaying the inline cadence/source distribution strip, Account/Source filters backed by `GET /api/snapshots`, reverse-chronological ledger rows, and minimal empty states.
- **ModalFrame:** Shared dialog shell (`src/components/ModalFrame.tsx`) providing unified header, ghost close button, `Esc`/backdrop dismiss, scrollable body (`MODAL_BODY_CLASSES`), and pinned footer (`MODAL_FOOTER_CLASSES`) across all modals.
- **AccountModal / AccountForm:** Accessible modal (`ModalFrame`) and flat form supporting a balanced 2×3 preset grid (`Antigravity`, `Claude`, `ChatGPT`, `Gemini`, `GitHub Copilot`, `Cursor`) plus custom provider toggle, **Name or email** (`label`), optional plain-text **Alias or profile hint** (`profile_hint`), notes, flattened starting limit options (`getDefaultStarterQuotasForProvider`, pre-selecting the 4 standard limits for `Antigravity` and 2 standard limits for `Claude`), and optional shared-pool list.
- **ProviderIcon:** Theme-aware inline SVG brand/agent icon resolver (`resolveProviderIconKey` in `src/domain/providers.ts`).
- **QuotaModal:** Dual-mode modal (`ModalFrame`) with a segmented `Reset style` selector (`Session window`, `Scheduled reset`, `Credit balance`), live remaining percentage readout, and flattened shared-account list.
- **ConfirmDialog:** Accessible confirmation dialog (`ModalFrame`, `Esc` and backdrop dismiss) supporting danger/warning tones.
- **ParseConfirmToast:** Non-blocking bottom-right overlay (`z-40`) triggered after `Ctrl+V` paste or image drop/upload with `Enter` / `Esc` shortcuts and 1-step inline account + limit creation when no accounts exist yet.

## Icons and images

Use `lucide-react` for UI icons, `ProviderIcon` (`src/components/ProviderIcon.tsx`) for AI provider/agent brand marks, and `src/app/icon.svg` + `QuqooMark` in `AppShell.tsx` for the brand mark.

## Motion

- Respect `prefers-reduced-motion`: disable transitions and animations when reduced motion is requested.

## Accessibility

- Text contrast must be at least 4.5:1 against its background across all status badges, secondary labels, and buttons in both Dark and Light themes.
- Every interactive control (including overflow menu trigger and menu items, modal controls, sidebar links/filters, and toast actions) must have an accessible label and a minimum 44x44px touch/click target.
