import { resolveDestination } from "./destination-id";
import type { DestinationId } from "./destination-id";
import { forDestination, resolveEditorRole } from "./repository";
import type { D1Like, EditorRole, Repository } from "./repository";

/** What apps/api receives: the repository entry points, never the binding. */
export interface RepositoryContext {
  resolveDestination(slug: string): Promise<DestinationId | null>;
  forDestination(destinationId: DestinationId): Repository;
  resolveEditorRole(email: string): Promise<EditorRole[]>;
}

/** The only code that reads env.DB. Fails closed when the binding is absent. */
export function createRepositoryContext(env: {
  DB?: D1Like;
}): RepositoryContext {
  void env;
  void resolveDestination;
  void forDestination;
  void resolveEditorRole;
  throw new Error("not implemented");
}
