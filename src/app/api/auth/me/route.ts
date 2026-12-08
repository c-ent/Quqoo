import { createAuthHandlers } from "@/lib/api/auth";

export const dynamic = "force-dynamic";

const handlers = createAuthHandlers();

export async function GET(request: Request) {
  return handlers.me(request);
}
