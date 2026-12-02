import { describe, expect, it } from "vitest";

import { assertPinnedExportAbsent } from "./support/pinned-export";

/**
 * Self-test for the pending-trap absence guard.
 *
 * The guard must distinguish "the contract is absent" from "the contract
 * exists". These probes use a real module (`slug.ts`) so the detection is
 * proven independently of the temporary stubs used for the PR evidence.
 */
describe("assertPinnedExportAbsent", () => {
  it("passes when a real module exists but the pinned export does not", async () => {
    await expect(
      assertPinnedExportAbsent({
        trapId: "probe-absent",
        source: new URL("../../core/src/slug.ts", import.meta.url),
        exportName: "resolveTideDay",
      }),
    ).resolves.toBeUndefined();
  });

  it("fails when the pinned export exists, naming the trap to activate", async () => {
    await expect(
      assertPinnedExportAbsent({
        trapId: "probe-present",
        source: new URL("../../core/src/slug.ts", import.meta.url),
        exportName: "isSlug",
      }),
    ).rejects.toThrow(/Phase 08 contract exists — activate probe-present/);
  });
});
