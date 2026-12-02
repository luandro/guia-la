import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { evidenceRecords, main, summaryMarkdown } from "./evidence.mjs";

/**
 * Native build evidence (Phase 04, PR 04-10).
 *
 * native-builds.yml submits EAS builds with `--no-wait`, so at submit time
 * there is no binary and no checksum: the only trustworthy facts are the
 * build id, the commit it was built from and where its page lives. The
 * evidence file is what a reviewer reads to prove the build belongs to this
 * run and this commit, so it is an ALLOWLIST: a field that is not named here
 * never reaches the file, whatever EAS adds to its JSON later.
 */

const SHA = "9f2c1d4e5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c0d";
const BUILD_ID = "1f2e3d4c-5b6a-4978-8a9b-0c1d2e3f4a5b";

const CONTEXT = {
  sha: SHA,
  runId: "1234567890",
  runAttempt: "1",
  repository: "luandro/guia.la",
  platform: "android",
  profile: "development",
};

/** An EAS build object as `--json` prints it, secrets and all. */
function build(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: BUILD_ID,
    status: "IN_QUEUE",
    platform: "ANDROID",
    buildProfile: "development",
    distribution: "internal",
    isForIosSimulator: false,
    sdkVersion: "54.0.0",
    appVersion: "1.0.0",
    appBuildVersion: "1",
    gitCommitHash: SHA,
    createdAt: "2026-12-01T10:00:00.000Z",
    expirationDate: "2026-12-31T10:00:00.000Z",
    // Everything below must never reach the evidence file.
    gitCommitMessage: "secret-ish message",
    message: "secret-ish status message",
    initiatingActor: { id: "actor-id-secret", displayName: "Some Person" },
    artifacts: {
      buildUrl: "https://signed.example/x?token=abc",
      xcodeBuildLogsUrl: "https://signed.example/logs?token=abc",
    },
    logFiles: ["https://signed.example/log-file?token=abc"],
    error: { message: "secret-ish error" },
    app: {
      id: "app-id-secret",
      name: "guia.la",
      slug: "guia-la",
      ownerAccount: { name: "luandro" },
    },
    ...overrides,
  };
}

const tempDirs: string[] = [];
const stdout: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "native-evidence-"));
  tempDirs.push(dir);
  return dir;
}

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

describe("evidenceRecords allowlist", () => {
  it("keeps only the named fields", () => {
    const [record] = evidenceRecords([build()], CONTEXT);

    expect(Object.keys(record).sort()).toEqual(
      [
        "appBuildVersion",
        "appVersion",
        "buildPageUrl",
        "buildProfile",
        "commitMatches",
        "createdAt",
        "distribution",
        "expirationDate",
        "gitCommitHash",
        "id",
        "isForIosSimulator",
        "platform",
        "sdkVersion",
        "status",
        "workflow",
      ].sort(),
    );
    expect(record.workflow).toEqual({
      sha: SHA,
      runId: "1234567890",
      runAttempt: "1",
      repository: "luandro/guia.la",
    });
  });

  it("never copies messages, actors, artifacts, logs, errors or app ids", () => {
    const records = evidenceRecords([build()], CONTEXT);
    const serialized = JSON.stringify(records);
    const summary = summaryMarkdown(records);

    for (const forbidden of [
      "secret-ish message",
      "secret-ish status message",
      "secret-ish error",
      "Some Person",
      "actor-id-secret",
      "signed.example",
      "app-id-secret",
    ]) {
      expect(serialized).not.toContain(forbidden);
      expect(summary).not.toContain(forbidden);
    }
  });
});

describe("evidenceRecords buildPageUrl", () => {
  it("composes the build page from owner, slug and id", () => {
    const [record] = evidenceRecords([build()], CONTEXT);
    expect(record.buildPageUrl).toBe(
      `https://expo.dev/accounts/luandro/projects/guia-la/builds/${BUILD_ID}`,
    );
  });

  it("omits the page when the owner is missing", () => {
    const [record] = evidenceRecords(
      [build({ app: { slug: "guia-la" } })],
      CONTEXT,
    );
    expect(record).not.toHaveProperty("buildPageUrl");
  });

  it("omits the page when the slug has unsafe characters", () => {
    const [record] = evidenceRecords(
      [build({ app: { slug: "bad/slug", ownerAccount: { name: "luandro" } } })],
      CONTEXT,
    );
    expect(record).not.toHaveProperty("buildPageUrl");
  });

  it("omits the page when the id is not a UUID", () => {
    const [record] = evidenceRecords([build({ id: "not-a-uuid" })], CONTEXT);
    expect(record).not.toHaveProperty("buildPageUrl");
  });
});

