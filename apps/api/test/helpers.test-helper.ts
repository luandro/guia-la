import { createCostLedger, createRepositoryContext } from "@guia-la/db";
import { applyMigrations } from "@guia-la/db/test-migrate";
import { createTestD1 } from "@guia-la/testing/d1";

/** Stand-in D1 with the real migrations applied, wrapped as the app's bindings. */
export async function testBindings() {
  const stand = createTestD1();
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
