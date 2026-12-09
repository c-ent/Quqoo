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

Primary interactive controls use high-contrast monochrome `--accent-primary` (`#f4f4f6` dark / `#111216` light) with `--accent-ink` (`#09090b` dark / `#ffffff` light) for filled buttons, and Cobalt Blue `--accent-text` (`#60a5fa` dark / `#2563eb` light) for shared-pool links, active `Ctrl+V` targets, and focus rings.

## Type, spacing and radius

Use CSS font variables (`--font-sans`, `--font-mono` in `src/app/globals.css`) and Tailwind spacing/radius utilities. Apply `tabular-nums` to all live countdown timers, remaining values, and summary counts so ticking seconds do not cause layout jitter.

## Layout

- Shared **AppShell** (`src/components/AppShell.tsx`) with a skip-to-content link, persistent left navigation rail (`224px` on `lg+`, slide-over drawer `<lg`), crisp single-row sticky workspace header bar (`Add account` primary CTA + inline status telemetry counts), and a sidebar **Settings** trigger opening `SettingsModal` (**Hide emails**, Reset Alerts, Gemini Vision key, API token, and Appearance).
- Primary dashboard (`/`) shows a focused product-led onboarding card with real full-color provider marks, **Add account**, **Upload or paste usage**, and a 3-step guide when no accounts exist, and switches to the full workspace once accounts are configured: a compact **MobileQuickUpdateBar** above the accounts list on `<xl`, a unified **Workspace Toolbar** row pairing inline **Provider filter pills** (`All`, plus one pill per configured provider when 2+ providers exist, synced with the sidebar `Providers` filter) with the search input, **Ready First / By Provider** view mode, and persisted **List / Boxes** layout toggle (`localStorage` `quqoo:account-layout`), high-density status/provider panels paired with the right-hand **ResetTimeline** (`Quick Update` selector/text box on `xl+` + `Upcoming Resets` hairline track and queue, `xl:grid-cols-[minmax(0,1fr)_308px]`).
- Clicking, focusing, or hovering an account row scopes a `Ctrl+V` paste directly to that account (selected/focused row takes priority over hover); pasting with no row targeted triggers global auto-matching.
- History (`/history`) renders inside the same `AppShell` with a top **Snapshot Cadence & Source Distribution** strip (24h/7d/limit-hit counts + interactive source filters) above a chronological ledger table.

## Components

