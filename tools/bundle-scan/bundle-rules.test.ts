import { describe, expect, it } from "vitest";

import {
  RULES,
  SECRET_ENV_NAMES,
  collectEnvValues,
  forbiddenFiles,
  scanText,
} from "./bundle-rules.mjs";

/**
 * The bundle gate's own contract (Phase 04, PR 04-5): a matcher regression
 * must not silently turn the gate permanently green. Pins every rule firing
 * on a realistic fake, clean minified JS producing zero findings, env-value
 * leaks reported as `env:NAME` (with EXPO_PUBLIC_* deliberately allowed),
 * findings never carrying the matched text, exact line/column, and the
 * files that must not ship at all.
 *
 * Every fake secret here is assembled at runtime from fragments: a literal
 * `AKIA...`/`ghp_...` in this file would trip trufflehog and GitGuardian on
 * the repo itself.
 */

/** Join fragments so no complete secret-shaped literal appears in source. */
const fake = (...parts: string[]): string => parts.join("");

const SHA256 = "9f".repeat(32);
const UUID = "3f2b1c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
const FONT_BASE64 = fake(
  "d09GMgABAAAAAA",
  "8QAsAAAAADBwAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
);
const CLEAN_JS = `(()=>{const e=${JSON.stringify(FONT_BASE64)},t="${SHA256}",n="${UUID}",r=["task-list","risk-analysis","disk-usage","musk-ox"];function o(e){return e.map(e=>r.find(t=>e.startsWith(t))??e)}console.log(o([e.slice(0,8),t,n,r[1]]))})();`;

const AWS_KEY = fake("AK", "IA", "QWERTYUIOPASDFGH");
const GITHUB_TOKEN = fake("gh", "p_", "a".repeat(36));
const GITHUB_PAT = fake("github", "_pat_", "b".repeat(22));
const SLACK_TOKEN = fake(
  "xox",
  "b-",
  "123456789012-",
  "abcdefghijklmnopqrstuvwx",
);
const ANTHROPIC_KEY = fake("sk", "-", "ant-", "c".repeat(32));
const OPENAI_KEY = fake("sk", "-", "proj-", "d".repeat(40));
const OPENAI_CLASSIC_KEY = fake("sk", "-", "e".repeat(40));
const GOOGLE_KEY = fake("AI", "za", "F".repeat(35));
const PRIVATE_KEY = fake("-----BE", "GIN RSA PRIV", "ATE KEY-----", "MIIEow");
const JWT = fake(
  "ey",
  "JhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9",
  ".",
  "eyJzdWIiOiIxMjM0NTY3OA",
  ".",
  "c2lnbmF0dXJlLXNlY3JldA",
);
const CANARY = fake("GUIALA", "_CANARY_", "A".repeat(16));

const SECRETS: ReadonlyArray<readonly [string, string]> = [
  ["aws-access-key", AWS_KEY],
  ["github-token", GITHUB_TOKEN],
  ["github-token", GITHUB_PAT],
  ["slack-token", SLACK_TOKEN],
  ["anthropic-key", ANTHROPIC_KEY],
  ["openai-key", OPENAI_KEY],
  ["openai-key", OPENAI_CLASSIC_KEY],
  ["google-api-key", GOOGLE_KEY],
  ["private-key", PRIVATE_KEY],
  ["jwt", JWT],
  ["guiala-canary", CANARY],
];

