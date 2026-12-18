import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";

/**
 * Static checks for .github/workflows/web-preview.yml, wrangler.jsonc and
 * package.json (Phase 04, PR 04-2, round 2): token jobs (deploy, remove,
 * sweep) run only trusted default-branch code; build runs the PR head with
 * no secret. The WEB_PREVIEW_ENABLED switch gates build and deploy (each
 * pins it in its own `if`), never remove or sweep. A daily schedule sweeps
 * previews of recently closed PRs. Every action is pinned to a SHA already
 * used in ci.yml (plus the named download action). Provenance (PR 04-4): the
 * export artifact is named after the head SHA, its SHA256SUMS is verified
 * before deploying, and a live-commit record is uploaded after the deploy.
 */

const root = join(import.meta.dirname, "..", "..");
const raw = readFileSync(
  join(root, ".github", "workflows", "web-preview.yml"),
  "utf8",
);
const workflow = parseYaml(raw) as Record<string, unknown>;

interface Step {
  name?: string;
  id?: string;
  uses?: string;
  run?: string;
  if?: string;
  env?: Record<string, unknown>;
  with?: Record<string, unknown>;
}

interface Job {
  name?: string;
  if?: string;
  needs?: string | string[];
  "timeout-minutes"?: number;
  permissions?: Record<string, string>;
  outputs?: Record<string, string>;
  concurrency?: { group?: string; "cancel-in-progress"?: boolean };
  steps?: Step[];
}

const jobs = workflow.jobs as Record<string, Job>;
const HEAD_REF = "${{ github.event.pull_request.head.sha }}";
const DEFAULT_REF = "${{ github.event.repository.default_branch }}";
const PR_GUARD =
  "github.event.pull_request.head.repo.full_name == github.repository && github.actor != 'dependabot[bot]' && github.event.pull_request.user.login != 'dependabot[bot]'";
const BUILD_IF = `github.event_name == 'pull_request' && github.event.action != 'closed' && vars.WEB_PREVIEW_ENABLED == 'true' && ${PR_GUARD}`;
const DEPLOY_IF = `github.event_name == 'pull_request' && vars.WEB_PREVIEW_ENABLED == 'true' && ${PR_GUARD}`;
const REMOVE_IF = `github.event_name == 'pull_request' && github.event.action == 'closed' && ${PR_GUARD}`;
const SWEEP_IF = "github.event_name == 'schedule'";
const DEPLOY_RUN = "node tools/web-preview/preview.mjs deploy";
const REMOVE_RUN = "node tools/web-preview/preview.mjs remove";
const SWEEP_RUN = "node tools/web-preview/preview.mjs sweep";
const SCAN_RUN = "node tools/bundle-scan/bundle-scan.mjs";
const REQUIRE_RUN =
  "bash scripts/require-env.sh CLOUDFLARE_API_TOKEN CLOUDFLARE_ACCOUNT_ID";
const COMMENT_GROUP =
  "web-preview-comment-${{ github.event.pull_request.number }}";
const COMMENT_PENDING_IF = `github.event_name == 'pull_request' && github.event.action != 'closed' && vars.WEB_PREVIEW_ENABLED == 'true' && ${PR_GUARD}`;
const COMMENT_IF = `always() && github.event_name == 'pull_request' && github.event.action != 'closed' && vars.WEB_PREVIEW_ENABLED == 'true' && ${PR_GUARD}`;
const COMMENT_CLOSED_IF = `always() && github.event_name == 'pull_request' && github.event.action == 'closed' && ${PR_GUARD}`;
const COMMENT_PENDING_RUN = "node tools/web-preview/pr-comment.mjs pending";
const COMMENT_RUN = "node tools/web-preview/pr-comment.mjs result";
const COMMENT_CLOSED_RUN = "node tools/web-preview/pr-comment.mjs closed";
const EXPORT_NAME =
  "web-export-${{ github.event.pull_request.head.sha }}-preview";
const CHECKSUMS_RUN =
  "node tools/web-preview/provenance.mjs checksums apps/app/dist";
const VERIFY_RUN =
  'node tools/web-preview/provenance.mjs verify apps/app/dist "$HEAD_SHA"';
const RECORD_RUN = "node tools/web-preview/provenance.mjs record";
const UPLOAD_SHA = "cf430e030ddbb5b0abf93d22962f4752f3646cd9";

