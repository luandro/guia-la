const MAX_TIMEOUT_MS = 600_000;

/**
 * Reads VITEST_TEST_TIMEOUT_MS for slow machines. Unset or empty keeps the
 * base; a whole number from 1 to 600000 raises it (never lowers it); anything
 * else throws.
 */
export function testTimeoutFrom(
  env: Record<string, string | undefined>,
  base: number,
): number {
  const raw = env.VITEST_TEST_TIMEOUT_MS;
  if (raw === undefined || raw === "") return base;
  if (!/^\d+$/.test(raw)) {
    throw new Error(
      `VITEST_TEST_TIMEOUT_MS must be a whole number of milliseconds from 1 to ${MAX_TIMEOUT_MS}; got ${JSON.stringify(raw)}`,
    );
  }
  const value = Number(raw);
  if (value < 1 || value > MAX_TIMEOUT_MS) {
    throw new Error(
      `VITEST_TEST_TIMEOUT_MS must be a whole number of milliseconds from 1 to ${MAX_TIMEOUT_MS}; got ${JSON.stringify(raw)}`,
    );
  }
  return Math.max(base, value);
}
