import { spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it } from "vitest";

// Issue #148: a run that skipped the workspace checks must not end with the
// same line as a full run, so a docs-only pass cannot be read as a code pass.
// check.sh runs in a scratch tree with no-op stand-ins for the docs checks it
// calls, so this test never writes the generated planning views of the real
// checkout and never recurses into pnpm check.
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const MARKED = "check: OK (docs only; workspace checks skipped)";

function write(path: string, body: string, mode = 0o644) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, body);
  chmodSync(path, mode);
}

describe("scripts/check.sh", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  function sandbox(opts: { nodeModules: boolean; pnpmExit?: number }) {
    const dir = mkdtempSync(join(tmpdir(), "check-sh-"));
    dirs.push(dir);
    mkdirSync(join(dir, "scripts"));
    copyFileSync(
      join(root, "scripts", "check.sh"),
      join(dir, "scripts", "check.sh"),
    );
    const ok = "#!/usr/bin/env bash\nexit 0\n";
    write(join(dir, "scripts", "check-docs.sh"), ok, 0o755);
    write(join(dir, "scripts", "check-legacy.sh"), ok, 0o755);
    write(join(dir, "scripts", "hooks", "test-hooks.sh"), ok, 0o755);
    write(join(dir, "planning", "tools", "build.py"), "");
    write(join(dir, "planning", "tools", "check.py"), "");
    if (opts.nodeModules) mkdirSync(join(dir, "node_modules"));
    // A stand-in pnpm that records its arguments and exits as told.
    const bin = join(dir, "bin");
    write(
      join(bin, "pnpm"),
      `#!/usr/bin/env bash\necho "fake-pnpm $*"\nexit ${opts.pnpmExit ?? 0}\n`,
      0o755,
    );
    return { dir, path: `${bin}:${process.env.PATH ?? ""}` };
  }

  function run(dir: string, env: NodeJS.ProcessEnv) {
    const res = spawnSync("bash", [join(dir, "scripts", "check.sh")], {
      cwd: dir,
      env: { ...process.env, CHECK_DOCS_ONLY: "", ...env },
      encoding: "utf8",
    });
    const lines = res.stdout.trimEnd().split("\n");
    return { ...res, lines, last: lines.at(-1) };
  }

  it("marks a CHECK_DOCS_ONLY run on its last line", () => {
    const { dir, path } = sandbox({ nodeModules: true });
    const res = run(dir, { PATH: path, CHECK_DOCS_ONLY: "1" });
    expect(res.status, res.stderr).toBe(0);
    expect(res.last).toBe(MARKED);
    expect(res.lines).not.toContain("check: OK");
    expect(res.stdout).not.toContain("fake-pnpm");
  });

  it("marks a run without node_modules on its last line", () => {
    const { dir, path } = sandbox({ nodeModules: false });
    const res = run(dir, { PATH: path });
    expect(res.status, res.stderr).toBe(0);
    expect(res.last).toBe(MARKED);
    expect(res.stdout).not.toContain("fake-pnpm");
  });

  it("ends a full run with a bare check: OK after pnpm check", () => {
    const { dir, path } = sandbox({ nodeModules: true });
    const res = run(dir, { PATH: path });
    expect(res.status, res.stderr).toBe(0);
    expect(res.lines).toContain("fake-pnpm check");
    expect(res.last).toBe("check: OK");
  });

  it("fails without any OK line when pnpm check fails", () => {
    const { dir, path } = sandbox({ nodeModules: true, pnpmExit: 1 });
    const res = run(dir, { PATH: path });
    // Reached pnpm check and failed there, not in an earlier docs step.
    expect(res.lines).toContain("fake-pnpm check");
    expect(res.status).not.toBe(0);
    expect(res.stdout).not.toContain("check: OK");
  });
});
