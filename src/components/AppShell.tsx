"use client";

import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import {
  Activity,
  Bell,
  BellRing,
  Eye,
  EyeOff,
  History,
  Menu,
  Moon,
  Sun,
  X,
} from "lucide-react";
import { setHideEmailsPreference, useHideEmails } from "@/lib/privacy-client";

export type AppRoute = "overview" | "history";
export type ThemeMode = "dark" | "light";

const THEME_STORAGE_KEY = "quqoo:theme";
const THEME_EVENT = "quqoo-theme-change";

function subscribeTheme(callback: () => void): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }
  const handleStorage = (event: StorageEvent) => {
    if (event.key === THEME_STORAGE_KEY) {
      callback();
    }
  };
  window.addEventListener(THEME_EVENT, callback);
  window.addEventListener("storage", handleStorage);
  return () => {
    window.removeEventListener(THEME_EVENT, callback);
    window.removeEventListener("storage", handleStorage);
  };
}

function getThemeSnapshot(): ThemeMode {
  if (typeof document === "undefined") {
    return "dark";
  }
  return document.documentElement.dataset.theme === "light" ? "light" : "dark";
}

function getThemeServerSnapshot(): ThemeMode {
  return "dark";
}

function setThemePreference(nextTheme: ThemeMode) {
  if (typeof document !== "undefined") {
    document.documentElement.dataset.theme = nextTheme;
  }
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, nextTheme);
    } catch {
      // Ignore storage errors in private browsing.
    }
    window.dispatchEvent(new Event(THEME_EVENT));
  }
}

export interface AppShellProps {
  activeRoute: AppRoute;
  title: string;
  headerMeta?: ReactNode;
  headerActions?: ReactNode;
  sidebarContent?: ReactNode;
  alertsEnabled?: boolean;
  onOpenAlerts?: () => void;
  children: ReactNode;
}

function QuqooMark() {
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect
        x="2"
        y="2"
        width="20"
        height="20"
        rx="6"
        fill="var(--surface-elevated)"
        stroke="var(--border-subtle)"
        strokeWidth="1.25"
      />
      <rect x="6" y="7" width="12" height="2.2" rx="1.1" fill="var(--ink-primary)" />
      <rect x="6" y="11" width="8.5" height="2.2" rx="1.1" fill="var(--accent-text)" />
      <rect x="6" y="15" width="5" height="2.2" rx="1.1" fill="var(--status-available)" />
    </svg>
  );
}

