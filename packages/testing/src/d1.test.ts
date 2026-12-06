import { drizzle } from "drizzle-orm/d1";
import { eq, sql } from "drizzle-orm";
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { describe, expect, it } from "vitest";

// node:sqlite prints an ExperimentalWarning when first loaded. Drop only that
// one warning (matched by type and message) while d1.ts is imported; every
// other warning and every error still reaches the output.
const emit = process.emitWarning.bind(process);
process.emitWarning = ((warning: string | Error, ...rest: unknown[]) => {
  const message = typeof warning === "string" ? warning : warning.message;
  const type = typeof warning === "string" ? rest[0] : (warning as Error).name;
  const hit =
    (type === "ExperimentalWarning" ||
      (type as { type?: string } | undefined)?.type ===
        "ExperimentalWarning") &&
    /sqlite/i.test(message);
  if (!hit) (emit as (...a: unknown[]) => void)(warning, ...rest);
}) as typeof process.emitWarning;
const { createTestD1 } = await import("./d1");
process.emitWarning = emit;

const marks = (n: number) => Array.from({ length: n }, () => "?").join(",");

async function fresh() {
  const d1 = createTestD1();
  await d1.exec("CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT NOT NULL);");
  return d1;
}

describe("D1 stand-in limits", () => {
  it("rejects more than 100 bound parameters per statement", async () => {
    const d1 = createTestD1();
    const ok = d1.prepare(`SELECT ${marks(100)}`).bind(...Array(100).fill(1));
    await expect(ok.raw()).resolves.toHaveLength(1);
    const bad = d1.prepare(`SELECT ${marks(101)}`).bind(...Array(101).fill(1));
    await expect(bad.raw()).rejects.toThrow(/100 bound parameters/);
  });

  it("honours a custom parameter limit", async () => {
    const d1 = createTestD1({ maxBoundParameters: 2 });
    await expect(
      d1.prepare("SELECT ?,?,?").bind(1, 2, 3).all(),
    ).rejects.toThrow(/2 bound parameters/);
  });

  it("rejects the 51st query in one invocation, counting a batch as one", async () => {
    const d1 = createTestD1();
    for (let i = 0; i < 50; i++) await d1.prepare("SELECT 1").all();
    await expect(d1.prepare("SELECT 1").all()).rejects.toThrow(
      /Too many API requests by single Worker invocation/,
    );
    d1.resetInvocation();
    await expect(d1.prepare("SELECT 1").all()).resolves.toBeDefined();

    const small = createTestD1({ maxQueriesPerInvocation: 2 });
    const stmts = Array.from({ length: 5 }, () => small.prepare("SELECT 1"));
    await expect(small.batch(stmts)).resolves.toHaveLength(5);
    await expect(small.prepare("SELECT 1").all()).resolves.toBeDefined();
    await expect(small.prepare("SELECT 1").all()).rejects.toThrow(/Too many/);
  });

  it("rejects statements over 100,000 bytes, counted in bytes", async () => {
    const d1 = createTestD1();
    const pad = (n: number) => `SELECT '${"x".repeat(n)}' AS v`;
    const room = 100_000 - Buffer.byteLength(pad(0));
    await expect(d1.prepare(pad(room)).all()).resolves.toBeDefined();
    await expect(d1.prepare(pad(room + 1)).all()).rejects.toThrow(
      /100000 bytes/,
    );
    const tiny = createTestD1({ maxStatementBytes: 12 });
    await expect(tiny.prepare("SELECT 'é' AS v").all()).rejects.toThrow(
      /12 bytes/,
    );
  });

  it("applies the statement size limit inside a batch", async () => {
    const d1 = createTestD1({ maxStatementBytes: 20 });
    const big = d1.prepare(`SELECT '${"x".repeat(30)}'`);
    await expect(d1.batch([d1.prepare("SELECT 1"), big])).rejects.toThrow(
      /20 bytes/,
    );
  });
});

describe("D1 stand-in transactions", () => {
  it.each([
    "BEGIN",
    "  commit",
    "/* note */ ROLLBACK",
    "-- note\nSAVEPOINT a",
    "release a",
    "BEGIN IMMEDIATE",
    "end",
    "SELECT 1; BEGIN",
  ])("rejects transaction text %j via exec and prepare", async (text) => {
    const d1 = createTestD1();
    await expect(d1.exec(text)).rejects.toThrow(/interactive transactions/);
    await expect(d1.prepare(text).run()).rejects.toThrow(
      /interactive transactions/,
    );
  });

  it("does not reject text that merely contains the words", async () => {
    const d1 = createTestD1();
    await expect(
      d1.prepare("SELECT 'begin' AS beginning, 'commit; rollback' AS c").all(),
    ).resolves.toBeDefined();
  });

  it("rolls the whole batch back when one statement fails", async () => {
    const d1 = await fresh();
    await expect(
      d1.batch([
        d1.prepare("INSERT INTO t (id, name) VALUES (1, 'a')"),
        d1.prepare("INSERT INTO t (id, name) VALUES (2, NULL)"),
      ]),
    ).rejects.toThrow(/NOT NULL/);
    const rows = await d1.prepare("SELECT COUNT(*) AS n FROM t").first("n");
    expect(rows).toBe(0);
    // The failed batch leaves no transaction open: a later batch commits.
    await d1.batch([d1.prepare("INSERT INTO t (id, name) VALUES (3, 'c')")]);
    expect(await d1.prepare("SELECT COUNT(*) AS n FROM t").first("n")).toBe(1);
  });

  it("returns one D1 result per batched statement", async () => {
    const d1 = await fresh();
    const res = await d1.batch([
      d1.prepare("INSERT INTO t (name) VALUES (?)").bind("a"),
      d1.prepare("SELECT name FROM t"),
    ]);
    expect(res).toHaveLength(2);
    expect(res[0]?.meta.changes).toBe(1);
    expect(res[1]?.results).toEqual([{ name: "a" }]);
  });
});

