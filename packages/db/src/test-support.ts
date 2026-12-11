// TEST-ONLY (exported as @guia-la/db/test-support): seeding for tests. Every
// helper is destination-scoped: rows get destination_id from a DestinationId,
// never from the caller's row. db-boundary forbids importing this from
// non-test source outside packages/db.
import type { Locale } from "@guia-la/core";

import { mintDestinationId, unwrapDestinationId } from "./destination-id";
import type { DestinationId } from "./destination-id";
import { orm, str } from "./d1";
import type { D1Like } from "./d1";
import * as s from "./schema";
import { destinationRowSchema } from "./validators";

const tables = {
  categories: s.categories,
  places: s.places,
  media: s.media,
  boatSchedules: s.boatSchedules,
  tideObservations: s.tideObservations,
  tideFetchStatus: s.tideFetchStatus,
  localServices: s.localServices,
  guides: s.guides,
  trails: s.trails,
};
type Tables = typeof tables;

/** The destination write path: validates what the CHECKs cannot judge (destinationRowSchema). */
export async function seedDestination(
  db: D1Like,
  row: {
    id: string;
    slug: string;
    name: string;
    defaultLocale: Locale;
    locales: Locale[];
    timeZone: string;
    flags?: Record<string, boolean>;
  },
): Promise<DestinationId> {
  str(row.id, "id");
  str(row.slug, "slug");
  const checked = destinationRowSchema.parse({ flags: {}, ...row });
  await orm(db)
    .insert(s.destinations)
    .values({ ...row, ...checked });
  return mintDestinationId(db, row.id);
}

export async function seedRows<K extends keyof Tables>(
  db: D1Like,
  destinationId: DestinationId,
  table: K,
  rows: Omit<Tables[K]["$inferInsert"], "destinationId">[],
): Promise<void> {
  const owner = unwrapDestinationId(destinationId, db);
  for (const row of rows) {
    // Same rules as the read side: a value a read would reject is never written.
    for (const key of ["id", "slug"] as const) {
      if (key in row) str((row as Record<string, unknown>)[key], key);
    }
  }
  const o = orm(db);
  const inserts = rows.map((row) =>
    o.insert(tables[table]).values({ ...row, destinationId: owner } as never),
  );
  const [first, ...rest] = inserts;
  if (first) await o.batch([first, ...rest]);
}

export async function seedEditorRole(
  db: D1Like,
  destinationId: DestinationId,
  row: { id: string; email: string; role: "editor" | "admin" },
): Promise<void> {
  await orm(db)
    .insert(s.editorRoles)
    .values({ ...row, destinationId: unwrapDestinationId(destinationId, db) });
}
