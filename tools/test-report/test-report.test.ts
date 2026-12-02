import { describe, expect, it } from "vitest";

// @ts-expect-error plain .mjs module, no declaration file
import { PENDING_LABEL, renderHtml, rowsFrom } from "./test-report.mjs";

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

  it("labels an unquarantined skip as having no quarantine record", () => {
    expect(byName(rows, "flaky one").label).toBe(
      "skipped — no quarantine record",
    );
  });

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
});
