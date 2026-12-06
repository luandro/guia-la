// Runs the shared D1 case set (packages/testing/src/cases) against real
// workerd D1 through miniflare. Offline: no account, no network; state lives
// in a temp directory removed afterwards. Plain node:test, no Vitest.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";

import { Miniflare } from "miniflare";

import { d1Cases } from "../../packages/testing/src/cases/index.ts";
import type { D1Like } from "../../packages/testing/src/cases/index.ts";

const root = await mkdtemp(join(tmpdir(), "d1-parity-"));
after(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("shared D1 cases on real workerd D1 (miniflare)", () => {
  for (const [index, c] of d1Cases.entries()) {
    it(c.name, async () => {
      // A fresh Miniflare and persist directory per case: an empty database.
      const mf = new Miniflare({
        modules: true,
        script: "export default { fetch() { return new Response('ok'); } }",
        compatibilityDate: "2026-07-01",
        d1Databases: { DB: "parity-" + index },
        d1Persist: join(root, String(index)),
      });
      try {
        const db = (await mf.getD1Database("DB")) as unknown as D1Like;
        await c.run(db);
      } catch (error) {
        assert.fail(error instanceof Error ? error.message : String(error));
      } finally {
        await mf.dispose();
      }
    });
  }
});
