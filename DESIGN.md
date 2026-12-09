---
name: Quqoo
description: Universal AI quota, rate-limit, and credit tracking workbench.
colors:
  accent-primary: "#f4f4f6"
  accent-text: "#60a5fa"
  surface-rail: "#09090b"
  surface-canvas: "#0c0d10"
  surface-card: "#121317"
  surface-elevated: "#1a1c22"
  surface-inset: "#090a0d"
  border-subtle: "#22242c"
  border-strong: "#323642"
  ink-primary: "#f4f4f6"
  ink-secondary: "#b0b4c0"
  ink-tertiary: "#9499a8"
  status-available: "#10b981"
  status-low: "#f59e0b"
  status-cooling: "#dc2626"
typography:
  headline:
    fontFamily: "Inter, Segoe UI, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 600
    lineHeight: 1.4
    letterSpacing: "-0.015em"
  title:
    fontFamily: "Inter, Segoe UI, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 600
    lineHeight: 1.4
  body:
    fontFamily: "Inter, Segoe UI, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Inter, Segoe UI, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.6875rem"
    fontWeight: 500
    lineHeight: 1.3
    letterSpacing: "0.04em"
  mono:
    fontFamily: "JetBrains Mono, Cascadia Mono, ui-monospace, SFMono-Regular, monospace"
    fontSize: "0.8125rem"
    fontWeight: 600
    lineHeight: 1.35
rounded:
  sm: "4px"
  md: "6px"
  lg: "8px"
  xl: "12px"
  full: "9999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
components:
  button-primary:
    backgroundColor: "{colors.accent-primary}"
    textColor: "#09090b"
    rounded: "{rounded.lg}"
    padding: "0 14px"
    height: "44px"
  button-secondary:
    backgroundColor: "{colors.surface-elevated}"
    textColor: "{colors.ink-primary}"
    rounded: "{rounded.lg}"
    padding: "0 12px"
    height: "44px"
  button-danger:
    backgroundColor: "rgba(239, 68, 68, 0.12)"
    textColor: "#fca5a5"
    rounded: "{rounded.lg}"
    padding: "0 12px"
    height: "44px"
  input-search:
    backgroundColor: "{colors.surface-inset}"
    textColor: "{colors.ink-primary}"
    rounded: "{rounded.lg}"
    padding: "0 12px 0 32px"
    height: "44px"
  panel-matrix:
    backgroundColor: "{colors.surface-card}"
    textColor: "{colors.ink-primary}"
    rounded: "{rounded.xl}"
    padding: "0px"
---

# Design System: Quqoo

## Overview

**Creative North Star: "Minimal Obsidian & Monochrome Studio"**

Quqoo is an Operate-mode AI quota and rate-limit workbench built with modern, quiet minimalism. It pairs deep obsidian surfaces (`#0c0d10` / `#121317`) in dark mode and crisp studio white (`#ffffff` / `#f9fafb`) in light mode (`[data-theme="light"]`) with high-contrast monochrome primary CTAs (`#f4f4f6` dark / `#111216` light) and a restrained **Cobalt Blue** (`#60a5fa` dark / `#2563eb` light) indicator for active `Ctrl+V` targets, shared pools, and focus rings.

Every screen prioritizes immediate operational scanability without retro ornament or decorative chrome: the persistent left rail (`224px`) holds navigation, filters, reset alerts, and appearance controls; the primary workspace pairs the 5-column **Fleet Matrix** (`CapacityGauge` capsule bars + `tabular-nums` countdowns) with the right-hand **Reset Schedule** rail (`Reset Horizon` hairline track + chronological queue + `Ctrl+V` capture); and `/history` pairs a **Snapshot Cadence & Source Distribution** strip with a chronological ledger.

**Key Characteristics:**
- Deep obsidian dark surfaces (`#09090b` rail, `#0c0d10` canvas, `#121317` card) and clean studio light surfaces (`#f4f5f7` rail, `#f9fafb` canvas, `#ffffff` card).
- High-contrast monochrome primary CTAs (`#f4f4f6` / `#09090b` in dark mode; `#111216` / `#ffffff` in light mode) paired with restrained **Cobalt Blue** (`#60a5fa` / `#2563eb`) for active selections, pool links, and focus outlines.
- Continuous capsule **CapacityGauge** (`h-1.5` / `h-2` `rounded-full`) and hairline **Reset Horizon** timeline track (`Now` → `+6h` / `+12h` / `+24h` / `+7d`).
- Subtle `1px` dark top-edge highlight on card planes (`.dt-card`), tactile fine-pointer button step/press (`.dt-btn`), and `2px` box-card hover lift (`.dt-card-interactive`).
- Mandatory `44px` (`min-h-11`) interactive hit targets and `tabular-nums` alignment on all live countdowns and numeric balances.

## Colors

### Primary & Selection
- **Monochrome Ink CTA** (`#f4f4f6` fill + `#09090b` ink in dark mode; `#111216` fill + `#ffffff` ink in light mode): Primary buttons (`Add account`, `Confirm`, `Create account`) and active preset/tab pills.
- **Cobalt Blue** (`#60a5fa` dark / `#2563eb` light): Shared-pool links, active `Ctrl+V` target badges, and focus rings.

### Neutral
- **Obsidian Rail** (`#09090b` dark / `#f4f5f7` light): Left sidebar navigation surface.
- **Studio Canvas** (`#0c0d10` dark / `#f9fafb` light): Main page background and sticky top header bar.
- **Card Plane** (`#121317` dark / `#ffffff` light): Fleet Matrix panels, Reset Schedule container, History cadence/ledger, and modals.
- **Elevated Control** (`#1a1c22` dark / `#f3f4f6` light): Secondary buttons, active sidebar items, and icon badges.
- **Recessed Well** (`#090a0d` dark / `#f1f2f5` light): Form inputs, search bars, gauge tracks, horizon strip, and profile-hint chips.
- **Hairline Border** (`#22242c` dark / `#e5e7eb` light): `1px` structural dividers separating panels, matrix rows, and dialogs.

## Typography & Rules

- **The Tabular Numerals Rule:** Every live countdown, remaining balance, percentage badge, and summary counter carries `tabular-nums` so 1-second timer ticks never shift layout columns.
- **The Flat-By-Default Rule:** Panels, cards, and navigation rails carry zero drop shadows at rest; shadows belong exclusively to floating menus, toasts, and modal overlays.
- **The Semantic-Only Status Rule:** Emerald (`#10b981` / `#059669`), amber (`#f59e0b` / `#d97706`), and red (`#dc2626`) appear strictly where quota state (`Available`, `Low`, `Cooling Down`) or limit hits carry operational meaning.
