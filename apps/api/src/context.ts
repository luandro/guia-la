import type { Repository, RepositoryContext } from "@guia-la/db";
import type { Context } from "hono";

import type { ApiEnv } from "./app";

export { principalOf } from "./middleware/auth";
export type { Principal } from "./middleware/auth";

/** One destination's repository handle and its row. */
export interface Scope {
  repo: Repository;
  destination: NonNullable<
    Awaited<ReturnType<Repository["destination"]["get"]>>
  >;
}

/**
 * The one accessor for the repository. The Worker entry builds the context
 * from the binding and hands it to createApp; handlers never see env. A
 * missing context is a programming error and fails closed (generic 500).
 */
export function repoOf(c: Context<ApiEnv>): RepositoryContext {
  const repo = c.get("repo") as RepositoryContext | undefined;
  if (repo === undefined) throw new Error("repository context missing");
  return repo;
}

/**
 * The destination in the path scopes everything after it: slug to handle to
 * forDestination. Null for an unknown slug (same as any other miss).
 */
export async function scopeOf(
  c: Context<ApiEnv>,
  slug: string,
): Promise<Scope | null> {
  const ctx = repoOf(c);
  const id = await ctx.resolveDestination(slug);
  if (id === null) return null;
  const repo = ctx.forDestination(id);
  const destination = await repo.destination.get();
  return destination === null ? null : { repo, destination };
}
