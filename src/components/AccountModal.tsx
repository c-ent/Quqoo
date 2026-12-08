"use client";

import type { AccountRecord, QuotaWithAccountIds } from "@/data/repository";
import { resolveAccountDisplay } from "@/domain/privacy";
import { useHideEmails } from "@/lib/privacy-client";
import { AccountForm, type AccountFormSubmitValues } from "./AccountForm";
import { ModalFrame } from "./ModalFrame";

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
  const hideEmails = useHideEmails();
  const subtitle =
    mode === "edit" && initialAccount
      ? `${initialAccount.provider} · ${resolveAccountDisplay(initialAccount, hideEmails).inlineLabel}`
      : undefined;

  return (
    <ModalFrame
      open={open}
      title={mode === "create" ? "Add account" : "Edit account"}
      subtitle={subtitle}
      titleId="account-modal-title"
      closeLabel="Close account modal"
      busy={busy}
      maxWidthClass="max-w-lg"
      onClose={onClose}
    >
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
    </ModalFrame>
  );
}
