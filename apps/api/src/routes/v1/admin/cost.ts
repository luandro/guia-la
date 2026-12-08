// GET /v1/admin/destinations/:slug/cost (07-12): what this destination's own
// requests cost, from the isolate's in-memory ledger. An admin of the path's
// destination only; the numbers are never another destination's (the ledger
// is read under the owner the path resolved to).
import { OPERATIONS, adminCostDataSchema } from "@guia-la/contracts";
import type { AdminCostRow } from "@guia-la/contracts";
import { utcDay } from "@guia-la/db";
import { Hono } from "hono";

import type { ApiEnv } from "../../../app";
import { repoOf } from "../../../context";
import { fail, ok } from "../../../envelope";
import { requireRole } from "../../../middleware/auth";
import { cache } from "../../../middleware/cache";
import { parseQuery } from "../../../query";
import { metaOf, scopeFor } from "./shared";

const DAY_MS = 86_400_000;

/** The UTC day `offset` days from a validated day. */
const dayPlus = (day: string, offset: number): string =>
  utcDay(new Date(Date.parse(day + "T00:00:00.000Z") + offset * DAY_MS));

/** The default window: the six days before `to`, and `to` itself. */
const DEFAULT_DAYS = 7;

export function adminCostRoutes() {
  const r = new Hono<ApiEnv>();
  r.get(
    "/destinations/:slug/cost",
    cache("private-no-store"),
    // The report is per destination: an editor is not enough.
    requireRole("admin"),
    async (c) => {
      const params = OPERATIONS.getAdminCost.params.safeParse(c.req.param());
      if (!params.success) return fail(c, 400, "bad_request");
      const query = parseQuery(c, OPERATIONS.getAdminCost.query);
      if (query === null || !query.ok) return fail(c, 400, "bad_request");
      const scope = await scopeFor(c, params.data.slug);
      const to = query.data.to ?? utcDay(c.get("now")());
      const from = query.data.from ?? dayPlus(to, -(DEFAULT_DAYS - 1));
      let rows;
      try {
        rows = await scope.repo.cost.days({ from, to });
      } catch (error) {
        // The ledger's own validation: an impossible range is the caller's.
        if (error instanceof RangeError) return fail(c, 400, "bad_request");
        throw error;
      }
      const wire: AdminCostRow[] = rows.map((row) => ({
        day: row.day,
        route: row.route,
        requests: row.requests,
        queries: row.queries,
        rows_read: row.rowsRead,
        rows_written: row.rowsWritten,
      }));
      const totals = wire.reduce(
        (sum, row) => ({
          requests: sum.requests + row.requests,
          queries: sum.queries + row.queries,
          rows_read: sum.rows_read + row.rows_read,
          rows_written: sum.rows_written + row.rows_written,
        }),
        { requests: 0, queries: 0, rows_read: 0, rows_written: 0 },
      );
      const data = adminCostDataSchema.safeParse({
        scope: "isolate",
        collecting_since: repoOf(c).costSince()?.toISOString() ?? null,
        from,
        to,
        rows: wire,
        totals,
      });
      if (!data.success) {
        console.error("response dropped", {
          category: "contract_violation",
          kind: "admin_cost",
        });
        return fail(c, 500, "internal_error");
      }
      return ok(c, data.data, { ...metaOf(scope), source: "isolate" });
    },
  );
  return r;
}
