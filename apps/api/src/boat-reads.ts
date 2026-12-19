// Published boat-schedule reads shared by the boat routes (07-4b, 08-3a):
// bounded paging, malformed rows dropped and logged, record provenance kept
// beside each parsed schedule.
import type { Provenance } from "./boat-schedules";
import { parseSchedule } from "./boats";
import type { Schedule } from "./boats";
import type { Scope } from "./context";

/**
 * Hard cap: MAX_PAGES pages of PAGE rows (1000 schedules) per destination.
 * Past the cap the answer is data_available: false (schedule_invalid), never
 * a list built from the first 1000 rows.
 */
const MAX_PAGES = 10;
const PAGE = 100;

/**
 * The provenance columns of a stored row, or null when any is missing or not
 * of its column's type: a departure is never sent with partial provenance.
 */
export function provenanceOf(row: unknown): Provenance | null {
  if (typeof row !== "object" || row === null) return null;
  const r = row as Record<string, unknown>;
  const { source, sourceUrl, checkedAt, license } = r;
  if (
    typeof source !== "string" ||
    typeof sourceUrl !== "string" ||
    typeof license !== "string" ||
    !(checkedAt instanceof Date) ||
    Number.isNaN(checkedAt.getTime())
  ) {
    return null;
  }
  return {
    source,
    source_url: sourceUrl,
    checked_at: checkedAt.toISOString(),
    license,
  };
}

export async function publishedSchedules(scope: Scope): Promise<{
  rows: number;
  schedules: Schedule[];
  provenance: Map<string, Provenance>;
  truncated: boolean;
}> {
  const schedules: Schedule[] = [];
  const provenance = new Map<string, Provenance>();
  let rows = 0;
  // One page past the cap is read only to learn whether rows remain.
  for (let page = 0; page <= MAX_PAGES; page++) {
    const batch = await scope.repo.boatSchedules.list({
      status: "published",
      limit: PAGE,
      offset: page * PAGE,
    });
    if (page === MAX_PAGES) {
      if (batch.length === 0) break;
      console.error("response truncated", {
        category: "truncated",
        kind: "boat_schedule",
      });
      return { rows, schedules, provenance, truncated: true };
    }
    rows += batch.length;
    for (const row of batch) {
      const s = parseSchedule(row);
      const p = provenanceOf(row);
      if (p !== null && s !== null) provenance.set(s.id, p);
      if (s === null) {
        console.error("response row dropped", {
          category: "contract_violation",
          kind: "boat_schedule",
        });
      } else schedules.push(s);
    }
    if (batch.length < PAGE) break;
  }
  return { rows, schedules, provenance, truncated: false };
}
