import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createTestD1 } from "./d1";

let dir: string;
let file: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "test-d1-file-"));
  file = join(dir, "db.sqlite");
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("file-backed TestD1", () => {
  it("persists to disk and a second handle reads the row", async () => {
    const d1 = createTestD1({ filename: file });
    await d1.exec("CREATE TABLE t (x INTEGER);");
    await d1.prepare("INSERT INTO t (x) VALUES (?)").bind(1).run();

    expect(existsSync(file)).toBe(true);

    const second = createTestD1({ filename: file });
    const row = await second
      .prepare("SELECT count(*) AS n FROM t")
      .first<{ n: number }>();
    expect(row?.n).toBe(1);
  });

  it("still rejects PRAGMA and keeps foreign keys on", async () => {
    const d1 = createTestD1({ filename: file });
    await d1.exec(
      "CREATE TABLE parent (id INTEGER PRIMARY KEY);" +
        " CREATE TABLE child (id INTEGER PRIMARY KEY, pid INTEGER REFERENCES parent(id));",
    );

    expect(existsSync(file)).toBe(true);

    await expect(d1.prepare("PRAGMA foreign_keys=OFF").run()).rejects.toThrow(
      /PRAGMA, ATTACH and DETACH/,
    );
    await expect(
      d1.prepare("INSERT INTO child (id, pid) VALUES (1, 99)").run(),
    ).rejects.toThrow(/FOREIGN KEY/);
  });

  it("closes the file handle", async () => {
    const d1 = createTestD1({ filename: file });
    await d1.exec("CREATE TABLE t (x INTEGER);");
    expect(typeof d1.close).toBe("function");
    d1.close();
    await expect(d1.prepare("SELECT 1 AS x").all()).rejects.toThrow();
  });
});
