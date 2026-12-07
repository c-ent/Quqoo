import { resolveConfiguredRepository } from "@/lib/api/http";
import { createNotificationsHandlers } from "@/lib/api/notifications";

export const dynamic = "force-dynamic";

const handlers = createNotificationsHandlers(resolveConfiguredRepository);

export async function POST(request: Request) {
  return handlers.triggerResetAlerts(request);
}
