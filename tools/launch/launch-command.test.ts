// What pnpm launch:live refuses before it talks to Cloudflare.
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { repoRoot } from "./worker-config";

const scratch = mkdtempSync(join(tmpdir(), "launch-command-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

function live(args: string[], env: Record<string, string> = {}) {
  const done = spawnSync(
    process.execPath,
    [
      "--import",
      "./tools/d1-parity/ts-resolve.mjs",
      "tools/launch/launch.ts",
      "live",
      ...args,
    ],
    { cwd: repoRoot, env: { ...process.env, ...env }, encoding: "utf8" },
  );
  return { code: done.status, said: done.stdout + done.stderr };
}

const place = {
  slug: "praia-de-teste",
  category: "beach",
  location: { lat: -1.24, lng: -48.55 },
  content: {
    "pt-BR": { name: "Praia", summary: "Uma praia.", machineTranslated: false },
  },
  source: "Associação de moradores",
  sourceUrl: "https://example.org/praias",
  checkedAt: "2026-12-20",
  license: "Used with permission",
};
const file = join(scratch, "launch.json");
writeFileSync(
  file,
  JSON.stringify({
    destination: "cotijuba",
    contact: { name: "Associação de exemplo", email: "guia@example.org" },
    places: [place],
  }),
);

describe("pnpm launch:live", () => {
  it("needs a content file", () => {
    const { code, said } = live([]);
    expect(code).toBe(1);
    expect(said).toContain("Name the content");
  });

  it("refuses a clone with changes that aren't in its commit", () => {
    const git = { GIT_DIR: join(scratch, ".git"), GIT_WORK_TREE: scratch };
    const run = (...args: string[]) =>
      spawnSync("git", args, { env: { ...process.env, ...git } });
    run("init", "-q");
    run(
      "-c",
      "user.name=t",
      "-c",
      "user.email=t@example.org",
      "commit",
      "-q",
      "--allow-empty",
      "-m",
      "t",
    );
    const { code, said } = live(["--content", file], git);
    expect(code).toBe(1);
    expect(said).toContain("changes that aren't in its commit");
    expect(said).not.toContain("Go on?");
  });
});
