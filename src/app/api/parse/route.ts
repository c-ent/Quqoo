import { createParseHandlers } from "@/lib/api/parse";

export const dynamic = "force-dynamic";

const handlers = createParseHandlers();

export async function POST(request: Request) {
  return handlers.parseScreenshot(request);
}
