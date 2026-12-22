import { createTestD1 } from "@guia-la/testing/d1";
import { beforeEach, describe, expect, it } from "vitest";

import { applyMigrations } from "./migrate";

type D1 = ReturnType<typeof createTestD1>;

const NOW = Date.UTC(2026, 11, 6);
const PROV = {
  source: "synthetic",
  source_url: "https://example.invalid/s",
  checked_at: NOW,
  license: "CC-BY-4.0",
};
let db: D1;

async function run(sql: string, ...values: unknown[]) {
  return db
    .prepare(sql)
    .bind(...values)
    .run();
}

function insert(table: string, row: Record<string, unknown>) {
  const cols = Object.keys(row);
  return run(
    `INSERT INTO ${table} (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`,
    ...cols.map((c) => row[c]),
  );
}

const boat = (over: Record<string, unknown> = {}) =>
  insert("boat_schedules", {
    id: "b1",
    destination_id: "d1",
    route_from: "A",
    route_to: "B",
    operator: "Op",
    days_of_week: 31,
    departures: '["07:30"]',
    exceptions: "[]",
    valid_from: "2026-01-05",
    valid_until: "2026-12-20",
    status: "draft",
    ...PROV,
    ...over,
  });

const obs = (over: Record<string, unknown> = {}) =>
  insert("tide_observations", {
    id: "t1",
    destination_id: "d1",
    station_id: "st",
    source: "synthetic",
    fetched_at: NOW,
    valid_from: NOW,
    valid_until: NOW + 86_400_000,
    points: '[{"at":1796540000000,"height_m":2.4}]',
    ...over,
  });

const fetchStatus = (over: Record<string, unknown> = {}) =>
  insert("tide_fetch_status", {
    destination_id: "d1",
    source: "p",
    last_attempt_at: NOW,
    last_success_at: NOW,
    status: "ok",
    ...over,
  });

const service = (over: Record<string, unknown> = {}) =>
  insert("local_services", {
    id: "s1",
    destination_id: "d1",
    slug: "boatman",
    place_id: "p1",
    content: "{}",
    contact_phone: "+55 91 0000-0000",
    contact_consent: 1,
    publish_contact: 1,
    status: "draft",
    ...PROV,
    ...over,
  });

const guide = (id: string, dest: string, slug: string) =>
  insert("guides", {
    id,
    destination_id: dest,
    slug,
    content: "{}",
    status: "draft",
    ...PROV,
  });

const trail = (id: string, dest: string, slug: string) =>
  insert("trails", {
    id,
    destination_id: dest,
    slug,
    content: "{}",
    status: "draft",
    ...PROV,
  });

const without = (row: Record<string, unknown>, key: string) => ({
  ...row,
  [key]: null,
});

beforeEach(async () => {
  db = createTestD1();
  await applyMigrations(db);
  // Migrations are applied by wrangler, not inside a Worker invocation: the
  // rows each test writes start from a fresh 50-statement budget.
  db.resetInvocation();
  for (const d of ["d1", "d2"]) {
    await run(
      "INSERT INTO destinations (id, slug, name, default_locale, locales, time_zone) VALUES (?, ?, ?, 'pt-BR', '[\"pt-BR\"]', 'America/Belem')",
      d,
      d,
      d,
    );
    await run(
      "INSERT INTO categories (id, destination_id, label) VALUES ('beach', ?, '{}')",
      d,
    );
  }
  await insert("places", {
    id: "p1",
    destination_id: "d1",
    slug: "p1",
    category_id: "beach",
    lat: 0,
    lng: 0,
    content: "{}",
    status: "draft",
    ...PROV,
  });
  await insert("places", {
    id: "p2",
    destination_id: "d2",
    slug: "p2",
    category_id: "beach",
    lat: 0,
    lng: 0,
    content: "{}",
    status: "draft",
    ...PROV,
  });
});

