import { eq } from "drizzle-orm";

import { orm, str } from "./d1";
import type { D1Like } from "./d1";
import { destinations } from "./schema";

declare const brand: unique symbol;

/**
 * Opaque tenant handle. The only producer outside packages/db is
 * resolveDestination(db, slug), which reads the destination row. The type has
 * a private unique-symbol key, so no string or object literal is assignable,
 * and the runtime registry below rejects a forged cast.
 */
export interface DestinationId {
  readonly [brand]: "DestinationId";
}

/** handle -> the database that issued it and the row id. */
const minted = new WeakMap<object, { db: object; id: string }>();

/** INTERNAL (not exported from index.ts): mint a handle for a row id read from (or written to) this db. */
export function mintDestinationId(db: D1Like, id: string): DestinationId {
  const handle = Object.freeze({}) as DestinationId;
  minted.set(handle, { db, id });
  return handle;
}

/**
 * INTERNAL: the row id behind a handle. Throws on anything resolveDestination
 * did not mint, and on a handle issued by a different database object.
 */
export function unwrapDestinationId(handle: DestinationId, db: D1Like): string {
  const entry =
    typeof handle === "object" && handle ? minted.get(handle) : undefined;
  if (entry === undefined || entry.db !== db) {
    throw new TypeError("not a DestinationId for this database");
  }
  return entry.id;
}

/** Null when no destination has this slug (same result as any other miss). */
export async function resolveDestination(
  db: D1Like,
  slug: string,
): Promise<DestinationId | null> {
  const [row] = await orm(db)
    .select({ id: destinations.id })
    .from(destinations)
    .where(eq(destinations.slug, str(slug, "slug")))
    .limit(1);
  return row ? mintDestinationId(db, row.id) : null;
}
