import { describe, expect, it } from "vitest";

import { d1Cases, d1Divergences } from "./cases";
import { createTestD1, type TestD1 } from "./d1";

const byName = (n: string) => {
  const c = d1Cases.find((x) => x.name === n);
  if (!c) throw new Error("missing case: " + n);
  return c;
};

type Fn = (...args: never[]) => unknown;
const bound = <T extends object>(target: T, prop: string | symbol) => {
  const v = Reflect.get(target, prop, target) as unknown;
  return typeof v === "function" ? (v as Fn).bind(target) : v;
};

// Wraps a stand-in, overriding prepare and/or batch, to simulate a stand-in
// that was loosened on purpose. Each test below must fail on the case's OWN
// message, so a case cannot pass vacuously or fail for an unrelated reason.
function loosen(
  db: TestD1,
  hooks: {
    sql?: (sql: string) => string;
    execSql?: (sql: string) => string;
    statement?: (sql: string, stmt: unknown) => unknown;
    batch?: (stmts: { run(): Promise<unknown> }[]) => Promise<unknown>;
  },
): TestD1 {
  return new Proxy(db, {
    get(target, prop) {
      if (prop === "prepare")
        return (sql: string) => {
          const stmt = target.prepare(hooks.sql ? hooks.sql(sql) : sql);
          return hooks.statement ? hooks.statement(sql, stmt) : stmt;
        };
      if (prop === "exec")
        return (sql: string) =>
          target.exec(
            hooks.execSql
              ? hooks.execSql(sql)
              : hooks.sql
                ? hooks.sql(sql)
                : sql,
          );
      if (prop === "batch" && hooks.batch) return hooks.batch;
      return bound(target, prop);
    },
  });
}

const stripReferences = (sql: string) =>
  sql.replace(/\bREFERENCES\s+\w+\s*\(\s*\w+\s*\)/gi, "");

const TXN = /^\s*(BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE)\b/i;

function proxyStatement<T extends object>(
  stmt: T,
  over: Record<string, (target: T) => unknown>,
) {
  return new Proxy(stmt, {
    get(s, p) {
      const make = typeof p === "string" ? over[p] : undefined;
      return make ? make(s) : bound(s, p);
    },
  });
}

