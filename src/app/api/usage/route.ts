import { resolveConfiguredRepository } from "@/lib/api/http";
import { createUsageHandlers } from "@/lib/api/usage";

export const dynamic = "force-dynamic";

const handlers = createUsageHandlers(resolveConfiguredRepository);

export async function POST(request: Request) {
  return handlers.ingestUsage(request);
}
