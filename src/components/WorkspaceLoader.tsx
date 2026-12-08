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
        const meRes = await fetch("/api/auth/me", { cache: "no-store" });
        if (meRes.ok) {
          const mePayload = (await meRes.json()) as { user: PublicUser | null };
          if (mePayload.user) {
            const [accountsRes, quotasRes] = await Promise.all([
              fetch("/api/accounts", { cache: "no-store" }),
              fetch("/api/quotas", { cache: "no-store" }),
            ]);

            if (!accountsRes.ok || !quotasRes.ok) {
              if (!cancelled) {
                setState({
                  kind: "authenticated",
                  user: mePayload.user,
                  accounts: [],
                  quotas: [],
                  error: "Unable to load your accounts from PostgreSQL. Please reload.",
                });
              }
              return;
            }

            const accountsPayload = (await accountsRes.json()) as {
              accounts: AccountWithQuotas[];
            };
            const quotasPayload = (await quotasRes.json()) as {
              quotas: QuotaWithAccountIds[];
            };

            if (!cancelled) {
              setState({
                kind: "authenticated",
                user: mePayload.user,
                accounts: accountsPayload.accounts,
                quotas: quotasPayload.quotas,
                error: null,
              });
            }
            return;
          }
        }
      } catch {
        // Fall back to guest mode if auth/me is unreachable.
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