function stepsOf(job: Job): Step[] {
  return job.steps ?? [];
}

function runSteps(job: Job): Step[] {
  return stepsOf(job).filter((step) => step.run !== undefined);
}

function stepIndex(job: Job, predicate: (step: Step) => boolean): number {
  return stepsOf(job).findIndex(predicate);
}

function checkoutOf(job: Job): Step | undefined {
  return stepsOf(job).find((step) =>
    step.uses?.startsWith("actions/checkout@"),
  );
}

function setupNodeOf(job: Job): Step | undefined {
  return stepsOf(job).find((step) =>
    step.uses?.startsWith("actions/setup-node@"),
  );
}

function tokenSteps(job: Job): (string | undefined)[] {
  return stepsOf(job)
    .filter((step) =>
      Object.values(step.env ?? {}).some((value) =>
        String(value).includes("secrets.CLOUDFLARE_API_TOKEN"),
      ),
    )
    .map((step) => step.run);
}

function githubTokenSteps(job: Job): (string | undefined)[] {
  return stepsOf(job)
    .filter((step) =>
      Object.values(step.env ?? {}).some((value) =>
        String(value).includes("github.token"),
      ),
    )
    .map((step) => step.run);
}

describe("web-preview.yml triggers and permissions", () => {
  it("is named Web preview, triggers on the PR lifecycle and a daily sweep", () => {
    expect(workflow.name).toBe("Web preview");
    const on = workflow.on as Record<string, unknown>;
    const pr = on.pull_request as { types: string[] };
    expect([...pr.types].sort()).toEqual(
      ["closed", "opened", "reopened", "synchronize"].sort(),
    );
    expect(on.schedule).toEqual([{ cron: "17 3 * * *" }]);
    expect(Object.keys(on).sort()).toEqual(["pull_request", "schedule"]);
  });

  it("grants nothing at the top; token jobs add pull-requests read", () => {
    expect(workflow.permissions).toEqual({});
    expect(jobs.build?.permissions).toEqual({ contents: "read" });
    for (const name of ["deploy", "remove", "sweep"]) {
      expect(jobs[name]?.permissions, name).toEqual({
        contents: "read",
        "pull-requests": "read",
      });
    }
  });

  it("drops the workflow-level group: build cancels per PR, deploy and remove queue in separate groups per PR, sweep queues alone", () => {
    expect(workflow.concurrency).toBeUndefined();
    expect(jobs.build?.concurrency).toEqual({
      group: "web-preview-build-${{ github.event.pull_request.number }}",
      "cancel-in-progress": true,
    });
    expect(jobs.deploy?.concurrency).toEqual({
      group: "web-preview-live-${{ github.event.pull_request.number }}",
      "cancel-in-progress": false,
    });
    // Remove has its own group: GitHub keeps one pending job per group, so
    // sharing the live group would let a late deploy replace a pending remove.
    expect(jobs.remove?.concurrency).toEqual({
      group: "web-preview-remove-${{ github.event.pull_request.number }}",
      "cancel-in-progress": false,
    });
    expect(jobs.sweep?.concurrency).toEqual({
      group: "web-preview-sweep",
      "cancel-in-progress": false,
    });
    for (const name of ["comment-pending", "comment", "comment-closed"]) {
      expect(jobs[name]?.concurrency, name).toEqual({
        group: COMMENT_GROUP,
        "cancel-in-progress": false,
      });
    }
  });

  it("sets a timeout on every job", () => {
    for (const job of Object.values(jobs)) {
      expect(job["timeout-minutes"]).toBeGreaterThan(0);
    }
  });

  it("pins each job's if by exact string", () => {
    expect(jobs.build?.if).toBe(BUILD_IF);
    expect(jobs.deploy?.if).toBe(DEPLOY_IF);
    expect(jobs.remove?.if).toBe(REMOVE_IF);
    expect(jobs.sweep?.if).toBe(SWEEP_IF);
    expect(jobs["comment-pending"]?.if).toBe(COMMENT_PENDING_IF);
    expect(jobs.comment?.if).toBe(COMMENT_IF);
    expect(jobs["comment-closed"]?.if).toBe(COMMENT_CLOSED_IF);
  });

  it("explains the trigger policy, trusted code, sweep and limits in the header", () => {
    const header = raw.slice(0, raw.indexOf("name:"));
    expect(header).toContain("WEB_PREVIEW_ENABLED");
    expect(header).toMatch(/trusted/);
    expect(header).toContain("sweep");
    expect(header).toContain("04-3");
    expect(header).toContain("does not prove");
    expect(header).toContain("write access");
    expect(header).toContain("merged");
    expect(header).toContain("without the token");
    expect(header).toContain("SHA256SUMS");
    expect(header).toContain("live-commit record");
  });

  it("feeds PREVIEW_URL only from the deploy output, only in the record step", () => {
    for (const [name, job] of Object.entries(jobs)) {
      for (const step of stepsOf(job)) {
        for (const [key, value] of Object.entries(step.env ?? {})) {
          if (key === "PREVIEW_URL") {
            expect(name).toBe("deploy");
            expect(value).toBe("${{ steps.deploy.outputs.url }}");
          }
        }
      }
    }
    expect(raw.match(/PREVIEW_URL/g)).toHaveLength(1);
    // It is never polled: no run script reads it, unlike the old deploy poll.
    for (const job of Object.values(jobs)) {
      for (const step of runSteps(job)) {
        expect(step.run ?? "").not.toContain("PREVIEW_URL");
      }
    }
  });

  it("feeds DEPLOYED_URL only from the deploy output, only in the comment job", () => {
    for (const [name, job] of Object.entries(jobs)) {
      for (const step of stepsOf(job)) {
        for (const [key, value] of Object.entries(step.env ?? {})) {
          if (key === "DEPLOYED_URL") {
            expect(name).toBe("comment");
            expect(value).toBe("${{ needs.deploy.outputs.url }}");
          }
        }
      }
    }
    expect(raw.match(/DEPLOYED_URL/g)).toHaveLength(1);
  });
});

