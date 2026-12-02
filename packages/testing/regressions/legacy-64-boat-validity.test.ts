import { describe, it } from "vitest";

import { assertPinnedExportAbsent } from "./support/pinned-export";

/**
 * Trap `legacy-64-boat-validity` (legacy issue #64) — PENDING.
 *
 * Failure class: next-boat logic reads the device clock, ignores the
 * weekday mask and the validity window, and labels a wrong departure
 * "tomorrow". The behaviour needs Phase 08's pure schedule function, which
 * does not exist yet.
 *
 * Two entries, never a skip:
 * 1. `it.todo` declares the unstarted behaviour test.
 * 2. The absence guard passes while the Phase 08 contract is missing and
 *    fails loudly the moment it appears, forcing activation.
 *
 * The pinned contract is fixed by docs/quality/traps.md:
 * `nextDeparture` in `packages/core/src/transport.ts`, re-exported by
 * `@guia-la/core`.
 */

const PINNED = {
  trapId: "legacy-64-boat-validity",
  source: new URL("../../core/src/transport.ts", import.meta.url),
  exportName: "nextDeparture",
} as const;

describe("legacy-64-boat-validity (#64: next boat ignores weekday and validity window)", () => {
  it.todo(
    "legacy-64-boat-validity — activate when the Phase 08 schedule function exists",
  );

  it("legacy-64-boat-validity: Phase 08 contract is still absent", async () => {
    await assertPinnedExportAbsent(PINNED);
  });
});
