import { readFileSync } from "node:fs";
import { join } from "node:path";

import { createTestD1 } from "@guia-la/testing/d1";
import { beforeEach, describe, expect, it } from "vitest";

import { hashMigrationDir } from "./hash-dir.test-helper";
import { applyMigrations, MIGRATIONS_DIR, splitStatements } from "./migrate";

type D1 = ReturnType<typeof createTestD1>;

const NOW = Date.UTC(2026, 11, 6);
let db: D1;

async function run(sql: string, ...values: unknown[]) {
  return db
    .prepare(sql)
    .bind(...values)
    .run();
}

function dest(id: string, slug = id, zone: string | null = "America/Belem") {
  return run(
    "INSERT INTO destinations (id, slug, name, default_locale, locales, time_zone, flags) VALUES (?, ?, ?, 'pt-BR', '[\"pt-BR\"]', ?, '{}')",
    id,
    slug,
    id,
    zone,
  );
}

function category(destinationId: string, id = "beach") {
  return run(
    "INSERT INTO categories (id, destination_id, label) VALUES (?, ?, '{}')",
    id,
    destinationId,
  );
}

const PLACE_COLS =
  "id, destination_id, slug, category_id, lat, lng, content, status, source, source_url, checked_at, license";

function place(
  id: string,
  destinationId: string,
  slug: string,
  over: Record<string, unknown> = {},
) {
  const v: Record<string, unknown> = {
    id,
    destination_id: destinationId,
    slug,
    category_id: "beach",
    lat: -1.2,
    lng: -48.6,
    content: "{}",
    status: "draft",
    source: "synthetic",
    source_url: "https://example.invalid/s",
    checked_at: NOW,
    license: "CC-BY-4.0",
    ...over,
  };
  return run(
    `INSERT INTO places (${PLACE_COLS}) VALUES (${PLACE_COLS.split(", ")
      .map(() => "?")
      .join(", ")})`,
    ...PLACE_COLS.split(", ").map((c) => v[c]),
  );
}

function media(id: string, destinationId: string, placeId: string) {
  return run(
    "INSERT INTO media (id, destination_id, place_id, storage_key, attribution, rights_note, alt, status, source, source_url, checked_at, license) VALUES (?, ?, ?, 'k', 'a', 'n', '{}', 'draft', 's', 'https://example.invalid', ?, 'CC0')",
    id,
    destinationId,
    placeId,
    NOW,
  );
}

beforeEach(async () => {
  db = createTestD1();
  await applyMigrations(db);
  await dest("d1");
  await dest("d2");
  await category("d1");
  await category("d2");
});

