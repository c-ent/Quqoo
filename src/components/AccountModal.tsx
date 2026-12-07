"use client";

import { useEffect } from "react";
import { X } from "lucide-react";
import type { AccountRecord, QuotaWithAccountIds } from "@/data/repository";
import { AccountForm, type AccountFormSubmitValues } from "./AccountForm";

export interface AccountModalProps {
  open: boolean;
  mode: "create" | "edit";
  initialAccount?: AccountRecord | null;
  availablePools?: QuotaWithAccountIds[];
  accountLabelById?: Map<string, string>;
  busy?: boolean;
  serverError?: string | null;
  onSubmit: (values: AccountFormSubmitValues) => Promise<void> | void;
  onClose: () => void;
}

export function AccountModal({
  open,
  mode,
  initialAccount = null,
  availablePools = [],
  accountLabelById,
  busy = false,
  serverError = null,
  onSubmit,
  onClose,
}: AccountModalProps) {
  useEffect(() => {
    if (!open) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) {
        onClose();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, busy, onClose]);

  if (!open) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/70 p-4"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="account-modal-title"
        className="my-auto w-full max-w-xl rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6 shadow-2xl"
      >
        <div className="mb-5 flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
          <div>
            <h2
              id="account-modal-title"
              className="text-lg font-semibold text-[var(--ink-primary)]"
            >
              {mode === "create" ? "Add AI account" : `Edit ${initialAccount?.label ?? "account"}`}
            </h2>
            <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">
              {mode === "create"
                ? "Group accounts by provider and optionally link shared quota pools."
                : "Update provider, label, profile hint, or notes."}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Close account modal"
            className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--ink-secondary)] transition-colors hover:text-[var(--ink-primary)] disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <AccountForm
          key={`${mode}-${initialAccount?.id ?? "new"}`}
          mode={mode}
          initialAccount={initialAccount}
          availablePools={availablePools}
          accountLabelById={accountLabelById}
          busy={busy}
          serverError={serverError}
          onSubmit={onSubmit}
          onCancel={onClose}
        />
      </div>
    </div>
  );
}