describe("evidenceRecords platform and commit", () => {
  it("accepts the platform in any case and lowercases it", () => {
    for (const platform of ["ANDROID", "android", "Android"]) {
      const [record] = evidenceRecords([build({ platform })], CONTEXT);
      expect(record.platform).toBe("android");
    }
  });

  it("marks the commit as matching", () => {
    const [record] = evidenceRecords([build()], CONTEXT);
    expect(record.commitMatches).toBe(true);
  });

  it("throws when the build's commit differs from the workflow's", () => {
    // EAS reads `git rev-parse HEAD` of the checkout, which is GITHUB_SHA on
    // every trigger (the merge commit on a pull request). A different hash
    // means the evidence would tie the build to the wrong commit.
    expect(() =>
      evidenceRecords(
        [build({ gitCommitHash: "0000000000000000000000000000000000000000" })],
        CONTEXT,
      ),
    ).toThrow(/commit/);
  });

  it("throws when the build carries no commit hash", () => {
    expect(() =>
      evidenceRecords([build({ gitCommitHash: undefined })], CONTEXT),
    ).toThrow(/commit/);
  });

  it("keeps only plain values: a nested object in an allowlisted field is dropped", () => {
    const [record] = evidenceRecords(
      [build({ status: { leaked: "nested-secret" }, appVersion: ["x"] })],
      CONTEXT,
    );
    expect(record.status).toBeUndefined();
    expect(record.appVersion).toBeUndefined();
    expect(JSON.stringify(record)).not.toContain("nested-secret");
  });

  it("records the pull request head commit when one is given", () => {
    const [record] = evidenceRecords([build()], {
      ...CONTEXT,
      prHeadSha: "abcdef0123456789abcdef0123456789abcdef01",
    });
    expect(record.workflow).toMatchObject({
      prHeadSha: "abcdef0123456789abcdef0123456789abcdef01",
    });
  });

  it("wraps a single build object in an array", () => {
    const records = evidenceRecords(build(), CONTEXT);
    expect(records).toHaveLength(1);
    expect(records[0].id).toBe(BUILD_ID);
  });
});

describe("evidenceRecords validation", () => {
  it("throws on input that is not valid JSON", () => {
    expect(() => evidenceRecords("{not json", CONTEXT)).toThrow(
      /not valid JSON/,
    );
  });

  it("throws on an empty array", () => {
    expect(() => evidenceRecords([], CONTEXT)).toThrow(/no builds/);
  });

  it("throws when a platform differs from the context", () => {
    expect(() =>
      evidenceRecords([build({ platform: "IOS" })], CONTEXT),
    ).toThrow(/platform/i);
  });

  it("throws when a build profile differs from the context", () => {
    expect(() =>
      evidenceRecords([build({ buildProfile: "production" })], CONTEXT),
    ).toThrow(/profile/i);
  });

  it("throws when a build has no id", () => {
    expect(() => evidenceRecords([build({ id: undefined })], CONTEXT)).toThrow(
      /id/,
    );
  });

  it("throws on a value that is neither an object nor an array", () => {
    expect(() => evidenceRecords("42", CONTEXT)).toThrow(/array|object/i);
    expect(() => evidenceRecords(null, CONTEXT)).toThrow(/array|object/i);
  });
});

describe("summaryMarkdown", () => {
  it("renders a table with the build page and the commit match", () => {
    const summary = summaryMarkdown(evidenceRecords([build()], CONTEXT));

    expect(summary).toContain("| Platform |");
    expect(summary).toContain("| android |");
    expect(summary).toContain("| development |");
    expect(summary).toContain("| IN_QUEUE |");
    expect(summary).toContain(
      `https://expo.dev/accounts/luandro/projects/guia-la/builds/${BUILD_ID}`,
    );
    expect(summary).toContain(SHA.slice(0, 7));
    expect(summary).toContain("| yes |");
  });

  it("says the checksum is not available at submit time", () => {
    const summary = summaryMarkdown(evidenceRecords([build()], CONTEXT));
    expect(summary).toContain("checksum");
    expect(summary).toContain("docs/pipeline/retention.md");
  });

  it("escapes a backslash before a pipe, so the pipe cannot end the cell", () => {
    const summary = summaryMarkdown(
      evidenceRecords([build({ status: "queued\\| forged" })], CONTEXT),
    );

    // Backslash first, then pipe: \| becomes \\\| (an escaped backslash,
    // then an escaped pipe), never \\| (a literal backslash and a live pipe).
    expect(summary).toContain("queued\\\\\\| forged");
  });

  it("escapes pipes and newlines in a value", () => {
    const summary = summaryMarkdown(
      evidenceRecords([build({ status: "a|b\nc" })], CONTEXT),
    );

    expect(summary).toContain("a\\|b c");
    expect(summary).not.toContain("a|b");
  });
});