export function AppShell({
  activeRoute,
  title,
  headerMeta,
  headerActions,
  sidebarContent,
  alertsEnabled,
  onOpenAlerts,
  children,
}: AppShellProps) {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const theme = useSyncExternalStore(
    subscribeTheme,
    getThemeSnapshot,
    getThemeServerSnapshot,
  );
  const hideEmails = useHideEmails();

  useEffect(() => {
    if (!mobileNavOpen) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMobileNavOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [mobileNavOpen]);

  const toggleTheme = () => {
    setThemePreference(theme === "dark" ? "light" : "dark");
  };

  const navBody = (
    <div className="flex h-full flex-col">
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-4">
        <Link
          href="/"
          onClick={() => setMobileNavOpen(false)}
          className="inline-flex min-h-11 items-center gap-2.5 rounded-md pr-2 text-[var(--ink-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-ring)]"
        >
          <QuqooMark />
          <span className="text-sm font-semibold tracking-tight">Quqoo</span>
        </Link>

        <kbd
          className="hidden rounded-md border border-[var(--border-subtle)] bg-[var(--surface-card)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ink-tertiary)] lg:inline-flex"
          style={{ fontFamily: "var(--font-mono)" }}
        >
          Ctrl+V
        </kbd>

        <button
          type="button"
          onClick={() => setMobileNavOpen(false)}
          aria-label="Close navigation menu"
          className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-[var(--ink-secondary)] hover:bg-[var(--surface-elevated)] hover:text-[var(--ink-primary)] lg:hidden"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="flex-1 space-y-6 overflow-y-auto px-3 py-4">
        <nav aria-label="Workspace navigation" className="space-y-1">
          <Link
            href="/"
            onClick={() => setMobileNavOpen(false)}
            aria-current={activeRoute === "overview" ? "page" : undefined}
            className={`flex min-h-11 items-center gap-2.5 rounded-lg px-3 text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-ring)] ${
              activeRoute === "overview"
                ? "bg-[var(--surface-elevated)] text-[var(--ink-primary)]"
                : "text-[var(--ink-secondary)] hover:bg-[var(--surface-elevated)]/60 hover:text-[var(--ink-primary)]"
            }`}
          >
            <Activity
              className={`h-4 w-4 shrink-0 ${
                activeRoute === "overview"
                  ? "text-[var(--accent-text)]"
                  : "text-[var(--ink-tertiary)]"
              }`}
              aria-hidden="true"
            />
            <span>Accounts</span>
          </Link>

          <Link
            href="/history"
            onClick={() => setMobileNavOpen(false)}
            aria-current={activeRoute === "history" ? "page" : undefined}
            className={`flex min-h-11 items-center gap-2.5 rounded-lg px-3 text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-ring)] ${
              activeRoute === "history"
                ? "bg-[var(--surface-elevated)] text-[var(--ink-primary)]"
                : "text-[var(--ink-secondary)] hover:bg-[var(--surface-elevated)]/60 hover:text-[var(--ink-primary)]"
            }`}
          >
            <History
              className={`h-4 w-4 shrink-0 ${
                activeRoute === "history"
                  ? "text-[var(--accent-text)]"
                  : "text-[var(--ink-tertiary)]"
              }`}
              aria-hidden="true"
            />
            <span>History</span>
          </Link>
        </nav>

        {sidebarContent}
      </div>

      <div className="shrink-0 space-y-1 border-t border-[var(--border-subtle)] p-3">
        <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-tertiary)]">
          Settings
        </p>

        <button
          type="button"
          onClick={() => setHideEmailsPreference(!hideEmails)}
          aria-pressed={hideEmails}
          aria-label={hideEmails ? "Show account emails" : "Hide all account emails"}
          className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg px-3 text-xs font-medium text-[var(--ink-secondary)] transition-colors hover:bg-[var(--surface-elevated)]/70 hover:text-[var(--ink-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-ring)]"
        >
          <span className="inline-flex items-center gap-2.5">
            {hideEmails ? (
              <EyeOff className="h-4 w-4 text-[var(--accent-text)]" aria-hidden="true" />
            ) : (
              <Eye className="h-4 w-4 text-[var(--ink-tertiary)]" aria-hidden="true" />
            )}
            <span>Hide emails</span>
          </span>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium ${
              hideEmails
                ? "bg-[var(--accent-subtle)] text-[var(--accent-text)]"
                : "bg-[var(--surface-elevated)] text-[var(--ink-tertiary)]"
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                hideEmails ? "bg-[var(--accent-text)]" : "bg-[var(--ink-tertiary)]"
              }`}
            />
            {hideEmails ? "On" : "Off"}
          </span>
        </button>

        {onOpenAlerts ? (
          <button
            type="button"
            onClick={() => {
              setMobileNavOpen(false);
              onOpenAlerts();
            }}
            aria-label="Configure reset alerts and webhooks"
            className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg px-3 text-xs font-medium text-[var(--ink-secondary)] transition-colors hover:bg-[var(--surface-elevated)]/70 hover:text-[var(--ink-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-ring)]"
          >
            <span className="inline-flex items-center gap-2.5">
              {alertsEnabled ? (
                <BellRing className="h-4 w-4 text-[var(--status-available)]" aria-hidden="true" />
              ) : (
                <Bell className="h-4 w-4 text-[var(--ink-tertiary)]" aria-hidden="true" />
              )}
              <span>Reset Alerts</span>
            </span>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                alertsEnabled
                  ? "bg-[var(--status-available-bg)] text-[var(--status-available-ink)]"
                  : "bg-[var(--surface-elevated)] text-[var(--ink-tertiary)]"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  alertsEnabled ? "bg-[var(--status-available)]" : "bg-[var(--ink-tertiary)]"
                }`}
              />
              {alertsEnabled ? "On" : "Off"}
            </span>
          </button>
        ) : null}

        <button
          type="button"
          onClick={toggleTheme}
          aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
          className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg px-3 text-xs font-medium text-[var(--ink-secondary)] transition-colors hover:bg-[var(--surface-elevated)]/70 hover:text-[var(--ink-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-ring)]"
        >
          <span className="inline-flex items-center gap-2.5">
            {theme === "dark" ? (
              <Moon className="h-4 w-4 text-[var(--accent-text)]" aria-hidden="true" />
            ) : (
              <Sun className="h-4 w-4 text-[var(--status-low)]" aria-hidden="true" />
            )}
            <span>Appearance</span>
          </span>
          <span className="rounded-md bg-[var(--surface-elevated)] px-2 py-0.5 text-[11px] font-medium capitalize text-[var(--ink-secondary)]">
            {theme}
          </span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[var(--surface-canvas)] text-[var(--ink-primary)]">
      {/* Desktop persistent navigation rail */}
      <aside className="hidden w-56 shrink-0 border-r border-[var(--border-subtle)] bg-[var(--surface-rail)] lg:sticky lg:top-0 lg:block lg:h-screen">
        {navBody}
      </aside>

      {/* Mobile navigation drawer */}
      {mobileNavOpen ? (
        <div
          className="fixed inset-0 z-50 flex lg:hidden"
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              setMobileNavOpen(false);
            }
          }}
        >
          <div className="fixed inset-0 bg-black/60 backdrop-blur-[2px]" aria-hidden="true" />
          <aside
            aria-label="Mobile navigation"
            className="relative z-10 flex h-full w-72 max-w-[85vw] flex-col border-r border-[var(--border-subtle)] bg-[var(--surface-rail)]"
            style={{ boxShadow: "var(--shadow-modal)" }}
          >
            {navBody}
          </aside>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex min-h-14 flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-4 py-2 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--ink-primary)] transition-colors hover:border-[var(--border-strong)] lg:hidden"
            >
              <Menu className="h-4 w-4" aria-hidden="true" />
            </button>

            <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
              <h1 className="truncate text-[15px] font-semibold tracking-tight text-[var(--ink-primary)]">
                {title}
              </h1>
              {headerMeta}
            </div>
          </div>

          {headerActions ? (
            <div className="flex flex-wrap items-center gap-2">{headerActions}</div>
          ) : null}
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6">{children}</main>
      </div>
    </div>
  );
}