describe("web-preview.yml build job", () => {
  const build = jobs.build as Job;

  it("holds no secret and names no Cloudflare token", () => {
    const serialized = JSON.stringify(build);
    expect(serialized).not.toContain("secrets.");
    expect(serialized).not.toContain("CLOUDFLARE");
    expect(serialized).not.toContain("github.token");
  });

  it("checks out the PR head without persisted credentials", () => {
    const checkout = checkoutOf(build);
    expect(checkout?.with?.ref).toBe(HEAD_REF);
    expect(checkout?.with?.["persist-credentials"]).toBe(false);
  });

  it("exports, stamps, checksums, scans, checks credentials, then uploads dist with hidden files", () => {
    const runs = runSteps(build).map((step) => step.run ?? "");
    const exportAt = stepIndex(build, (step) =>
      (step.run ?? "").includes("pnpm export:web"),
    );
    const stampAt = stepIndex(build, (step) =>
      (step.run ?? "").includes("preview.mjs stamp"),
    );
    const checksumsAt = stepIndex(build, (step) => step.run === CHECKSUMS_RUN);
    const scanAt = stepIndex(build, (step) =>
      (step.run ?? "").includes("pnpm bundle:scan"),
    );
    const credsAt = stepIndex(build, (step) =>
      (step.run ?? "").includes("pnpm credentials:check"),
    );
    const uploadAt = stepIndex(build, (step) =>
      step.uses?.startsWith("actions/upload-artifact@"),
    );

    expect(
      runs.some((run) => run.includes("pnpm install --frozen-lockfile")),
    ).toBe(true);
    expect(exportAt).toBeGreaterThan(-1);
    expect(stampAt).toBeGreaterThan(exportAt);
    // The checksums cover the stamped export: after the stamp, before the
    // scan and the upload.
    expect(checksumsAt).toBeGreaterThan(stampAt);
    expect(checksumsAt).toBeLessThan(scanAt);
    expect(scanAt).toBeGreaterThan(stampAt);
    expect(credsAt).toBeGreaterThan(scanAt);
    expect(uploadAt).toBeGreaterThan(credsAt);

    const stampStep = stepsOf(build)[stampAt];
    expect(stampStep?.run).toContain("apps/app/dist");
    expect(stampStep?.env?.HEAD_SHA).toBe(HEAD_REF);

    const checksumsStep = stepsOf(build)[checksumsAt];
    expect(checksumsStep?.name).toBe("Record the export checksums");
    expect(checksumsStep?.env).toBeUndefined();

    const upload = stepsOf(build)[uploadAt];
    expect(upload?.with?.name).toBe(EXPORT_NAME);
    expect(upload?.with?.path).toBe("apps/app/dist");
    expect(upload?.with?.["include-hidden-files"]).toBe(true);
    expect(upload?.with?.["if-no-files-found"]).toBe("error");
    expect(upload?.with?.["retention-days"]).toBe(1);
    // Re-running all jobs keeps the run id, so the old artifact still holds
    // the name; without overwrite the documented recovery would fail here.
    expect(upload?.with?.overwrite).toBe(true);
  });
});

