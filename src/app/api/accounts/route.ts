import { createAccountsHandlers } from "@/lib/api/accounts";
import { resolveConfiguredRepository } from "@/lib/api/http";

export const dynamic = "force-dynamic";

const handlers = createAccountsHandlers(resolveConfiguredRepository);

export async function GET(request: Request) {
  return handlers.listAccounts(request);
}

export async function POST(request: Request) {
  return handlers.createAccount(request);
}