describe("D1 stand-in rules and results", () => {
  it("enforces foreign keys by default and can switch them off", async () => {
    const ddl = [
      "CREATE TABLE p (id INTEGER PRIMARY KEY)",
      "CREATE TABLE c (pid INTEGER REFERENCES p(id))",
    ].join(";");
    const d1 = createTestD1();
    await d1.exec(ddl);
    await expect(
      d1.prepare("INSERT INTO c (pid) VALUES (9)").run(),
    ).rejects.toThrow(/FOREIGN KEY/);
    const off = createTestD1({ foreignKeys: false });
    await off.exec(ddl);
    await expect(
      off.prepare("INSERT INTO c (pid) VALUES (9)").run(),
    ).resolves.toBeDefined();
  });

  it("rejects undefined and unsupported bind values", async () => {
    const d1 = createTestD1();
    await expect(d1.prepare("SELECT ?").bind(undefined).all()).rejects.toThrow(
      /undefined/,
    );
    await expect(d1.prepare("SELECT ?").bind({}).all()).rejects.toThrow(
      /unsupported/i,
    );
    await expect(d1.prepare("SELECT ?").bind(10n).all()).rejects.toThrow(
      /unsupported/i,
    );
    await expect(
      d1.prepare("SELECT ? AS v").bind(null).first("v"),
    ).resolves.toBeNull();
  });

  it("fills success and meta for writes and reads", async () => {
    const d1 = await fresh();
    const w = await d1
      .prepare("INSERT INTO t (name) VALUES (?)")
      .bind("a")
      .run();
    expect(w.success).toBe(true);
    expect(w.meta).toMatchObject({
      changes: 1,
      last_row_id: 1,
      rows_written: 1,
    });
    expect(typeof w.meta.duration).toBe("number");
    await d1.prepare("INSERT INTO t (name) VALUES (?)").bind("b").run();
    const r = await d1.prepare("SELECT * FROM t").all();
    expect(r.results).toEqual([
      { id: 1, name: "a" },
      { id: 2, name: "b" },
    ]);
    expect(r.meta).toMatchObject({ changes: 0, rows_read: 2, rows_written: 0 });
  });

  it("supports first, raw and raw with column names", async () => {
    const d1 = await fresh();
    await d1.exec("INSERT INTO t (name) VALUES ('a')");
    expect(await d1.prepare("SELECT * FROM t").first()).toEqual({
      id: 1,
      name: "a",
    });
    expect(await d1.prepare("SELECT name FROM t").first("name")).toBe("a");
    await expect(d1.prepare("SELECT name FROM t").first("zzz")).rejects.toThrow(
      /column/i,
    );
    expect(await d1.prepare("SELECT * FROM t WHERE id = 9").first()).toBeNull();
    expect(await d1.prepare("SELECT * FROM t").raw()).toEqual([[1, "a"]]);
    expect(
      await d1.prepare("SELECT * FROM t").raw({ columnNames: true }),
    ).toEqual([
      ["id", "name"],
      [1, "a"],
    ]);
  });
});

const items = sqliteTable("items", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  label: text("label").notNull(),
});

describe("drizzle-orm/d1 on the stand-in", () => {
  it("runs select, insert returning and batch unchanged", async () => {
    const d1 = createTestD1();
    await d1.exec(
      "CREATE TABLE items (id INTEGER PRIMARY KEY AUTOINCREMENT, label TEXT NOT NULL)",
    );
    const db = drizzle(d1 as never);
    const inserted = await db
      .insert(items)
      .values({ label: "one" })
      .returning();
    expect(inserted).toEqual([{ id: 1, label: "one" }]);

    const [b1, b2] = await db.batch([
      db.insert(items).values({ label: "two" }).returning(),
      db.select().from(items).where(eq(items.label, "one")),
    ]);
    expect(b1).toEqual([{ id: 2, label: "two" }]);
    expect(b2).toEqual([{ id: 1, label: "one" }]);

    await expect(
      db.batch([
        db.insert(items).values({ label: "three" }),
        db.run(sql`INSERT INTO items (label) VALUES (NULL)`),
      ]),
    ).rejects.toThrow();
    expect(await db.select().from(items)).toHaveLength(2);
  });
});
