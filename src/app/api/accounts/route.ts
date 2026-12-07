import { createAccountsHandlers } from "@/lib/api/accounts";
import { resolveConfiguredRepository } from "@/lib/api/http";

export const dynamic = "force-dynamic";

const handlers = createAccountsHandlers(resolveConfiguredRepository);

export async function GET() {
  return handlers.listAccounts();
}

export async function POST(request: Request) {
  return handlers.createAccount(request);
}
