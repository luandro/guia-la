import { spawnSync } from "node:child_process";
import {
  cpSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { splitMigrationSql } from "@guia-la/testing/cases";
import { createTestD1 } from "@guia-la/testing/d1";
import { splitStatements as shared } from "@guia-la/testing/sql-split";
import { beforeEach, describe, expect, it } from "vitest";

import { hashMigrationDir } from "./hash-dir.test-helper";
import { applyMigrations, MIGRATIONS_DIR, splitStatements } from "./migrate";
import { destinationRowSchema, publishablePlaceSchema } from "./validators";

const NOW = Date.UTC(2026, 11, 6);
let db: ReturnType<typeof createTestD1>;
const run = (sql: string, ...v: unknown[]) =>
  db
    .prepare(sql)
    .bind(...v)
    .run();

beforeEach(async () => {
  db = createTestD1();
  await applyMigrations(db);
  await run(
    "INSERT INTO destinations (id, slug, name, default_locale, locales, time_zone, flags) VALUES ('d', 'd', 'D', 'pt-BR', '[\"pt-BR\",\"en\"]', 'America/Belem', '{}')",
  );
  await run(
    "INSERT INTO categories (id, destination_id, label) VALUES ('beach', 'd', '{}')",
  );
  await run(
    "INSERT INTO places (id, destination_id, slug, category_id, lat, lng, content, source, source_url, checked_at, license) VALUES ('p', 'd', 'p', 'beach', 0, 0, '{}', 's', 'https://x.invalid', ?, 'CC0')",
    NOW,
  );
});

const BAD_JSON = ["null", "1", "[]", '"x"'];

describe("D-14 at rest: JSON shape", () => {
  it.each(BAD_JSON)("places.content %s is rejected", async (v) => {
    await expect(
      run("UPDATE places SET content = ? WHERE id = 'p'", v),
    ).rejects.toThrow(/CHECK/);
  });
  it.each(BAD_JSON)("categories.label %s is rejected", async (v) => {
    await expect(
      run("UPDATE categories SET label = ? WHERE id = 'beach'", v),
    ).rejects.toThrow(/CHECK/);
  });
  it.each(BAD_JSON)("destinations.flags %s is rejected", async (v) => {
    await expect(run("UPDATE destinations SET flags = ?", v)).rejects.toThrow(
      /CHECK/,
    );
  });
  it.each(["null", "1", "{}", "[]", '"x"'])(
    "destinations.locales %s is rejected",
    async (v) => {
      await expect(
        run("UPDATE destinations SET locales = ?", v),
      ).rejects.toThrow(/CHECK/);
    },
  );
  it("rejects a default_locale outside the six or missing from locales", async () => {
    await expect(
      run("UPDATE destinations SET default_locale = 'xx'"),
    ).rejects.toThrow(/CHECK/);
    await expect(
      run("UPDATE destinations SET default_locale = 'de'"),
    ).rejects.toThrow(/CHECK/);
    await run("UPDATE destinations SET default_locale = 'en'");
  });
  it("accepts media alt only as an object", async () => {
    const alt = (v: string) =>
      run(
        "INSERT INTO media (id, destination_id, place_id, storage_key, attribution, rights_note, alt, source, source_url, checked_at, license) VALUES (?, 'd', 'p', 'k', 'a', 'n', ?, 's', 'https://x.invalid', ?, 'CC0')",
        "m" + v.length,
        v,
        NOW,
      );
    await expect(alt("[]")).rejects.toThrow(/CHECK/);
    await expect(alt("null")).rejects.toThrow(/CHECK/);
    await alt("{}");
  });
});

describe("D-14 at rest: zod", () => {
  const entry = { name: "N", summary: "S", machineTranslated: false };
  it("rejects a published place with no default-locale content", () => {
    const base = { status: "published", defaultLocale: "pt-BR" };
    expect(
      publishablePlaceSchema.safeParse({ ...base, content: { en: entry } })
        .success,
    ).toBe(false);
    expect(
      publishablePlaceSchema.safeParse({
        ...base,
        content: { "pt-BR": { ...entry, name: "" } },
      }).success,
    ).toBe(false);
    expect(
      publishablePlaceSchema.safeParse({ ...base, content: null }).success,
    ).toBe(false);
    expect(
      publishablePlaceSchema.safeParse({ ...base, content: { "pt-BR": entry } })
        .success,
    ).toBe(true);
  });
  it("lets a draft hold a translation-only place", () => {
    expect(
      publishablePlaceSchema.safeParse({
        status: "draft",
        defaultLocale: "pt-BR",
        content: { en: entry },
      }).success,
    ).toBe(true);
  });
  it("requires default_locale to be one of the destination's locales", () => {
    const ok = {
      defaultLocale: "pt-BR",
      locales: ["pt-BR", "en"],
      timeZone: "America/Belem",
      flags: {},
    };
    expect(destinationRowSchema.safeParse(ok).success).toBe(true);
    expect(
      destinationRowSchema.safeParse({ ...ok, locales: ["en"] }).success,
    ).toBe(false);
    expect(destinationRowSchema.safeParse({ ...ok, locales: [] }).success).toBe(
      false,
    );
    expect(
      destinationRowSchema.safeParse({ ...ok, timeZone: "Mars/Base" }).success,
    ).toBe(false);
  });
});

describe("provenance values", () => {
  const place = (checked: unknown, url = "https://x.invalid") =>
    run(
      "INSERT INTO places (id, destination_id, slug, category_id, lat, lng, content, source, source_url, checked_at, license) VALUES ('q', 'd', 'q', 'beach', 0, 0, '{}', 's', ?, ?, 'CC0')",
      url,
      checked,
    );
  const media = (checked: unknown, url = "https://x.invalid") =>
    run(
      "INSERT INTO media (id, destination_id, place_id, storage_key, attribution, rights_note, alt, source, source_url, checked_at, license) VALUES ('mq', 'd', 'p', 'k', 'a', 'n', '{}', 's', ?, ?, 'CC0')",
      url,
      checked,
    );
  const audit = (checked: unknown, url = "https://x.invalid") =>
    run(
      "INSERT INTO content_audit (destination_id, source, source_url, checked_at, editor, entity_type, entity_id, action, occurred_at) VALUES ('d', 's', ?, ?, 'e@x.invalid', 'place', 'p', 'update', ?)",
      url,
      checked,
      NOW,
    );
  for (const [name, insert] of [
    ["places", place],
    ["media", media],
    ["content_audit", audit],
  ] as const) {
    it(`${name}: rejects a non-instant checked_at`, async () => {
      for (const bad of ["unknown", 0, -5, 1.5]) {
        await expect(insert(bad), String(bad)).rejects.toThrow(/CHECK/);
      }
    });
    it(`${name}: requires an http(s) source_url`, async () => {
      for (const bad of [
        "ftp://x",
        "javascript:alert(1)",
        "example.com",
        "https:/x",
        "",
      ]) {
        await expect(insert(NOW, bad), bad).rejects.toThrow(/CHECK/);
      }
      await insert(NOW, "http://x.invalid");
    });
  }
  it("content_audit records entity, action and occurrence", async () => {
    const ins = (action: string, occurred: unknown) =>
      run(
        "INSERT INTO content_audit (destination_id, source, source_url, checked_at, editor, entity_type, entity_id, action, occurred_at) VALUES ('d', 's', 'https://x.invalid', ?, 'e@x.invalid', 'place', 'p', ?, ?)",
        NOW,
        action,
        occurred,
      );
    for (const ok of ["create", "update", "publish", "unpublish", "delete"])
      await ins(ok, NOW);
    await expect(ins("purge", NOW)).rejects.toThrow(/CHECK/);
    await expect(ins("update", 0)).rejects.toThrow(/CHECK/);
    await expect(ins("update", "now")).rejects.toThrow(/CHECK/);
  });
  it("rejects an email with surrounding whitespace", async () => {
    await expect(
      run(
        "INSERT INTO editor_roles (id, email, destination_id, role) VALUES ('r', ' a@x.invalid', 'd', 'editor')",
      ),
    ).rejects.toThrow(/CHECK/);
  });
});

describe("foreign key indexes", () => {
  async function columnsOf(table: string) {
    const list = (
      await db
        .prepare("SELECT name FROM pragma_index_list(?)")
        .bind(table)
        .all()
    ).results as { name: string }[];
    const out: string[] = [];
    for (const { name } of list) {
      const info = (
        await db
          .prepare("SELECT name FROM pragma_index_info(?) ORDER BY seqno")
          .bind(name)
          .all()
      ).results as { name: string }[];
      out.push(info.map((c) => c.name).join(","));
    }
    return out;
  }
  it("indexes the composite foreign keys, destination first", async () => {
    expect(await columnsOf("media")).toContain("destination_id,place_id");
    expect(await columnsOf("places")).toContain("destination_id,category_id");
  });
});

describe("migrations_log", () => {
  const files = readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  const file = files[0] ?? "";
  it("records name and hash, and a second apply is a no-op", async () => {
    const hashOf = (f: string) =>
      createHash("sha256")
        .update(readFileSync(join(MIGRATIONS_DIR, f), "utf8"))
        .digest("hex");
    const rows = () =>
      db
        .prepare("SELECT name, hash FROM migrations_log")
        .all()
        .then((r) => r.results);
    expect(await rows()).toEqual(
      files.map((f) => ({ name: f.replace(/\.sql$/, ""), hash: hashOf(f) })),
    );
    await applyMigrations(db);
    expect(await rows()).toHaveLength(files.length);
  });
  it("fails when a recorded migration file changed", async () => {
    const dir = mkdtempSync(join(tmpdir(), "mig-"));
    cpSync(MIGRATIONS_DIR, dir, { recursive: true });
    writeFileSync(
      join(dir, file),
      readFileSync(join(dir, file), "utf8") + "\n-- edited\n",
    );
    await expect(applyMigrations(db, dir)).rejects.toThrow(/hash/i);
  });
});

describe("one SQL splitter", () => {
  const sample =
    "PRAGMA foreign_keys=OFF;\n--> statement-breakpoint\nCREATE TABLE a (\n x\n);\n--> statement-breakpoint\n  PRAGMA foreign_keys=ON;\n";
  it("is the same function for the db runner and the parity case", () => {
    expect(shared(sample)).toEqual(["CREATE TABLE a (\n x\n);"]);
    expect(splitStatements(sample)).toEqual(shared(sample));
    expect(splitMigrationSql(sample)).toEqual(shared(sample));
  });
});

describe("drift", () => {
  it("drizzle-kit generate finds no schema change against the committed migrations", () => {
    const dir = mkdtempSync(join(tmpdir(), "drift-"));
    const out = join(dir, "drizzle");
    cpSync(MIGRATIONS_DIR, out, { recursive: true });
    // drizzle-kit prefixes "./" to out, so run from the temp dir with a
    // relative out and an absolute schema path.
    writeFileSync(
      join(dir, "drizzle.config.ts"),
      `export default { dialect: "sqlite", schema: ${JSON.stringify(join(import.meta.dirname, "schema/index.ts"))}, out: "./drizzle" };`,
    );
    const kit = join(import.meta.dirname, "../node_modules/.bin/drizzle-kit");
    const r = spawnSync(kit, ["generate"], { cwd: dir, encoding: "utf8" });
    expect(r.stdout + r.stderr).toMatch(/No schema changes/i);
    expect(hashMigrationDir(out)).toBe(hashMigrationDir(MIGRATIONS_DIR));
  }, 60_000);
});

describe("source_url authority must contain a host", () => {
  const insertPlace = (url: string) =>
    run(
      "INSERT INTO places (id, destination_id, slug, category_id, lat, lng, content, source, source_url, checked_at, license) VALUES ('u', 'd', 'u', 'beach', 0, 0, '{}', 's', ?, ?, 'CC0')",
      url,
      NOW,
    );
  const invalid = [
    "https://:443",
    "https://:443/x",
    "https://@?x",
    "https://@",
    "https://user@",
    "https://user:pw@:80/x",
    "https://a@b@c",
    "https://",
    "https:///x",
    "https://?",
    "https://#f",
    "https://-x.invalid",
    "http://.invalid",
    "http://:",
    "https://[",
    "",
  ];
  const valid = [
    "https://example.org",
    "HTTPS://example.org",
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
  ];
  it("rejects hostless authorities", async () => {
    for (const url of invalid) {
      await expect(insertPlace(url), url).rejects.toThrow(/CHECK/);
    }
  });
  it("accepts real hosts", async () => {
    for (const url of valid) {
      await run("DELETE FROM places WHERE id = 'u'");
      await insertPlace(url);
    }
  });
});

describe("source_url host: bracketed content and non-ASCII-leading hosts", () => {
  const insertPlace = (url: string) =>
    run(
      "INSERT INTO places (id, destination_id, slug, category_id, lat, lng, content, source, source_url, checked_at, license) VALUES ('u', 'd', 'u', 'beach', 0, 0, '{}', 's', ?, ?, 'CC0')",
      url,
      NOW,
    );
  const ws = (n: number) => String.fromCodePoint(n);
  const invalid = [
    "https://[]:443",
    "https://user@[]",
    "https://[]",
    "https://[]]:443",
    "https://[localhost]",
    "https://[::1]x",
    "https://[::1]:80a",
    "https://" + ws(32) + ":443",
    "https://user@" + ws(32),
    "https://example" + ws(32) + ".org",
    "https://example.org" + ws(32) + "/path",
    "https://[::1]" + ws(32) + "?x",
    "https://" + ws(9) + "example.org",
    "https://example.org" + ws(13),
    "https://" + ws(10) + "example.org",
    "https://" + ws(1) + "example.org",
  ];
  const valid = [
    "https://" + String.fromCodePoint(0xe9) + "xample.org",
    "https://%65xample.org",
    "https://[2001:db8::1]:443/x",
    "https://[::ffff:1.2.3.4]",
    "https://[2001:DB8::1]",
    "https://[::FFFF:1.2.3.4]:443",
    "https://example.org/a" + ws(32) + "b",
    // Owner ruling 2026-12-08: stop tightening the DB URL CHECK. z.url()
    // accepts spaces in userinfo and a trailing space, so the coarse DB guard
    // does too; the API's z.url() stays the real gate.
    "https://user" + ws(32) + "name@example.org",
    "https://example.org" + ws(32),
    "https://example.org" + ws(32) + "x@y.org",
  ];
  it("rejects empty or non-IPv6 bracketed hosts and whitespace in the host", async () => {
    for (const url of invalid) {
      await expect(insertPlace(url), url).rejects.toThrow(/CHECK/);
    }
  });
  it("accepts IDN, percent-encoded and IPv6 hosts", async () => {
    for (const url of valid) {
      await run("DELETE FROM places WHERE id = 'u'");
      await insertPlace(url);
    }
  });
});