describe("RULES", () => {
  it("declares every rule id exactly once with a description", () => {
    const ids = RULES.map((rule) => rule.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual([
      "aws-access-key",
      "github-token",
      "slack-token",
      "anthropic-key",
      "openai-key",
      "google-api-key",
      "private-key",
      "jwt",
      "guiala-canary",
    ]);
    for (const rule of RULES) {
      expect(rule.description.length).toBeGreaterThan(10);
      expect(rule.regex).toBeInstanceOf(RegExp);
    }
  });
});

describe("scanText: each rule fires", () => {
  for (const [rule, secret] of SECRETS) {
    it(`reports ${rule} for ${secret.slice(0, 4)}…`, () => {
      const findings = scanText(`const value = "${secret}";`);
      expect(findings.map((finding) => finding.rule)).toEqual([rule]);
      expect(findings[0]).toMatchObject({ line: 1, column: 16 });
    });
  }

  it("does not fire a rule twice for a single occurrence", () => {
    const findings = scanText(`x={"${GITHUB_TOKEN}"}`);
    expect(findings).toHaveLength(1);
  });
});

describe("scanText: clean bundles stay clean", () => {
  it("returns no findings for minified JS with hashes, uuids and sk- words", () => {
    expect(scanText(CLEAN_JS)).toEqual([]);
  });

  it("returns no findings for ordinary bundle text files", () => {
    expect(scanText('{"name":"guia-la","version":"1.0.0"}')).toEqual([]);
    expect(
      scanText('<html><head><meta content="width=device-width"></head></html>'),
    ).toEqual([]);
  });

  it("does not flag short or malformed lookalikes", () => {
    expect(scanText(fake("AK", "IA", "SHORT"))).toEqual([]);
    expect(scanText(fake("sk", "-", "abc"))).toEqual([]);
    expect(scanText(fake("AI", "za", "short"))).toEqual([]);
    expect(scanText(fake("ey", "J", "abc.def.ghi"))).toEqual([]);
    expect(scanText(fake("GUIALA", "_CANARY_", "short"))).toEqual([]);
  });
});

describe("scanText: env value leaks", () => {
  const leaked = fake("expo", "-token-value-", "abcdef123456");

  it("reports a secret env value verbatim as env:NAME", () => {
    const findings = scanText(`globalThis.t="${leaked}"`, {
      envValues: new Map([["EXPO_TOKEN", leaked]]),
    });
    expect(findings).toEqual([
      { rule: "env:EXPO_TOKEN", index: 14, line: 1, column: 15 },
    ]);
  });

  it("ignores EXPO_PUBLIC_ values (public by design)", () => {
    const findings = scanText(`globalThis.t="${leaked}"`, {
      envValues: new Map([["EXPO_PUBLIC_API_URL", leaked]]),
    });
    expect(findings).toEqual([]);
  });

  it("ignores values too short to be a secret", () => {
    expect(
      scanText("x=1", { envValues: new Map([["SOME_TOKEN", "short"]]) }),
    ).toEqual([]);
  });
});

describe("scanText: findings never carry the secret", () => {
  it("omits the matched text from every finding", () => {
    const findings = scanText(
      `a="${AWS_KEY}"\nb="${GITHUB_TOKEN}"\nc="${CANARY}"`,
      { envValues: new Map([["CLOUDFLARE_API_TOKEN", CANARY]]) },
    );
    expect(findings.length).toBeGreaterThan(0);
    const serialized = JSON.stringify(findings);
    for (const secret of [AWS_KEY, GITHUB_TOKEN, CANARY]) {
      expect(serialized).not.toContain(secret);
      expect(serialized).not.toContain(secret.slice(8));
    }
    for (const finding of findings) {
      expect(Object.keys(finding).sort()).toEqual([
        "column",
        "index",
        "line",
        "rule",
      ]);
    }
  });
});

describe("scanText: positions", () => {
  it("reports 1-based line and column on the occurrence's line", () => {
    const text = `const a = 1;\nconst b = 2;\nconst k = "${CANARY}";\n`;
    const findings = scanText(text);
    expect(findings).toHaveLength(1);
    expect(findings[0].line).toBe(3);
    expect(findings[0].column).toBe(12);
    expect(text.slice(findings[0].index, findings[0].index + 8)).toBe(
      CANARY.slice(0, 8),
    );
  });

  it("reports both occurrences when a secret appears twice", () => {
    const text = `"${CANARY}"\n"${CANARY}"`;
    const findings = scanText(text);
    expect(findings.map((finding) => [finding.line, finding.column])).toEqual([
      [1, 2],
      [2, 2],
    ]);
  });
});

describe("SECRET_ENV_NAMES / collectEnvValues", () => {
  it("always treats the named CI/harness tokens as secret", () => {
    for (const name of [
      "EXPO_TOKEN",
      "CLOUDFLARE_API_TOKEN",
      "CF_API_TOKEN",
      "CLAUDE_CODE_OAUTH_TOKEN",
      "GITHUB_TOKEN",
      "GH_TOKEN",
      "SENTRY_AUTH_TOKEN",
    ]) {
      expect(SECRET_ENV_NAMES).toContain(name);
    }
  });

  it("collects secret-shaped names with values of 8+ chars", () => {
    const values = collectEnvValues({
      EXPO_TOKEN: "expo-token-value",
      MY_PASSWORD: "hunter2hunter2",
      STRIPE_SECRET: "stripesecretvalue",
      PUBLIC_API_KEY: "publicapikeyvalue",
      EXPO_PUBLIC_API_KEY: "expo-public-api-key",
      EXPO_PUBLIC_API_URL: "https://example.test/api",
      SHORT_TOKEN: "short",
      UNSET_TOKEN: "",
      HOME: "/home/someone",
      PATH: "/usr/local/bin:/usr/bin",
    });
    expect(values).toBeInstanceOf(Map);
    expect([...values.keys()].sort()).toEqual([
      "EXPO_TOKEN",
      "MY_PASSWORD",
      "PUBLIC_API_KEY",
      "STRIPE_SECRET",
    ]);
    expect(values.get("EXPO_TOKEN")).toBe("expo-token-value");
  });
});

describe("forbiddenFiles", () => {
  it("flags source maps and Expo Atlas files, not shipped assets", () => {
    const flagged = forbiddenFiles([
      "_expo/static/js/web/a.js",
      "_expo/static/js/web/a.js.map",
      ".expo/atlas.jsonl",
      "assets/font.woff2",
      "index.html",
    ]);
    expect(flagged).toEqual([
      {
        path: "_expo/static/js/web/a.js.map",
        reason: expect.stringContaining("source map"),
      },
      {
        path: ".expo/atlas.jsonl",
        reason: expect.stringContaining("Atlas"),
      },
    ]);
  });

  it("ignores files that merely contain the word atlas without .jsonl", () => {
    expect(forbiddenFiles(["atlas.png", "notes/atlas.json"])).toEqual([]);
  });
});
