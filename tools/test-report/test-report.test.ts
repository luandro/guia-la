import { describe, expect, it } from "vitest";

// @ts-expect-error plain .mjs module, no declaration file
import { PENDING_LABEL, renderHtml, rowsFrom } from "./test-report.mjs";

const report = {
  testResults: [
    {
      name: "/x/a.test.ts",
      assertionResults: [
        { fullName: "ok", status: "passed" },
        { fullName: "trap", status: "todo" },
        { fullName: "flaky one", status: "skipped" },
        { fullName: "bad", status: "failed" },
      ],
    },
  ],
};

describe("test-report", () => {
  it("labels it.todo as pending — Phase 08", () => {
    expect(PENDING_LABEL).toBe("pending — Phase 08");
    const rows = rowsFrom(report);
    expect(rows.find((r: { name: string }) => r.name === "trap").label).toBe(
      "pending — Phase 08",
    );
  });

  it("shows label, issue and expiry for a quarantined test", () => {
    const rows = rowsFrom(report, [
      {
        name: "flaky one",
        label: "flaky-net",
        issue: "#123",
        until: "2026-12-09",
      },
    ]);
    const row = rows.find((r: { name: string }) => r.name === "flaky one");
    expect(row.label).toBe("quarantined");
    expect(row.detail).toBe("flaky-net · issue #123 · expires 2026-12-09");
  });

  it("flags a skip with no quarantine record", () => {
    const row = rowsFrom(report).find(
      (r: { name: string }) => r.name === "flaky one",
    );
    expect(row.detail).toMatch(/no quarantine record/);
  });

  it("escapes names and links the Playwright report", () => {
    const html = renderHtml({ testResults: [] }, [
      {
        file: "f",
        name: "<b>x</b>",
        status: "passed",
        label: "passed",
        detail: "",
      },
    ]);
    expect(html).toContain("&lt;b&gt;x&lt;/b&gt;");
    expect(html).toContain('href="playwright/index.html"');
  });
});
