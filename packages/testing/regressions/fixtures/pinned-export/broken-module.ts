/**
 * Pinned-export self-test fixture: a module that exists but fails to load.
 *
 * The absence guard must re-throw this instead of reporting the pinned export
 * as absent. A real Phase 08 module can fail the same way on a syntax error or
 * a missing internal dependency; mistaking that for "not written yet" would
 * keep the trap green while the contract is broken.
 */
throw new Error("pinned-export fixture: module exists but fails to load");
