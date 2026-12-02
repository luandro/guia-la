import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";

/**
 * Contract between native-builds.yml and the evidence tool (PR 04-10): the
 * submit step writes --json to the file the evidence step reads, the
 * evidence step runs right after it, and the upload keeps that file for 30
 * days and fails when it is missing.
 */

interface Step {
  name?: string;
  uses?: string;
  run?: string;
  env?: Record<string, string>;
  with?: Record<string, unknown>;
}

const workflow = parseYaml(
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
) as { jobs: Record<string, { steps?: Step[] }> };

const steps = workflow.jobs.build?.steps ?? [];
const index = (name: string) => steps.findIndex((step) => step.name === name);

describe("native-builds.yml evidence steps", () => {
  const submit = steps[index("Submit the EAS build")];
  const record = steps[index("Record the build evidence")];
  const upload = steps[index("Upload the build evidence")];

  it("submits with --json into the file the evidence step reads", () => {
    expect(submit?.run).toContain(
      '--no-wait --json > "$RUNNER_TEMP/eas-build.json"',
    );
    // pnpm's own output must not reach the JSON file.
    expect(submit?.run).toMatch(/^pnpm --silent dlx /);
    expect(record?.env?.BUILD_JSON).toBe("${{ runner.temp }}/eas-build.json");
  });

  it("records evidence right after the submit, then uploads it", () => {
    expect(index("Record the build evidence")).toBe(
      index("Submit the EAS build") + 1,
    );
    expect(index("Upload the build evidence")).toBe(
      index("Record the build evidence") + 1,
    );
    expect(record?.run).toBe("node tools/native-evidence/evidence.mjs");
  });

  it("uploads exactly the evidence file, for 30 days, failing when absent", () => {
    expect(upload?.uses).toMatch(/^actions\/upload-artifact@[0-9a-f]{40}$/);
    expect(upload?.with?.path).toBe(record?.env?.EVIDENCE_OUT);
    expect(upload?.with?.["retention-days"]).toBe(30);
    expect(upload?.with?.["if-no-files-found"]).toBe("error");
  });

  it("gives the evidence step no secret", () => {
    expect(JSON.stringify(record?.env ?? {})).not.toContain("secrets.");
  });
});
