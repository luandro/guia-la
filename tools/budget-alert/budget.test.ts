import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parse as parseYaml } from "yaml";

import { BUILD_LEGS as NATIVE_LEGS } from "../native-trigger/decide.mjs";

import {
  BUILD_JOBS,
  SUBMIT_STEP,
  countSubmittedBuilds,
  evaluate,
  issueBody,
  issueTitle,
  main,
  monthStart,
} from "./budget.mjs";

/**
 * Budget alert for native EAS builds (Phase 04, PR 04-8).
 *
 * D-08 and D-16: the free Expo plan allows 15 Android and 15 iOS builds per
 * calendar month, and the owner asked for an alert at 80% of each allowance
 * (12 builds) that opens a GitHub issue labelled `budget`. The counting rules
 * are the whole point of this tool: a build started outside the workflow is
 * invisible here, and the EAS dashboard stays authoritative, so every rule
 * below is pinned by a test.
 */

const SUBMIT = "Submit the EAS build";
const MONTH = "2026-12-01T00:00:00.000Z";
const REPO = "luandro/guia.la";
const NOW = "2026-12-15T12:00:00Z";

interface Step {
  name: string;
  conclusion: string;
  completed_at?: string;
}

interface Job {
  id?: number;
  name: string;
  steps: Step[];
  completed_at?: string;
}

interface WorkflowRun {
  id: number;
  created_at: string;
}

interface Call {
  args: string[];
  input?: string;
}

/** A build job whose submit step ended with `conclusion`. */
function submitted(platform: string, conclusion = "success"): Job {
  return {
    name: `EAS build (${platform})`,
    steps: [
      { name: "Install dependencies", conclusion: "success" },
      { name: SUBMIT, conclusion },
    ],
  };
}

/** The build job names and submit step, as native-builds.yml defines them. */
describe("contract with native-builds.yml", () => {
  const native = parseYaml(
    readFileSync(
      join(
        import.meta.dirname,
        "..",
        "..",
        ".github",
        "workflows",
        "native-builds.yml",
      ),
      "utf8",
    ),
  ) as {
    jobs: Record<string, { name?: string; steps?: { name?: string }[] }>;
  };
  const buildJob = Object.values(native.jobs).find((job) =>
    (job.steps ?? []).some((step) => step.name === SUBMIT_STEP),
  );

  it("has a build job with the submit step the counter keys on", () => {
    // A rename there would make every count a silent zero.
    expect(buildJob).toBeDefined();
  });

  it("names each matrix leg exactly as the counter expects", () => {
    const template = buildJob?.name ?? "";
    for (const leg of BUILD_JOBS) {
      expect(template.replace("${{ matrix.platform }}", leg.platform)).toBe(
        leg.jobName,
      );
    }
    expect(BUILD_JOBS.map((leg) => leg.platform).sort()).toEqual(
      NATIVE_LEGS.map((leg) => leg.platform).sort(),
    );
  });
});

function workflowRun(id: number, createdAt: string): WorkflowRun {
  return { id, created_at: createdAt };
}

const tempDirs: string[] = [];
const stdout: string[] = [];

beforeEach(() => {
  stdout.length = 0;
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    stdout.push(String(chunk));
    return true;
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { force: true, recursive: true });
  }
});

