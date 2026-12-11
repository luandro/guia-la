// Test-only preload: pins the clock of a spawned CLI process.
// Loaded only by tests through `node --import`, never by production code.
// The instant comes from FIXED_CLOCK_NOW so the test keeps one source of truth.
const pinned = process.env.FIXED_CLOCK_NOW;
if (!pinned) throw new Error("fixed-clock: FIXED_CLOCK_NOW is required");
const fixed = new Date(pinned);
if (Number.isNaN(fixed.getTime())) {
  throw new Error("fixed-clock: FIXED_CLOCK_NOW is not a date: " + pinned);
}

const RealDate = globalThis.Date;

// A subclass, not a plain function: `instanceof Date`, Date.parse and Date.UTC
// keep working, while `new Date()` and Date.now() return the fixed instant.
class FixedDate extends RealDate {
  constructor(...args) {
    super(...(args.length === 0 ? [fixed.getTime()] : args));
  }
  static now() {
    return fixed.getTime();
  }
}

globalThis.Date = FixedDate;
