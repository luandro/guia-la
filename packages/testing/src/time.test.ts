import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  BELEM_MAX_YEAR,
  BELEM_MIN_YEAR,
  belemDateKey,
  belemInstant,
  belemParts,
} from "./belem";
import { useBelemClock, withBelemClock } from "./time";

const BELEM_TS = fileURLToPath(new URL("./belem.ts", import.meta.url));

afterEach(() => {
  vi.useRealTimers();
});

describe("belemInstant", () => {
  it("maps a late-evening local wall time to the next UTC day", () => {
    const instant = belemInstant("2026-12-31T21:30");
    // 21:30 in UTC-3 is 00:30 UTC on 1 January.
    expect(instant.toISOString()).toBe("2027-01-01T00:30:00.000Z");
  });

  it("maps an early-morning local wall time to the same UTC day", () => {
    const instant = belemInstant("2027-01-01T00:30");
    expect(instant.toISOString()).toBe("2027-01-01T03:30:00.000Z");
  });

  it("rejects a malformed wall time instead of guessing", () => {
    expect(() => belemInstant("31/12/2026 21:30")).toThrow(
      /expected YYYY-MM-DDTHH:mm/,
    );
  });

  it("rejects an impossible calendar date", () => {
    expect(() => belemInstant("2026-02-30T12:00")).toThrow(
      /not a real calendar date/,
    );
  });

  it("supports only 1990-2999, where Belem has no offset changes", () => {
    // Belem's last offset change was the end of DST in 1989; from 1990 the zone
    // is UTC-3 all year, so every accepted wall time is unambiguous. Documented
    // as a range rather than resolved case by case.
    expect(BELEM_MIN_YEAR).toBe(1990);
    expect(BELEM_MAX_YEAR).toBe(2999);
  });

  it("rejects a year before the documented 1990-2999 range", () => {
    expect(() => belemInstant("0099-01-01T00:00")).toThrow(/1990-2999/);
    expect(() => belemInstant("1899-12-31T23:59")).toThrow(/1990-2999/);
    expect(() => belemInstant("1989-12-31T23:59")).toThrow(/1990-2999/);
  });

  it("rejects a year above the documented 1990-2999 range", () => {
    expect(() => belemInstant("3000-01-01T00:00")).toThrow(/1990-2999/);
  });

  it("accepts both edges of the supported range", () => {
    expect(belemInstant("1990-01-01T00:00").toISOString()).toBe(
      "1990-01-01T03:00:00.000Z",
    );
    expect(belemInstant("2999-12-31T23:59").toISOString()).toBe(
      "3000-01-01T02:59:00.000Z",
    );
  });

  it("keeps a constant -03:00 offset across the supported range", () => {
    // Sample dates spread across 1990-2999, including the leap day and the
    // southern-hemisphere summer. Intl is the source of truth, not a literal
    // offset: the round-trip through belemParts must give the wall time back.
    const samples = [
      { wall: "1990-01-01T00:00", parts: [1990, 1, 1, 0, 0] },
      { wall: "1990-06-15T12:00", parts: [1990, 6, 15, 12, 0] },
      { wall: "1995-10-15T12:00", parts: [1995, 10, 15, 12, 0] },
      { wall: "2000-02-29T12:00", parts: [2000, 2, 29, 12, 0] },
      { wall: "2010-11-30T12:00", parts: [2010, 11, 30, 12, 0] },
      { wall: "2018-12-31T23:59", parts: [2018, 12, 31, 23, 59] },
      { wall: "2026-12-31T21:30", parts: [2026, 12, 31, 21, 30] },
      { wall: "2500-01-01T00:00", parts: [2500, 1, 1, 0, 0] },
      { wall: "2999-12-31T23:59", parts: [2999, 12, 31, 23, 59] },
    ] as const;

    for (const { wall, parts } of samples) {
      const [year, month, day, hour, minute] = parts;
      const instant = belemInstant(wall);
      expect(belemParts(instant)).toEqual({
        year,
        month,
        day,
        hour,
        minute,
      });
      const wallAsUtc = Date.UTC(year, month - 1, day, hour, minute);
      // Wall time minus UTC is -03:00.
      expect(wallAsUtc - instant.getTime()).toBe(-3 * 60 * 60 * 1_000);
    }
  });

  it("rejects a historical DST gap as out of range, not as a gap", () => {
    // Belem skipped 1949-12-01T00:00-00:59 when DST began, but 1949 is outside
    // 1990-2999: the documented answer is the range error.
    expect(() => belemInstant("1949-12-01T00:30")).toThrow(/1990-2999/);
  });
});

