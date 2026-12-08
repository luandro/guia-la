import { createCostLedger, createRepositoryContext } from "@guia-la/db";
import { applyMigrations } from "@guia-la/db/test-migrate";
import { createTestD1 } from "@guia-la/testing/d1";
import type { D1Options } from "@guia-la/testing/d1";

/** Stand-in D1 with the real migrations applied, wrapped as the app's bindings. */
export async function testBindings(options?: D1Options) {
  const stand = createTestD1(options);
  await applyMigrations(stand);
  // One ledger per world: a test's cost rows never leak into the next.
  const repo = createRepositoryContext(
    { DB: stand },
    {
      ledger: createCostLedger(),
    },
  );
  return { repo, stand };
}

export const REQUEST_ID_RE = /^[A-Za-z0-9._-]{1,64}$/;