describe("07-1b tenancy", () => {
  it("rejects a row without destination_id in every new table", async () => {
    const rows: [string, () => Promise<unknown>][] = [
      ["boat_schedules", () => boat({ destination_id: null })],
      ["tide_observations", () => obs({ destination_id: null })],
      ["tide_fetch_status", () => fetchStatus({ destination_id: null })],
      ["local_services", () => service({ destination_id: null })],
      [
        "guides",
        () =>
          insert("guides", {
            id: "g",
            slug: "g",
            content: "{}",
            status: "draft",
            ...PROV,
          }),
      ],
      [
        "trails",
        () =>
          insert("trails", {
            id: "t",
            slug: "t",
            content: "{}",
            status: "draft",
            ...PROV,
          }),
      ],
    ];
    for (const [table, add] of rows) {
      await expect(add(), table).rejects.toThrow(/NOT NULL/);
    }
  });

  it("every table except destinations and migrations_log has a NOT NULL destination_id", async () => {
    const tables = (
      (await db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
        )
        .all()) as { results: { name: string }[] }
    ).results.map((r) => r.name);
    expect(tables).toEqual(
      expect.arrayContaining([
        "boat_schedules",
        "tide_observations",
        "tide_fetch_status",
        "local_services",
        "guides",
        "trails",
      ]),
    );
    for (const table of tables) {
      if (table === "destinations" || table === "migrations_log") continue;
      const cols = (
        (await db
          .prepare('SELECT name, "notnull" AS nn FROM pragma_table_info(?)')
          .bind(table)
          .all()) as { results: { name: string; nn: number }[] }
      ).results;
      const col = cols.find((c) => c.name === "destination_id");
      expect(col?.nn, table + " destination_id NOT NULL").toBe(1);
    }
  });

  it("allows the same slug in two destinations, rejects a duplicate in one", async () => {
    await service({ id: "s1" });
    await expect(service({ id: "s2" })).rejects.toThrow(/UNIQUE/);
    await service({ id: "s3", destination_id: "d2", place_id: "p2" });
    await guide("g1", "d1", "x");
    await guide("g2", "d2", "x");
    await expect(guide("g3", "d1", "x")).rejects.toThrow(/UNIQUE/);
    await trail("t1", "d1", "x");
    await trail("t2", "d2", "x");
    await expect(trail("t3", "d1", "x")).rejects.toThrow(/UNIQUE/);
  });

  it("rejects a local service whose place belongs to another destination", async () => {
    await expect(service({ place_id: "p2" })).rejects.toThrow(/FOREIGN KEY/);
  });

  it("local_services requires provenance", async () => {
    await expect(service(without(PROV, "license"))).rejects.toThrow(/NOT NULL/);
  });
});

describe("07-1b checks", () => {
  it("shows a contact only with consent, in any status", async () => {
    for (const status of ["draft", "published"]) {
      await expect(
        service({ id: "x" + status, slug: status, status, contact_consent: 0 }),
      ).rejects.toThrow(/CHECK/);
    }
    await service({
      id: "s8",
      slug: "a",
      status: "published",
      publish_contact: 0,
    });
    await service({ id: "s9", slug: "b", status: "published" });
    await service({
      id: "s7",
      slug: "c",
      contact_consent: 0,
      publish_contact: 0,
    });
  });

  it("boat schedules need non-empty route and operator, one schedule per route, operator and start", async () => {
    for (const col of ["route_from", "route_to", "operator"]) {
      await expect(boat({ [col]: "  " })).rejects.toThrow(/CHECK/);
    }
    await boat();
    await expect(boat({ id: "b2" })).rejects.toThrow(/UNIQUE/);
    await boat({ id: "b3", valid_from: "2026-02-01" });
    await boat({ id: "b4", destination_id: "d2" });
  });

  it("tide points must be a non-empty array of objects", async () => {
    await expect(obs({ points: "[]" })).rejects.toThrow(/CHECK/);
    await expect(obs({ points: "[1]" })).rejects.toThrow(/CHECK/);
    await expect(obs({ points: "[null]" })).rejects.toThrow(/CHECK/);
    await expect(obs({ points: '["{}"]' })).rejects.toThrow(/CHECK/);
  });

  it("one tide series per destination, station and window start, whatever the source", async () => {
    await obs();
    await expect(obs({ id: "t2", source: "other" })).rejects.toThrow(/UNIQUE/);
    await obs({ id: "t3", destination_id: "d2" });
    await obs({ id: "t4", valid_from: NOW + 1 });
  });

  it("fetch status: last success never after the last attempt; ok means the last attempt succeeded", async () => {
    await expect(
      fetchStatus({ status: "stale", last_success_at: NOW + 1 }),
    ).rejects.toThrow(/CHECK/);
    await expect(
      fetchStatus({ source: "u", status: "ok", last_success_at: NOW - 1 }),
    ).rejects.toThrow(/CHECK/);
    await fetchStatus({
      source: "v",
      status: "stale",
      last_success_at: NOW - 1,
    });
  });

  it("rejects a boat schedule whose valid_until precedes valid_from", async () => {
    await expect(
      boat({ valid_from: "2026-12-20", valid_until: "2026-01-05" }),
    ).rejects.toThrow(/CHECK/);
    await boat({ valid_from: "2026-05-01", valid_until: "2026-05-01" });
  });

  it("rejects a boat schedule with a bad date, mask or JSON", async () => {
    await expect(boat({ valid_from: "2026-02-30" })).rejects.toThrow(/CHECK/);
    await expect(boat({ days_of_week: 0 })).rejects.toThrow(/CHECK/);
    await expect(boat({ days_of_week: 128 })).rejects.toThrow(/CHECK/);
    await expect(boat({ departures: "{}" })).rejects.toThrow(/CHECK/);
    await expect(boat({ exceptions: "nope" })).rejects.toThrow(/CHECK/);
  });

  it("rejects a tide observation window that ends before it starts", async () => {
    await expect(
      obs({ valid_from: NOW, valid_until: NOW - 1 }),
    ).rejects.toThrow(/CHECK/);
    await expect(obs({ fetched_at: "soon" })).rejects.toThrow(/CHECK/);
    await expect(obs({ points: "{}" })).rejects.toThrow(/CHECK/);
    await obs();
  });

  it("tide_fetch_status rejects an unknown status and holds no tide values", async () => {
    await expect(fetchStatus({ status: "great" })).rejects.toThrow(/CHECK/);
    await expect(
      fetchStatus({ source: "q", status: "failed", failure_reason: null }),
    ).rejects.toThrow(/CHECK/);
    await expect(
      fetchStatus({ source: "r", status: "ok", last_success_at: null }),
    ).rejects.toThrow(/CHECK/);
    await fetchStatus({
      source: "s",
      status: "failed",
      last_success_at: null,
      failure_reason: "timeout",
    });
    await fetchStatus({ source: "t", status: "stale" });
    await expect(fetchStatus()).resolves.toBeDefined();
    await expect(fetchStatus()).rejects.toThrow(/UNIQUE|PRIMARY/);
    const cols = (
      (await db
        .prepare("SELECT name FROM pragma_table_info('tide_fetch_status')")
        .all()) as { results: { name: string }[] }
    ).results.map((c) => c.name);
    expect(cols.sort()).toEqual([
      "destination_id",
      "failure_reason",
      "last_attempt_at",
      "last_success_at",
      "source",
      "status",
    ]);
  });
});

