// Plain async cases (no test-runner import) that run the repository against a
// D1-shaped handle: on the node:sqlite stand-in under Vitest and on workerd
// through tools/d1-parity. Each takes a fresh, empty database.
import { abIds, seedAB } from "./ab-fixture.test-helper";
import { applyMigrations } from "./migrate";
import { forDestination } from "./repository";
import type { D1Like } from "./repository";

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function setup(db: D1Like) {
  await applyMigrations(db as never);
  const ab = await seedAB(db);
  return { a: forDestination(db, ab.a), ids: abIds("b") };
}

/** Asserted by both runners, so a case cannot be dropped silently. */
export const parityCaseNames: string[] = [
  "repository: a list under destination A returns only A rows",
  "repository: another destination's id is not found, like a missing id",
];

export const repositoryParityCases: {
  name: string;
  run(db: D1Like): Promise<void>;
}[] = [
  {
    name: "repository: a list under destination A returns only A rows",
    async run(db) {
      const { a } = await setup(db);
      const rows = await a.places.list();
      check(rows.length === 1, "expected one place, got " + rows.length);
      check(rows[0]?.source === "seed-a", "a cross-destination row leaked");
      const same = await a.places.bySlug("praia");
      check(same?.id === "p-a", "the shared slug resolved to the wrong tenant");
    },
  },
  {
    name: "repository: another destination's id is not found, like a missing id",
    async run(db) {
      const { a, ids } = await setup(db);
      check(
        (await a.places.byId(ids.place)) === null,
        "a B place id resolved under A",
      );
      check((await a.places.byId("p-none")) === null, "missing id found");
      check(
        (await a.media.forPlace(ids.place)).length === 0,
        "B media listed under A",
      );
    },
  },
];