describe("tenancy and provenance", () => {
  it("rejects a destination without a time zone", async () => {
    await expect(dest("d3", "d3", null)).rejects.toThrow(/NOT NULL/);
    await expect(dest("d3", "d3", "")).rejects.toThrow(/CHECK/);
  });

  it("rejects a place missing source, source_url, checked_at or license", async () => {
    await place("ok", "d1", "ok");
    for (const column of ["source", "source_url", "checked_at", "license"]) {
      await expect(
        place("p-" + column, "d1", "p-" + column, { [column]: null }),
      ).rejects.toThrow(/NOT NULL/);
    }
    await expect(place("e", "d1", "e", { license: "" })).rejects.toThrow(
      /CHECK/,
    );
  });

  it("rejects a status other than draft or published", async () => {
    await place("pub", "d1", "pub", { status: "published" });
    await expect(place("x", "d1", "x", { status: "live" })).rejects.toThrow(
      /CHECK/,
    );
  });

  it("rejects a duplicate (destination_id, slug), allows the same slug elsewhere", async () => {
    await place("a1", "d1", "praia");
    await expect(place("a2", "d1", "praia")).rejects.toThrow(/UNIQUE/);
    await place("b1", "d2", "praia");
  });

  it("rejects a place whose category belongs to another destination", async () => {
    await run(
      "INSERT INTO categories (id, destination_id, label) VALUES ('trail', 'd2', '{}')",
    );
    await expect(
      place("x", "d1", "x", { category_id: "trail" }),
    ).rejects.toThrow(/FOREIGN KEY/);
  });

  it("rejects media that references a place of another destination", async () => {
    await place("p-d1", "d1", "p");
    await media("m-ok", "d1", "p-d1");
    await expect(media("m-bad", "d2", "p-d1")).rejects.toThrow(/FOREIGN KEY/);
  });

  it("rejects editor_roles outside editor|admin and duplicate grants", async () => {
    const grant = (role: string) =>
      run(
        "INSERT INTO editor_roles (id, email, destination_id, role) VALUES (?, 'a@example.invalid', 'd1', ?)",
        "r-" + role,
        role,
      );
    await grant("editor");
    await expect(grant("owner")).rejects.toThrow(/CHECK/);
    await expect(
      run(
        "INSERT INTO editor_roles (id, email, destination_id, role) VALUES ('r2', 'a@example.invalid', 'd1', 'admin')",
      ),
    ).rejects.toThrow(/UNIQUE/);
    await expect(
      run(
        "INSERT INTO editor_roles (id, email, destination_id, role) VALUES ('r3', 'A@Example.invalid', 'd2', 'admin')",
      ),
    ).rejects.toThrow(/CHECK/);
  });

  it("requires destination_id on audit rows and enforces the foreign key", async () => {
    const audit = (d: string | null) =>
      run(
        "INSERT INTO content_audit (destination_id, source, source_url, checked_at, editor, entity_type, entity_id, action, occurred_at) VALUES (?, 's', 'https://example.invalid', ?, 'e@example.invalid', 'place', 'p', 'create', ?)",
        d,
        NOW,
        NOW,
      );
    await expect(audit(null)).rejects.toThrow(/NOT NULL/);
    await expect(audit("nope")).rejects.toThrow(/FOREIGN KEY/);
    await audit("d1");
    await run(
      "INSERT INTO migrations_log (name, hash, applied_at) VALUES ('0001_other', 'h', ?)",
      NOW,
    );
  });

  it("indexes every content table with destination_id first", async () => {
    for (const table of [
      "places",
      "categories",
      "media",
      "editor_roles",
      "content_audit",
    ]) {
      const rows = (
        await db
          .prepare(
            "SELECT l.name AS name, i.name AS first FROM pragma_index_list(?) l JOIN pragma_index_info(l.name) i ON i.seqno = 0",
          )
          .bind(table)
          .all()
      ).results as { first: string }[];
      expect(
        rows.some((r) => r.first === "destination_id"),
        table,
      ).toBe(true);
    }
  });
});

describe("migration application", () => {
  it("splits on drizzle statement breakpoints and strips PRAGMA lines", () => {
    expect(
      splitStatements(
        "PRAGMA foreign_keys=OFF;\n--> statement-breakpoint\nCREATE TABLE a (x);\n--> statement-breakpoint\nCREATE TABLE b (y);\n",
      ),
    ).toEqual(["CREATE TABLE a (x);", "CREATE TABLE b (y);"]);
  });

  it("snapshot: the generated SQL, journal and snapshot are the reviewed ones", () => {
    // Intentional schema change: regenerate, review the SQL, update this hash.
    expect(hashMigrationDir(MIGRATIONS_DIR)).toBe(
      "7dec52067ef669a14a27efc0acab3a2ee103a46f03fe1412bfae3f9764ac6783",
    );
  });
});

