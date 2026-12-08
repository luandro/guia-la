import { describe, expect, it } from "vitest";

import { createTestD1 } from "./d1";

// Review round 4 for unit 07-0a.

describe("named parameters with non-ASCII names", () => {
  it.each([":é", "@é", "$é"])("rejects %s", async (name) => {
    const d1 = createTestD1();
    await expect(d1.prepare(`SELECT ${name}`).all()).rejects.toThrow(
      /named parameters/,
    );
  });
});

describe("exec() size limit", () => {
  it("counts the original segment bytes, trailing spaces in a comment included", async () => {
    const d1 = createTestD1({ maxStatementBytes: 30 });
    await expect(d1.exec(`SELECT 1 --${" ".repeat(30)}`)).rejects.toThrow(
      /30 bytes/,
    );
  });
});

describe("trigger bodies", () => {
  it("does not end the body at an end column", async () => {
    const d1 = createTestD1();
    await expect(
      d1.exec(
        "CREATE TABLE log (end INTEGER); CREATE TABLE t (x INTEGER); CREATE TRIGGER g AFTER INSERT ON t BEGIN UPDATE log SET end = 1; END",
      ),
    ).resolves.toBeDefined();
  });

  it("still rejects a transaction command after the trigger", async () => {
    const d1 = createTestD1();
    await expect(
      d1.exec(
        "CREATE TABLE t (x INTEGER); CREATE TRIGGER g AFTER INSERT ON t BEGIN SELECT 1; END; END",
      ),
    ).rejects.toThrow(/transactions/);
  });
});

describe("bind values", () => {
  it("accepts a plain byte array as a BLOB and rejects ordinary objects", async () => {
    const d1 = createTestD1();
    await expect(d1.prepare("SELECT ?").bind([0, 255]).raw()).resolves.toEqual([
      [[0, 255]],
    ]);
    await expect(d1.prepare("SELECT ?").bind({}).all()).rejects.toThrow(
      /unsupported/i,
    );
  });

  it("snapshots buffers at bind time, for reuse and for batch", async () => {
    const d1 = createTestD1();
    const buf = new Uint8Array([1]);
    const stmt = d1.prepare("SELECT ?").bind(buf.buffer);
    const view = d1.prepare("SELECT ?").bind(buf);
    buf[0] = 2;
    await expect(stmt.raw()).resolves.toEqual([[[1]]]);
    await expect(stmt.raw()).resolves.toEqual([[[1]]]);
    const out = await d1.batch([view]);
    expect(out[0]?.results).toEqual([{ "?": [1] }]);
  });
});

describe("ids above 2^53", () => {
  it("does not poison later statements on the handle", async () => {
    const d1 = createTestD1();
    await d1.exec(
      "CREATE TABLE t (id INTEGER PRIMARY KEY); INSERT INTO t (id) VALUES (9007199254740993);",
    );
    await expect(d1.prepare("SELECT 1 AS v").first("v")).resolves.toBe(1);
  });
});

describe("limit options set to undefined", () => {
  it("keep their defaults", async () => {
    const d1 = createTestD1({
      maxQueriesPerInvocation: undefined,
      maxBoundParameters: undefined,
      maxStatementBytes: undefined,
    });
    for (let i = 0; i < 50; i++) await d1.prepare("SELECT 1").all();
    await expect(d1.prepare("SELECT 1").all()).rejects.toThrow(/Too many/);
    d1.resetInvocation();
    await expect(
      d1
        .prepare(`SELECT ${Array(101).fill("?").join(",")}`)
        .bind(...Array(101).fill(1))
        .all(),
    ).rejects.toThrow(/100 bound parameters/);
  });
});