- **AppShell:** Shared persistent sidebar navigation rail, mobile drawer, sticky workspace header, and **Settings** footer with **Hide emails** (`localStorage` `quqoo:hide-emails`), Reset Alerts trigger, and Dark/Light theme switcher (`localStorage` `quqoo:theme`).
- **CapacityGauge:** Sleek continuous capsule progress bar (`role="progressbar"`) mapped to semantic status tokens.
- **AccountsWorkspace:** Primary dashboard client shell defaulting to `By Provider` view (with `Ready First` toggle) and `List` layout (with persisted `Boxes` 3-column grid toggle via `quqoo:account-layout`), focused empty-state onboarding card (with direct screenshot upload/drag-drop/paste and 3-step guide), inline provider-only filter pills (when 2+ providers exist) synced with sidebar `Providers` (`All` + per-provider buttons) and `Status` filters to scope account lists, `Quick Update`, and `Upcoming Resets`, header search input and inline summary, 1-second `now` timer ticks (with `visibilitychange` resync), asynchronous reset-alert monitoring (`POST /api/notifications/reset`), global `Ctrl+V` paste + file upload + drag-and-drop capture + `ScreenshotPasteModal`, `ParseConfirmToast`, setup/error banners, and Account, Quota/Shared-Pool, Notifications, and Delete confirmation modals.
- **AccountCard:** Supports both `list` layout (compact summary-first card on `<lg` via `pickSummaryMeterForAccount` with full-width readable names and `>=44px` touch targets, and compact 5-column operational matrix on `lg+` sharing `FLEET_MATRIX_GRID_CLASSES`, `lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1.4fr)_minmax(136px,1fr)_minmax(124px,0.9fr)_124px]`, with single-line limit labels, slim `h-7` row actions, and compact identity headers) and `boxes` layout (compact ~half-height vertical account card for the 3-column grid with a slim identity header, `>=44px` touch targets on `<lg`, and 2-line meter rows combining name, `%` badge, **Hit** action, `···` menu, uniform-width `CapacityGauge`, and fixed-width right-aligned `w-20` live countdown), rendering a left-side vertical `⋮` account menu (**Update via text / screenshot**, **Pin for Ctrl+V paste**, **Add / share limit**, **Edit account**, **Delete account**) alongside the account name above plain-text `profile_hint` and a quick-update camera button, attached quota meters ordered by hierarchy (`weekly` -> `rolling` -> `credits`, with secondary `Claude and GPT` pools below primary meters), `CapacityGauge`, live `tabular-nums` countdowns, direct inline **Hit limit** button per limit row, and a per-limit `···` overflow menu (**Hit Limit**, **Edit limit**, **Unlink shared limit**, **Delete limit**).
- **ScreenshotPasteModal:** Account-scoped modal (`ModalFrame`) opened from the account `⋮` menu (**Update via text / screenshot**) or row camera icon with a unified paste/drop/upload composer for copied usage text and screenshots.
- **ResetTimeline & MobileQuickUpdateBar:** `MobileQuickUpdateBar` renders a compact top **Quick Update** strip above the accounts list on `<xl` (auto-detect/account target selector, 1-row paste input supporting text and pasted images, image upload, and Apply), while `ResetTimeline` renders the full right-rail **Quick Update** card (`xl+`), an adaptive hairline **Reset Horizon** timeline track (`computeResetHorizon` in `src/domain/quota.ts`), and a live chronological **Upcoming Resets** list sorted soonest-first.
- **NotificationsModal:** Accessible modal (`ModalFrame`, `Esc` and backdrop dismiss, `>= 44x44px` controls) for configuring opt-in browser notifications and outbound Discord/Telegram/custom JSON webhooks (`localStorage`), plus **Send test**.
- **HistoryView:** `/history` client shell inside `AppShell` displaying the inline cadence/source distribution strip, Account/Source filters backed by `GET /api/snapshots`, reverse-chronological ledger rows, and minimal empty states.
- **ModalFrame:** Shared dialog shell (`src/components/ModalFrame.tsx`) providing unified header, ghost close button, `Esc`/backdrop dismiss, scrollable body (`MODAL_BODY_CLASSES`), and pinned footer (`MODAL_FOOTER_CLASSES`) across all modals.
- **AccountModal / AccountForm:** Accessible modal (`ModalFrame`) and flat form supporting the built-in preset grid (`Antigravity`, `Claude`, `ChatGPT`, `Gemini`, `GitHub Copilot`, `Cursor`, `DeepSeek`, `Muse`) plus custom provider toggle, **Name or email** (`label`), optional plain-text **Alias or profile hint** (`profile_hint`), notes, flattened starting limit options (`getDefaultStarterQuotasForProvider`, auto-selecting starter limits for all built-in presets: 4 for `Antigravity`, 2 for `Claude`/`ChatGPT`/`Gemini`, monthly pool/credits for `GitHub Copilot`/`Cursor`, `Daily limit` 24h for `DeepSeek`, and `Weekly limit` for `Muse`), and optional shared-pool list.
- **ProviderIcon:** Theme-aware inline SVG brand/agent icon resolver (`resolveProviderIconKey` in `src/domain/providers.ts`).
- **QuotaModal:** Dual-mode modal (`ModalFrame`) with a segmented `Reset style` selector (`Session window`, `Scheduled reset`, `Credit balance`), live remaining percentage readout, and flattened shared-account list.
- **ConfirmDialog:** Accessible confirmation dialog (`ModalFrame`, `Esc` and backdrop dismiss) supporting danger/warning tones.
- **ParseConfirmToast:** Non-blocking bottom-right overlay (`z-40`) triggered after `Ctrl+V` paste or image drop/upload with `Enter` / `Esc` shortcuts and 1-step inline account + limit creation when no accounts exist yet.

## Icons and images

Use `lucide-react` for UI icons, `ProviderIcon` (`src/components/ProviderIcon.tsx`) for AI provider/agent brand marks, and `src/app/icon.svg` + `QuqooMark` in `AppShell.tsx` for the brand mark.

## Motion

- Micro-interactions in `src/app/globals.css` use `--ease-ui` (`cubic-bezier(0.2, 0.8, 0.2, 1)`), `150ms` fine-pointer hover (`-1px` button step via `.dt-btn`, `-2px` card lift via `.dt-card-interactive`), `90ms` press feedback, and a `520ms` load entrance (`.dt-enter`) on the onboarding card, with zero scroll-linked animations and instant focus rings.
- Respect `prefers-reduced-motion`: disable transitions, hover transforms, and animations when reduced motion is requested.

## Accessibility

- Text contrast must be at least 4.5:1 against its background across all status badges, secondary labels, and buttons in both Dark and Light themes.
- Every interactive control (including overflow menu trigger and menu items, modal controls, sidebar links/filters, and toast actions) must have an accessible label and a minimum 44x44px touch/click target.
