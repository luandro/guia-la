import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it, vi } from "vitest";

import { belemDateKey, belemInstant, belemParts } from "./belem";
import { useBelemClock, withBelemClock } from "./index";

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

  it("lets the callback advance fake time", async () => {
    const result = await withBelemClock("2026-12-31T21:30", async () => {
      await vi.advanceTimersByTimeAsync(90_000);
      return new Date().toISOString();
    });
    expect(result).toBe("2027-01-01T00:31:30.000Z");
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
