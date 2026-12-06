import { resolveDestination } from "./destination-id";
import type { DestinationId } from "./destination-id";
import {
  forDestination,
  resolveEditorRole,
  resolveEditorRoleFor,
} from "./repository";
import type { D1Like, EditorRole, Repository } from "./repository";

/** What apps/api receives: the repository entry points, never the binding. */
export interface RepositoryContext {
  resolveDestination(slug: string): Promise<DestinationId | null>;
  forDestination(destinationId: DestinationId): Repository;
  resolveEditorRole(email: string): Promise<EditorRole[]>;
  resolveEditorRoleFor(
    email: string,
    destinationSlug: string,
  ): Promise<EditorRole | null>;
}

/** The only code that reads env.DB. Fails closed when the binding is absent. */
export function createRepositoryContext(env: {
  DB?: D1Like;
}): RepositoryContext {
  const db = env?.DB;
  if (!db || typeof db.prepare !== "function") {
    throw new Error("env.DB is missing: refusing to build a repository");
  }
  return {
    resolveDestination: (slug) => resolveDestination(db, slug),
    forDestination: (id) => forDestination(db, id),
    resolveEditorRole: (email) => resolveEditorRole(db, email),
    resolveEditorRoleFor: (email, slug) =>
      resolveEditorRoleFor(db, email, slug),
  };
}
