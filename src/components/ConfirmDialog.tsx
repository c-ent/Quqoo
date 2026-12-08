"use client";

import { AlertTriangle } from "lucide-react";
import { MODAL_BODY_CLASSES, MODAL_FOOTER_CLASSES, ModalFrame } from "./ModalFrame";

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  busyLabel?: string;
  cancelLabel?: string;
  tone?: "danger" | "warning";
  busy?: boolean;
  error?: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  busyLabel = "Working...",
  cancelLabel = "Cancel",
  tone = "danger",
  busy = false,
  error = null,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const iconToneClasses =
    tone === "warning"
      ? "bg-[var(--status-low-bg)] text-[var(--status-low-ink)]"
      : "bg-[var(--status-cooling-bg)] text-[var(--status-cooling-ink)]";

  const confirmToneClasses =
    tone === "warning"
      ? "bg-[var(--status-low)] text-[#09090b] hover:opacity-90"
      : "bg-[var(--status-cooling)] text-white hover:opacity-90";

  return (
    <ModalFrame
      open={open}
      title={title}
      titleId="confirm-dialog-title"
      descriptionId="confirm-dialog-description"
      closeLabel="Close confirmation dialog"
      busy={busy}
      maxWidthClass="max-w-md"
      onClose={onCancel}
    >
      <div className={MODAL_BODY_CLASSES}>
        <div className="flex items-start gap-3">
          <span
            className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${iconToneClasses}`}
          >
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
          </span>
          <p
            id="confirm-dialog-description"
            className="text-xs leading-relaxed text-[var(--ink-secondary)]"
          >
            {description}
          </p>
        </div>

        {error ? (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-[var(--status-cooling-border)] bg-[var(--status-cooling-bg)] px-3.5 py-2.5 text-xs text-[var(--status-cooling-ink)]"
          >
            {error}
          </div>
        ) : null}
      </div>

      <div className={MODAL_FOOTER_CLASSES}>
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-4 text-xs font-medium text-[var(--ink-primary)] transition-colors hover:bg-[var(--surface-elevated)] disabled:opacity-50"
        >
          {cancelLabel}
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={busy}
          className={`inline-flex min-h-11 items-center justify-center rounded-lg px-4 text-xs font-semibold transition-opacity disabled:opacity-50 ${confirmToneClasses}`}
        >
          {busy ? busyLabel : confirmLabel}
        </button>
      </div>
    </ModalFrame>
  );
}
