import { eq } from "drizzle-orm";

import { destinations } from "./schema";
import { orm } from "./repository";
import type { D1Like } from "./repository";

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

const minted = new WeakMap<object, string>();

/** INTERNAL (not exported from index.ts): mint a handle for a row id that was just read or written. */
export function mintDestinationId(id: string): DestinationId {
  const handle = Object.freeze({}) as DestinationId;
  minted.set(handle, id);
  return handle;
}

/** INTERNAL: the row id behind a handle; throws on anything resolveDestination did not mint. */
export function unwrapDestinationId(handle: DestinationId): string {
  const id = minted.get(handle);
  if (id === undefined) throw new TypeError("not a DestinationId");
  return id;
}

/** Null when no destination has this slug (same result as any other miss). */
export async function resolveDestination(
  db: D1Like,
  slug: string,
): Promise<DestinationId | null> {
  void db;
  void slug;
  void eq;
  void destinations;
  void orm;
  throw new Error("not implemented");
}
