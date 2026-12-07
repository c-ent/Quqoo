import { AccountsWorkspace } from "@/components/AccountsWorkspace";
import { getPool, isDatabaseConfigured } from "@/data/db";
import {
  getRepository,
  type AccountWithQuotas,
  type QuotaWithAccountIds,
} from "@/data/repository";
import { ensureSchemaOnce } from "@/data/schema";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const nowIso = new Date().toISOString();
  const dbConfigured = isDatabaseConfigured();

  let initialAccounts: AccountWithQuotas[] = [];
  let initialQuotas: QuotaWithAccountIds[] = [];
  let initialError: string | null = null;

  if (dbConfigured) {
    try {
      const pool = getPool();
      await ensureSchemaOnce(pool);
      const repo = getRepository();
      const [accounts, quotas] = await Promise.all([
        repo.listAccountsWithQuotas(),
        repo.listQuotas(),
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
    />
  );
}