describe("web-preview.yml deploy job", () => {
  const deploy = jobs.deploy as Job;

  it("needs build", () => {
    const needs = deploy.needs;
    expect(Array.isArray(needs) ? needs : [needs]).toContain("build");
  });

  it("checks out the trusted default branch, installs only the preview tool, and downloads dist as data", () => {
    const checkout = checkoutOf(deploy);
    expect(checkout?.with?.ref).toBe(DEFAULT_REF);
    expect(checkout?.with?.ref).not.toBe(HEAD_REF);
    expect(checkout?.with?.["persist-credentials"]).toBe(false);

    const install = runSteps(deploy).find((step) =>
      (step.run ?? "").includes("pnpm install"),
    );
    expect(install?.run).toContain("--frozen-lockfile");
    expect(install?.run).toContain("--filter @guia-la/web-preview");

    const download = stepsOf(deploy).find((step) =>
      step.uses?.startsWith("actions/download-artifact@"),
    );
    expect(download?.uses).toBe(
      "actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333",
    );
    expect(download?.with?.path).toBe("apps/app/dist");

    const buildUpload = stepsOf(jobs.build as Job).find((step) =>
      step.uses?.startsWith("actions/upload-artifact@"),
    );
    expect(download?.with?.name).toBe(buildUpload?.with?.name);
  });

  it("restores no pnpm cache in the token job", () => {
    expect(setupNodeOf(deploy)?.with?.cache).toBeUndefined();
    expect(setupNodeOf(deploy)?.with).toEqual({
      "node-version-file": ".nvmrc",
    });
  });

  it("re-scans the downloaded bundle with the deploy env after install, before deploying", () => {
    const installAt = stepIndex(deploy, (step) =>
      (step.run ?? "").includes("pnpm install"),
    );
    const downloadAt = stepIndex(deploy, (step) =>
      step.uses?.startsWith("actions/download-artifact@"),
    );
    const requireAt = stepIndex(deploy, (step) => step.run === REQUIRE_RUN);
    const scanAt = stepIndex(deploy, (step) => step.run === SCAN_RUN);
    const deployAt = stepIndex(deploy, (step) => step.run === DEPLOY_RUN);

    expect(scanAt).toBeGreaterThan(installAt);
    expect(scanAt).toBeGreaterThan(downloadAt);
    expect(scanAt).toBeGreaterThan(requireAt);
    expect(deployAt).toBeGreaterThan(scanAt);

    const scanStep = stepsOf(deploy)[scanAt];
    const deployStep = stepsOf(deploy)[deployAt];
    expect(scanStep?.env?.CLOUDFLARE_API_TOKEN).toBe(
      "${{ secrets.CLOUDFLARE_API_TOKEN }}",
    );
    expect(scanStep?.env?.CLOUDFLARE_ACCOUNT_ID).toBe(
      deployStep?.env?.CLOUDFLARE_ACCOUNT_ID,
    );
    expect(scanStep?.env?.GITHUB_TOKEN).toBeUndefined();
  });

  it("fails closed without the Cloudflare env names before deploying", () => {
    const requireStep = runSteps(deploy).find(
      (step) => step.run === REQUIRE_RUN,
    );
    expect(requireStep?.env?.CLOUDFLARE_API_TOKEN).toBe(
      "${{ secrets.CLOUDFLARE_API_TOKEN }}",
    );
    expect(requireStep?.env?.CLOUDFLARE_ACCOUNT_ID).toBe(
      "${{ vars.CLOUDFLARE_ACCOUNT_ID }}",
    );
    expect(requireStep?.env?.GITHUB_TOKEN).toBeUndefined();

    const deployAt = stepIndex(deploy, (step) => step.run === DEPLOY_RUN);
    const deployStep = stepsOf(deploy)[deployAt];
    expect(deployStep?.env?.PR_NUMBER).toBe(
      "${{ github.event.pull_request.number }}",
    );
    expect(deployStep?.env?.HEAD_SHA).toBe(HEAD_REF);
    expect(deployStep?.env?.GITHUB_REPOSITORY).toBe("${{ github.repository }}");
    expect(deployStep?.env?.GITHUB_TOKEN).toBe("${{ github.token }}");
  });

  it("puts the Cloudflare token only in the named steps, and github.token only in deploy", () => {
    expect(tokenSteps(deploy)).toEqual([REQUIRE_RUN, SCAN_RUN, DEPLOY_RUN]);
    expect(githubTokenSteps(deploy)).toEqual([DEPLOY_RUN]);
    for (const step of runSteps(deploy)) {
      expect(step.run ?? "").not.toContain("secrets.");
    }
  });
});

