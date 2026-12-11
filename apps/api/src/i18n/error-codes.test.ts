import { ERROR_CODES } from "@guia-la/contracts";
import { UI_LOCALES } from "@guia-la/core";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const dir = import.meta.dirname;
const read = (f: string) =>
  JSON.parse(readFileSync(join(dir, f), "utf8")) as Record<string, unknown>;

describe("error code catalogs (D-14)", () => {
  it("the code list is real", () => {
    expect(ERROR_CODES).toContain("internal_error");
    expect(ERROR_CODES.length).toBeGreaterThanOrEqual(10);
  });

  it.each([...UI_LOCALES])(
    "%s has a non-empty key for every code and no extras",
    (locale) => {
      const cat = read(`error-codes.${locale}.json`);
      for (const code of ERROR_CODES) {
        expect(typeof cat[code], `${locale}:${code}`).toBe("string");
        expect(
          (cat[code] as string).trim().length,
          `${locale}:${code}`,
        ).toBeGreaterThan(0);
      }
      expect(Object.keys(cat).sort()).toEqual([...ERROR_CODES].sort());
    },
  );

  it("the meta file flags machine translation per locale", () => {
    const meta = read("error-codes.meta.json") as Record<
      string,
      { machineTranslated: boolean }
    >;
    for (const l of UI_LOCALES)
      expect(typeof meta[l]?.machineTranslated, l).toBe("boolean");
    expect(meta.en?.machineTranslated).toBe(false);
  });
});
