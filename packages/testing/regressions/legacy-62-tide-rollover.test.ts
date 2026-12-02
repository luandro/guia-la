import { describe, it } from "vitest";

import { assertPinnedExportAbsent } from "./support/pinned-export";

/**
 * Trap `legacy-62-tide-rollover` (legacy issue #62) — PENDING.
 *
 * Failure class: a tide lookup computes the date key in UTC, so after 21:00
 * local (UTC-3) it shows the next day's tide. The behaviour needs Phase 08's
 * pure tide function, which does not exist yet.
 *
 * Two entries, never a skip:
 * 1. `it.todo` declares the unstarted behaviour test.
 * 2. The absence guard passes while the Phase 08 contract is missing and
 *    fails loudly the moment it appears, forcing activation.
 *
 * The pinned contract is fixed by docs/quality/traps.md:
 * `resolveTideDay` in `packages/core/src/tides.ts`, re-exported by
 * `@guia-la/core`.
 */

const PINNED = {
  trapId: "legacy-62-tide-rollover",
  source: new URL("../../core/src/tides.ts", import.meta.url),
  exportName: "resolveTideDay",
} as const;

describe("legacy-62-tide-rollover (#62: UTC date key shows the wrong tide day after 21:00 local)", () => {
  it.todo(
    "legacy-62-tide-rollover — activate when the Phase 08 tide function exists",
  );

  it("legacy-62-tide-rollover: Phase 08 contract is still absent", async () => {
    await assertPinnedExportAbsent(PINNED);
  });
});
