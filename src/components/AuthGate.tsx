"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Camera,
  Eye,
  EyeOff,
  Layers,
  Loader2,
  LogIn,
  ShieldCheck,
  UserPlus,
} from "lucide-react";
import { readApiError } from "@/lib/api-error";
import {
  clearGuestWorkspace,
  hasGuestWorkspaceData,
  readGuestWorkspace,
  setGuestModeFlag,
} from "@/lib/guest-store";
import { MODAL_BODY_CLASSES, ModalFrame } from "./ModalFrame";

export interface AuthFormProps {
  initialMode?: "login" | "signup";
  onSuccess?: () => void;
  onContinueAsGuest?: () => void;
  showGuestOption?: boolean;
  guestItemCount?: number;
}

export function AuthForm({
  initialMode = "login",
  onSuccess,
  onContinueAsGuest,
  showGuestOption = false,
  guestItemCount = 0,
}: AuthFormProps) {
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "signup">(initialMode);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) {
      return;
    }

    setError(null);
    setStatusNote(null);
    setSubmitting(true);

    try {
      const endpoint = mode === "signup" ? "/api/auth/signup" : "/api/auth/login";
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          password,
          ...(mode === "signup" && name.trim() ? { name: name.trim() } : {}),
        }),
      });

      if (!response.ok) {
        setError(await readApiError(response, "Authentication failed."));
        return;
      }

      const guestData = readGuestWorkspace();
      if (hasGuestWorkspaceData(guestData)) {
        setStatusNote("Saving your guest accounts and meters to your account...");
        const importRes = await fetch("/api/auth/import-guest", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            accounts: guestData.accounts,
            quotas: guestData.quotas,
            snapshots: guestData.snapshots,
          }),
        });
        if (importRes.ok) {
          clearGuestWorkspace();
        }
      } else {
        setGuestModeFlag(false);
      }

      if (onSuccess) {
        onSuccess();
      }
      window.dispatchEvent(new Event("quqoo-auth-change"));
      router.refresh();
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div>
      {guestItemCount > 0 ? (
        <div className="mb-4 rounded-xl border border-[var(--accent-border)] bg-[var(--accent-subtle)] px-3.5 py-2.5 text-xs text-[var(--accent-text)]">
          {guestItemCount} guest {guestItemCount === 1 ? "item" : "items"} in this browser will be
          saved to your account automatically.
        </div>
      ) : null}

      <div className="mb-5 grid grid-cols-2 gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-1">
        <button
          type="button"
          onClick={() => {
            setMode("login");
            setError(null);
          }}
          className={`rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
            mode === "login"
              ? "bg-[var(--surface-card)] text-[var(--ink-primary)] shadow-sm"
              : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
          }`}
        >
          Sign in
        </button>
        <button
          type="button"
          onClick={() => {
            setMode("signup");
            setError(null);
          }}
          className={`rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
            mode === "signup"
              ? "bg-[var(--surface-card)] text-[var(--ink-primary)] shadow-sm"
              : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
          }`}
        >
          Create account
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-3.5">
        {mode === "signup" && (
          <div>
            <label
              htmlFor="auth-name"
              className="mb-1.5 block text-xs font-medium text-[var(--ink-secondary)]"
            >
              Display name <span className="text-[var(--ink-tertiary)]">(optional)</span>
            </label>
            <input
              id="auth-name"
              type="text"
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Alex"
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-3.5 py-2.5 text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-tertiary)] focus:border-[var(--accent-text)] focus:outline-none"
            />
          </div>
        )}

        <div>
          <label
            htmlFor="auth-email"
            className="mb-1.5 block text-xs font-medium text-[var(--ink-secondary)]"
          >
            Email
          </label>
          <input
            id="auth-email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-3.5 py-2.5 text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-tertiary)] focus:border-[var(--accent-text)] focus:outline-none"
          />
        </div>

        <div>
          <label
            htmlFor="auth-password"
            className="mb-1.5 block text-xs font-medium text-[var(--ink-secondary)]"
          >
            Password
          </label>
          <div className="relative">
            <input
              id="auth-password"
              type={showPassword ? "text" : "password"}
              required
              minLength={mode === "signup" ? 8 : 1}
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === "signup" ? "At least 8 characters" : "Enter password"}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-3.5 py-2.5 pr-10 text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-tertiary)] focus:border-[var(--accent-text)] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              className="absolute inset-y-0 right-0 flex items-center px-3 text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)]"
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300"
          >
            {error}
          </div>
        )}

        {statusNote && (
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-3.5 py-2.5 text-xs text-[var(--ink-secondary)]">
            {statusNote}
          </div>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent-primary)] px-4 py-2.5 text-sm font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:opacity-50"
        >
          {submitting ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : mode === "login" ? (
            <LogIn className="h-4 w-4" />
          ) : (
            <UserPlus className="h-4 w-4" />
          )}
          {mode === "login" ? "Sign in" : "Create account"}
        </button>
      </form>

      {showGuestOption && onContinueAsGuest ? (
        <div className="mt-5 border-t border-[var(--border-subtle)] pt-4">
          <button
            type="button"
            onClick={onContinueAsGuest}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-4 py-2.5 text-xs font-medium text-[var(--ink-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-card)]"
          >
            <span>Continue as guest</span>
            <ArrowRight className="h-3.5 w-3.5 text-[var(--ink-secondary)]" />
          </button>
          <p className="mt-2 text-center text-[11px] text-[var(--ink-tertiary)]">
            Add accounts &amp; track limits locally right away — sign in later to save them to your
            account.
          </p>
        </div>
      ) : null}
    </div>
  );
}

