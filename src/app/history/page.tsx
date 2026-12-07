import { HistoryView } from "@/components/HistoryView";
import { getPool, isDatabaseConfigured } from "@/data/db";
import {
  SNAPSHOT_SOURCES,
  getRepository,
  type AccountRecord,
  type SnapshotHistoryEntry,
  type SnapshotSource,
} from "@/data/repository";
import { ensureSchemaOnce } from "@/data/schema";

export const dynamic = "force-dynamic";

interface HistoryPageProps {
  searchParams?: Promise<{
    account_id?: string | string[];
    source?: string | string[];
  }>;
}

function readSingleParam(value: string | string[] | undefined): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (Array.isArray(value) && value.length > 0) {
    const trimmed = value[0]?.trim() ?? "";
    return trimmed.length > 0 ? trimmed : null;
  }
  return null;
}

function parseSourceParam(value: string | null): SnapshotSource | null {
  if (!value) {
    return null;
  }
  return SNAPSHOT_SOURCES.includes(value as SnapshotSource)
    ? (value as SnapshotSource)
    : null;
}

export default async function HistoryPage({ searchParams }: HistoryPageProps) {
  const nowIso = new Date().toISOString();
  const dbConfigured = isDatabaseConfigured();
  const resolvedSearchParams = searchParams ? await searchParams : {};

  const initialAccountId = readSingleParam(resolvedSearchParams.account_id);
  const initialSource = parseSourceParam(readSingleParam(resolvedSearchParams.source));

  let initialSnapshots: SnapshotHistoryEntry[] = [];
  let initialAccounts: AccountRecord[] = [];
  let initialError: string | null = null;

  if (dbConfigured) {
    try {
      const pool = getPool();
      await ensureSchemaOnce(pool);
      const repo = getRepository();
      const [accounts, snapshots] = await Promise.all([
        repo.listAccounts(),
        repo.listSnapshots({
          accountId: initialAccountId ?? undefined,
          source: initialSource ?? undefined,
        }),
      ]);
      initialAccounts = accounts;
      initialSnapshots = snapshots;
    } catch (error) {
      console.error("Failed to load snapshot history from PostgreSQL:", error);
      initialError =
        "Unable to connect to PostgreSQL. Verify DATABASE_URL and database availability, then reload.";
    }
  }

  return (
    <HistoryView
      initialSnapshots={initialSnapshots}
      initialAccounts={initialAccounts}
      dbConfigured={dbConfigured}
      initialAccountId={initialAccountId}
      initialSource={initialSource}
      initialError={initialError}
      initialNowIso={nowIso}
    />
  );
}
