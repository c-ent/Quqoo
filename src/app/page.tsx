import { AccountsWorkspace } from "@/components/AccountsWorkspace";
import { GuestWorkspaceEntry } from "@/components/GuestEntry";
import { getPool, isDatabaseConfigured } from "@/data/db";
import {
  getRepository,
  type AccountWithQuotas,
  type QuotaWithAccountIds,
} from "@/data/repository";
import { ensureSchemaOnce } from "@/data/schema";
import { getCurrentUserFromCookies, toPublicUser, type PublicUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const nowIso = new Date().toISOString();
  const dbConfigured = isDatabaseConfigured();

  let initialAccounts: AccountWithQuotas[] = [];
  let initialQuotas: QuotaWithAccountIds[] = [];
  let initialError: string | null = null;
  let publicUser: PublicUser | null = null;

  if (dbConfigured) {
    try {
      const pool = getPool();
      await ensureSchemaOnce(pool);
      const authUser = await getCurrentUserFromCookies();
      if (!authUser) {
        return <GuestWorkspaceEntry dbConfigured={dbConfigured} initialNowIso={nowIso} />;
      }
      publicUser = toPublicUser(authUser);
      const repo = getRepository();
      const [accounts, quotas] = await Promise.all([
        repo.listAccountsWithQuotas(authUser.id),
        repo.listQuotas(authUser.id),
      ]);
      initialAccounts = accounts;
      initialQuotas = quotas;
    } catch (error) {
      console.error("Failed to load accounts from PostgreSQL:", error);
      initialError =
        "Unable to connect to PostgreSQL. Verify DATABASE_URL and database availability, then reload.";
    }
  }

  return (
    <AccountsWorkspace
      initialAccounts={initialAccounts}
      initialQuotas={initialQuotas}
      dbConfigured={dbConfigured}
      initialError={initialError}
      initialNowIso={nowIso}
      initialUser={publicUser}
    />
  );
}