describe("main", () => {
  function envFor(dir: string, raw: string): Record<string, string> {
    const input = join(dir, "build.json");
    writeFileSync(input, raw);
    return {
      BUILD_JSON: input,
      EVIDENCE_OUT: join(dir, "evidence.json"),
      GITHUB_SHA: SHA,
      GITHUB_RUN_ID: "1234567890",
      GITHUB_RUN_ATTEMPT: "2",
      GITHUB_REPOSITORY: "luandro/guia.la",
      PLATFORM: "android",
      PROFILE: "development",
    };
  }

  it("writes the evidence file, appends the summary and prints one line", () => {
    const dir = tempDir();
    const env = envFor(dir, JSON.stringify([build()]));
    const stepSummary = join(dir, "summary.md");
    writeFileSync(stepSummary, "previous\n");
    env.GITHUB_STEP_SUMMARY = stepSummary;

    main(env);

    const evidence = JSON.parse(
      readFileSync(env.EVIDENCE_OUT, "utf8"),
    ) as Record<string, unknown>[];
    expect(evidence).toHaveLength(1);
    expect(evidence[0].id).toBe(BUILD_ID);
    expect(evidence[0].workflow).toEqual({
      sha: SHA,
      runId: "1234567890",
      runAttempt: "2",
      repository: "luandro/guia.la",
    });

    const written = readFileSync(env.EVIDENCE_OUT, "utf8");
    expect(written.endsWith("]\n")).toBe(true);
    expect(written).toContain("\n  {");

    // Appended, never truncated: the step summary may already hold text.
    const summary = readFileSync(stepSummary, "utf8");
    expect(summary.startsWith("previous\n")).toBe(true);
    expect(summary).toContain("| android |");

    expect(stdout.join("")).toBe("evidence: 1 build(s), commit matches: yes\n");
  });

  it("exits 1 and writes no evidence when the commit differs", () => {
    const dir = tempDir();
    const env = envFor(
      dir,
      JSON.stringify([
        build({ gitCommitHash: "0000000000000000000000000000000000000000" }),
      ]),
    );
    const cli = join(import.meta.dirname, "evidence.mjs");

    const result = spawnSync(process.execPath, [cli], {
      encoding: "utf8",
      env: { ...process.env, ...env },
    });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("commit");
    expect(existsSync(env.EVIDENCE_OUT)).toBe(false);
  });

  it("exits 1 and writes no evidence when the profile differs", () => {
    const dir = tempDir();
    const env = envFor(
      dir,
      JSON.stringify([build({ buildProfile: "preview" })]),
    );
    const cli = join(import.meta.dirname, "evidence.mjs");

    const result = spawnSync(process.execPath, [cli], {
      encoding: "utf8",
      env: { ...process.env, ...env },
    });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("profile");
    expect(existsSync(env.EVIDENCE_OUT)).toBe(false);
  });

  it("records PR_HEAD_SHA in the evidence when set", () => {
    const dir = tempDir();
    const env = envFor(dir, JSON.stringify([build()]));
    env.PR_HEAD_SHA = "abcdef0123456789abcdef0123456789abcdef01";

    main(env);

    const [record] = JSON.parse(readFileSync(env.EVIDENCE_OUT, "utf8")) as {
      workflow: Record<string, string>;
    }[];
    expect(record?.workflow.prHeadSha).toBe(env.PR_HEAD_SHA);
  });

  it("exits 1 and writes the error to stderr on invalid JSON", () => {
    const dir = tempDir();
    const env = envFor(dir, "{not json");
    const cli = join(import.meta.dirname, "evidence.mjs");

    const result = spawnSync(process.execPath, [cli], {
      encoding: "utf8",
      env: { ...process.env, ...env },
    });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("not valid JSON");
    expect(result.stdout).toBe("");
  });
});