describe("belemDateKey", () => {
  it("keeps 21:30 on 31 December in the local day, not the UTC day", () => {
    const instant = belemInstant("2026-12-31T21:30");
    expect(instant.toISOString().slice(0, 10)).toBe("2027-01-01");
    expect(belemDateKey(instant)).toBe("2026-12-31");
  });

  it("keeps 00:30 on 1 January 2027 in that local day", () => {
    expect(belemDateKey(belemInstant("2027-01-01T00:30"))).toBe("2027-01-01");
  });

  it("formats any instant in America/Belem", () => {
    // 2026-12-31T23:00Z is still 20:00 on 31 December in Belem.
    expect(belemDateKey(new Date("2026-12-31T23:00:00.000Z"))).toBe(
      "2026-12-31",
    );
    expect(belemParts(new Date("2027-01-01T03:30:00.000Z"))).toEqual({
      year: 2027,
      month: 1,
      day: 1,
      hour: 0,
      minute: 30,
    });
  });

  it("rejects an invalid Date", () => {
    expect(() => belemDateKey(new Date(Number.NaN))).toThrow(/invalid Date/);
  });
});

describe("withBelemClock", () => {
  it("pins Date.now to the instant while the callback runs", async () => {
    const instant = belemInstant("2026-12-31T21:30");
    const seen = await withBelemClock("2026-12-31T21:30", () => {
      expect(vi.isFakeTimers()).toBe(true);
      return new Date().getTime();
    });
    expect(seen).toBe(instant.getTime());
    expect(vi.isFakeTimers()).toBe(false);
  });

  it("restores real timers when the callback throws", async () => {
    await expect(
      withBelemClock("2027-01-01T00:30", () => {
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(vi.isFakeTimers()).toBe(false);
  });

  it("restores real timers when the callback rejects asynchronously", async () => {
    await expect(
      withBelemClock("2027-01-01T00:30", async () => {
        await Promise.resolve();
        throw new Error("async boom");
      }),
    ).rejects.toThrow("async boom");
    expect(vi.isFakeTimers()).toBe(false);
  });

  it("lets the callback advance fake time", async () => {
    const result = await withBelemClock("2026-12-31T21:30", async () => {
      await vi.advanceTimersByTimeAsync(90_000);
      return new Date().toISOString();
    });
    expect(result).toBe("2027-01-01T00:31:30.000Z");
  });

  it("refuses to replace an already-installed fake clock", async () => {
    // Failure class served: a suite that installed its own Vitest fake clock
    // (say, to control a debounce) and then calls withBelemClock; installing a
    // second clock silently discards the caller's pinned time. Both helpers
    // must fail loudly with the same message instead.
    vi.useFakeTimers({ now: 1_234 });

    let caught: unknown;
    try {
      await withBelemClock("2026-12-31T21:30", () => "ran");
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).message).toMatch(/fake timers are already active/);
    // The caller's clock survives: the refused call replaced nothing and did
    // not fall back to real timers.
    expect(vi.isFakeTimers()).toBe(true);
    expect(Date.now()).toBe(1_234);
  });
});

describe("useBelemClock", () => {
  it("installs fake timers and returns the restore function", () => {
    const restore = useBelemClock("2026-12-31T21:30");
    expect(vi.isFakeTimers()).toBe(true);
    expect(Date.now()).toBe(belemInstant("2026-12-31T21:30").getTime());
    restore();
    expect(vi.isFakeTimers()).toBe(false);
  });

  it("refuses to replace an already-installed fake clock", () => {
    // Same contract as withBelemClock: throwing keeps the caller's clock, while
    // installing ours would silently move their pinned time.
    vi.useFakeTimers({ now: 1_234 });

    expect(() => useBelemClock("2026-12-31T21:30")).toThrow(
      /fake timers are already active/,
    );
    expect(vi.isFakeTimers()).toBe(true);
    expect(Date.now()).toBe(1_234);
  });
});

describe("host timezone independence", () => {
  it("computes the Belem year boundary under a Tokyo host TZ", () => {
    const script = `
      import { belemInstant, belemDateKey } from ${JSON.stringify(BELEM_TS)};
      const instant = belemInstant("2026-12-31T21:30");
      process.stdout.write(JSON.stringify({
        utc: instant.toISOString(),
        key: belemDateKey(instant),
        hostZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      }));
    `;
    const stdout = execFileSync(
      process.execPath,
      ["--no-warnings", "--input-type=module", "-e", script],
      {
        env: { ...process.env, TZ: "Asia/Tokyo" },
        encoding: "utf8",
      },
    );
    expect(JSON.parse(stdout)).toEqual({
      utc: "2027-01-01T00:30:00.000Z",
      key: "2026-12-31",
      hostZone: "Asia/Tokyo",
    });
  });
});
