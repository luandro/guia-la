import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it } from "vitest";

import { compareCatalogs, flattenKeys } from "./i18n-check.mjs";

describe("flattenKeys", () => {
  it("flattens nested catalogs to dot paths", () => {
    expect(
      flattenKeys({
        common: { appName: "x", go: "y" },
        places: { empty: "z" },
      }),
    ).toEqual(new Set(["common.appName", "common.go", "places.empty"]));
  });

  it("keeps plural-suffixed keys as distinct keys", () => {
    expect(
      flattenKeys({ places: { count_one: "a", count_other: "b" } }),
    ).toEqual(new Set(["places.count_one", "places.count_other"]));
  });
});

describe("compareCatalogs", () => {
  const reference = {
    common: { appName: "x", go: "y" },
    places: { empty: "z", count_one: "a", count_other: "b" },
  };

  it("reports no problems when every locale matches the reference", () => {
    const problems = compareCatalogs(reference, {
      "pt-BR": reference,
      de: {
        common: { appName: "x", go: "y" },
        places: { empty: "z", count_one: "a", count_other: "b" },
      },
    });
    expect(problems).toEqual([]);
  });

  it("names the locale and each missing key", () => {
    const problems = compareCatalogs(reference, {
      nl: { common: { appName: "x" }, places: {} },
    });
    expect(problems).toContain("nl: missing key places.empty");
    expect(problems).toContain("nl: missing key common.go");
    expect(problems).toContain("nl: missing key places.count_one");
    expect(problems).toContain("nl: missing key places.count_other");
  });

  it("names the locale and each extra key", () => {
    const problems = compareCatalogs(reference, {
      de: {
        common: { appName: "x", go: "y", legacy: "old" },
        places: { empty: "z", count_one: "a", count_other: "b" },
      },
    });
    expect(problems).toEqual(["de: extra key common.legacy"]);
  });

  it("reports both missing and extra keys together", () => {
    const problems = compareCatalogs(reference, {
      fr: { common: { appName: "x", oops: "e" }, places: { empty: "z" } },
    });
    expect(problems).toEqual([
      "fr: missing key common.go",
      "fr: missing key places.count_one",
      "fr: missing key places.count_other",
      "fr: extra key common.oops",
    ]);
  });

  it("fails an empty value (a blank string is a missing string, D-14)", () => {
    const problems = compareCatalogs(reference, {
      "pt-BR": {
        common: { appName: "x", go: "" },
        places: { empty: "z", count_one: "a", count_other: "b" },
      },
    });
    expect(problems).toEqual(["pt-BR: empty value for key common.go"]);
  });

  it("fails a non-string value (number, boolean, null)", () => {
    const problems = compareCatalogs(reference, {
      de: {
        common: { appName: 42, go: "y" },
        places: {
          empty: "z",
          count_one: "a",
          count_other: true,
        },
      },
    });
    expect(problems).toContain("de: non-string value for key common.appName");
    expect(problems).toContain(
      "de: non-string value for key places.count_other",
    );
  });

  it("fails a value that drops an interpolation placeholder", () => {
    const withPlaceholders = {
      common: { appName: "x", go: "y" },
      places: {
        empty: "z",
        count_one: "{{count}} place",
        count_other: "{{count}} places",
      },
    };
    const problems = compareCatalogs(withPlaceholders, {
      fr: {
        common: { appName: "x", go: "y" },
        places: {
          empty: "z",
          count_one: "un lieu",
          count_other: "{{count}} lieux",
        },
      },
    });
    expect(problems).toEqual([
      "fr: placeholders for key places.count_one differ from reference (reference: {count}, value: {})",
    ]);
  });

  it("fails a value that adds or renames a placeholder", () => {
    const withPlaceholders = {
      common: { appName: "x", go: "y" },
      places: { empty: "{{count}} z", count_one: "a", count_other: "b" },
    };
    const problems = compareCatalogs(withPlaceholders, {
      nl: {
        common: { appName: "x", go: "y" },
        places: { empty: "{{n}}", count_one: "a", count_other: "b" },
      },
    });
    expect(problems).toEqual([
      "nl: placeholders for key places.empty differ from reference (reference: {count}, value: {n})",
    ]);
  });

  it("accepts matching placeholders regardless of spacing around the name", () => {
    const withPlaceholders = {
      common: { appName: "x", go: "y" },
      places: { empty: "z", count_one: "{{count}} a", count_other: "b" },
    };
    const problems = compareCatalogs(withPlaceholders, {
      es: {
        common: { appName: "x", go: "y" },
        places: { empty: "z", count_one: "{{ count }} a", count_other: "b" },
      },
    });
    expect(problems).toEqual([]);
  });

  it("validates placeholders for a literal dotted key against a nested reference", () => {
    // A candidate may write the flattened path as one literal key (i18next
    // accepts both shapes); the placeholder check must still see its value.
    // Regression: valueAt() could not walk a literal dotted key, so the
    // missing {{destination}} passed the gate (PR #15 CodeRabbit review).
    const problems = compareCatalogs(
      { places: { listTitle: "Places in {{destination}}" } },
      { nl: { "places.listTitle": "Plaatsen" } },
    );
    expect(problems).toEqual([
      "nl: placeholders for key places.listTitle differ from reference (reference: {destination}, value: {})",
    ]);
  });

  it("validates placeholders when the reference itself uses a literal dotted key", () => {
    const problems = compareCatalogs(
      { "places.listTitle": "Places in {{destination}}" },
      { nl: { places: { listTitle: "Plaatsen" } } },
    );
    expect(problems).toEqual([
      "nl: placeholders for key places.listTitle differ from reference (reference: {destination}, value: {})",
    ]);
  });

  it("flags empty and non-string values in the reference catalog too", () => {
    const badReference = {
      common: { appName: "", go: "y" },
      places: { empty: "z", count_one: "a", count_other: 3 },
    };
    const problems = compareCatalogs(badReference, { fr: badReference });
    expect(problems).toContain("en: empty value for key common.appName");
    expect(problems).toContain(
      "en: non-string value for key places.count_other",
    );
  });
});