describe("07-6a: place version and audit actor role", () => {
  it("gives every place a version that starts at 1 and never goes below 1", async () => {
    await place("v1", "d1", "v1");
    expect(
      (await db.prepare("SELECT version FROM places").all()).results,
    ).toEqual([{ version: 1 }]);
    await expect(
      run("UPDATE places SET version = 0 WHERE id = 'v1'"),
    ).rejects.toThrow(/CHECK/);
    await expect(
      run("UPDATE places SET version = NULL WHERE id = 'v1'"),
    ).rejects.toThrow(/NOT NULL/);
    await expect(
      run(
        "INSERT INTO places (id, destination_id, slug, category_id, lat, lng, content, source, source_url, checked_at, license, version) VALUES ('v0', 'd1', 'v0', 'beach', 0, 0, '{}', 's', 'https://x.invalid', ?, 'CC0', 0)",
        NOW,
      ),
    ).rejects.toThrow(/CHECK/);
    await run("UPDATE places SET version = 2 WHERE id = 'v1'");
  });

  it("places.created_by and content_audit.actor_role are nullable and unset by default", async () => {
    await place("c1", "d1", "c1");
    expect(
      (await db.prepare("SELECT created_by FROM places").all()).results,
    ).toEqual([{ created_by: null }]);
    const audit = (role: string | null) =>
      run(
        "INSERT INTO content_audit (destination_id, source, source_url, checked_at, editor, actor_role, entity_type, entity_id, action, occurred_at) VALUES ('d1', 's', 'https://example.invalid', ?, 'redacted', ?, 'place', 'c1', 'create', ?)",
        NOW,
        role,
        NOW,
      );
    await audit("editor");
    await audit(null);
    expect(
      (await db.prepare("SELECT editor, actor_role FROM content_audit").all())
        .results,
    ).toEqual([
      { editor: "redacted", actor_role: "editor" },
      { editor: "redacted", actor_role: null },
    ]);
  });

  it("content_audit.write_token is unique when set, and many rows may leave it NULL", async () => {
    const audit = (token: string | null) =>
      run(
        "INSERT INTO content_audit (destination_id, source, source_url, checked_at, editor, entity_type, entity_id, action, occurred_at, write_token) VALUES ('d1', 's', 'https://example.invalid', ?, 'redacted', 'place', 'p1', 'create', ?, ?)",
        NOW,
        NOW,
        token,
      );
    // Legacy rows carry no token, and SQLite's unique index allows many NULLs.
    await audit(null);
    await audit(null);
    await audit(null);
    await audit("token-1");
    await expect(audit("token-1")).rejects.toThrow(/UNIQUE/);
  });

  it("0002 adds its columns in place: no table is rebuilt", () => {
    // A rebuild needs PRAGMA foreign_keys=OFF, which D1 rejects, and would
    // drop the composite keys media and local_services depend on.
    const sql = readFileSync(
      join(MIGRATIONS_DIR, "0002_place_version.sql"),
      "utf8",
    );
    expect(sql).not.toMatch(/__new_|PRAGMA|CREATE TABLE/i);
    // version, created_by, actor_role, and round 3's places.write_token and
    // content_audit.write_token.
    expect(sql.match(/ALTER TABLE/g)).toHaveLength(5);
    // Round 4: the guard's subquery reads content_audit by write_token. One
    // unique index; NULL tokens (legacy rows) stay allowed many times.
    expect(sql.match(/CREATE UNIQUE INDEX/g)).toHaveLength(1);
    expect(sql).toMatch(
      /CREATE UNIQUE INDEX `content_audit_write_token_idx` ON `content_audit` \(`write_token`\);/,
    );
  });
});

describe("place details migration (0005)", () => {
  it("adds a nullable details JSON object column in place without rebuilding places", async () => {
    const sql = readFileSync(
      join(MIGRATIONS_DIR, "0005_place_details.sql"),
      "utf8",
    );
    expect(sql).not.toMatch(/__new_|PRAGMA|CREATE TABLE/i);
    expect(sql.match(/ALTER TABLE/g)).toHaveLength(1);

    await place("d-null", "d1", "d-null");
    expect(
      (await db.prepare("SELECT details FROM places WHERE id = 'd-null'").all())
        .results,
    ).toEqual([{ details: null }]);

    await run(
      "UPDATE places SET details = ? WHERE id = 'd-null'",
      JSON.stringify({ offers: ["shade", "pix"] }),
    );
    await expect(
      run("UPDATE places SET details = 'not-json' WHERE id = 'd-null'"),
    ).rejects.toThrow(/CHECK/);
    await expect(
      run("UPDATE places SET details = '[]' WHERE id = 'd-null'"),
    ).rejects.toThrow(/CHECK/);
  });
});