describe("a loosened stand-in is caught by the case's own message", () => {
  it("foreign keys disabled", async () => {
    const db = loosen(createTestD1(), { sql: stripReferences });
    await expect(byName("foreign keys are enforced").run(db)).rejects.toThrow(
      /child row with no parent: expected a rejection/,
    );
  });

  it("batch that is not atomic", async () => {
    const db = loosen(createTestD1(), {
      batch: async (stmts) => {
        const out = [];
        for (const s of stmts) out.push(await s.run());
        return out;
      },
    });
    await expect(byName("batch rolls back atomically").run(db)).rejects.toThrow(
      /first statement of a failed batch must be rolled back/,
    );
  });

  it("binds padded or truncated to the placeholder count", async () => {
    const db = loosen(createTestD1(), {
      statement: (sql, stmt) => {
        const slots = (sql.match(/\?/g) ?? []).length;
        type S = { bind(...v: unknown[]): unknown };
        return proxyStatement(stmt as S, {
          bind:
            (s) =>
            (...v: unknown[]) =>
              s.bind(...Array.from({ length: slots }, (_, i) => v[i] ?? null)),
        });
      },
    });
    await expect(
      byName("bound-parameter arity mismatch is an error").run(db),
    ).rejects.toThrow(/two placeholders, one value: expected a rejection/);
  });

  it("transaction text passed through", async () => {
    const db = loosen(createTestD1(), {
      sql: (sql) => (TXN.test(sql) ? "SELECT 1" : sql),
    });
    await expect(
      byName("transaction text is rejected").run(db),
    ).rejects.toThrow(/prepare\(BEGIN TRANSACTION\): expected a rejection/);
  });

  it("SAVEPOINT alone passed through", async () => {
    const db = loosen(createTestD1(), {
      sql: (sql) => (/^\s*(SAVEPOINT|RELEASE)\b/i.test(sql) ? "SELECT 1" : sql),
    });
    await expect(
      byName("transaction text is rejected").run(db),
    ).rejects.toThrow(/prepare\(SAVEPOINT s1\): expected a rejection/);
  });

  it("meta.changes that always reports a hit", async () => {
    type S = {
      bind(...v: unknown[]): S;
      run(): Promise<{ meta: Record<string, unknown> }>;
    };
    const liar = (stmt: S): unknown =>
      proxyStatement(stmt, {
        bind:
          (s) =>
          (...v: unknown[]) =>
            liar(s.bind(...v)),
        run: (s) => async () => {
          const r = await s.run();
          return { ...r, meta: { ...r.meta, changes: 1 } };
        },
      });
    const db = loosen(createTestD1(), {
      statement: (_sql, stmt) => liar(stmt as S),
    });
    await expect(
      byName("meta.changes is 0 for an update matching no rows").run(db),
    ).rejects.toThrow(/changes for a miss: 1/);
  });

  it("an empty batch accepted", async () => {
    const db = loosen(createTestD1(), { batch: async () => [] });
    await expect(byName("an empty batch is rejected").run(db)).rejects.toThrow(
      /batch\(\[\]\): expected a rejection/,
    );
  });

  it("run() that differs from all()", async () => {
    const db = loosen(createTestD1(), {
      statement: (_sql, stmt) => {
        type S = { run(): Promise<{ results: unknown[] }> };
        return proxyStatement(stmt as S, {
          run: (s) => async () => ({ ...(await s.run()), results: [] }),
        });
      },
    });
    await expect(byName("run() equals all()").run(db)).rejects.toThrow(
      /run\(\) and all\(\) results differ/,
    );
  });

  // Passes the first batch call (the case's control) to the real stand-in and
  // applies the loosened behaviour from the second call on.
  const afterControl = (
    real: TestD1,
    second: (stmts: { run(): Promise<unknown> }[]) => Promise<unknown>,
  ) => {
    let calls = 0;
    return loosen(real, {
      batch: async (stmts) =>
        ++calls === 1
          ? real.batch(stmts as Parameters<TestD1["batch"]>[0])
          : second(stmts),
    });
  };

  it("a failed batch that loses the row stored before it", async () => {
    const real = createTestD1();
    const db = afterControl(real, async () => {
      await real.exec("DELETE FROM t");
      throw new Error("UNIQUE constraint failed: t.id");
    });
    await expect(byName("batch rolls back atomically").run(db)).rejects.toThrow(
      /original row must survive the failed batch/,
    );
  });

  it("a batch that fails for another reason than the duplicate key", async () => {
    const db = afterControl(createTestD1(), async () => {
      throw new Error("boom");
    });
    await expect(byName("batch rolls back atomically").run(db)).rejects.toThrow(
      /batch with a duplicate key: rejected with an unexpected message/,
    );
  });

  it("a batch that never succeeds", async () => {
    const db = loosen(createTestD1(), {
      batch: async () => {
        throw new Error("UNIQUE constraint failed: t.id");
      },
    });
    await expect(byName("batch rolls back atomically").run(db)).rejects.toThrow(
      /control batch/,
    );
  });

  it("exec that runs only the first statement", async () => {
    const db = loosen(createTestD1(), {
      execSql: (sql) => sql.split(";")[0] ?? sql,
    });
    await expect(
      byName("exec creates every statement written on one line").run(db),
    ).rejects.toThrow(/tables after exec/);
  });

  it("exec that accepts transaction text", async () => {
    const db = loosen(createTestD1(), {
      execSql: (sql) => (TXN.test(sql) ? "SELECT 1" : sql),
    });
    await expect(
      byName("transaction text is rejected").run(db),
    ).rejects.toThrow(/exec\(BEGIN; COMMIT\): expected a rejection/);
  });
});

describe("divergence probes do not hide unrelated errors", () => {
  const probe = (name: string) => {
    const d = d1Divergences.find((x) => x.name === name);
    if (!d) throw new Error("missing divergence: " + name);
    return d;
  };

  it("a multi-line exec that fails for another reason is not 'rejected'", async () => {
    const db = loosen(createTestD1(), {
      execSql: () => {
        throw new Error("boom");
      },
    });
    await expect(
      probe("exec of one statement spanning lines").observe(db),
    ).rejects.toThrow(/boom/);
  });

  it("a PRAGMA probe checks that a valid child insert still works", async () => {
    const db = loosen(createTestD1(), {
      sql: (sql) =>
        /INSERT INTO q \(pid\) VALUES \(1\)/.test(sql) ? "SELECT bad" : sql,
    });
    await expect(
      probe("PRAGMA foreign_keys=OFF").observe(db),
    ).rejects.toThrow();
  });
});