describe("web-preview.yml provenance (04-4)", () => {
  const build = jobs.build as Job;
  const deploy = jobs.deploy as Job;

  it("names the export artifact by head SHA and profile, and the record by its step output", () => {
    const buildUpload = stepsOf(build).find((step) =>
      step.uses?.startsWith("actions/upload-artifact@"),
    );
    expect(buildUpload?.with?.name).toBe(EXPORT_NAME);

    const recordUpload = stepsOf(deploy).find((step) =>
      step.uses?.startsWith("actions/upload-artifact@"),
    );
    expect(recordUpload?.with?.name).toBe(
      "${{ steps.record.outputs.record-name }}",
    );
  });

  it("exposes the export artifact digest next to its URL", () => {
    expect(build.outputs?.["export-artifact-digest"]).toBe(
      "${{ steps.upload.outputs.artifact-digest }}",
    );
  });

  it("verifies the checksums right after the download, before require-env, with HEAD_SHA only", () => {
    const downloadAt = stepIndex(deploy, (step) =>
      step.uses?.startsWith("actions/download-artifact@"),
    );
    const verifyAt = stepIndex(deploy, (step) => step.run === VERIFY_RUN);
    const requireAt = stepIndex(deploy, (step) => step.run === REQUIRE_RUN);

    expect(verifyAt).toBeGreaterThan(downloadAt);
    expect(verifyAt).toBeLessThan(requireAt);

    const verify = stepsOf(deploy)[verifyAt];
    expect(verify?.name).toBe("Verify the export checksums");
    expect(verify?.env).toEqual({ HEAD_SHA: HEAD_REF });
    expect(JSON.stringify(verify)).not.toContain("CLOUDFLARE");
    expect(JSON.stringify(verify)).not.toContain("github.token");
  });

  it("downloads the export under its provenance name", () => {
    const download = stepsOf(deploy).find((step) =>
      step.uses?.startsWith("actions/download-artifact@"),
    );
    expect(download?.with?.name).toBe(EXPORT_NAME);
  });

  it("writes the live-commit record after the deploy with exactly the validated env", () => {
    const deployAt = stepIndex(deploy, (step) => step.run === DEPLOY_RUN);
    const recordAt = stepIndex(deploy, (step) => step.run === RECORD_RUN);
    const uploadAt = stepIndex(deploy, (step) =>
      step.uses?.startsWith("actions/upload-artifact@"),
    );

    expect(recordAt).toBeGreaterThan(deployAt);
    expect(uploadAt).toBeGreaterThan(recordAt);

    const record = stepsOf(deploy)[recordAt];
    expect(record?.name).toBe("Write the live-commit record");
    expect(record?.id).toBe("record");
    expect(record?.env).toEqual({
      PR_NUMBER: "${{ github.event.pull_request.number }}",
      HEAD_SHA: HEAD_REF,
      PREVIEW_URL: "${{ steps.deploy.outputs.url }}",
      ARTIFACT_NAME: EXPORT_NAME,
      ARTIFACT_DIGEST: "${{ needs.build.outputs.export-artifact-digest }}",
      DIST: "apps/app/dist",
      RECORD_PATH: "${{ runner.temp }}/live-commit-record.json",
      GITHUB_REPOSITORY: "${{ github.repository }}",
    });
    // The runner provides these defaults; the step must not override them.
    expect(record?.env?.GITHUB_SERVER_URL).toBeUndefined();
    expect(record?.env?.GITHUB_RUN_ID).toBeUndefined();
    expect(record?.env?.GITHUB_RUN_ATTEMPT).toBeUndefined();
    expect(JSON.stringify(record)).not.toContain("CLOUDFLARE");
    expect(JSON.stringify(record)).not.toContain("github.token");
  });

  it("uploads the live-commit record with the pinned upload action for 30 days", () => {
    const upload = stepsOf(deploy).find((step) =>
      step.uses?.startsWith("actions/upload-artifact@"),
    );
    expect(upload?.uses).toBe(`actions/upload-artifact@${UPLOAD_SHA}`);
    expect(upload?.with).toEqual({
      name: "${{ steps.record.outputs.record-name }}",
      path: "${{ runner.temp }}/live-commit-record.json",
      "if-no-files-found": "error",
      "retention-days": 30,
    });
  });
});