describe("widget catalogs", () => {
  it("fails and names a widget key missing from one locale", () => {
    const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
    const dir = mkdtempSync(join(tmpdir(), "i18n-widget-"));
    const scriptDir = join(dir, "tools", "i18n-check");
    const appLocales = join(dir, "apps", "app", "src", "i18n", "locales");
    const widgetLocales = join(dir, "packages", "widgets", "places", "locales");
    mkdirSync(scriptDir, { recursive: true });
    mkdirSync(appLocales, { recursive: true });
    mkdirSync(widgetLocales, { recursive: true });
    copyFileSync(
      join(root, "tools/i18n-check/i18n-check.mjs"),
      join(scriptDir, "i18n-check.mjs"),
    );
    for (const locale of ["en", "pt-BR", "es", "fr", "nl", "de"]) {
      copyFileSync(
        join(root, "apps/app/src/i18n/locales", `${locale}.json`),
        join(appLocales, `${locale}.json`),
      );
      writeFileSync(
        join(widgetLocales, `${locale}.json`),
        JSON.stringify(
          locale === "nl" ? {} : { widgets: { places: { empty: "Empty" } } },
        ),
      );
    }
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")),
    );
    const run = spawnSync(
      process.execPath,
      [join(scriptDir, "i18n-check.mjs")],
      { encoding: "utf8", env },
    );
    expect(run.status).not.toBe(0);
    expect(run.stderr).toContain("places");
    expect(run.stderr).toContain("widgets.places.empty");
    expect(run.stderr).toContain("nl");
  });
});