describe("countSubmittedBuilds", () => {
  it("counts one successful submit per platform", () => {
    const runs = [workflowRun(1, "2026-12-02T00:00:00Z")];
    const jobs = { "1": [submitted("android"), submitted("ios")] };

    expect(countSubmittedBuilds(runs, jobs, MONTH)).toEqual({
      android: 1,
      ios: 1,
    });
  });

  it("counts a job once, whatever else its steps say", () => {
    const runs = [workflowRun(1, "2026-12-02T00:00:00Z")];
    const jobs = {
      "1": [
        {
          name: "EAS build (android)",
          steps: [
            { name: "Require EXPO_TOKEN", conclusion: "success" },
            { name: "Submit the EAS build", conclusion: "success" },
          ],
        },
      ],
    };

    expect(countSubmittedBuilds(runs, jobs, MONTH)).toEqual({
      android: 1,
      ios: 0,
    });
  });

  it("ignores failed, skipped and cancelled submits", () => {
    const runs = [1, 2, 3].map((id) => workflowRun(id, "2026-12-02T00:00:00Z"));
    const jobs = {
      "1": [submitted("android", "failure")],
      "2": [submitted("android", "skipped")],
      "3": [submitted("android", "cancelled")],
    };

    expect(countSubmittedBuilds(runs, jobs, MONTH)).toEqual({
      android: 0,
      ios: 0,
    });
  });

  it("counts a decide-only run as zero", () => {
    const runs = [workflowRun(1, "2026-12-02T00:00:00Z")];
    const jobs = {
      "1": [
        {
          name: "Decide whether this event builds natively",
          steps: [{ name: "Apply the trigger policy", conclusion: "success" }],
        },
      ],
    };

    expect(countSubmittedBuilds(runs, jobs, MONTH)).toEqual({
      android: 0,
      ios: 0,
    });
  });

  it("ignores job names that are not exactly a build leg", () => {
    const runs = [workflowRun(1, "2026-12-02T00:00:00Z")];
    const jobs = {
      "1": [
        { ...submitted("android"), name: "EAS build (android) nightly" },
        { ...submitted("android"), name: "eas build (android)" },
      ],
    };

    expect(countSubmittedBuilds(runs, jobs, MONTH)).toEqual({
      android: 0,
      ios: 0,
    });
  });

  it("ignores runs created before the month start", () => {
    const runs = [
      workflowRun(1, "2026-11-30T23:59:59Z"),
      workflowRun(2, MONTH),
      workflowRun(3, "2026-12-01T00:00:00.001Z"),
    ];
    const jobs = {
      "1": [submitted("android")],
      "2": [submitted("android")],
      "3": [submitted("android")],
    };

    expect(countSubmittedBuilds(runs, jobs, MONTH)).toEqual({
      android: 2,
      ios: 0,
    });
  });

  it("dates a build by its submit step, not by when the run was created", () => {
    // Created on the last evening of November, submitted after midnight UTC
    // (a queued run, or a re-run of an older run): it spent December's
    // allowance.
    const runs = [workflowRun(1, "2026-11-30T23:55:00Z")];
    const late = submitted("android");
    late.steps[1] = { ...late.steps[1]!, completed_at: "2026-12-01T00:03:00Z" };
    const early = submitted("ios");
    early.steps[1] = {
      ...early.steps[1]!,
      completed_at: "2026-11-30T23:58:00Z",
    };

    expect(countSubmittedBuilds(runs, { "1": [late, early] }, MONTH)).toEqual({
      android: 1,
      ios: 0,
    });
  });

  it("falls back to the job's completion time when the step has none", () => {
    // The run was created before the month, the submit step carries no
    // completed_at, but the job completed inside the month: it counts.
    const runs = [workflowRun(1, "2026-11-30T23:00:00Z")];
    const job = {
      ...submitted("android"),
      completed_at: "2026-12-02T00:00:00Z",
    };

    expect(countSubmittedBuilds(runs, { "1": [job] }, MONTH)).toEqual({
      android: 1,
      ios: 0,
    });
  });

  it("uses the job's time before the run's, even when both disagree", () => {
    // Mirror: the job completed before the month, the run was created inside
    // it. The job's time wins, so the build is not this month's.
    const runs = [workflowRun(1, "2026-12-02T00:00:00Z")];
    const job = {
      ...submitted("android"),
      completed_at: "2026-11-30T23:00:00Z",
    };

    expect(countSubmittedBuilds(runs, { "1": [job] }, MONTH)).toEqual({
      android: 0,
      ios: 0,
    });
  });

  it("ignores a submit after the month, when counting a past month", () => {
    const runs = [workflowRun(1, "2026-12-31T23:59:00Z")];
    const next = submitted("android");
    next.steps[1] = { ...next.steps[1]!, completed_at: "2027-01-01T00:01:00Z" };

    expect(countSubmittedBuilds(runs, { "1": [next] }, MONTH)).toEqual({
      android: 0,
      ios: 0,
    });
  });

  it("keeps the platforms independent", () => {
    const runs = [workflowRun(1, "2026-12-02T00:00:00Z")];
    const jobs = {
      "1": [submitted("android"), submitted("android"), submitted("ios")],
    };

    expect(countSubmittedBuilds(runs, jobs, MONTH)).toEqual({
      android: 2,
      ios: 1,
    });
  });

  it("counts the same job id once, however many times the API lists it", () => {
    // filter=all can repeat the same job in a page or across pages; one job
    // is one build, not two.
    const runs = [workflowRun(1, "2026-12-02T00:00:00Z")];
    const twice = { ...submitted("android"), id: 7 };

    expect(countSubmittedBuilds(runs, { "1": [twice, twice] }, MONTH)).toEqual({
      android: 1,
      ios: 0,
    });
  });

  it("counts jobs with different ids separately", () => {
    const runs = [workflowRun(1, "2026-12-02T00:00:00Z")];
    const jobs = [
      { ...submitted("android"), id: 1 },
      { ...submitted("android"), id: 2 },
    ];

    expect(countSubmittedBuilds(runs, { "1": jobs }, MONTH)).toEqual({
      android: 2,
      ios: 0,
    });
  });

  it("counts jobs without an id individually", () => {
    // Fixtures and older responses may omit the id; they are still attempts.
    const runs = [workflowRun(1, "2026-12-02T00:00:00Z")];

    expect(
      countSubmittedBuilds(
        runs,
        { "1": [submitted("android"), submitted("android")] },
        MONTH,
      ),
    ).toEqual({ android: 2, ios: 0 });
  });

  it("tolerates a run whose jobs were not fetched", () => {
    const runs = [workflowRun(1, "2026-12-02T00:00:00Z")];

    expect(countSubmittedBuilds(runs, {}, MONTH)).toEqual({
      android: 0,
      ios: 0,
    });
  });
});

