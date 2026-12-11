// TEST-ONLY: two destinations with the SAME slugs, station and
// source names, each row tagged "seed-a" or "seed-b" so a leak is visible in any
// result. Plain functions: also run on workerd by tools/d1-parity.
import { seedDestination, seedEditorRole, seedRows } from "./test-support";
import type { DestinationId } from "./destination-id";
import type { D1Like } from "./repository";

const NOW = Date.UTC(2026, 11, 6);
export const AB_NOW = NOW;
export type Tag = "a" | "b";

/** The ids a tenant owns. Slugs, station and source names are the same in both. */
export const abIds = (t: Tag) => ({
  tag: t,
  destination: "d-" + t,
  category: "beach-" + t,
  place: "p-" + t,
  media: "m-" + t,
  boat: "b-" + t,
  tide: "t-" + t,
  service: "s-" + t,
  guide: "g-" + t,
  trail: "tr-" + t,
});

const prov = (t: Tag) => ({
  source: "seed-" + t,
  sourceUrl: "https://example.invalid/s",
  checkedAt: new Date(NOW),
  license: "CC-BY-4.0",
  status: "published" as const,
});
const content = (t: Tag) => ({
  en: { name: "seed-" + t, summary: "s", machineTranslated: false },
});

export async function seedAB(db: D1Like): Promise<Record<Tag, DestinationId>> {
  const out = {} as Record<Tag, DestinationId>;
  for (const t of ["a", "b"] as const) {
    const i = abIds(t);
    const d = await seedDestination(db, {
      id: i.destination,
      slug: t === "a" ? "cotijuba" : "serra",
      name: "seed-" + t,
      defaultLocale: "en",
      locales: ["en"],
      timeZone: "America/Belem",
    });
    out[t] = d;
    const label = (text: string) => ({
      en: { text, machineTranslated: false },
    });
    await seedRows(db, d, "categories", [
      { id: i.category, label: label("seed-" + t) },
      { id: "shared", label: label("seed-" + t) },
    ]);
    await seedRows(db, d, "places", [
      {
        id: i.place,
        slug: "praia",
        categoryId: i.category,
        lat: 0,
        lng: 0,
        content: content(t),
        ...prov(t),
      },
    ]);
    await seedRows(db, d, "media", [
      {
        id: i.media,
        placeId: i.place,
        storageKey: "k",
        attribution: "seed-" + t,
        rightsNote: "r",
        alt: label("seed-" + t),
        ...prov(t),
      },
    ]);
    await seedRows(db, d, "boatSchedules", [
      {
        id: i.boat,
        routeFrom: "A",
        routeTo: "B",
        operator: "op",
        daysOfWeek: 31,
        departures: ["07:30"],
        validFrom: "2026-01-05",
        validUntil: "2026-12-20",
        ...prov(t),
      },
    ]);
    await seedRows(db, d, "tideObservations", [
      {
        id: i.tide,
        stationId: "st",
        source: "seed-" + t,
        fetchedAt: new Date(NOW),
        validFrom: new Date(NOW),
        validUntil: new Date(NOW + 86_400_000),
        points: [{ at: NOW + 1000, height_m: 2 }],
      },
    ]);
    await seedRows(db, d, "tideFetchStatus", [
      {
        source: "prov",
        lastAttemptAt: new Date(NOW),
        status: "failed",
        failureReason: "seed-" + t,
      },
    ]);
    await seedRows(db, d, "localServices", [
      {
        id: i.service,
        slug: "boatman",
        placeId: i.place,
        content: content(t),
        contactConsent: false,
        publishContact: false,
        ...prov(t),
      },
    ]);
    await seedRows(db, d, "guides", [
      { id: i.guide, slug: "intro", content: content(t), ...prov(t) },
    ]);
    await seedRows(db, d, "trails", [
      { id: i.trail, slug: "loop", content: content(t), ...prov(t) },
    ]);
  }
  await seedEditorRole(db, out.a, {
    id: "r1",
    email: "ed@example.org",
    role: "editor",
  });
  await seedEditorRole(db, out.b, {
    id: "r2",
    email: "ed@example.org",
    role: "admin",
  });
  await seedEditorRole(db, out.a, {
    id: "r3",
    email: "other@example.org",
    role: "editor",
  });
  return out;
}
