import { createAuthHandlers } from "@/lib/api/auth";

export const dynamic = "force-dynamic";

const handlers = createAuthHandlers();

export async function PATCH(request: Request) {
  return handlers.updateSettings(request);
}
