import { describe, expect, it } from "vitest";

import { d1Cases } from "./cases";
import { createTestD1 } from "./d1";

// The shared case set (packages/testing/src/cases) wrapped in it(). The
// parity package runs the same functions against real workerd D1.
describe("shared D1 cases on the stand-in", () => {
  it("lists the agreed cases", () => {
    expect(d1Cases.map((c) => c.name)).toEqual([
      "batch rolls back atomically",
      "foreign keys are enforced",
      "bound-parameter arity mismatch is an error",
      "transaction text is rejected",
      "meta.changes is 0 for an update matching no rows",
      "21:30 on 31 Dec in America/Belem is that local day",
      "run() equals all()",
    ]);
  });

  for (const c of d1Cases) {
    it(c.name, async () => {
      await c.run(createTestD1());
    });
  }
});
