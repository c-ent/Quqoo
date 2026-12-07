import { resolveConfiguredRepository } from "@/lib/api/http";
import { createSnapshotsHandlers } from "@/lib/api/snapshots";

export const dynamic = "force-dynamic";

const handlers = createSnapshotsHandlers(resolveConfiguredRepository);

export async function GET(request: Request) {
  return handlers.listSnapshots(request);
}
