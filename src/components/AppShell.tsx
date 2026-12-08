"use client";

import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  History,
  LogIn,
  LogOut,
  Menu,
  Settings,
  X,
} from "lucide-react";
import type { PublicUser } from "@/lib/auth";
import { useHideEmails } from "@/lib/privacy-client";
import { SettingsModal } from "./SettingsModal";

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
  currentUser?: PublicUser | null;
  onUserUpdated?: (user: PublicUser) => void;
  isGuestMode?: boolean;
  onOpenAuthModal?: () => void;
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
  currentUser = null,
  onUserUpdated,
  isGuestMode = false,
  onOpenAuthModal,
  children,
}: AppShellProps) {
  const router = useRouter();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const hideEmails = useHideEmails();
  const theme = useSyncExternalStore(
    subscribeTheme,
    getThemeSnapshot,
    getThemeServerSnapshot,
  );

  async function handleSignOut() {
    if (signingOut) {
      return;
    }
    setSigningOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      window.dispatchEvent(new Event("quqoo-auth-change"));
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  }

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

      <div className="shrink-0 space-y-2 border-t border-[var(--border-subtle)] p-3">
        <button
          type="button"
          onClick={() => {
            setMobileNavOpen(false);
            setSettingsOpen(true);
          }}
          aria-label="Open settings"
          className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg px-3 text-xs font-medium text-[var(--ink-secondary)] transition-colors hover:bg-[var(--surface-elevated)]/70 hover:text-[var(--ink-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-ring)]"
        >
          <span className="inline-flex items-center gap-2.5">
            <Settings className="h-4 w-4 text-[var(--ink-tertiary)]" aria-hidden="true" />
            <span>Settings</span>
          </span>
          {currentUser ? (
            <span className="rounded-md bg-[var(--surface-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--ink-tertiary)]">
              {currentUser.hasGeminiKey ? "Gemini" : currentUser.isOwner ? "Owner" : "OCR"}
            </span>
          ) : null}
        </button>

        {isGuestMode && !currentUser ? (
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)]/60 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-[var(--ink-primary)]">
                Guest mode
              </span>
              <span className="rounded-md bg-[var(--surface-card)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ink-tertiary)]">
                Local
              </span>
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-[var(--ink-secondary)]">
              Sign in or create an account to save &amp; sync your setup.
            </p>
            {onOpenAuthModal ? (
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  onOpenAuthModal();
                }}
                className="mt-2.5 inline-flex min-h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-ring)]"
              >
                <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Sign in to save</span>
              </button>
            ) : null}
          </div>
        ) : currentUser ? (
          <div className="flex items-center gap-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)]/50 px-2.5 py-2">
            <span
              aria-hidden="true"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] text-xs font-semibold text-[var(--ink-primary)]"
            >
              {(currentUser.name?.trim() || currentUser.email).charAt(0).toUpperCase()}
            </span>
            <div className="min-w-0 flex-1">
              <p
                className="truncate text-xs font-medium text-[var(--ink-primary)]"
                title={hideEmails ? undefined : currentUser.email}
              >
                {currentUser.name?.trim() || (hideEmails ? "Account" : currentUser.email)}
              </p>
              <p className="truncate text-[11px] text-[var(--ink-tertiary)]">
                {hideEmails
                  ? currentUser.isOwner
                    ? "Owner"
                    : "Signed in"
                  : currentUser.name?.trim()
                    ? currentUser.email
                    : currentUser.isOwner
                      ? "Owner"
                      : "Signed in"}
              </p>
            </div>
            <button
              type="button"
              onClick={handleSignOut}
              disabled={signingOut}
              aria-label="Sign out"
              title="Sign out"
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--ink-tertiary)] transition-colors hover:bg-[var(--surface-card)] hover:text-[var(--ink-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-ring)] disabled:opacity-50"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        ) : null}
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

      <SettingsModal
        open={settingsOpen}
        user={currentUser}
        theme={theme}
        onToggleTheme={toggleTheme}
        alertsEnabled={alertsEnabled}
        onOpenAlerts={onOpenAlerts}
        onClose={() => setSettingsOpen(false)}
        onUserUpdated={(updated) => {
          onUserUpdated?.(updated);
        }}
      />
    </div>
  );
}
