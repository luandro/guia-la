// Runs the shared D1 case set (packages/testing/src/cases) against real
// workerd D1 through miniflare. Offline: no account, no network; state lives
// in a temp directory removed afterwards. Plain node:test, no Vitest.
// Manual required-evidence gate: it is NOT run in CI (see README.md).
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";

import { Miniflare } from "miniflare";

import {
  d1Cases,
  d1Divergences,
  expectedD1CaseNames,
  runtimeCases,
} from "../../packages/testing/src/cases/index.ts";
import type { D1Like } from "../../packages/testing/src/cases/index.ts";
import {
  parityCaseNames,
  repositoryParityCases,
} from "../../packages/db/src/parity-cases.test-helper.ts";

assert.deepEqual(
  d1Cases.map((c) => c.name),
  expectedD1CaseNames,
  "the shared case set changed",
);

assert.deepEqual(
  repositoryParityCases.map((c) => c.name),
  parityCaseNames,
  "the repository parity case set changed",
);

const root = await mkdtemp(join(tmpdir(), "d1-parity-"));
after(async () => {
  await rm(root, { recursive: true, force: true });
});

const WORKER = "export default { fetch() { return new Response('ok'); } }";

// cf: false is explicit. Without it Miniflare fetches Cloudflare's cf.json
// (an outbound request) to fill request.cf; this runner must work with the
// network denied. Verified under `unshare -rn` (README.md).
function miniflare(name: string, script = WORKER): Miniflare {
  return new Miniflare({
    modules: true,
    script,
    compatibilityDate: "2026-07-01",
    cf: false,
    d1Databases: { DB: "parity-" + name },
    d1Persist: join(root, name),
  });
}

describe("shared D1 cases on real workerd D1 (miniflare)", () => {
  for (const [index, c] of d1Cases.entries()) {
    it(c.name, async () => {
      // A fresh Miniflare and persist directory per case: an empty database.
      const mf = miniflare("case" + index);
      try {
        await c.run((await mf.getD1Database("DB")) as unknown as D1Like);
      } finally {
        await mf.dispose();
      }
    });
  }
});

describe("repository isolation on real workerd D1 (07-2)", () => {
  for (const [index, c] of repositoryParityCases.entries()) {
    it(c.name, async () => {
      const mf = miniflare("repo" + index);
      try {
        await c.run((await mf.getD1Database("DB")) as unknown as D1Like);
      } finally {
        await mf.dispose();
      }
    });
  }
});

describe("runtime cases inside the workerd isolate", () => {
  for (const [index, c] of runtimeCases.entries()) {
    it(c.name, async () => {
      // The case function is serialised into the Worker, so it runs on
      // workerd's own Intl/ICU, not on this Node process's.
      const script =
        "const run = ({ " +
        c.run.toString() +
        " }).run;\nexport default { async fetch() { try { await run(); return new Response('ok'); } catch (e) { return new Response(String(e && e.message || e), { status: 500 }); } } }";
      const mf = miniflare("runtime" + index, script);
      try {
        const res = await mf.dispatchFetch("http://parity.invalid/");
        assert.equal(await res.text(), "ok");
      } finally {
        await mf.dispose();
      }
    });
  }
});

describe("recorded divergences, workerd side", () => {
  for (const [index, d] of d1Divergences.entries()) {
    it(d.name, async () => {
      const mf = miniflare("diverge" + index);
      try {
        const db = (await mf.getD1Database("DB")) as unknown as D1Like;
        assert.equal(await d.observe(db), d.workerd);
      } finally {
        await mf.dispose();
      }
    });
  }
});
