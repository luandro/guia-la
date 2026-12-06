import { describe, expect, it } from "vitest";

import { d1Cases, d1Divergences, runtimeCases } from "./cases";
import { createTestD1 } from "./d1";

// The shared case set (packages/testing/src/cases) wrapped in it(). The
// parity package runs the same functions against real workerd D1.
describe("shared D1 cases on the stand-in", () => {
  it("lists the agreed cases, and none can be dropped silently", () => {
    expect(d1Cases.length).toBeGreaterThanOrEqual(7);
    expect(d1Cases.map((c) => c.name)).toEqual([
      "batch rolls back atomically",
      "foreign keys are enforced",
      "bound-parameter arity mismatch is an error",
      "transaction text is rejected",
      "meta.changes is 0 for an update matching no rows",
      "run() equals all()",
      "an empty batch is rejected",
      "exec creates every statement written on one line",
    ]);
  });

  for (const c of d1Cases) {
    it(c.name, async () => {
      await c.run(createTestD1());
    });
  }
});

describe("runtime cases (no database handle)", () => {
  it("lists the Belem timezone case", () => {
    expect(runtimeCases.map((c) => c.name)).toEqual([
      "21:30 on 31 Dec in America/Belem is that local day",
    ]);
  });
  for (const c of runtimeCases) {
    it(c.name, async () => {
      await c.run();
    });
  }
});

// Known differences between workerd D1 and the stand-in. The parity runner
// asserts the workerd column; this asserts the stand-in column. A change on
// either side fails here until tools/d1-parity/DIFFERENCES.md is updated.
describe("recorded divergences, stand-in side", () => {
  for (const d of d1Divergences) {
    it(d.name, async () => {
      expect(await d.observe(createTestD1())).toBe(d.standIn);
    });
  }
});