describe("web-preview.yml remove job", () => {
  const remove = jobs.remove as Job;

  it("checks out the trusted default branch, installs only the preview tool, and removes the preview", () => {
    const checkout = checkoutOf(remove);
    expect(checkout?.with?.ref).toBe(DEFAULT_REF);
    expect(checkout?.with?.["persist-credentials"]).toBe(false);
    expect(setupNodeOf(remove)?.with?.cache).toBeUndefined();

    const runs = runSteps(remove).map((step) => step.run ?? "");
    expect(
      runs.some(
        (run) =>
          run.includes("pnpm install --frozen-lockfile") &&
          run.includes("--filter @guia-la/web-preview"),
      ),
    ).toBe(true);
    expect(runs).toContain(REMOVE_RUN);

    const removeStep = runSteps(remove).find((step) => step.run === REMOVE_RUN);
    expect(removeStep?.env?.PR_NUMBER).toBe(
      "${{ github.event.pull_request.number }}",
    );
    expect(removeStep?.env?.GITHUB_REPOSITORY).toBe("${{ github.repository }}");
    expect(removeStep?.env?.GITHUB_TOKEN).toBe("${{ github.token }}");
    expect(removeStep?.env?.PREVIEW_URL).toBeUndefined();
  });

  it("puts each token only in the remove step", () => {
    expect(tokenSteps(remove)).toEqual([REMOVE_RUN]);
    expect(githubTokenSteps(remove)).toEqual([REMOVE_RUN]);
  });
});

describe("web-preview.yml sweep job", () => {
  const sweep = jobs.sweep as Job;

  it("runs only on schedule, from the trusted default branch, with no pnpm cache", () => {
    expect(sweep).toBeDefined();
    expect(sweep.if).toBe(SWEEP_IF);
    const checkout = checkoutOf(sweep);
    expect(checkout?.with?.ref).toBe(DEFAULT_REF);
    expect(checkout?.with?.["persist-credentials"]).toBe(false);
    expect(setupNodeOf(sweep)?.with?.cache).toBeUndefined();

    const install = runSteps(sweep).find((step) =>
      (step.run ?? "").includes("pnpm install"),
    );
    expect(install?.run).toContain("--frozen-lockfile");
    expect(install?.run).toContain("--filter @guia-la/web-preview");
  });

  it("runs the sweep command with the repo, github token and Cloudflare token only there", () => {
    const sweepStep = runSteps(sweep).find((step) => step.run === SWEEP_RUN);
    expect(sweepStep?.env?.GITHUB_REPOSITORY).toBe("${{ github.repository }}");
    expect(sweepStep?.env?.GITHUB_TOKEN).toBe("${{ github.token }}");
    expect(sweepStep?.env?.CLOUDFLARE_API_TOKEN).toBe(
      "${{ secrets.CLOUDFLARE_API_TOKEN }}",
    );
    expect(sweepStep?.env?.CLOUDFLARE_ACCOUNT_ID).toBe(
      "${{ vars.CLOUDFLARE_ACCOUNT_ID }}",
    );
    expect(tokenSteps(sweep)).toEqual([SWEEP_RUN]);
    expect(githubTokenSteps(sweep)).toEqual([SWEEP_RUN]);
  });
});

