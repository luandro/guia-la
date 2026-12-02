import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * scripts/require-env.sh fails closed when a required secret name is absent.
 * These tests assert names only: no test value is ever written to the repo.
 */

const script = join(
  import.meta.dirname,
  "..",
  "..",
  "scripts",
  "require-env.sh",
);
const baseEnv = { PATH: process.env.PATH ?? "/usr/bin:/bin" };

function run(
  args: string[],
  env: Record<string, string> = {},
): ReturnType<typeof spawnSync> {
  return spawnSync("bash", [script, ...args], {
    encoding: "utf8",
    env: { ...baseEnv, ...env },
  });
}

describe("scripts/require-env.sh", () => {
  it("exits 1 and names each missing secret", () => {
    const result = run(["GUIA_LA_MISSING_NAME"]);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      "require-env: missing required secret GUIA_LA_MISSING_NAME",
    );
    expect(result.stderr).toContain("docs/pipeline/credentials.md");
  });

  it("treats an empty value as missing", () => {
    const result = run(["GUIA_LA_EMPTY_NAME"], { GUIA_LA_EMPTY_NAME: "" });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("GUIA_LA_EMPTY_NAME");
  });

  it("exits 0 when every name is present and never prints a value", () => {
    const value = "test-value-that-must-not-be-echoed-7f21";
    const result = run(["GUIA_LA_PRESENT_NAME"], {
      GUIA_LA_PRESENT_NAME: value,
    });

    expect(result.status).toBe(0);
    expect(result.stdout).toContain("require-env: OK");
    expect(result.stdout).not.toContain(value);
    expect(result.stderr).not.toContain(value);
  });

  it("exits 1 when any one of several names is missing", () => {
    const result = run(["GUIA_LA_PRESENT_NAME", "GUIA_LA_ABSENT_NAME"], {
      GUIA_LA_PRESENT_NAME: "present",
    });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("GUIA_LA_ABSENT_NAME");
    expect(result.stderr).not.toContain("GUIA_LA_PRESENT_NAME");
  });

  it.each(["missing", "present", "name", "BASH_VERSION"])(
    "treats %s as missing when it is not exported (no shell-variable collision)",
    (name) => {
      const result = run([name]);

      expect(result.status).toBe(1);
      expect(result.stderr).toContain(name);
    },
  );

  it("never prints a value even under bash -x tracing", () => {
    const value = "trace-value-that-must-not-be-echoed-3c9e";
    const result = spawnSync("bash", ["-x", script, "GUIA_LA_TRACED_NAME"], {
      encoding: "utf8",
      env: { ...baseEnv, GUIA_LA_TRACED_NAME: value },
    });

    expect(result.status).toBe(0);
    expect(result.stdout).not.toContain(value);
    expect(result.stderr).not.toContain(value);
  });

  it("rejects a non-ASCII name even under a UTF-8 locale", () => {
    // In a UTF-8 locale bash's [A-Za-z] ranges also match letters such as
    // "é", so name validation must not depend on the caller's locale.
    const result = run(["BUILDÉ_NAME"], { LC_ALL: "en_US.UTF-8" });

    expect(result.status).toBe(2);
    expect(result.stderr).toContain("invalid name");
  });

  it("rejects an invalid name with exit 2 before expanding it", () => {
    const marker = join(tmpdir(), `require-env-${process.pid}-${Date.now()}`);
    const result = run([`x[$(touch ${marker})]`]);

    expect(result.status).toBe(2);
    expect(result.stderr).toContain("invalid name");
    expect(existsSync(marker)).toBe(false);
  });

  it("prints usage and exits 2 with no arguments", () => {
    const result = run([]);

    expect(result.status).toBe(2);
    expect(result.stderr.toLowerCase()).toContain("usage");
  });
});
