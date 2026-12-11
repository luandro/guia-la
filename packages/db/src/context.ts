import { ISOLATE_LEDGER, RequestMeter, flushMeter } from "./cost";
import type { CostLedger } from "./cost";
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
  /**
   * One destination's handle. A meter counts its statements into the
   * context's ledger (07-12); without one, nothing is counted.
   */
  forDestination(
    destinationId: DestinationId,
    meter?: RequestMeter,
  ): Repository;
  resolveEditorRole(email: string): Promise<EditorRole[]>;
  resolveEditorRoleFor(
    email: string,
    destinationSlug: string,
  ): Promise<EditorRole | null>;
  /** A fresh meter for one request (or one scheduled run). */
  startMeter(): RequestMeter;
  /**
   * Records a meter under a route pattern; a second call does nothing.
   * `bucket` decides the row's day, `at` is the collection instant (retention
   * and collection start): a scheduled run passes the event time and now.
   */
  flushMeter(meter: RequestMeter, route: string, bucket: Date, at: Date): void;
}

/**
 * The only code that reads env.DB. Fails closed when the binding is absent.
 * A ledger is per isolate by default; a test passes its own so each world
 * starts empty.
 */
export function createRepositoryContext(
  env: {
    DB?: D1Like;
  },
  opts: { ledger?: CostLedger } = {},
): RepositoryContext {
  const db = env?.DB;
  if (!db || typeof db.prepare !== "function") {
    throw new Error("env.DB is missing: refusing to build a repository");
  }
  const ledger = opts.ledger ?? ISOLATE_LEDGER;
  return {
    resolveDestination: (slug) => resolveDestination(db, slug),
    forDestination: (id, meter) => forDestination(db, id, { meter, ledger }),
    resolveEditorRole: (email) => resolveEditorRole(db, email),
    resolveEditorRoleFor: (email, slug) =>
      resolveEditorRoleFor(db, email, slug),
    startMeter: () => new RequestMeter(),
    flushMeter: (meter, route, bucket, at) =>
      flushMeter(ledger, meter, route, bucket, at),
  };
}
