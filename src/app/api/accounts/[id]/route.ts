import { createAccountsHandlers } from "@/lib/api/accounts";
import { resolveConfiguredRepository } from "@/lib/api/http";

export const dynamic = "force-dynamic";

const handlers = createAccountsHandlers(resolveConfiguredRepository);

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const { id } = await context.params;
  return handlers.getAccount(request, id);
}

export async function PATCH(request: Request, context: RouteContext) {
  const { id } = await context.params;
  return handlers.updateAccount(request, id);
}

export async function DELETE(request: Request, context: RouteContext) {
  const { id } = await context.params;
  return handlers.deleteAccount(request, id);
}
