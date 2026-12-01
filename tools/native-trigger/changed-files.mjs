#!/usr/bin/env node
// Files changed by one workflow event (Phase 04, PR 04-7).
//
// The trigger policy needs the files of THIS event only, never the whole
// pull request: a labelled PR must not rebuild on every later push, and a
// push that merges main in must not claim main's changes as its own. Each
// false positive spends one Android and one iOS build out of the 15 + 15
// monthly free allowance (D-08, D-16).
//
// `changedFiles()` takes the git runner as an argument, so the rules are
// testable against a real throwaway repository; `defaultGit` is the runner
// the CLI uses.

import { spawnSync } from "node:child_process";

/** Run git in the current directory: { status, stdout }. */
export function defaultGit(args) {
  const result = spawnSync("git", args, { encoding: "utf8" });
  return {
    status: result.status ?? 1,
    stdout: result.stdout ?? "",
  };
}

function names(git, args) {
  const { status, stdout } = git(["diff", "--name-only", ...args]);
  if (status !== 0) {
    return [];
  }
  return stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

function commitExists(git, sha) {
  if (!sha) {
    return false;
  }
  return git(["cat-file", "-e", `${sha}^{commit}`]).status === 0;
}

/**
 * Files changed by the event, or null when the pushed-from commit is gone
 * (history rewritten) and origin cannot supply it.
 *
 * @param {object} input
 * @param {string} input.action    github.event.action
 * @param {string} [input.before]  github.event.before
 * @param {string} [input.after]   github.event.after
 * @param {string} [input.base]    github.event.pull_request.base.sha
 * @param {string} [input.head]    github.event.pull_request.head.sha
 * @param {(args: string[]) => { status: number, stdout: string }} input.git
 * @returns {string[] | null}
 */
export function changedFiles({ action, before, after, base, head, git }) {
  if (action === "opened" || action === "reopened") {
    return names(git, [`${base}...${head}`]);
  }

  if (action === "synchronize") {
    if (!before || !after) {
      return null;
    }
    // A force push can remove the commit the push started from. Try origin
    // once, then give up: building without knowing the range could submit
    // an unrelated commit.
    if (!commitExists(git, before)) {
      git(["fetch", "--no-tags", "origin", before]);
      if (!commitExists(git, before)) {
        return null;
      }
    }

    // The intersection: the push range says what this push touched, and the
    // pull request range removes what main already had (a merge of main into
    // the branch shows main's files in the push range but not in the PR
    // range, because the base already contains them).
    const pushed = names(git, [before, after]);
    const pullRequest = new Set(names(git, [`${base}...${after}`]));
    return pushed.filter((file) => pullRequest.has(file));
  }

  return [];
}
