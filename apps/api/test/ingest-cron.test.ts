// The ingest cron (07-9): one UTC expression that fires at the chosen local
// time every day, proved over five years, and a DST zone refused.
import { describe, expect, it } from "vitest";

import { localParts } from "../src/boats";
import {
  dailyFireTimes,
  dailyUtcCron,
  TIDE_INGEST_CRON,
  TIDE_INGEST_LOCAL,
} from "../src/ingest/cron";

describe("tide ingest cron", () => {
  it('TIDE_INGEST_CRON is "0 3 * * *"', () => {
    expect(TIDE_INGEST_LOCAL).toEqual({ zone: "America/Belem", time: "00:00" });
    expect(TIDE_INGEST_CRON).toBe("0 3 * * *");
  });

  it("TIDE_INGEST_CRON is what dailyUtcCron computes for the configured time", () => {
    expect(dailyUtcCron(TIDE_INGEST_LOCAL, 2026, 2030)).toBe(TIDE_INGEST_CRON);
  });

  it("every fire time over 2026-01-01..2030-12-31 reads 00:00 in America/Belem", () => {
    const days = Math.round(
      (Date.UTC(2031, 0, 1) - Date.UTC(2026, 0, 1)) / 86_400_000,
    );
    const fires = dailyFireTimes(TIDE_INGEST_CRON, "2026-01-01", days);
    expect(fires).toHaveLength(days);
    for (const fire of fires) {
      expect(localParts(fire, "America/Belem").time).toBe("00:00");
    }
  });

  it("dailyUtcCron throws for a DST zone (Europe/Lisbon)", () => {
    expect(() =>
      dailyUtcCron({ zone: "Europe/Lisbon", time: "00:00" }, 2026, 2030),
    ).toThrow(RangeError);
  });
});
