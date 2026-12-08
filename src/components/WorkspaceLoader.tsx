"use client";

import { useEffect, useState } from "react";
import type { AccountWithQuotas, QuotaWithAccountIds } from "@/data/repository";
import type { PublicUser } from "@/lib/auth";
import { readGuestWorkspace, setGuestModeFlag } from "@/lib/guest-store";
import { AccountsWorkspace } from "./AccountsWorkspace";
import { AccountsDashboardSkeleton } from "./LoadingSkeletons";

type LoadState =
  | { kind: "loading" }
  | {
      kind: "authenticated";
      user: PublicUser;
      accounts: AccountWithQuotas[];
      quotas: QuotaWithAccountIds[];
      error: string | null;
    }
  | {
      kind: "guest";
      accounts: AccountWithQuotas[];
      quotas: QuotaWithAccountIds[];
    };

export function WorkspaceLoader() {
  const [state, setState] = useState<LoadState>({ kind: "loading" });
  const [nowIso] = useState(() => new Date().toISOString());

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const workspaceRes = await fetch("/api/workspace", { cache: "no-store" });
        if (workspaceRes.ok) {
          const payload = (await workspaceRes.json()) as {
            user: PublicUser | null;
            accounts: AccountWithQuotas[];
            quotas: QuotaWithAccountIds[];
          };
          if (payload.user) {
            if (!cancelled) {
              setState({
                kind: "authenticated",
                user: payload.user,
                accounts: payload.accounts,
                quotas: payload.quotas,
                error: null,
              });
            }
            return;
          }
        }
      } catch {
        // Fall back to guest mode if workspace bootstrap is unreachable.
      }

      if (!cancelled) {
        setGuestModeFlag(true);
        const guest = readGuestWorkspace();
        setState({
          kind: "guest",
          accounts: guest.accounts,
          quotas: guest.quotas,
        });
      }
    }

    void load();
    const handleAuthChange = () => {
      setState({ kind: "loading" });
      void load();
    };
    window.addEventListener("quqoo-auth-change", handleAuthChange);
    return () => {
      cancelled = true;
      window.removeEventListener("quqoo-auth-change", handleAuthChange);
    };
  }, []);

  if (state.kind === "loading") {
    return <AccountsDashboardSkeleton />;
  }

  if (state.kind === "authenticated") {
    return (
      <AccountsWorkspace
        initialAccounts={state.accounts}
        initialQuotas={state.quotas}
        dbConfigured
        initialError={state.error}
        initialNowIso={nowIso}
        initialUser={state.user}
      />
    );
  }

  return (
    <AccountsWorkspace
      initialAccounts={state.accounts}
      initialQuotas={state.quotas}
      dbConfigured
      initialNowIso={nowIso}
      isGuestMode
    />
  );
}