describe("web-preview.yml comment jobs", () => {
  const pending = jobs["comment-pending"] as Job;
  const comment = jobs.comment as Job;
  const closed = jobs["comment-closed"] as Job;
  const PR_NUMBER = "${{ github.event.pull_request.number }}";
  const GH_TOKEN = "${{ github.token }}";
  const GH_REPO = "${{ github.repository }}";

  it("wires the export artifact URL and the preview URL into the comment job", () => {
    const build = jobs.build as Job;
    const upload = stepsOf(build).find((step) =>
      step.uses?.startsWith("actions/upload-artifact@"),
    );
    expect(upload?.id).toBe("upload");
    expect(build.outputs).toEqual({
      "export-artifact-url": "${{ steps.upload.outputs.artifact-url }}",
      "export-artifact-digest": "${{ steps.upload.outputs.artifact-digest }}",
    });

    const deploy = jobs.deploy as Job;
    const deployStep = stepsOf(deploy).find((step) => step.run === DEPLOY_RUN);
    expect(deployStep?.id).toBe("deploy");
    expect(deploy.outputs).toEqual({ url: "${{ steps.deploy.outputs.url }}" });
  });

  it("needs the pending mark and the build/deploy results, or the remove result when closed", () => {
    expect(pending.needs).toBeUndefined();
    const needs = comment.needs;
    expect((Array.isArray(needs) ? [...needs] : [needs]).sort()).toEqual([
      "build",
      "comment-pending",
      "deploy",
    ]);
    const closedNeeds = closed.needs;
    expect(Array.isArray(closedNeeds) ? closedNeeds : [closedNeeds]).toEqual([
      "remove",
    ]);
  });

  it("holds pull-requests write only in the comment jobs", () => {
    expect(pending.permissions).toEqual({
      contents: "read",
      actions: "read",
      "pull-requests": "write",
    });
    expect(comment.permissions).toEqual({
      contents: "read",
      actions: "read",
      "pull-requests": "write",
    });
    // No test-report lookup runs when the PR is closed: no actions read.
    expect(closed.permissions).toEqual({
      contents: "read",
      "pull-requests": "write",
    });

    const writeJobs = ["comment-pending", "comment", "comment-closed"];
    for (const [name, job] of Object.entries(jobs)) {
      for (const value of Object.values(job.permissions ?? {})) {
        if (value === "write") {
          expect(writeJobs).toContain(name);
        }
      }
    }
    for (const name of ["build", "deploy", "remove", "sweep"]) {
      expect(Object.values(jobs[name]?.permissions ?? {}), name).not.toContain(
        "write",
      );
    }
  });

  it("sets a five-minute timeout on the comment jobs", () => {
    for (const job of [pending, comment, closed]) {
      expect(job["timeout-minutes"]).toBe(5);
    }
  });

  it("checks out the trusted default branch and restores no pnpm cache in the comment jobs", () => {
    for (const job of [pending, comment, closed]) {
      const checkout = checkoutOf(job);
      expect(checkout?.with?.ref).toBe(DEFAULT_REF);
      expect(checkout?.with?.ref).not.toBe(HEAD_REF);
      expect(checkout?.with?.["persist-credentials"]).toBe(false);
      expect(setupNodeOf(job)?.with).toEqual({
        "node-version-file": ".nvmrc",
      });
      expect(
        stepsOf(job).some((step) =>
          step.uses?.startsWith("pnpm/action-setup@"),
        ),
      ).toBe(false);
      expect(
        runSteps(job).some((step) => (step.run ?? "").includes("pnpm")),
      ).toBe(false);
    }
  });

  it("runs each comment command with env only", () => {
    const pendingStep = runSteps(pending).find(
      (step) => step.run === COMMENT_PENDING_RUN,
    );
    expect(pendingStep?.env).toEqual({
      PR_NUMBER,
      HEAD_SHA: HEAD_REF,
      GITHUB_REPOSITORY: GH_REPO,
      GITHUB_TOKEN: GH_TOKEN,
    });

    const commentStep = runSteps(comment).find(
      (step) => step.run === COMMENT_RUN,
    );
    expect(commentStep?.env).toEqual({
      PR_NUMBER,
      HEAD_SHA: HEAD_REF,
      GITHUB_REPOSITORY: GH_REPO,
      GITHUB_TOKEN: GH_TOKEN,
      BUILD_RESULT: "${{ needs.build.result }}",
      DEPLOY_RESULT: "${{ needs.deploy.result }}",
      DEPLOYED_URL: "${{ needs.deploy.outputs.url }}",
      EXPORT_ARTIFACT_URL: "${{ needs.build.outputs.export-artifact-url }}",
    });

    const closedStep = runSteps(closed).find(
      (step) => step.run === COMMENT_CLOSED_RUN,
    );
    expect(closedStep?.env).toEqual({
      PR_NUMBER,
      GITHUB_REPOSITORY: GH_REPO,
      GITHUB_TOKEN: GH_TOKEN,
      REMOVE_RESULT: "${{ needs.remove.result }}",
    });

    // The runner provides these two; the workflow must not override them.
    for (const step of [pendingStep, commentStep, closedStep]) {
      expect(step?.env?.GITHUB_SERVER_URL).toBeUndefined();
      expect(step?.env?.GITHUB_RUN_ID).toBeUndefined();
    }
  });

  it("never references secrets or Cloudflare in the comment jobs", () => {
    for (const job of [pending, comment, closed]) {
      const serialized = JSON.stringify(job);
      expect(serialized).not.toContain("secrets.");
      expect(serialized).not.toContain("CLOUDFLARE");
    }
  });
});

