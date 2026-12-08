/**
 * Extracts a human-readable error message from a failed JSON API response.
 */
export async function readApiError(response: Response, fallback: string): Promise<string> {
  try {
    const payload = (await response.json()) as {
      error?: unknown;
      issues?: Array<{ message?: unknown }>;
    } | null;

    if (payload && Array.isArray(payload.issues) && payload.issues.length > 0) {
      const messages = payload.issues
        .map((issue) => (typeof issue?.message === "string" ? issue.message : ""))
        .filter((msg) => msg.length > 0);
      if (messages.length > 0) {
        return messages.join(" ");
      }
    }

    if (payload && typeof payload.error === "string" && payload.error.trim().length > 0) {
      return payload.error;
    }
  } catch {
    // Non-JSON error bodies fall back to the caller-provided message.
  }

  return fallback;
}