describe("monthStart", () => {
  it("starts at the first instant of the UTC month", () => {
    expect(monthStart(new Date("2026-12-15T10:00:00Z"))).toBe(
      "2026-12-01T00:00:00.000Z",
    );
  });

  it("rolls over the year boundary in UTC", () => {
    // 2026-12-31T23:30-03:00 is already January in UTC.
    expect(monthStart(new Date("2026-12-31T23:30:00-03:00"))).toBe(
      "2027-01-01T00:00:00.000Z",
    );
  });

  it("uses UTC, not the local month", () => {
    expect(monthStart(new Date("2026-11-30T23:30:00-03:00"))).toBe(
      "2026-12-01T00:00:00.000Z",
    );
  });
});

describe("evaluate", () => {
  it("puts the threshold at 12 for 15 builds at 80%", () => {
    expect(evaluate({ android: 0, ios: 0 }).threshold).toBe(12);
  });

  it("does not alert at 11", () => {
    const evaluation = evaluate({ android: 11, ios: 0 });

    expect(evaluation.alert).toBe(false);
    expect(evaluation.over).toEqual([]);
  });

  it("alerts at exactly 12", () => {
    const evaluation = evaluate({ android: 12, ios: 0 });

    expect(evaluation.alert).toBe(true);
    expect(evaluation.over).toEqual(["android"]);
  });

  it("treats each platform independently", () => {
    expect(evaluate({ android: 12, ios: 11 }).over).toEqual(["android"]);
    expect(evaluate({ android: 11, ios: 12 }).over).toEqual(["ios"]);
    expect(evaluate({ android: 12, ios: 12 }).over).toEqual(["android", "ios"]);
  });

  it("derives the threshold from a custom allowance", () => {
    expect(
      evaluate({ android: 0, ios: 0 }, { allowance: 5, ratio: 0.8 }).threshold,
    ).toBe(4);
  });
});

