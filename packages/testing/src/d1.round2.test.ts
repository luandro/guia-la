import { describe, expect, it } from "vitest";

import { createTestD1 } from "./d1";

// Review round 2 for unit 07-0a.

const FK_DDL =
  "CREATE TABLE p (id INTEGER PRIMARY KEY); CREATE TABLE c (pid INTEGER REFERENCES p(id));";

describe("PRAGMA, ATTACH and DETACH are rejected by token", () => {
  const spellings = [
    "PRAGMA foreign_keys=OFF",
    'PRAGMA "foreign_keys"=0',
    "PRAGMA [foreign_keys]=0",
    "PRAGMA foreign_keys/**/=0",
    'PRAGMA main."foreign_keys" = OFF',
    "PRAGMA /*x*/ foreign_keys=OFF",
    "EXPLAIN PRAGMA foreign_keys=0",
    "pragma\tforeign_keys\n=0",
    "PRAGMA foreign_keys",
    "ATTACH ':memory:' AS other",
    "DETACH other",
  ];

  it.each(spellings)("rejects %j via exec and prepare", async (text) => {
    const d1 = createTestD1();
    await d1.exec(FK_DDL);
    await expect(d1.exec(text)).rejects.toThrow(/PRAGMA, ATTACH and DETACH/);
    await expect(d1.prepare(text).all()).rejects.toThrow(
      /PRAGMA, ATTACH and DETACH/,
    );
    await expect(
      d1.prepare("INSERT INTO c (pid) VALUES (9)").run(),
    ).rejects.toThrow(/FOREIGN KEY/);
  });

  it("does not reject the words inside text or quoted identifiers", async () => {
    const d1 = createTestD1();
    await expect(
      d1.prepare("SELECT 'pragma attach' AS \"detach\"").all(),
    ).resolves.toBeDefined();
  });

  it("no longer has a foreignKeys option to switch enforcement off", async () => {
    const d1 = createTestD1({ foreignKeys: false } as never);
    await d1.exec(FK_DDL);
    await expect(
      d1.prepare("INSERT INTO c (pid) VALUES (9)").run(),
    ).rejects.toThrow(/FOREIGN KEY/);
  });
});

describe("trigger mode needs CREATE [TEMP] TRIGGER at the start", () => {
  it.each([
    "CREATE TABLE x (trigger TEXT, begin TEXT); BEGIN",
    "CREATE VIEW v AS SELECT 1 AS trigger, 2 AS begin; BEGIN",
  ])("still splits and rejects %j", async (text) => {
    const d1 = createTestD1();
    await expect(d1.exec(text)).rejects.toThrow(/interactive transactions/);
    const tables = await d1
      .prepare("SELECT COUNT(*) AS n FROM sqlite_master")
      .first("n");
    expect(tables).toBe(0);
  });

  it("rejects a second statement before the first one runs", async () => {
    const d1 = createTestD1();
    await expect(
      d1.prepare("CREATE TABLE trigger (begin INTEGER); SELECT 2").run(),
    ).rejects.toThrow(/one statement/i);
    const tables = await d1
      .prepare("SELECT COUNT(*) AS n FROM sqlite_master")
      .first("n");
    expect(tables).toBe(0);
  });

  it("accepts CREATE TEMP TRIGGER bodies", async () => {
    const d1 = createTestD1();
    await d1.exec("CREATE TABLE a (id INTEGER); CREATE TABLE log (m TEXT);");
    const res = await d1.exec(
      "CREATE TEMP TRIGGER g AFTER INSERT ON a BEGIN INSERT INTO log VALUES ('x'); END; INSERT INTO a VALUES (1)",
    );
    expect(res.count).toBe(2);
    expect(await d1.prepare("SELECT COUNT(*) AS n FROM log").first("n")).toBe(
      1,
    );
  });
});

describe("exec() text rules", () => {
  it("rejects placeholders of every kind", async () => {
    const d1 = createTestD1();
    await d1.exec("CREATE TABLE t (v)");
    for (const text of [
      "SELECT ?101",
      "INSERT INTO t VALUES (?)",
      "SELECT ?1",
      "SELECT :a",
      "SELECT @a",
      "SELECT $a",
    ]) {
      await expect(d1.exec(text)).rejects.toThrow(
        /bound parameters|named parameters/,
      );
    }
    expect(await d1.prepare("SELECT COUNT(*) AS n FROM t").first("n")).toBe(0);
  });

  it("counts leading comments toward the byte limit", async () => {
    const d1 = createTestD1({ maxStatementBytes: 30 });
    await expect(d1.exec(`/* ${"c".repeat(40)} */ SELECT 1`)).rejects.toThrow(
      /30 bytes/,
    );
    await expect(d1.exec("SELECT 1; -- " + "c".repeat(40))).rejects.toThrow(
      /30 bytes/,
    );
  });
});

describe("meta.changes is the statement's own count", () => {
  it("ignores rows written by triggers, which rows_written includes", async () => {
    const d1 = createTestD1();
    await d1.exec(
      `CREATE TABLE a (id INTEGER); CREATE TABLE log (m TEXT);
       CREATE TRIGGER g AFTER INSERT ON a BEGIN INSERT INTO log VALUES ('1'); INSERT INTO log VALUES ('2'); END;`,
    );
    const single = await d1.prepare("INSERT INTO a VALUES (1)").run();
    expect(single.meta.changes).toBe(1);
    expect(single.meta.rows_written).toBe(3);
    const [batched] = await d1.batch([d1.prepare("INSERT INTO a VALUES (2)")]);
    expect(batched?.meta.changes).toBe(1);
    const read = await d1.prepare("SELECT * FROM a").all();
    expect(read.meta.changes).toBe(0);
    const none = await d1.prepare("UPDATE a SET id = 9 WHERE id = 99").run();
    expect(none.meta.changes).toBe(0);
  });
});

describe("empty SQL and mixed parameter styles", () => {
  it.each(["", "   ", "-- only a comment", "/* c */ ;"])(
    "rejects empty SQL %j with a D1 error",
    async (text) => {
      const d1 = createTestD1();
      await expect(d1.prepare(text).all()).rejects.toThrow(
        /^D1_ERROR: .*empty/i,
      );
    },
  );

  it.each(["SELECT :a, ?", "SELECT ?1, @b", "SELECT $c, ?"])(
    "rejects named parameters, mixed or not, in %j",
    async (text) => {
      const d1 = createTestD1();
      await expect(d1.prepare(text).bind(1, 2).all()).rejects.toThrow(
        /^D1_ERROR: .*named parameters/i,
      );
    },
  );
});
