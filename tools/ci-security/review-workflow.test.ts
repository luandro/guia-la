import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const workflow = parse(
  readFileSync(
    new URL("../../.github/workflows/review.yml", import.meta.url),
    "utf8",
  ),
);
const steps = workflow.jobs.review.steps as {
  id?: string;
  name: string;
  run?: string;
  if?: string;
  uses?: string;
  with?: Record<string, string>;
  env?: Record<string, string>;
}[];

describe("RevEngine workflow", () => {
  it.each([
    ["authorized human author", "User", "write", false, "true"],
    ["read-only author", "User", "read", false, "false"],
    ["bot author", "Bot", "write", false, "false"],
    ["failed author permission lookup", "User", "failure", false, "false"],
    ["fork PR", "User", "write", true, "false"],
  ])("gates review for %s", (_name, authorType, permission, fork, expected) => {
    const dir = mkdtempSync(join(tmpdir(), "review-workflow-test-"));
    const output = join(dir, "output");
    const gate = steps.find((step) => step.id === "ask")!.run!;
    writeFileSync(output, "");
    writeFileSync(
      join(dir, "gh"),
      `#!/bin/bash
case "$2" in
  repos/owner/repo/collaborators/requester/permission) echo write ;;
  repos/owner/repo/collaborators/author/permission)
    if [ "$AUTHOR_PERMISSION" = failure ]; then exit 1; fi
    echo "$AUTHOR_PERMISSION" ;;
  repos/owner/repo/pulls/42) printf '%s\\n' "$PULL_JSON" ;;
  *) echo "Unexpected gh request: $*" >&2; exit 1 ;;
esac
`,
      { mode: 0o755 },
    );
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")),
    );
    execFileSync("bash", ["-e", "-o", "pipefail", "-c", gate], {
      cwd: dir,
      env: {
        ...env,
        PATH: `${dir}:${process.env.PATH}`,
        GH_TOKEN: "test-token",
        REPO: "owner/repo",
        EVENT_NAME: "workflow_dispatch",
        ACTOR: "requester",
        COMMENT: "",
        COMMENT_ON_PR: "",
        EVENT_NUMBER: "",
        INPUT_NUMBER: "42",
        INPUT_MODE: "human",
        INPUT_MODEL: "",
        INPUT_EFFORT: "",
        VAR_MODEL: "",
        VAR_EFFORT: "",
        RUNNER_TEMP: dir,
        GITHUB_OUTPUT: output,
        AUTHOR_PERMISSION: permission,
        PULL_JSON: JSON.stringify({
          user: { type: authorType, login: "author" },
          head: {
            repo: { full_name: fork ? "other/repo" : "owner/repo" },
            sha: "head",
          },
          base: { sha: "base" },
          title: "Test PR",
          body: "Test body",
        }),
      },
    });
    const outputs = readFileSync(output, "utf8").trim().split("\n");
    expect(outputs.filter((line) => line.startsWith("run="))).toEqual([
      `run=${expected}`,
    ]);
  });

  it("authorizes the PR author separately before releasing the review inputs", () => {
    const gate = steps.find((step) => step.id === "ask")!.run!;
    expect(gate).toContain(".user.type");
    expect(gate).toContain(".user.login");
    expect(gate).toContain("collaborators/$author/permission");
    expect(gate.indexOf('case "$author_permission"')).toBeGreaterThan(
      gate.indexOf("collaborators/$author/permission"),
    );
    expect(gate.indexOf('case "$author_permission"')).toBeLessThan(
      gate.indexOf('echo "run=true"'),
    );
  });

  it("supplies a read-only PR snapshot to the review without an actions checkout", () => {
    expect(
      steps.some((step) => step.uses?.startsWith("actions/checkout@")),
    ).toBe(false);
    const snapshot = steps.find(
      (step) => step.name === "Prepare PR review data",
    )!;
    const review = steps.find((step) => step.name === "Review")!;
    expect(snapshot.if).toBe("steps.ask.outputs.run == 'true'");
    expect(snapshot.run).toContain('read-tree "$HEAD"');
    expect(snapshot.run).toContain("checkout-index");
    expect(snapshot.run).toContain("--no-ext-diff --no-textconv");
    expect(snapshot.env).not.toHaveProperty("CLAUDE_CODE_OAUTH_TOKEN");
    expect(review.if).toBe(snapshot.if);
    expect(review.run).toContain("rev-engine-prime/repo:/work/repo:ro");
    expect(review.run).toContain("rev-engine-prime/pr:/work/pr:ro");
    expect(review.run).not.toContain("GITHUB_TOKEN");
  });

  it("keeps least-privilege permissions and avoids cache writes on issue_comment", () => {
    expect(workflow.permissions).toEqual({
      contents: "read",
      "pull-requests": "write",
    });
    const build = steps.find(
      (step) => step.name === "Build RevEngine image with Claude Code",
    )!;
    expect(build.with?.["cache-from"]).toContain("type=gha");
    expect(build.with?.["cache-to"]).toBe(
      "${{ github.event_name == 'workflow_dispatch' && format('type=gha,mode=max,ignore-error=true,scope=rev-engine-{0}-claude-{1}', env.REV_ENGINE_SHA, env.CLAUDE_CODE_VERSION) || '' }}",
    );
  });
});
