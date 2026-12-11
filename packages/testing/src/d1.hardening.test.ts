import { drizzle } from "drizzle-orm/d1";
import { describe, expect, it } from "vitest";

import { createTestD1 } from "./d1";

// Review round 1 for unit 07-0a: each case pins a way the stand-in used to be
// looser than D1.

async function fresh(options?: Parameters<typeof createTestD1>[0]) {
  const d1 = createTestD1(options);
  await d1.exec("CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT NOT NULL);");
  return d1;
}
const count = (d1: Awaited<ReturnType<typeof fresh>>) =>
  d1.prepare("SELECT COUNT(*) AS n FROM t").first("n");

function messages(error: unknown): string {
  const out: string[] = [];
  for (let e = error; e instanceof Error; e = e.cause) out.push(e.message);
  return out.join(" | ");
}

describe("batch across handles", () => {
  it("rejects a statement prepared on another handle, writing nothing", async () => {
    const a = await fresh();
    const b = await fresh();
    const foreignFirst = [
      b.prepare("INSERT INTO t (name) VALUES ('b')"),
      a.prepare("INSERT INTO t (id, name) VALUES (1, NULL)"),
    ];
    await expect(a.batch(foreignFirst)).rejects.toThrow(/different/i);
    const foreignLast = [
      a.prepare("INSERT INTO t (name) VALUES ('a')"),
      b.prepare("INSERT INTO t (name) VALUES ('b')"),
    ];
    await expect(a.batch(foreignLast)).rejects.toThrow(/different/i);
    expect(await count(a)).toBe(0);
    expect(await count(b)).toBe(0);
  });
});

describe("foreign keys cannot be switched off through SQL", () => {
  it("rejects PRAGMA foreign_keys writes via exec and prepare", async () => {
    const d1 = createTestD1();
    await d1.exec(
      "CREATE TABLE p (id INTEGER PRIMARY KEY); CREATE TABLE c (pid INTEGER REFERENCES p(id));",
    );
    for (const text of [
      "PRAGMA foreign_keys=OFF",
      "pragma main.foreign_keys = 0",
      "PRAGMA foreign_keys(0)",
    ]) {
      await expect(d1.exec(text)).rejects.toThrow(/foreign_keys/);
      await expect(d1.prepare(text).run()).rejects.toThrow(/foreign_keys/);
    }
    await expect(d1.prepare("PRAGMA foreign_keys").all()).rejects.toThrow(
      /foreign_keys/,
    );
    await expect(
      d1.prepare("INSERT INTO c (pid) VALUES (9)").run(),
    ).rejects.toThrow(/FOREIGN KEY/);
  });
});

describe("parameter slots and binding arity", () => {
  it("rejects a numbered slot above 100 even with no binds", async () => {
    const d1 = createTestD1();
    await expect(d1.prepare("SELECT ?101").all()).rejects.toThrow(
      /100 bound parameters/,
    );
  });

  it("rejects too few or too many bind values", async () => {
    const d1 = createTestD1();
    await expect(d1.prepare("SELECT ?, ?").bind(1).all()).rejects.toThrow(
      /Wrong number of parameter bindings/,
    );
    await expect(d1.prepare("SELECT ?").bind(1, 2).all()).rejects.toThrow(
      /Wrong number of parameter bindings/,
    );
    await expect(d1.prepare("SELECT ?").all()).rejects.toThrow(
      /Wrong number of parameter bindings/,
    );
  });

  it("counts a repeated numbered placeholder once and ignores text and comments", async () => {
    const d1 = createTestD1();
    const row = await d1
      .prepare("SELECT ?1 AS a, ?1 AS b, '?2' AS c -- ?3\n")
      .bind(5)
      .first();
    expect(row).toEqual({ a: 5, b: 5, c: "?2" });
  });

  it("applies the same checks inside a batch, writing nothing", async () => {
    const d1 = await fresh();
    await expect(
      d1.batch([
        d1.prepare("INSERT INTO t (name) VALUES ('a')"),
        d1.prepare("SELECT ?, ?").bind(1),
      ]),
    ).rejects.toThrow(/Wrong number of parameter bindings/);
    await expect(
      d1.batch([
        d1.prepare("INSERT INTO t (name) VALUES ('a')"),
        d1.prepare("SELECT ?101"),
      ]),
    ).rejects.toThrow(/100 bound parameters/);
    expect(await count(d1)).toBe(0);
  });
});

