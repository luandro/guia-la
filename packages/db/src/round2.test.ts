import {
  cpSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createTestD1 } from "@guia-la/testing/d1";
import { beforeEach, describe, expect, it } from "vitest";

import { applyMigrations, MIGRATIONS_DIR } from "./migrate";

const NOW = Date.UTC(2026, 11, 6);
let db: ReturnType<typeof createTestD1>;
const run = (sql: string, ...v: unknown[]) =>
  db
    .prepare(sql)
    .bind(...v)
    .run();
const names = async (d = db) =>
  (
    (await d
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY name",
      )
      .all()) as { results: { name: string }[] }
  ).results.map((r) => r.name);

const LOG =
  "CREATE TABLE migrations_log (id integer PRIMARY KEY AUTOINCREMENT NOT NULL, name text NOT NULL UNIQUE, hash text NOT NULL, applied_at integer NOT NULL);";
const BP = "\n--> statement-breakpoint\n";

describe("applyMigrations is atomic per file", () => {
  it("a failing statement leaves no tables and no log row; a retry applies cleanly", async () => {
    const dir = mkdtempSync(join(tmpdir(), "atomic-"));
    const file = join(dir, "0000_a.sql");
    writeFileSync(
      file,
      [LOG, "CREATE TABLE a (x);", "CREATE TABLE a (y);"].join(BP),
    );
    const fresh = createTestD1();
    await expect(applyMigrations(fresh, dir)).rejects.toThrow(
      /already exists/i,
    );
    expect(await names(fresh)).toEqual([]);
    writeFileSync(file, [LOG, "CREATE TABLE a (x);"].join(BP));
    await applyMigrations(fresh, dir);
    expect(await names(fresh)).toEqual(["a", "migrations_log"]);
  });

  it("a later file that fails keeps the earlier files and records only them", async () => {
    const dir = mkdtempSync(join(tmpdir(), "atomic-"));
    cpSync(MIGRATIONS_DIR, dir, { recursive: true });
    const bad = join(dir, "0099_bad.sql");
    const existing = readdirSync(MIGRATIONS_DIR).filter((f) =>
      f.endsWith(".sql"),
    ).length;
    writeFileSync(
      bad,
      ["CREATE TABLE b (x);", "INSERT INTO nope VALUES (1);"].join(BP),
    );
    const d = createTestD1();
    await expect(applyMigrations(d, dir)).rejects.toThrow(/no such table/i);
    expect(await names(d)).not.toContain("b");
    const log = () => d.prepare("SELECT name FROM migrations_log").all();
    expect(((await log()) as { results: unknown[] }).results).toHaveLength(
      existing,
    );
    writeFileSync(bad, "CREATE TABLE b (x);");
    await applyMigrations(d, dir);
    expect(await names(d)).toContain("b");
    expect(((await log()) as { results: unknown[] }).results).toHaveLength(
      existing + 1,
    );
  });
});

