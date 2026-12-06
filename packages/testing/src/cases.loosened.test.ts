import { describe, expect, it } from "vitest";

import { d1Cases } from "./cases";
import { createTestD1, type TestD1 } from "./d1";

const byName = (n: string) => {
  const c = d1Cases.find((x) => x.name === n);
  if (!c) throw new Error("missing case: " + n);
  return c;
};

// Red proof: a stand-in loosened on purpose must be caught by a case, so the
// case set cannot pass vacuously.
function withoutForeignKeys(db: TestD1): TestD1 {
  const strip = (sql: string) =>
    sql.replace(/\bREFERENCES\s+\w+\s*\(\s*\w+\s*\)/gi, "");
  return new Proxy(db, {
    get(target, prop) {
      if (prop === "prepare")
        return (sql: string) => target.prepare(strip(sql));
      if (prop === "exec") return (sql: string) => target.exec(strip(sql));
      const v = Reflect.get(target, prop, target);
      return typeof v === "function" ? v.bind(target) : v;
    },
  });
}

function nonAtomicBatch(db: TestD1): TestD1 {
  return new Proxy(db, {
    get(target, prop) {
      if (prop === "batch")
        return async (stmts: { run(): Promise<unknown> }[]) => {
          const out = [];
          for (const s of stmts) out.push(await s.run());
          return out;
        };
      const v = Reflect.get(target, prop, target);
      return typeof v === "function" ? v.bind(target) : v;
    },
  });
}

// Pads or truncates the values to the placeholder count, as a stand-in that
// never checks arity would effectively behave.
function lenientBinds(db: TestD1): TestD1 {
  return new Proxy(db, {
    get(target, prop) {
      if (prop === "prepare")
        return (sql: string) => {
          const stmt = target.prepare(sql);
          const slots = (sql.match(/\?/g) ?? []).length;
          return new Proxy(stmt, {
            get(s, p) {
              if (p === "bind")
                return (...v: unknown[]) =>
                  s.bind(
                    ...Array.from({ length: slots }, (_, i) => v[i] ?? null),
                  );
              const x = Reflect.get(s, p, s);
              return typeof x === "function" ? x.bind(s) : x;
            },
          });
        };
      const v = Reflect.get(target, prop, target);
      return typeof v === "function" ? v.bind(target) : v;
    },
  });
}

describe("a loosened stand-in is caught by the case set", () => {
  it("foreign keys disabled", async () => {
    await expect(
      byName("foreign keys are enforced").run(
        withoutForeignKeys(createTestD1()),
      ),
    ).rejects.toThrow();
  });
  it("batch that is not atomic", async () => {
    await expect(
      byName("batch rolls back atomically").run(nonAtomicBatch(createTestD1())),
    ).rejects.toThrow();
  });
  it("binds padded so arity is not checked", async () => {
    await expect(
      byName("bound-parameter arity mismatch is an error").run(
        lenientBinds(createTestD1()),
      ),
    ).rejects.toThrow();
  });
});
