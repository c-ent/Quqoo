import { NextResponse } from "next/server";
import { isDatabaseConfigured } from "@/data/db";
import type { QuqooRepository } from "@/data/repository";
import { getCurrentUserFromRequest, toPublicUser } from "@/lib/auth";
import type { AuthContextOptions } from "./auth";
import { databaseNotConfiguredResponse, handleApiError } from "./http";

export type RepositoryResolver = () => Promise<QuqooRepository | null>;

/**
 * Builds a testable workspace bootstrap handler that returns the signed-in user,
 * accounts, and quotas in a single request.
 */
export function createWorkspaceHandlers(
  resolveRepo: RepositoryResolver,
  options?: AuthContextOptions,
) {
  return {
    async getWorkspace(request: Request): Promise<NextResponse> {
      try {
        if (!options?.getUser && !isDatabaseConfigured()) {
          return NextResponse.json({ user: null, accounts: [], quotas: [] }, { status: 200 });
        }

        const user = options?.getUser
          ? await options.getUser(request)
          : await getCurrentUserFromRequest(request);

        if (!user) {
          return NextResponse.json({ user: null, accounts: [], quotas: [] }, { status: 200 });
        }

        const repo = await resolveRepo();
        if (!repo) {
          return databaseNotConfiguredResponse();
        }

        const [accounts, quotas] = await Promise.all([
          repo.listAccountsWithQuotas(user.id),
          repo.listQuotas(user.id),
        ]);

        return NextResponse.json(
          {
            user: toPublicUser(user),
            accounts,
            quotas,
          },
          { status: 200 },
        );
      } catch (error) {
        return handleApiError(error);
      }
    },
  };
}
