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
    points: '[{"at":"2026-12-06T03:10","heightM":2.4,"kind":"high"}]',
    ...over,
  });

const fetchStatus = (over: Record<string, unknown> = {}) =>
  insert("tide_fetch_status", {
    destination_id: "d1",
    provider: "p",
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
  it("rejects a published local service without both consent flags", async () => {
    await expect(
      service({ status: "published", contact_consent: 0 }),
    ).rejects.toThrow(/CHECK/);
    await expect(
      service({ status: "published", publish_contact: 0 }),
    ).rejects.toThrow(/CHECK/);
    await service({ status: "draft", contact_consent: 0, publish_contact: 0 });
    await service({ id: "s9", slug: "ok", status: "published" });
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
      fetchStatus({ provider: "q", status: "failed", failure_reason: null }),
    ).rejects.toThrow(/CHECK/);
    await expect(
      fetchStatus({ provider: "r", status: "ok", last_success_at: null }),
    ).rejects.toThrow(/CHECK/);
    await fetchStatus({
      provider: "s",
      status: "failed",
      last_success_at: null,
      failure_reason: "timeout",
    });
    await fetchStatus({ provider: "t", status: "stale" });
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
      "provider",
      "status",
    ]);
  });
});
