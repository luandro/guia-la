import { expect, it } from "vitest";

import { createTestD1 } from "./d1";

// Real workerd D1 rejects batch([]) with this text (tools/d1-parity probe,
// miniflare 4.20260730.0); the stand-in matches it.
it("an empty batch fails with the D1 message", async () => {
  await expect(createTestD1().batch([])).rejects.toThrow(
    /No SQL statements detected\./,
  );
});
