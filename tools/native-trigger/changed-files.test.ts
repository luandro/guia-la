import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { changedFiles, defaultGit } from "./changed-files.mjs";

/**
 * Files changed by one workflow event (Phase 04, PR 04-7 follow-up).
 *
 * The old workflow computed this in a shell heredoc. Every rule is a budget
 * rule: an event that reports a file it did not change spends a native build,
 * and the free tier only has 15 Android and 15 iOS builds a month (D-08,
 * D-16). The tests run real git in a throwaway repository, so the diff
 * semantics (two-dot, three-dot, merge commits, a rewritten history) are the
 * ones the workflow actually gets.
 */

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { force: true, recursive: true });
  }
});

/**
 * Env for git in a throwaway repo. Drops every GIT_* variable inherited from
 * a parent git process: a pre-push hook exports GIT_DIR and friends, and
 * without this the "temp" init, config and commit hit the real repository
 * (it happened once: core.bare and a test identity landed in .git/config).
 * Global and system config are ignored too, so no user hook runs here.
 */
function isolatedGitEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (!key.startsWith("GIT_")) env[key] = value;
  }
  return {
    ...env,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_TERMINAL_PROMPT: "0",
  };
}

function gitIn(dir: string, args: string[]): string {
  const result = spawnSync("git", args, {
    cwd: dir,
    encoding: "utf8",
    env: isolatedGitEnv(),
  });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
  }
  return result.stdout.trim();
}

/** A real repository with `main` checked out and a local identity. */
function tempRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), "guia-native-git-"));
  tempDirs.push(dir);
  gitIn(dir, ["init", "-b", "main"]);
  // Refuse to go on unless git really made a new repository at dir.
  const top = realpathSync(gitIn(dir, ["rev-parse", "--show-toplevel"]));
  if (top !== realpathSync(dir)) {
    throw new Error(`temp repo escaped to ${top}`);
  }
  gitIn(dir, ["config", "user.email", "agent@example.com"]);
  gitIn(dir, ["config", "user.name", "Agent"]);
  return dir;
}

