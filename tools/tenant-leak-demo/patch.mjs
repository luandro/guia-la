// Deliberate-failure demo 1 (07-12, phase-07.md:204): remove the tenant
// predicate from one scoped query, on purpose, so the A/B suite must catch it.
// Pure text in, text out: the runner owns the file, the test keeps this honest.
//
// The anchor is the boat list's WHERE clause, which must stay unique in
// repository.ts: a second copy would make the patch ambiguous.
const ANCHOR = ".where(and(mine(boat), status && eq(boat.status, status)))";
const LEAKED = ".where(and(status && eq(boat.status, status)))";

/**
 * `source` with the tenant predicate removed from the boat list.
 * Throws unless the anchor occurs exactly once: no anchor means the demo
 * stopped reproducing, two mean it would patch the wrong query.
 */
export function applyLeak(source) {
  if (typeof source !== "string") throw new TypeError("source must be text");
  const occurrences = source.split(ANCHOR).length - 1;
  if (occurrences !== 1) {
    throw new Error(
      `expected exactly one anchor in repository.ts, found ${occurrences}`,
    );
  }
  return source.replace(ANCHOR, LEAKED);
}

export { ANCHOR, LEAKED };
