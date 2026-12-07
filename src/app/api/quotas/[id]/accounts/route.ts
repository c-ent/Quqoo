import { resolveConfiguredRepository } from "@/lib/api/http";
import { createQuotasHandlers } from "@/lib/api/quotas";

export const dynamic = "force-dynamic";

const handlers = createQuotasHandlers(resolveConfiguredRepository);

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  const { id } = await context.params;
  return handlers.linkAccount(request, id);
}

export async function DELETE(request: Request, context: RouteContext) {
  const { id } = await context.params;
  return handlers.unlinkAccount(request, id);
}
