import { drizzle } from "drizzle-orm/d1";

import type { DestinationId } from "./destination-id";
import type * as schema from "./schema";

/**
 * Structural stand-in for the D1 binding: the Cloudflare type never leaves
 * packages/db. Both Cloudflare's D1Database and the node:sqlite stand-in fit.
 */
export interface D1Like {
  prepare(sql: string): unknown;
  batch(statements: never[]): Promise<unknown>;
}

export const orm = (db: D1Like) => drizzle(db as never);

type Row<T extends { $inferSelect: unknown }> = T["$inferSelect"];
export type Status = "draft" | "published";
export interface Page {
  /** Integer 1..100, default 50. */
  limit?: number;
  /** Integer 0..100000, default 0. */
  offset?: number;
}
export interface ListOptions extends Page {
  status?: Status;
}

interface ById<R> {
  byId(id: string): Promise<R | null>;
}
interface Slugged<R> extends ById<R> {
  list(options?: ListOptions): Promise<R[]>;
  bySlug(slug: string): Promise<R | null>;
}

/** Every method adds destination_id itself; there is no unscoped query. */
export interface Repository {
  destination: { get(): Promise<Row<typeof schema.destinations> | null> };
  categories: ById<Row<typeof schema.categories>> & {
    list(page?: Page): Promise<Row<typeof schema.categories>[]>;
  };
  places: Slugged<Row<typeof schema.places>>;
  media: ById<Row<typeof schema.media>> & {
    forPlace(placeId: string): Promise<Row<typeof schema.media>[]>;
  };
  boatSchedules: ById<Row<typeof schema.boatSchedules>> & {
    list(options?: ListOptions): Promise<Row<typeof schema.boatSchedules>[]>;
  };
  tideObservations: {
    /** The series of a station whose window holds the instant (epoch ms). */
    covering(
      stationId: string,
      at: number,
    ): Promise<Row<typeof schema.tideObservations> | null>;
    latest(
      stationId: string,
    ): Promise<Row<typeof schema.tideObservations> | null>;
  };
  tideFetchStatus: {
    list(): Promise<Row<typeof schema.tideFetchStatus>[]>;
    bySource(
      source: string,
    ): Promise<Row<typeof schema.tideFetchStatus> | null>;
  };
  localServices: Slugged<Row<typeof schema.localServices>>;
  guides: Slugged<Row<typeof schema.guides>>;
  trails: Slugged<Row<typeof schema.trails>>;
}

export function forDestination(
  db: D1Like,
  destinationId: DestinationId,
): Repository {
  void db;
  void destinationId;
  throw new Error("not implemented");
}

export interface EditorRole {
  destinationId: DestinationId;
  destinationSlug: string;
  role: "editor" | "admin";
}

/**
 * The single audited exception to forDestination: the roles of one email
 * across destinations. Returns roles only, never content.
 */
export async function resolveEditorRole(
  db: D1Like,
  email: string,
): Promise<EditorRole[]> {
  void db;
  void email;
  throw new Error("not implemented");
}
