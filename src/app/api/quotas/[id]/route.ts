import { resolveConfiguredRepository } from "@/lib/api/http";
import { createQuotasHandlers } from "@/lib/api/quotas";

export const dynamic = "force-dynamic";

const handlers = createQuotasHandlers(resolveConfiguredRepository);

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const { id } = await context.params;
  return handlers.getQuota(request, id);
}

export async function PATCH(request: Request, context: RouteContext) {
  const { id } = await context.params;
  return handlers.updateQuota(request, id);
}

export async function DELETE(request: Request, context: RouteContext) {
  const { id } = await context.params;
  return handlers.deleteQuota(request, id);
}