describe("issueTitle", () => {
  it("names the month in the title", () => {
    expect(issueTitle("2026-12-01T00:00:00.000Z")).toBe(
      "Budget alert: EAS builds 2026-12",
    );
    expect(issueTitle("2027-01-01T00:00:00.000Z")).toBe(
      "Budget alert: EAS builds 2027-01",
    );
  });
});

describe("issueBody", () => {
  const counts = { android: 12, ios: 3 };
  const evaluation = { ...evaluate(counts), allowance: 15 };
  const body = issueBody(counts, evaluation, "2026-12", REPO);

  it("tabulates submitted, allowance and threshold per platform", () => {
    expect(body).toContain("| Platform | Submitted | Allowance | Threshold |");
    expect(body).toContain("| Android | 12 | 15 | 12 |");
    expect(body).toContain("| iOS | 3 | 15 | 12 |");
  });

  it("says that builds started outside the workflow are not counted", () => {
    expect(body).toContain("not counted");
    expect(body).toContain("EAS dashboard is authoritative");
  });

  it("links the build budget notes", () => {
    expect(body).toContain("docs/pipeline/budget.md");
  });

  it("links the budget notes with an absolute URL, which an issue needs", () => {
    expect(body).toContain(
      `https://github.com/${REPO}/blob/main/docs/pipeline/budget.md`,
    );
  });

  it("records the counts in a marker the next run compares against", () => {
    expect(body).toContain("<!-- budget-counts android=12 ios=3 -->");
  });

  it("carries no secret value", () => {
    expect(body).not.toMatch(/EXPO_TOKEN/i);
    expect(body).not.toMatch(/expo_[a-z0-9]{8,}/i);
  });
});

/** A gh runner that answers from canned stdout and records every call. */
function fakeGh(options: {
  runs: string;
  jobs?: Record<string, string>;
  issues?: { number: number; title: string }[];
  view?: { body: string; comments: { body: string }[] };
  fail?: string;
}) {
  const calls: Call[] = [];
  const run = (args: string[], input?: string): string => {
    calls.push({ args, input });
    const command = args.join(" ");
    if (options.fail !== undefined && command.includes(options.fail)) {
      throw new Error(`gh: ${options.fail} failed`);
    }
    if (command.includes("workflows/native-builds.yml/runs")) {
      return options.runs;
    }
    const jobsCall = command.match(/actions\/runs\/(\d+)\/jobs/);
    if (jobsCall !== null) {
      return options.jobs?.[jobsCall[1] ?? ""] ?? "";
    }
    if (args[0] === "issue" && args[1] === "list") {
      return JSON.stringify(options.issues ?? []);
    }
    if (args[0] === "issue" && args[1] === "view") {
      return JSON.stringify(options.view ?? { body: "", comments: [] });
    }
    return "";
  };
  return { calls, run };
}

/** `count` December runs, each one submitted an Android build. */
function androidRuns(count: number) {
  const runs = Array.from({ length: count }, (_, index) =>
    workflowRun(index + 1, "2026-12-02T00:00:00Z"),
  );
  const jobs = Object.fromEntries(
    runs.map((entry) => [
      String(entry.id),
      `${JSON.stringify(submitted("android"))}\n`,
    ]),
  );
  return {
    runs: `${runs.map((entry) => JSON.stringify(entry)).join("\n")}\n`,
    jobs,
  };
}

function env(overrides: Record<string, string> = {}): Record<string, string> {
  return { GITHUB_REPOSITORY: REPO, NOW, ...overrides };
}

function issueCalls(calls: Call[]): Call[] {
  return calls.filter((call) => call.args[0] === "issue");
}

