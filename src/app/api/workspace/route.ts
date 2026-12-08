import { resolveConfiguredRepository } from "@/lib/api/http";
import { createWorkspaceHandlers } from "@/lib/api/workspace";

export const dynamic = "force-dynamic";

const handlers = createWorkspaceHandlers(resolveConfiguredRepository);

export async function GET(request: Request) {
  return handlers.getWorkspace(request);
}