describe("CLI entry (main-module detection)", () => {
  // The gate only checks catalogs when main() runs. A hand-built
  // `file://${process.argv[1]}` URL misses symlinked script paths (argv[1]
  // is not realpath'd; import.meta.url is), so a symlinked invocation used
  // to skip every check and exit 0. Run the real CLI through a symlink with
  // a planted missing key and require the failure exit.
  it("still fails when invoked through a symlinked script path", () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const script = join(here, "i18n-check.mjs");
    const localesDir = join(
      here,
      "..",
      "..",
      "apps",
      "app",
      "src",
      "i18n",
      "locales",
    );
    const dir = mkdtempSync(join(tmpdir(), "i18n-check-symlink-"));
    try {
      // Isolated temp tree mirroring the repo layout (T320): the script
      // resolves locales from the realpath of its own location, so a copy
      // at <tmp>/tools/i18n-check/ reads <tmp>/apps/.../locales/. The script
      // imports only node: builtins, so nothing else needs copying. The
      // missing key is planted in the temp nl.json only — the real catalogs
      // are never written, so a crash cannot leak an edit into the checkout.
      const tmpScriptDir = join(dir, "tools", "i18n-check");
      const tmpLocalesDir = join(dir, "apps", "app", "src", "i18n", "locales");
      mkdirSync(tmpScriptDir, { recursive: true });
      mkdirSync(tmpLocalesDir, { recursive: true });
      const tmpScript = join(tmpScriptDir, "i18n-check.mjs");
      copyFileSync(script, tmpScript);
      for (const file of readdirSync(localesDir)) {
        if (file.endsWith(".json")) {
          copyFileSync(join(localesDir, file), join(tmpLocalesDir, file));
        }
      }

      const tmpNlPath = join(tmpLocalesDir, "nl.json");
      const catalog = JSON.parse(readFileSync(tmpNlPath, "utf8")) as Record<
        string,
        Record<string, unknown>
      >;
      const section = Object.keys(catalog)[0];
      const key = Object.keys(catalog[section])[0];
      delete catalog[section][key];
      // copyFileSync inherits the source mode; the temp copy must be
      // writable even when the real catalog is read-only (isolation guard).
      chmodSync(tmpNlPath, 0o644);
      writeFileSync(tmpNlPath, `${JSON.stringify(catalog, null, 2)}\n`);

      const link = join(dir, "i18n-check.mjs");
      symlinkSync(tmpScript, link);
      const run = spawnSync(process.execPath, [link], { encoding: "utf8" });

      expect(run.status).not.toBe(0);
      expect(run.stderr).toContain(`missing key ${section}.${key}`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 30_000);

  // Isolation guard (T320): the symlink scenario must not write the real
  // catalog. Re-run that single test (name-filtered, so this guard cannot
  // recurse into itself) against a disposable copy, never the real
  // checkout: a mkdtemp tree mirrors the repo layout
  // (tools/i18n-check/{i18n-check.test.ts,i18n-check.mjs} and
  // apps/app/src/i18n/locales/*.json copied in, node_modules symlinked so
  // "vitest" resolves), and the real vitest binary runs with cwd/root at
  // the temp tree and an explicit config placed there, so no repo vitest
  // config or workspace loads. Assert the temp copy of nl.json is
  // mtime- and hash-identical afterwards -- a scenario that plants its
  // missing key rewrites it (then restores the content), so its mtime
  // changes even though the hash returns -- and that the real nl.json is
  // untouched too. Containing the child in a disposable tree means a
  // regressed scenario cannot overwrite the real catalog and strand it
  // if killed before restoring, and concurrent guard runs cannot capture
  // and restore each other's modified content.
  it("symlink scenario never writes the real nl catalog", () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const root = join(here, "..", "..");
    const realNlPath = join(
      root,
      "apps",
      "app",
      "src",
      "i18n",
      "locales",
      "nl.json",
    );
    const hashOf = (path: string) =>
      createHash("sha256").update(readFileSync(path)).digest("hex");
    const beforeRealMtimeNs = statSync(realNlPath, { bigint: true }).mtimeNs;
    const beforeRealHash = hashOf(realNlPath);
    const dir = mkdtempSync(join(tmpdir(), "i18n-check-guard-"));
    try {
      const tmpScriptDir = join(dir, "tools", "i18n-check");
      const tmpLocalesDir = join(dir, "apps", "app", "src", "i18n", "locales");
      const localesDir = join(root, "apps", "app", "src", "i18n", "locales");
      mkdirSync(tmpScriptDir, { recursive: true });
      mkdirSync(tmpLocalesDir, { recursive: true });
      copyFileSync(
        join(here, "i18n-check.test.ts"),
        join(tmpScriptDir, "i18n-check.test.ts"),
      );
      copyFileSync(
        join(here, "i18n-check.mjs"),
        join(tmpScriptDir, "i18n-check.mjs"),
      );
      for (const file of readdirSync(localesDir)) {
        if (file.endsWith(".json")) {
          copyFileSync(join(localesDir, file), join(tmpLocalesDir, file));
        }
      }
      symlinkSync(join(root, "node_modules"), join(dir, "node_modules"));
      writeFileSync(
        join(dir, "vitest.config.mjs"),
        'export default { test: { include: ["tools/**/*.{test,spec}.ts"] } };\n',
      );

      const tmpNlPath = join(tmpLocalesDir, "nl.json");
      const beforeTmpMtimeNs = statSync(tmpNlPath, { bigint: true }).mtimeNs;
      const beforeTmpHash = hashOf(tmpNlPath);

      const run = spawnSync(
        process.execPath,
        [
          join(root, "node_modules", "vitest", "vitest.mjs"),
          "run",
          "tools/i18n-check/i18n-check.test.ts",
          "-t",
          "still fails when invoked through a symlinked script path",
          "--root",
          dir,
          "--config",
          join(dir, "vitest.config.mjs"),
        ],
        { cwd: dir, encoding: "utf8", timeout: 120_000 },
      );
      if (run.status !== 0) {
        throw new Error(
          `inner symlink test exited ${run.status} (${run.error?.message ?? "no spawn error"}):\n${run.stdout}\n${run.stderr}`,
        );
      }
      const afterTmpMtimeNs = statSync(tmpNlPath, { bigint: true }).mtimeNs;
      if (afterTmpMtimeNs !== beforeTmpMtimeNs) {
        throw new Error(
          `temp nl catalog mtime changed (${beforeTmpMtimeNs} -> ${afterTmpMtimeNs}): the symlink scenario wrote ${tmpNlPath}`,
        );
      }
      expect(hashOf(tmpNlPath)).toBe(beforeTmpHash);
      const afterRealMtimeNs = statSync(realNlPath, { bigint: true }).mtimeNs;
      if (afterRealMtimeNs !== beforeRealMtimeNs) {
        throw new Error(
          `real nl catalog mtime changed (${beforeRealMtimeNs} -> ${afterRealMtimeNs}): the symlink scenario wrote ${realNlPath}`,
        );
      }
      expect(hashOf(realNlPath)).toBe(beforeRealHash);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 180_000);

  // Guard the real catalog: no test may leak an edit into it; it must parse.
  afterEach(() => {
    const here = dirname(fileURLToPath(import.meta.url));
    const nlPath = join(
      here,
      "..",
      "..",
      "apps",
      "app",
      "src",
      "i18n",
      "locales",
      "nl.json",
    );
    expect(() => JSON.parse(readFileSync(nlPath, "utf8"))).not.toThrow();
  });
});
