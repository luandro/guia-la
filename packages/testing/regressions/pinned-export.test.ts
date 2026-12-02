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

  it("rethrows when the pinned module exists but fails to load, instead of calling it absent", async () => {
    await expect(
      assertPinnedExportAbsent({
        trapId: "probe-broken",
        // A real module that throws at evaluation: existsSync is true, so
        // only the rethrow path may report it. Treating it as absent would
        // hide a broken Phase 08 module behind a green pending trap.
        source: new URL(
          "./fixtures/pinned-export/broken-module.ts",
          import.meta.url,
        ),
        exportName: "resolveTideDay",
      }),
    ).rejects.toThrow(
      /probe-broken: pinned module .* exists but failed to import; only a missing module counts as absent/,
    );
  });

  it("fails when the export is reachable only through the @guia-la/core package root", async () => {
    await expect(
      assertPinnedExportAbsent({
        trapId: "probe-root-only",
        // slug.ts exists and lacks resolveContent; the package root exports
        // it. The guard must probe the root, because the activation contract
        // requires the re-export a consumer imports.
        source: new URL("../../core/src/slug.ts", import.meta.url),
        exportName: "resolveContent",
      }),
    ).rejects.toThrow(
      /Phase 08 contract exists — activate probe-root-only \(found resolveContent in @guia-la\/core\)/,
    );
  });
});