describe("07-1b source_url needs a real host (mirrors the 0000 table in round2.test.ts)", () => {
  const withUrl = (source_url: string) => ({ ...PROV, source_url });
  const cases = [
    [
      "guides",
      (u: string) =>
        insert("guides", {
          id: "gu",
          destination_id: "d1",
          slug: "gu",
          content: "{}",
          status: "draft",
          ...withUrl(u),
        }),
    ],
    [
      "local_services",
      (u: string) => service({ id: "su", slug: "su", ...withUrl(u) }),
    ],
    [
      "trails",
      (u: string) =>
        insert("trails", {
          id: "tu",
          destination_id: "d1",
          slug: "tu",
          content: "{}",
          status: "draft",
          ...withUrl(u),
        }),
    ],
    ["boat_schedules", (u: string) => boat({ id: "bu", ...withUrl(u) })],
  ] as const;

  it.each(cases)(
    "%s: source_url needs a host after the scheme",
    async (_n, ins) => {
      for (const bad of ["https://", "http://"]) {
        await expect(ins(bad), bad).rejects.toThrow(/CHECK/);
      }
      await ins("https://h");
    },
  );

  it.each(cases)(
    "%s: source_url host must be real and the scheme is case-insensitive",
    async (_n, ins) => {
      for (const bad of [
        "https://?",
        "http://?x",
        "https://#f",
        "https:///p",
      ]) {
        await expect(ins(bad), bad).rejects.toThrow(/CHECK/);
      }
      await ins("HTTPS://example.org");
    },
  );

  it.each(cases)(
    "%s: source_url authority must hold a host after userinfo (mirrors hardening.test.ts)",
    async (n, ins) => {
      for (const bad of [
        "https://:443",
        "https://:443/x",
        "https://@?x",
        "https://@",
        "https://user@",
        "https://user:pw@:80/x",
        "https://a@b@c",
        "https:///x",
        "https://-x.invalid",
        "http://.invalid",
        "http://:",
        "https://[",
      ]) {
        await expect(ins(bad), bad).rejects.toThrow(/CHECK/);
      }
      for (const good of [
        "Http://Example.org/path",
        "https://example.org:8443/x",
        "https://user@example.org",
        "https://@host.invalid",
        "https://user:pw@example.org:81/x",
        "https://[::1]",
        "https://[::1]:8080/x",
        "https://example.org?x=1",
        "https://example.org#frag",
        "https://127.0.0.1:80",
        "https://1.invalid",
      ]) {
        await run(`DELETE FROM ${n}`);
        await ins(good);
      }
    },
  );

  it.each(cases)(
    "%s: source_url rejects empty bracketed hosts, accepts IDN and percent-encoded hosts (mirrors hardening.test.ts)",
    async (n, ins) => {
      for (const bad of [
        "https://[]:443",
        "https://user@[]",
        "https://[]",
        "https:// :443",
        "https://user@ ",
        "https://[]]:443",
        "https://[localhost]",
        "https://[::1]x",
      ]) {
        await expect(ins(bad), bad).rejects.toThrow(/CHECK/);
      }
      for (const good of [
        "https://" + String.fromCodePoint(0xe9) + "xample.org",
        "https://%65xample.org",
        "https://[2001:db8::1]:443/x",
        "https://[2001:DB8::1]",
        // Owner ruling 2026-12-08: spaces in userinfo and trailing space pass.
        "https://user name@example.org",
        "https://example.org ",
      ]) {
        await run(`DELETE FROM ${n}`);
        await ins(good);
      }
    },
  );
});