describe("round 2 column rules", () => {
  beforeEach(async () => {
    db = createTestD1();
    await applyMigrations(db);
    await run(
      "INSERT INTO destinations (id, slug, name, default_locale, locales, time_zone) VALUES ('d', 'd', 'D', 'pt-BR', '[\"pt-BR\"]', 'America/Belem')",
    );
    await run(
      "INSERT INTO categories (id, destination_id, label) VALUES ('beach', 'd', '{}')",
    );
    await run(
      "INSERT INTO places (id, destination_id, slug, category_id, lat, lng, content, source, source_url, checked_at, license) VALUES ('p', 'd', 'p', 'beach', 0, 0, '{}', 's', 'https://x.invalid', ?, 'CC0')",
      NOW,
    );
  });

  const place = (url: string) =>
    run(
      "INSERT INTO places (id, destination_id, slug, category_id, lat, lng, content, source, source_url, checked_at, license) VALUES ('q', 'd', 'q', 'beach', 0, 0, '{}', 's', ?, ?, 'CC0')",
      url,
      NOW,
    );
  const media = (url: string) =>
    run(
      "INSERT INTO media (id, destination_id, place_id, storage_key, attribution, rights_note, alt, source, source_url, checked_at, license) VALUES ('mq', 'd', 'p', 'k', 'a', 'n', '{}', 's', ?, ?, 'CC0')",
      url,
      NOW,
    );
  const audit = (url: string, editor = "e@x.invalid", source = "s") =>
    run(
      "INSERT INTO content_audit (destination_id, source, source_url, checked_at, editor, entity_type, entity_id, action, occurred_at) VALUES ('d', ?, ?, ?, ?, 'place', 'p', 'update', ?)",
      source,
      url,
      NOW,
      editor,
      NOW,
    );

  it.each([
    ["places", place],
    ["media", media],
    ["content_audit", audit],
  ] as const)(
    "%s: source_url needs a host after the scheme",
    async (_n, insert) => {
      for (const bad of ["https://", "http://"]) {
        await expect(insert(bad), bad).rejects.toThrow(/CHECK/);
      }
      await insert("https://h");
    },
  );

  it.each([
    ["places", place],
    ["media", media],
    ["content_audit", audit],
  ] as const)(
    "%s: source_url host must be real and the scheme is case-insensitive",
    async (_n, insert) => {
      for (const bad of [
        "https://?",
        "http://?x",
        "https://#f",
        "https:///p",
      ]) {
        await expect(insert(bad), bad).rejects.toThrow(/CHECK/);
      }
      await insert("HTTPS://example.org");
    },
  );

  it("content_audit rejects an empty editor or source", async () => {
    for (const bad of ["", "   "]) {
      await expect(audit("https://h", bad), "editor").rejects.toThrow(/CHECK/);
      await expect(
        audit("https://h", "e@x.invalid", bad),
        "source",
      ).rejects.toThrow(/CHECK/);
    }
  });

  it("content_audit has nullable route, before_summary and after_summary", async () => {
    await audit("https://h");
    await run(
      "INSERT INTO content_audit (destination_id, source, source_url, checked_at, editor, entity_type, entity_id, action, occurred_at, route, before_summary, after_summary) VALUES ('d', 's', 'https://h', ?, 'e@x.invalid', 'place', 'p', 'update', ?, 'PATCH /v1/admin/x', 'old', 'new')",
      NOW,
      NOW,
    );
  });

  it("places lat and lng must be numbers inside their ranges", async () => {
    const at = (lat: unknown, lng: unknown) =>
      run("UPDATE places SET lat = ?, lng = ? WHERE id = 'p'", lat, lng);
    for (const [lat, lng] of [
      ["abc", 0],
      [999, 0],
      [-91, 0],
      [0, "abc"],
      [0, 181],
      [0, -181],
    ]) {
      await expect(at(lat, lng), lat + "," + lng).rejects.toThrow(/CHECK/);
    }
    await at(90, -180);
    await at(-1.2, -48.6);
  });
});

describe("the migration runner is test-only", () => {
  it("is exported as ./test-migrate, not ./migrate", () => {
    const pkg = JSON.parse(
      readFileSync(join(import.meta.dirname, "../package.json"), "utf8"),
    ) as {
      exports: Record<string, string>;
    };
    expect(Object.keys(pkg.exports)).toEqual([
      ".",
      "./test-migrate",
      "./test-support",
    ]);
  });
  it("no production source imports @guia-la/testing or the runner", () => {
    const src = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? src(join(dir, e.name)) : [join(dir, e.name)],
      );
    const prod = src(import.meta.dirname).filter(
      (f) => f.endsWith(".ts") && !/\.test(\.|-helper)|migrate\.ts$/.test(f),
    );
    expect(prod.length).toBeGreaterThan(3);
    for (const f of prod) {
      expect(readFileSync(f, "utf8"), f).not.toMatch(
        /@guia-la\/testing|\/migrate["']/,
      );
    }
  });
});
