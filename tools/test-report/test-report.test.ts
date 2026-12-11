import { describe, expect, it } from "vitest";

// @ts-expect-error plain .mjs module, no declaration file
import {
  PENDING_LABEL,
  clearStaleResult,
  renderHtml,
  rowsFrom,
} from "./test-report.mjs";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

type Row = {
  name: string;
  status: string;
  label: string;
  detail: string;
};

const report = {
  testResults: [
    {
      name: "/x/a.test.ts",
      status: "failed",
      assertionResults: [
        { fullName: "ok", status: "passed" },
        { fullName: "trap", status: "todo" },
        { fullName: "flaky one", status: "skipped" },
        {
          fullName: "bad",
          status: "failed",
          failureMessages: ["AssertionError: <expected> 1 to be 2"],
        },
        { fullName: "jest style", status: "pending" },
      ],
    },
    {
      name: "/x/broken.test.ts",
      status: "failed",
      message: "Cannot find module './nope'",
      assertionResults: [],
    },
  ],
};

const rows: Row[] = rowsFrom(report);
const byName = (list: Row[], name: string) =>
  list.find((r) => r.name === name) as Row;

describe("test-report", () => {
  it("labels it.todo as pending — Phase 08", () => {
    expect(PENDING_LABEL).toBe("pending — Phase 08");
    expect(byName(rows, "trap").label).toBe("pending — Phase 08");
  });

  it("shows label, issue and expiry for a quarantined test", () => {
    const q: Row[] = rowsFrom(report, [
      {
        name: "flaky one",
        label: "flaky-net",
        issue: "#123",
        until: "2026-12-09",
      },
    ]);
    const row = byName(q, "flaky one");
    expect(row.label).toBe("quarantined");
    expect(row.detail).toBe("flaky-net · issue #123 · expires 2026-12-09");
  });

  it("matches source records by file and literal title within a suite", () => {
    const input = {
      testResults: [
        {
          name: join(process.cwd(), "a.test.ts"),
          assertionResults: [
            {
              ancestorTitles: ["suite"],
              title: "flaky one",
              fullName: "suite flaky one",
              status: "skipped",
            },
          ],
        },
        {
          name: join(process.cwd(), "b.test.ts"),
          assertionResults: [
            {
              ancestorTitles: ["suite"],
              title: "flaky one",
              fullName: "suite flaky one",
              status: "skipped",
            },
          ],
        },
      ],
    };
    const result: Row[] = rowsFrom(input, [
      {
        file: "a.test.ts",
        title: "flaky one",
        suites: ["suite"],
        issue: "#123",
        until: "2026-12-09",
      },
    ]);
    expect(result[0].label).toBe("quarantined");
    expect(result[0].detail).toBe(
      "quarantine · issue #123 · expires 2026-12-09",
    );
    expect(result[1].label).toBe("skipped — no quarantine record");
  });

  it("labels an unquarantined skip as having no quarantine record", () => {
    expect(byName(rows, "flaky one").label).toBe(
      "skipped — no quarantine record",
    );
  });

  it("matches a quarantine record to the full suite and test name", () => {
    const input = {
      testResults: [
        {
          name: join(process.cwd(), "a.test.ts"),
          assertionResults: [
            {
              ancestorTitles: ["A"],
              title: "retry",
              fullName: "A retry",
              status: "skipped",
            },
            {
              ancestorTitles: ["B"],
              title: "retry",
              fullName: "B retry",
              status: "skipped",
            },
          ],
        },
      ],
    };
    const result: Row[] = rowsFrom(input, [
      {
        file: "a.test.ts",
        title: "retry",
        fullName: "A retry",
        suites: ["A"],
        issue: "#123",
        until: "2026-12-09",
      },
    ]);
    expect(byName(result, "A retry").label).toBe("quarantined");
    expect(byName(result, "B retry").label).toBe(
      "skipped — no quarantine record",
    );
  });

  it("distinguishes suite boundaries when flattened names collide", () => {
    const input = {
      testResults: [
        {
          name: join(process.cwd(), "a.test.ts"),
          assertionResults: [
            {
              ancestorTitles: ["A B"],
              title: "retry",
              fullName: "A B retry",
              status: "skipped",
            },
            {
              ancestorTitles: ["A"],
              title: "B retry",
              fullName: "A B retry",
              status: "skipped",
            },
          ],
        },
      ],
    };
    const result: Row[] = rowsFrom(input, [
      {
        file: "a.test.ts",
        suites: ["A B"],
        title: "retry",
        fullName: "A B retry",
      },
    ]);
    expect(result.map((row) => row.label)).toEqual([
      "quarantined",
      "skipped — no quarantine record",
    ]);
  });

  it.each([{ suites: ["A"] }, {}])(
    "does not label another skip when the annotated test ran: %o",
    (scope) => {
      const input = {
        testResults: [
          {
            name: join(process.cwd(), "a.test.ts"),
            assertionResults: [
              {
                ancestorTitles: ["A"],
                title: "retry",
                fullName: "A retry",
                status: "passed",
              },
              {
                ancestorTitles: ["B"],
                title: "retry",
                fullName: "B retry",
                status: "skipped",
              },
            ],
          },
        ],
      };
      const result: Row[] = rowsFrom(input, [
        { file: "a.test.ts", title: "retry", ...scope },
      ]);
      expect(byName(result, "B retry").label).toBe(
        "skipped — no quarantine record",
      );
    },
  );

  it("does not match a legacy name shared by assertions in different files", () => {
    const input = {
      testResults: [
        {
          name: "/x/a.test.ts",
          assertionResults: [
            {
              ancestorTitles: ["A B"],
              title: "retry",
              fullName: "A B retry",
              status: "skipped",
            },
          ],
        },
        {
          name: "/x/b.test.ts",
          assertionResults: [
            {
              ancestorTitles: ["A"],
              title: "B retry",
              fullName: "A B retry",
              status: "skipped",
            },
          ],
        },
      ],
    };
    const result: Row[] = rowsFrom(input, [{ name: "A B retry" }]);
    expect(result.map((row) => row.label)).toEqual([
      "skipped — no quarantine record",
      "skipped — no quarantine record",
    ]);
  });

  it("does not match a legacy name against a test with no full name", () => {
    const input = {
      testResults: [
        {
          name: "/x/a.test.ts",
          assertionResults: [{ title: "retry", status: "skipped" }],
        },
      ],
    };
    const result: Row[] = rowsFrom(input, [{ name: "retry" }]);
    expect(result[0].label).toBe("skipped — no quarantine record");
  });

  it("matches a unique legacy name across the report", () => {
    const input = {
      testResults: [
        {
          name: "/x/a.test.ts",
          assertionResults: [{ fullName: "A retry", status: "skipped" }],
        },
        {
          name: "/x/b.test.ts",
          assertionResults: [{ fullName: "B retry", status: "passed" }],
        },
      ],
    };
    const result: Row[] = rowsFrom(input, [{ name: "A retry" }]);
    expect(byName(result, "A retry").label).toBe("quarantined");
  });

  it("does not match a title-only record against a title suffix", () => {
    const input = {
      testResults: [
        {
          name: join(process.cwd(), "a.test.ts"),
          assertionResults: [
            {
              ancestorTitles: ["A"],
              title: "fast retry",
              fullName: "A fast retry",
              status: "skipped",
            },
          ],
        },
      ],
    };
    const result: Row[] = rowsFrom(input, [
      { file: "a.test.ts", title: "retry" },
    ]);
    expect(result[0].label).toBe("skipped — no quarantine record");
  });

  it.each([{ suites: ["A"], fullName: "A retry" }, {}])(
    "matches no assertion when a record is ambiguous: %o",
    (scope) => {
      const input = {
        testResults: [
          {
            name: join(process.cwd(), "a.test.ts"),
            assertionResults: [
              {
                ancestorTitles: ["A"],
                title: "retry",
                fullName: "A retry",
                status: "skipped",
              },
              {
                ancestorTitles: ["A"],
                title: "retry",
                fullName: "A retry",
                status: "skipped",
              },
            ],
          },
        ],
      };
      const result: Row[] = rowsFrom(input, [
        { file: "a.test.ts", title: "retry", ...scope },
      ]);
      expect(result.map((row) => row.label)).toEqual([
        "skipped — no quarantine record",
        "skipped — no quarantine record",
      ]);
    },
  );

  it("says so when a quarantine record has no issue", () => {
    const q: Row[] = rowsFrom(report, [
      { name: "flaky one", label: "x", until: "2026-12-09" },
    ]);
    const detail = byName(q, "flaky one").detail;
    expect(detail).toMatch(/issue missing/);
    expect(detail).not.toMatch(/undefined/);
  });

  it("treats only skipped as a skip", () => {
    expect(byName(rows, "jest style").label).not.toMatch(/quarantine/);
  });

  it("keeps the assertion message of a failed test", () => {
    expect(byName(rows, "bad").detail).toContain("AssertionError");
  });

  it("counts a suite that failed to run as a failure", () => {
    const suite = rows.find(
      (r) => r.status === "failed" && r.detail.includes("Cannot find module"),
    );
    expect(suite).toBeDefined();
    const html = renderHtml(report, rows);
    expect(html).toMatch(/2 failed/);
  });

  it("escapes names and messages and links the Playwright report", () => {
    const html = renderHtml(report, [
      ...rows,
      {
        file: "f",
        name: "<b>x</b>",
        status: "passed",
        label: "passed",
        detail: "",
      },
    ]);
    expect(html).toContain("&lt;b&gt;x&lt;/b&gt;");
    expect(html).toContain("&lt;expected&gt;");
    expect(html).not.toContain("<expected>");
    expect(html).toContain('href="playwright/index.html"');
  });

  it("counts a failed suite whose assertions still have results (beforeAll crash)", () => {
    const rowsB: Row[] = rowsFrom({
      testResults: [
        {
          name: "/x/hook.test.ts",
          status: "failed",
          message: "beforeAll exploded",
          assertionResults: [{ fullName: "never ran", status: "skipped" }],
        },
      ],
    });
    const suite = rowsB.find((r) => r.status === "failed");
    expect(suite?.detail).toContain("beforeAll exploded");
  });

  it("counts a failed suite whose tests all passed (afterAll crash, empty message)", () => {
    const failing = {
      testResults: [
        {
          name: "/x/after.test.ts",
          status: "failed",
          message: "",
          assertionResults: [{ fullName: "fine", status: "passed" }],
        },
      ],
    };
    const rowsA: Row[] = rowsFrom(failing);
    const suite = rowsA.find((r) => r.status === "failed");
    expect(suite).toBeDefined();
    expect(suite?.detail).toBe("no message");
    expect(renderHtml(failing, rowsA)).toMatch(/1 failed/);
  });

  it("does not add a suite row when a failed test already explains the file", () => {
    const rowsC: Row[] = rowsFrom({
      testResults: [
        {
          name: "/x/c.test.ts",
          status: "failed",
          message: "",
          assertionResults: [
            { fullName: "bad", status: "failed", failureMessages: ["boom"] },
          ],
        },
      ],
    });
    expect(rowsC.filter((r) => r.status === "failed")).toHaveLength(1);
  });

  it("counts pending rows in the summary", () => {
    const html = renderHtml({ testResults: [] }, [
      { file: "f", name: "n", status: "pending", label: "pending", detail: "" },
    ]);
    expect(html).toMatch(/1 pending/);
  });

  it("clearStaleResult removes an old vitest.json and tolerates none", () => {
    const dir = mkdtempSync(join(tmpdir(), "test-report-"));
    const json = join(dir, "vitest.json");
    writeFileSync(json, "{}");
    clearStaleResult(json);
    expect(existsSync(json)).toBe(false);
    expect(() => clearStaleResult(json)).not.toThrow();
  });
});
