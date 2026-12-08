import { resolveConfiguredRepository } from "@/lib/api/http";
import { createQuotasHandlers } from "@/lib/api/quotas";

export const dynamic = "force-dynamic";

const handlers = createQuotasHandlers(resolveConfiguredRepository);

export async function GET(request: Request) {
  return handlers.listQuotas(request);
}

export async function POST(request: Request) {
  return handlers.createQuota(request);
}