export interface AuthModalProps {
  open: boolean;
  initialMode?: "login" | "signup";
  guestItemCount?: number;
  onClose: () => void;
}

export function AuthModal({
  open,
  initialMode = "signup",
  guestItemCount = 0,
  onClose,
}: AuthModalProps) {
  if (!open) {
    return null;
  }

  return (
    <ModalFrame
      open={open}
      onClose={onClose}
      titleId="auth-modal-title"
      title="Save your workspace"
      subtitle="Sign in or create an account to sync your accounts and limits."
      closeLabel="Close authentication dialog"
      maxWidthClass="max-w-md"
    >
      <div className={MODAL_BODY_CLASSES}>
        <AuthForm
          initialMode={initialMode}
          guestItemCount={guestItemCount}
          onSuccess={onClose}
        />
      </div>
    </ModalFrame>
  );
}

export interface AuthGateProps {
  onContinueAsGuest?: () => void;
}

export function AuthGate({ onContinueAsGuest }: AuthGateProps) {
  const router = useRouter();

  function handleContinueAsGuest() {
    setGuestModeFlag(true);
    if (onContinueAsGuest) {
      onContinueAsGuest();
    } else {
      router.refresh();
    }
  }

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--ink-primary)] flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        <div className="lg:col-span-6 space-y-6">
          <div className="inline-flex items-center gap-2.5 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-1.5">
            <span className="inline-flex h-5 w-5 items-center justify-center rounded-md bg-[var(--surface-elevated)] font-mono text-[11px] font-semibold text-[var(--ink-primary)]">
              Q
            </span>
            <span className="text-xs font-medium text-[var(--ink-secondary)]">
              Quqoo · AI Quota &amp; Reset Tracker
            </span>
          </div>

          <div className="space-y-3">
            <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight leading-tight">
              Every AI limit, one calm horizon.
            </h1>
            <p className="text-sm sm:text-base text-[var(--ink-secondary)] leading-relaxed">
              Track rolling 5h windows, weekly caps, and credit pools across Claude, ChatGPT,
              Gemini, Antigravity, Cursor, and Copilot without risky scraping.
            </p>
          </div>

          <div className="space-y-3 pt-1">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)]">
                <Layers className="h-3.5 w-3.5 text-[var(--accent-text)]" />
              </div>
              <div>
                <p className="text-xs font-medium text-[var(--ink-primary)]">
                  Shared rate-limit pools
                </p>
                <p className="text-xs text-[var(--ink-tertiary)]">
                  Link Web and CLI surfaces to one underlying meter so resets stay in sync.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)]">
                <Camera className="h-3.5 w-3.5 text-[var(--status-available)]" />
              </div>
              <div>
                <p className="text-xs font-medium text-[var(--ink-primary)]">
                  Paste screenshots or usage text
                </p>
                <p className="text-xs text-[var(--ink-tertiary)]">
                  Free browser OCR by default, or add your own Gemini API key in Settings.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)]">
                <ShieldCheck className="h-3.5 w-3.5 text-[var(--ink-secondary)]" />
              </div>
              <div>
                <p className="text-xs font-medium text-[var(--ink-primary)]">
                  Start as guest, save anytime
                </p>
                <p className="text-xs text-[var(--ink-tertiary)]">
                  Try the full tracker in your browser and create an account when you&apos;re ready
                  to sync.
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="lg:col-span-6">
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6 sm:p-7 shadow-2xl">
            <div className="mb-5">
              <h2 className="text-lg font-semibold tracking-tight text-[var(--ink-primary)]">
                Welcome to Quqoo
              </h2>
              <p className="mt-1 text-xs text-[var(--ink-secondary)]">
                Sign in to your workspace or continue as a guest.
              </p>
            </div>

            <AuthForm
              initialMode="login"
              showGuestOption
              onContinueAsGuest={handleContinueAsGuest}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