describe("main", () => {
  it("does not touch issues when no platform reaches the threshold", () => {
    const data = androidRuns(3);
    const gh = fakeGh({ runs: data.runs, jobs: data.jobs });

    const result = main(env(), gh.run);

    expect(result.counts).toEqual({ android: 3, ios: 0 });
    expect(result.evaluation.alert).toBe(false);
    expect(issueCalls(gh.calls)).toEqual([]);
  });

  it("creates an issue labelled budget with the exact title", () => {
    const data = androidRuns(12);
    const gh = fakeGh({ runs: data.runs, jobs: data.jobs, issues: [] });

    const result = main(env(), gh.run);

    expect(result.action).toBe("created");
    const create = issueCalls(gh.calls).find(
      (call) => call.args[1] === "create",
    );
    expect(create).toBeDefined();
    expect(create?.args).toContain("--label");
    expect(create?.args).toContain("budget");
    expect(create?.args).toContain("--body-file");
    const titleIndex = create?.args.indexOf("--title") ?? -1;
    expect(create?.args[titleIndex + 1]).toBe(
      "Budget alert: EAS builds 2026-12",
    );
    expect(create?.input).toContain("docs/pipeline/budget.md");
    expect(create?.input).toContain("EAS dashboard is authoritative");
  });

  it("asks for every attempt's jobs, so a re-run's earlier submit counts", () => {
    const data = androidRuns(1);
    const gh = fakeGh({ runs: data.runs, jobs: data.jobs });

    main(env(), gh.run);

    const jobsCall = gh.calls.find((call) =>
      call.args.some((arg) => /actions\/runs\/\d+\/jobs/.test(arg)),
    );
    // The API default is filter=latest: only the newest attempt's jobs.
    expect(jobsCall?.args.join(" ")).toContain("filter=all");
    expect(jobsCall?.args).toContain("--paginate");
  });

  it("counts two submitted attempts of one run as two builds", () => {
    const runs = `${JSON.stringify(workflowRun(1, "2026-12-02T00:00:00Z"))}\n`;
    // Two attempts are two distinct jobs, so they carry distinct ids.
    const attempt = submitted("android");
    const gh = fakeGh({
      runs,
      jobs: {
        "1": `${JSON.stringify({ ...attempt, id: 1 })}\n${JSON.stringify({ ...attempt, id: 2 })}\n`,
      },
    });

    expect(main(env(), gh.run).counts).toEqual({ android: 2, ios: 0 });
  });

  it("looks back far enough to see re-runs of last month's runs", () => {
    const gh = fakeGh({ runs: "" });

    main(env(), gh.run);

    const runsCall = gh.calls.find((call) =>
      call.args.some((arg) => arg.includes("native-builds.yml/runs")),
    );
    // GitHub allows a re-run up to 30 days after the run was created, so
    // runs created up to 31 days before the month start are fetched.
    expect(runsCall?.args.join(" ")).toContain("created=>=2026-10-31");
    expect(runsCall?.args).toContain("--paginate");
  });

  it("treats a closed issue for the month as the month's issue", () => {
    const data = androidRuns(12);
    const gh = fakeGh({ runs: data.runs, jobs: data.jobs, issues: [] });

    main(env(), gh.run);

    const list = issueCalls(gh.calls).find((call) => call.args[1] === "list");
    const stateIndex = list?.args.indexOf("--state") ?? -1;
    // Closing the issue acknowledges the alert; it must not open a second
    // issue for the same month the next day.
    expect(list?.args[stateIndex + 1]).toBe("all");
  });

  it("uses the month's issue instead of creating another one", () => {
    // The fake cannot express state, which is fine: the CLI asks --state all,
    // so a closed month issue comes back with the exact title too.
    const data = androidRuns(12);
    const gh = fakeGh({
      runs: data.runs,
      jobs: data.jobs,
      issues: [{ number: 42, title: "Budget alert: EAS builds 2026-12" }],
    });

    const result = main(env(), gh.run);

    expect(result.action).toBe("commented");
    expect(issueCalls(gh.calls).some((call) => call.args[1] === "create")).toBe(
      false,
    );
    const comment = issueCalls(gh.calls).find(
      (call) => call.args[1] === "comment",
    );
    expect(comment?.args).toContain("42");
  });

  it("lists budget issues without a title search", () => {
    const data = androidRuns(12);
    const gh = fakeGh({ runs: data.runs, jobs: data.jobs, issues: [] });

    main(env(), gh.run);

    const list = issueCalls(gh.calls).find((call) => call.args[1] === "list");
    // A title such as "Budget alert: EAS builds" is not a safe search query:
    // "alert:" reads as a qualifier. The month's issues are few; list them.
    expect(list?.args).not.toContain("--search");
    expect(list?.args).toContain("--label");
    expect(list?.args).toContain("budget");
  });

  it("does not comment again while the counts are unchanged", () => {
    const data = androidRuns(12);
    const gh = fakeGh({
      runs: data.runs,
      jobs: data.jobs,
      issues: [{ number: 42, title: "Budget alert: EAS builds 2026-12" }],
      view: {
        body: "<!-- budget-counts android=12 ios=0 -->",
        comments: [],
      },
    });

    const result = main(env(), gh.run);

    expect(result.action).toBe("unchanged");
    expect(
      issueCalls(gh.calls).some(
        (call) => call.args[1] === "comment" || call.args[1] === "create",
      ),
    ).toBe(false);
  });

  it("compares against the latest counts marker, in the last comment", () => {
    const data = androidRuns(12);
    const gh = fakeGh({
      runs: data.runs,
      jobs: data.jobs,
      issues: [{ number: 42, title: "Budget alert: EAS builds 2026-12" }],
      view: {
        body: "<!-- budget-counts android=12 ios=0 -->",
        comments: [{ body: "<!-- budget-counts android=13 ios=0 -->" }],
      },
    });

    const result = main(env(), gh.run);

    // 12 now, 13 last time: the counts changed, so a comment records it.
    expect(result.action).toBe("commented");
  });

  it("comments on the existing issue instead of opening a second one", () => {
    const data = androidRuns(12);
    const gh = fakeGh({
      runs: data.runs,
      jobs: data.jobs,
      issues: [{ number: 42, title: "Budget alert: EAS builds 2026-12" }],
    });

    const result = main(env(), gh.run);

    expect(result.action).toBe("commented");
    const comment = issueCalls(gh.calls).find(
      (call) => call.args[1] === "comment",
    );
    expect(comment?.args).toContain("42");
    expect(comment?.args).toContain("--body-file");
    expect(issueCalls(gh.calls).some((call) => call.args[1] === "create")).toBe(
      false,
    );
  });

  it("fails loudly when a gh call fails instead of reporting zero", () => {
    const gh = fakeGh({ runs: "", fail: "workflows/native-builds.yml/runs" });

    expect(() => main(env(), gh.run)).toThrow(/gh/);
  });

  it("fails loudly when the jobs call fails", () => {
    const data = androidRuns(1);
    const gh = fakeGh({ runs: data.runs, fail: "/jobs" });

    expect(() => main(env(), gh.run)).toThrow(/gh/);
  });

  it("does not touch issues in DRY_RUN", () => {
    const data = androidRuns(12);
    const gh = fakeGh({ runs: data.runs, jobs: data.jobs });

    const result = main(env({ DRY_RUN: "1" }), gh.run);

    expect(result.action).toBe("dry-run");
    expect(issueCalls(gh.calls)).toEqual([]);
  });

  it("prints the counts and decision, and appends them to GITHUB_OUTPUT", () => {
    const data = androidRuns(3);
    const gh = fakeGh({ runs: data.runs, jobs: data.jobs });
    const dir = mkdtempSync(join(tmpdir(), "budget-alert-"));
    tempDirs.push(dir);
    const output = join(dir, "github-output");
    writeFileSync(output, "");

    main(env({ GITHUB_OUTPUT: output }), gh.run);

    const printed = stdout.join("");
    expect(printed).toContain("counts=android:3,ios:0");
    expect(printed).toContain("alert=false");
    expect(printed).toContain("threshold=12");
    const written = readFileSync(output, "utf8");
    expect(written).toContain("counts=android:3,ios:0");
    expect(written).toContain("alert=false");
    expect(written).toContain("threshold=12");
  });

  it("refuses to run without a repository", () => {
    const gh = fakeGh({ runs: "" });

    expect(() => main({ NOW }, gh.run)).toThrow(/GITHUB_REPOSITORY/);
  });
});