function commit(
  dir: string,
  files: Record<string, string>,
  message: string,
): string {
  for (const [path, content] of Object.entries(files)) {
    const target = join(dir, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  gitIn(dir, ["add", "-A"]);
  gitIn(dir, ["commit", "-m", message]);
  return gitIn(dir, ["rev-parse", "HEAD"]);
}

/** The runner shape changedFiles() takes: git(args) -> {status, stdout}. */
function runner(dir: string) {
  return (args: string[]) =>
    spawnSync("git", args, {
      cwd: dir,
      encoding: "utf8",
      env: isolatedGitEnv(),
    });
}

describe("throwaway repositories", () => {
  it("ignore an inherited GIT_DIR instead of writing to it", () => {
    const decoy = join(mkdtempSync(join(tmpdir(), "guia-decoy-")), "decoy.git");
    tempDirs.push(dirname(decoy));
    const saved = process.env.GIT_DIR;
    process.env.GIT_DIR = decoy;
    try {
      const dir = tempRepo();
      commit(dir, { "a.txt": "a" }, "first");
    } finally {
      if (saved === undefined) delete process.env.GIT_DIR;
      else process.env.GIT_DIR = saved;
    }
    expect(existsSync(decoy)).toBe(false);
  });
});

describe("changedFiles: events that diff the pull request", () => {
  it("returns the whole pull request diff on opened", () => {
    const dir = tempRepo();
    const base = commit(dir, { "README.md": "base\n" }, "base");
    gitIn(dir, ["checkout", "-b", "feature"]);
    const head = commit(
      dir,
      {
        "apps/app/eas.json": "{}\n",
        "apps/app/src/app/index.tsx": "export {};\n",
      },
      "native and ui",
    );

    const files = changedFiles({
      action: "opened",
      before: "0000000000000000000000000000000000000000",
      after: head,
      base,
      head,
      git: runner(dir),
    });

    expect(files?.sort()).toEqual([
      "apps/app/eas.json",
      "apps/app/src/app/index.tsx",
    ]);
  });

  it("returns the pull request diff on reopened", () => {
    const dir = tempRepo();
    const base = commit(dir, { "README.md": "base\n" }, "base");
    gitIn(dir, ["checkout", "-b", "feature"]);
    const head = commit(dir, { "apps/app/app.config.ts": "\n" }, "config");

    const files = changedFiles({
      action: "reopened",
      before: "",
      after: head,
      base,
      head,
      git: runner(dir),
    });

    expect(files).toEqual(["apps/app/app.config.ts"]);
  });
});

describe("changedFiles: synchronize diffs only the pushed range", () => {
  it("returns only the files of the push, not the whole pull request", () => {
    const dir = tempRepo();
    const base = commit(dir, { "README.md": "base\n" }, "base");
    gitIn(dir, ["checkout", "-b", "feature"]);
    const first = commit(
      dir,
      { "apps/app/eas.json": "{}\n", "apps/app/src/a.ts": "a\n" },
      "first",
    );
    const second = commit(dir, { "apps/app/src/b.ts": "b\n" }, "second push");

    const files = changedFiles({
      action: "synchronize",
      before: first,
      after: second,
      base,
      head: second,
      git: runner(dir),
    });

    expect(files).toEqual(["apps/app/src/b.ts"]);
  });

  it("does not count the files main changed when the branch merges main", () => {
    const dir = tempRepo();
    commit(dir, { "README.md": "base\n" }, "base");
    gitIn(dir, ["checkout", "-b", "feature"]);
    const branchTip = commit(
      dir,
      { "apps/app/src/feature.ts": "feature\n" },
      "feature",
    );
    // main moves on, changing a native input.
    gitIn(dir, ["checkout", "main"]);
    const newBase = commit(
      dir,
      { "apps/app/eas.json": '{"build":{}}\n' },
      "main changed eas.json",
    );
    // The branch merges main: the merge diff touches eas.json, but that
    // change belongs to main, not to this push.
    gitIn(dir, ["checkout", "feature"]);
    gitIn(dir, ["merge", "main", "-m", "merge main"]);
    const merged = gitIn(dir, ["rev-parse", "HEAD"]);

    const files = changedFiles({
      action: "synchronize",
      before: branchTip,
      after: merged,
      base: newBase,
      head: merged,
      git: runner(dir),
    });

    expect(files).not.toContain("apps/app/eas.json");
    expect(files).toEqual([]);
  });

  it("returns null when the before commit is gone and origin cannot supply it", () => {
    const dir = tempRepo();
    const base = commit(dir, { "README.md": "base\n" }, "base");
    const head = commit(dir, { "apps/app/src/a.ts": "a\n" }, "next");

    const files = changedFiles({
      action: "synchronize",
      before: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      after: head,
      base,
      head,
      git: runner(dir),
    });

    expect(files).toBeNull();
  });

  it("tries the origin fetch once before giving up", () => {
    const calls: string[][] = [];
    const git = (args: string[]) => {
      calls.push(args);
      // Missing commit and a failed fetch (no origin, no credentials).
      return { status: 1, stdout: "" };
    };

    const files = changedFiles({
      action: "synchronize",
      before: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      after: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      base: "cccccccccccccccccccccccccccccccccccccccc",
      head: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      git,
    });

    expect(files).toBeNull();
    expect(calls.filter((args) => args[0] === "fetch")).toHaveLength(1);
    expect(calls.filter((args) => args[0] === "fetch")[0]).toEqual([
      "fetch",
      "--no-tags",
      "origin",
      "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    ]);
  });
});

describe("changedFiles: other actions", () => {
  it("returns no files for labeled and every other action", () => {
    const neverRuns = () => {
      throw new Error("git must not run for this action");
    };

    for (const action of ["labeled", "unlabeled", "closed", ""]) {
      expect(
        changedFiles({
          action,
          before: "",
          after: "",
          base: "",
          head: "",
          git: neverRuns,
        }),
        action,
      ).toEqual([]);
    }
  });
});

describe("changedFiles: path reporting", () => {
  it("asks git for rename-split, raw, NUL-separated paths", () => {
    const calls: string[][] = [];
    const git = (args: string[]) => {
      calls.push(args);
      return { status: 0, stdout: "apps/app/eas.json\0apps/app/src/a.ts\0" };
    };

    const files = changedFiles({
      action: "opened",
      base: "aaaa",
      head: "bbbb",
      git,
    });

    expect(files).toEqual(["apps/app/eas.json", "apps/app/src/a.ts"]);
    // A rename reports only the new path by default, so renaming a native
    // file away would hide it; core.quotePath would escape a non-ASCII name
    // into octal so the path filter could not match it.
    expect(calls[0]).toEqual([
      "-c",
      "core.quotePath=false",
      "diff",
      "--no-renames",
      "--name-only",
      "-z",
      "aaaa...bbbb",
    ]);
  });

  it("reports the old native path when a native file is renamed away", () => {
    const dir = tempRepo();
    const base = commit(dir, { "apps/app/eas.json": "{}\n" }, "base");
    gitIn(dir, ["checkout", "-b", "feature"]);
    gitIn(dir, ["mv", "apps/app/eas.json", "apps/app/eas.json.bak"]);
    gitIn(dir, ["commit", "-m", "rename the native config away"]);
    const head = gitIn(dir, ["rev-parse", "HEAD"]);

    const files = changedFiles({
      action: "opened",
      base,
      head,
      git: runner(dir),
    });

    // The path filter must see the file the event removed, not only the
    // ignored *.bak it became.
    expect(files).toContain("apps/app/eas.json");
  });

  it("reports a non-ASCII path raw", () => {
    const dir = tempRepo();
    const base = commit(dir, { "README.md": "base\n" }, "base");
    gitIn(dir, ["checkout", "-b", "feature"]);
    const head = commit(
      dir,
      { "apps/app/plugins/ação.ts": "export {};\n" },
      "non-ascii",
    );

    const files = changedFiles({
      action: "opened",
      base,
      head,
      git: runner(dir),
    });

    expect(files).toContain("apps/app/plugins/ação.ts");
  });

  it("returns null when the diff itself fails", () => {
    const dir = tempRepo();
    commit(dir, { "README.md": "base\n" }, "base");
    const head = commit(dir, { "apps/app/eas.json": "{}\n" }, "head");

    const files = changedFiles({
      action: "opened",
      base: "ffffffffffffffffffffffffffffffffffffffff",
      head,
      git: runner(dir),
    });

    // A failed diff is not an empty diff: reporting [] would look like a
    // UI-only change and silently skip a build on unknown files.
    expect(files).toBeNull();
  });
});

describe("defaultGit", () => {
  it("runs git and reports a status and stdout", () => {
    const result = defaultGit(["rev-parse", "--is-inside-work-tree"]);

    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe("true");
  });
});