describe("web-preview.yml action hygiene", () => {
  it("pins every action to a full SHA already used in ci.yml, plus the named download action", () => {
    const ciRaw = readFileSync(
      join(root, ".github", "workflows", "ci.yml"),
      "utf8",
    );
    const ciShas = new Set(
      [...ciRaw.matchAll(/@([0-9a-f]{40})\b/g)].map((match) => match[1]),
    );
    const allowed = new Set([
      ...ciShas,
      "9000827ccba6bdab643e8b6fd33ac0654aef8333",
    ]);
    for (const job of Object.values(jobs)) {
      for (const step of stepsOf(job)) {
        if (step.uses !== undefined) {
          expect(step.uses).toMatch(/@[0-9a-f]{40}$/);
          expect(allowed.has(step.uses.split("@")[1] ?? "")).toBe(true);
        }
      }
    }
  });

  it("never interpolates an expression inside a run script", () => {
    for (const job of Object.values(jobs)) {
      for (const step of stepsOf(job)) {
        expect(step.run ?? "").not.toContain("${{");
      }
    }
  });

  it("never persists checkout credentials", () => {
    for (const job of Object.values(jobs)) {
      for (const step of stepsOf(job)) {
        if (step.uses?.startsWith("actions/checkout@")) {
          expect(step.with?.["persist-credentials"]).toBe(false);
        }
      }
    }
  });
});

describe("wrangler.jsonc and package.json", () => {
  it("configures only the preview worker with static assets", () => {
    // wrangler.jsonc is JSONC (prettier adds a trailing comma), which
    // JSON.parse rejects; YAML parses the same subset.
    const config = parseYaml(
      readFileSync(join(import.meta.dirname, "wrangler.jsonc"), "utf8"),
    ) as Record<string, unknown>;
    expect(Object.keys(config).sort()).toEqual(
      [
        "assets",
        "compatibility_date",
        "name",
        "preview_urls",
        "previews",
        "workers_dev",
      ].sort(),
    );
    expect(config.name).toBe("guia-la-preview");
    expect(config.compatibility_date).toBe("2026-12-01");
    expect(config.workers_dev).toBe(true);
    expect(config.preview_urls).toBe(true);
    expect(config.previews).toEqual({});
    expect(config.assets).toEqual({
      directory: "../../apps/app/dist",
      html_handling: "auto-trailing-slash",
      not_found_handling: "none",
    });
  });

  it("pins wrangler exactly and adds no other dependency", () => {
    const pkg = JSON.parse(
      readFileSync(join(import.meta.dirname, "package.json"), "utf8"),
    ) as Record<string, unknown>;
    expect(pkg.name).toBe("@guia-la/web-preview");
    expect(pkg.private).toBe(true);
    expect(pkg.type).toBe("module");
    expect(pkg.devDependencies).toEqual({ wrangler: "4.173.1" });
    expect(pkg.dependencies).toBeUndefined();
  });
});
