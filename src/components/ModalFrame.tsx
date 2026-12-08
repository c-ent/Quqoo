"use client";

import { useEffect, type ReactNode } from "react";
import { X } from "lucide-react";

export const MODAL_BODY_CLASSES = "min-h-0 flex-1 overflow-y-auto px-6 py-5";
export const MODAL_FOOTER_CLASSES =
  "flex shrink-0 flex-wrap items-center justify-end gap-2.5 border-t border-[var(--border-subtle)] bg-[var(--surface-inset)]/50 px-6 py-4";

export interface ModalFrameProps {
  open: boolean;
  title: string;
  subtitle?: ReactNode;
  titleId: string;
  descriptionId?: string;
  closeLabel: string;
  busy?: boolean;
  maxWidthClass?: string;
  onClose: () => void;
  children: ReactNode;
}

export function ModalFrame({
  open,
  title,
  subtitle,
  titleId,
  descriptionId,
  closeLabel,
  busy = false,
  maxWidthClass = "max-w-lg",
  onClose,
  children,
}: ModalFrameProps) {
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
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/75 p-4"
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
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        style={{ boxShadow: "var(--shadow-modal)" }}
        className={`my-auto flex max-h-[calc(100vh-2rem)] w-full ${maxWidthClass} flex-col overflow-hidden rounded-xl border border-[var(--border-strong)]/80 bg-[var(--surface-card)]`}
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[var(--border-subtle)] px-6 py-4">
          <div className="min-w-0">
            <h2
              id={titleId}
              className="truncate text-[15px] font-semibold tracking-tight text-[var(--ink-primary)]"
            >
              {title}
            </h2>
            {subtitle ? (
              <p
                id={descriptionId}
                className="mt-0.5 text-xs leading-relaxed text-[var(--ink-secondary)]"
              >
                {subtitle}
              </p>
            ) : null}
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label={closeLabel}
            className="-mr-2 -mt-1 inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-[var(--ink-tertiary)] transition-colors hover:bg-[var(--surface-elevated)] hover:text-[var(--ink-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-ring)] disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {children}
      </div>
    </div>
  );
}