describe("invocation accounting and run()", () => {
  it("does not expose an uncharged execute on statements", () => {
    const stmt = createTestD1().prepare("SELECT 1");
    expect(Reflect.has(stmt, "execute")).toBe(false);
  });

  it("returns rows from run() like all()", async () => {
    const d1 = await fresh();
    await d1.exec("INSERT INTO t (name) VALUES ('a')");
    const res = await d1.prepare("SELECT name FROM t").run();
    expect(res.results).toEqual([{ name: "a" }]);
    expect(res.meta.rows_read).toBe(1);
  });
});

describe("one statement per prepare", () => {
  it("rejects trailing statements instead of dropping them", async () => {
    const d1 = await fresh();
    await expect(d1.prepare("SELECT 1; SELECT 2").all()).rejects.toThrow(
      /one statement/i,
    );
    await expect(d1.prepare("SELECT 1; DROP TABLE t").all()).rejects.toThrow(
      /one statement/i,
    );
    await expect(d1.prepare("SELECT 1;  ").all()).resolves.toBeDefined();
    expect(await count(d1)).toBe(0);
  });
});

describe("trigger bodies", () => {
  const trigger = `CREATE TRIGGER t1 AFTER INSERT ON t BEGIN
    INSERT INTO log (msg) VALUES (CASE WHEN new.name = 'x' THEN 'ex' ELSE new.name END);
    INSERT INTO log (msg) VALUES ('second');
  END`;

  it("accepts CREATE TRIGGER through exec and prepare, and the trigger fires", async () => {
    const d1 = await fresh();
    await d1.exec("CREATE TABLE log (msg TEXT)");
    const res = await d1.exec(`${trigger}; INSERT INTO t (name) VALUES ('x')`);
    expect(res.count).toBe(2);
    expect(await d1.prepare("SELECT msg FROM log").raw()).toEqual([
      ["ex"],
      ["second"],
    ]);
    const other = await fresh();
    await other.exec("CREATE TABLE log (msg TEXT)");
    await expect(other.prepare(trigger).run()).resolves.toBeDefined();
  });

  it("still rejects a bare END or COMMIT after a trigger", async () => {
    const d1 = await fresh();
    await d1.exec("CREATE TABLE log (msg TEXT)");
    await expect(d1.exec("END")).rejects.toThrow(/interactive transactions/);
    await expect(d1.exec(`${trigger}; COMMIT`)).rejects.toThrow(
      /interactive transactions/,
    );
  });
});

describe("exec size limit is per statement", () => {
  it("lets a script exceed the limit as a whole but not per statement", async () => {
    const d1 = createTestD1({ maxStatementBytes: 30 });
    const stmt = "SELECT 'xxxxxxxxxxxxxxxxxx'"; // 27 bytes
    await expect(d1.exec(`${stmt}; ${stmt}; ${stmt}`)).resolves.toBeDefined();
    await expect(
      d1.exec(`${stmt}; SELECT '${"y".repeat(30)}'`),
    ).rejects.toThrow(/30 bytes/);
  });
});

describe("edge cases", () => {
  it("rejects an empty batch (inferred D1 behaviour)", async () => {
    await expect(createTestD1().batch([])).rejects.toThrow(
      /No SQL statements detected|empty|at least one/i,
    );
  });

  it("pins integers above 2^53 as an error, not a silent loss", async () => {
    // node:sqlite throws on read; D1 returns a lossy JS number. A test that
    // needs a 64-bit id must store and compare it as TEXT.
    const d1 = createTestD1();
    await expect(
      d1.prepare("SELECT 9007199254740993 AS v").first(),
    ).rejects.toThrow(/too large/i);
  });
});

describe("drizzle transaction()", () => {
  it("fails with the interactive-transactions error and never runs the callback", async () => {
    const d1 = createTestD1();
    await d1.exec("CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT)");
    const db = drizzle(d1 as never);
    let ran = false;
    const error = await db
      .transaction(async () => {
        ran = true;
      })
      .then(
        () => null,
        (e: unknown) => e,
      );
    expect(error).toBeInstanceOf(Error);
    expect(messages(error)).toMatch(/interactive transactions/);
    expect(ran).toBe(false);
    await expect(
      d1.batch([d1.prepare("INSERT INTO t (name) VALUES ('ok')")]),
    ).resolves.toHaveLength(1);
  });
});
