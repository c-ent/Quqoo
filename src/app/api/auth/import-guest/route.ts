import { createAuthHandlers } from "@/lib/api/auth";

export const dynamic = "force-dynamic";

const handlers = createAuthHandlers();

export async function POST(request: Request) {
  return handlers.importGuestWorkspace(request);
}
