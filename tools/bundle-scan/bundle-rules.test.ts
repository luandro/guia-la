import { describe, expect, it } from "vitest";

import {
  RULES,
  SECRET_ENV_NAMES,
  collectEnvValues,
  collectPublicValues,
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
const OPENAI_SVCACCT_KEY = fake(
  "sk",
  "-svcacct-",
  "AbC123_",
  "f".repeat(30),
  "-x",
);
const OPENAI_ADMIN_KEY = fake("sk", "-admin-", "Zz9_", "g".repeat(34));
const STRIPE_LIVE_KEY = fake("sk", "_live_", "51H", "a".repeat(20), "Q2");
const STRIPE_TEST_KEY = fake("rk", "_test_", "Zx9", "b".repeat(21));
const SUPABASE_SECRET_KEY = fake("sb", "_secret_", "s".repeat(24));
const SUPABASE_PUBLISHABLE_KEY = fake("sb", "_publishable_", "p".repeat(24));
const GOOGLE_KEY = fake("AI", "za", "F".repeat(35));
const GOOGLE_KEY_HYPHEN_END = fake("AI", "za", "G".repeat(34), "-");
const GOOGLE_KEY_UNDERSCORE_END = fake("AI", "za", "H".repeat(34), "_");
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

/** A JWT whose middle segment decodes to `{ role }`. */
const jwtWithRole = (role: string): string =>
  fake(
    "ey",
    "JhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9",
    ".",
    Buffer.from(JSON.stringify({ role, iss: "supabase" })).toString(
      "base64url",
    ),
    ".",
    "c2lnbmF0dXJlLXNlY3JldA",
  );

const SERVICE_ROLE_JWT = jwtWithRole("service_role");
const ANON_JWT = jwtWithRole("anon");

const SECRETS: ReadonlyArray<readonly [string, string]> = [
  ["aws-access-key", AWS_KEY],
  ["github-token", GITHUB_TOKEN],
  ["github-token", GITHUB_PAT],
  ["slack-token", SLACK_TOKEN],
  ["anthropic-key", ANTHROPIC_KEY],
  ["openai-key", OPENAI_KEY],
  ["openai-key", OPENAI_CLASSIC_KEY],
  ["openai-key", OPENAI_SVCACCT_KEY],
  ["openai-key", OPENAI_ADMIN_KEY],
  ["stripe-key", STRIPE_LIVE_KEY],
  ["stripe-key", STRIPE_TEST_KEY],
  ["supabase-secret-key", SUPABASE_SECRET_KEY],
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
      "stripe-key",
      "supabase-secret-key",
      "google-api-key",
      "private-key",
      "jwt",
      "guiala-canary",
      "url-credentials",
      "inline-source-map",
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

describe("scanText: google-api-key boundaries", () => {
  it("matches a key that ends in a hyphen", () => {
    expect(
      scanText(`"${GOOGLE_KEY_HYPHEN_END}"`).map((finding) => finding.rule),
    ).toEqual(["google-api-key"]);
  });

  it("matches a key that ends in an underscore", () => {
    expect(
      scanText(`"${GOOGLE_KEY_UNDERSCORE_END}"`).map((finding) => finding.rule),
    ).toEqual(["google-api-key"]);
  });

  it("matches a key followed by a quote, comma or closing brace", () => {
    for (const text of [
      `{"key":"${GOOGLE_KEY}"}`,
      `["${GOOGLE_KEY}",1]`,
      `k:${GOOGLE_KEY}}`,
    ]) {
      expect(scanText(text).map((finding) => finding.rule)).toEqual([
        "google-api-key",
      ]);
    }
  });

  it("does not match when another key character follows the 35-character body", () => {
    expect(scanText(fake("AI", "za", "I".repeat(36)))).toEqual([]);
  });
});

describe("scanText: supabase-secret-key boundaries", () => {
  it("does not report a publishable key", () => {
    expect(scanText(`t="${SUPABASE_PUBLISHABLE_KEY}"`)).toEqual([]);
  });

  it("does not report a short secret-shaped lookalike", () => {
    expect(scanText(fake("sb", "_secret_", "short"))).toEqual([]);
  });
});

describe("scanText: inline source maps", () => {
  const INLINE_MAP = fake(
    "sourceMappingURL=",
    "data:application/json;base64,",
    "eyJ2ZXJzaW9uIjozfQ==",
  );

  it("reports an inline source map by position without its content", () => {
    const text = `const a = 1;\n//# ${INLINE_MAP}`;
    const findings = scanText(text);
    expect(findings.map((finding) => finding.rule)).toEqual([
      "inline-source-map",
    ]);
    expect(findings[0]).toMatchObject({ line: 2, column: 5 });
    expect(JSON.stringify(findings)).not.toContain("eyJ2ZXJzaW9uIjozfQ");
  });
});

describe("scanText: url-credentials", () => {
  const CREDENTIAL_URLS: ReadonlyArray<readonly [string, string]> = [
    [
      "postgres",
      fake("postgres://app:", "s3cr3t-value", "@db.internal:5432/app"),
    ],
    [
      "redis",
      fake("redis://default:", "hunter2secret", "@cache.internal:6379"),
    ],
    [
      "mongodb+srv",
      fake("mongodb+srv://user:", "passw0rd", "@cluster0.example.test/db"),
    ],
    ["https", fake("https://admin:", "letmein123", "@api.example.test/v1")],
  ];

  it("reports a URL with a password in its userinfo", () => {
    for (const [scheme, url] of CREDENTIAL_URLS) {
      expect(
        scanText(`const u = "${url}";`).map((finding) => finding.rule),
        scheme,
      ).toEqual(["url-credentials"]);
    }
  });

  it("does not report URLs without a password", () => {
    for (const text of [
      "https://example.test/api",
      "https://example.test:8443/api",
      "mailto:a@b.test",
      "user@host",
    ]) {
      expect(scanText(text), text).toEqual([]);
    }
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
    expect(scanText(fake("sk", "-svcacct-", "short"))).toEqual([]);
    expect(scanText(fake("sk", "_live_", "short"))).toEqual([]);
    expect(scanText(fake("rk", "_test_", "short"))).toEqual([]);
    expect(scanText(fake("AI", "za", "short"))).toEqual([]);
    expect(scanText(fake("ey", "J", "abc.def.ghi"))).toEqual([]);
    expect(scanText(fake("GUIALA", "_CANARY_", "short"))).toEqual([]);
  });

  it("keeps kebab-case words and class names clean", () => {
    expect(scanText('class="sk-risk-assessment-and-mitigation-panel"')).toEqual(
      [],
    );
    expect(
      scanText('"task-list","risk-analysis","sk-container-width-2xl"'),
    ).toEqual([]);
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

  it("reports a secret env value embedded JSON-escaped", () => {
    // Quote, backslash and newline force the bundle text to differ from the
    // raw value; the scanner must still find the escaped form.
    const raw = fake("pa", '"ss', "\\", "word", "\n", "tail");
    const escaped = JSON.stringify(raw).slice(1, -1);
    expect(escaped).not.toBe(raw);
    const text = `globalThis.t="${escaped}"`;
    expect(
      scanText(text, { envValues: new Map([["DATABASE_PASSWORD", raw]]) }),
    ).toEqual([
      { rule: "env:DATABASE_PASSWORD", index: 14, line: 1, column: 15 },
    ]);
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

describe("scanText: public values are exempt unless service_role", () => {
  it("skips a shape match that equals an EXPO_PUBLIC_ value", () => {
    expect(
      scanText(`globalThis.maps="${GOOGLE_KEY}"`, {
        publicValues: collectPublicValues({
          EXPO_PUBLIC_MAPS_KEY: GOOGLE_KEY,
          EXPO_PUBLIC_API_URL: "https://example.test/api",
        }),
      }),
    ).toEqual([]);
  });

  it("still reports the same shape when it is not public", () => {
    const findings = scanText(`globalThis.maps="${GOOGLE_KEY}"`, {
      publicValues: collectPublicValues({
        EXPO_PUBLIC_API_URL: "https://x.test",
      }),
    });
    expect(findings.map((finding) => finding.rule)).toEqual(["google-api-key"]);
  });

  it("still reports a service_role JWT supplied as EXPO_PUBLIC_", () => {
    const findings = scanText(`t="${SERVICE_ROLE_JWT}"`, {
      publicValues: new Set([SERVICE_ROLE_JWT]),
    });
    expect(findings.map((finding) => finding.rule)).toEqual(["jwt"]);
  });

  it("reports an authenticated-role JWT supplied as EXPO_PUBLIC_", () => {
    const jwt = jwtWithRole("authenticated");
    const findings = scanText(`globalThis.t="${jwt}"`, {
      publicValues: collectPublicValues({ EXPO_PUBLIC_SESSION: jwt }),
    });
    expect(findings.map((f) => f.rule)).toEqual(["jwt"]);
  });

  it("reports a secret-named EXPO_PUBLIC_ value of any shape", () => {
    const env = { EXPO_PUBLIC_DATABASE_PASSWORD: "plain-db-pass-value" };
    const text = `globalThis.p="${env.EXPO_PUBLIC_DATABASE_PASSWORD}"`;
    const findings = scanText(text, {
      envValues: collectEnvValues(env),
      publicValues: collectPublicValues(env),
    });
    expect(findings.map((f) => f.rule)).toEqual([
      "env:EXPO_PUBLIC_DATABASE_PASSWORD",
    ]);
    expect(JSON.stringify(findings)).not.toContain("plain-db-pass-value");
  });

  it("does not report a Google key or anon JWT set as a secret-named EXPO_PUBLIC_ var", () => {
    const env = {
      EXPO_PUBLIC_MAPS_KEY: GOOGLE_KEY,
      EXPO_PUBLIC_SUPABASE_KEY: ANON_JWT,
    };
    const text = `a="${GOOGLE_KEY}";b="${ANON_JWT}"`;
    expect(
      scanText(text, {
        envValues: collectEnvValues(env),
        publicValues: collectPublicValues(env),
      }),
    ).toEqual([]);
  });

  it("skips an anon-role JWT supplied as EXPO_PUBLIC_", () => {
    expect(
      scanText(`t="${ANON_JWT}"`, { publicValues: new Set([ANON_JWT]) }),
    ).toEqual([]);
  });

  // "Public" is a reason to ship a value, not a reason to stop looking for a
  // credential shape: a key someone marked EXPO_PUBLIC_ is still that key.
  const STILL_REPORTED: ReadonlyArray<readonly [string, string]> = [
    ["openai-key", OPENAI_KEY],
    ["stripe-key", STRIPE_LIVE_KEY],
    ["aws-access-key", AWS_KEY],
    ["github-token", GITHUB_TOKEN],
    ["slack-token", SLACK_TOKEN],
    ["anthropic-key", ANTHROPIC_KEY],
    ["private-key", PRIVATE_KEY],
    ["guiala-canary", CANARY],
  ];

  for (const [rule, secret] of STILL_REPORTED) {
    it(`still reports ${rule} supplied as an EXPO_PUBLIC_ value`, () => {
      expect(
        scanText(`t="${secret}"`, { publicValues: new Set([secret]) }).map(
          (finding) => finding.rule,
        ),
      ).toEqual([rule]);
    });
  }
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
    // EXPO_PUBLIC_API_KEY is secret-named after its prefix and its value is
    // neither a Google key nor an anon JWT, so it is collected (#38 review).
    expect([...values.keys()].sort()).toEqual([
      "EXPO_PUBLIC_API_KEY",
      "EXPO_TOKEN",
      "MY_PASSWORD",
      "PUBLIC_API_KEY",
      "STRIPE_SECRET",
    ]);
    expect(values.get("EXPO_TOKEN")).toBe("expo-token-value");
  });

  it("collects database, cache, service-role and dsn names", () => {
    const values = collectEnvValues({
      DATABASE_URL: "postgres://db-host.test/app",
      REDIS_URL: "redis://localhost:6379",
      MONGODB_URI: "mongodb://localhost/db",
      SUPABASE_SERVICE_ROLE_KEY: "supabase-service-role-value",
      STRIPE_KEY: "stripe-key-value",
      SENTRY_DSN: "https://sentry.test/project-1",
      POSTGRES_URL: "postgres://host/db",
      PATH: "/usr/local/bin",
      HOME: "/home/someone",
      EXPO_PUBLIC_API_KEY: "expo-public-api-key",
    });
    expect([...values.keys()].sort()).toEqual([
      "DATABASE_URL",
      "EXPO_PUBLIC_API_KEY",
      "MONGODB_URI",
      "POSTGRES_URL",
      "REDIS_URL",
      "SENTRY_DSN",
      "STRIPE_KEY",
      "SUPABASE_SERVICE_ROLE_KEY",
    ]);
  });

  it("collects prefixed connection names and password/auth suffixes", () => {
    const values = collectEnvValues({
      SUPABASE_DB_URL: "postgres://supabase.test/app",
      UPSTASH_REDIS_REST_URL: "https://redis.upstash.test",
      SHADOW_DATABASE_URL: "postgres://shadow.test/db",
      DIRECT_URL: "postgres://direct.test/db",
      SMTP_PASS: "smtp-password-value",
      BASIC_AUTH: "basic-auth-value",
      API_URL: "https://api.example.test",
      EXPO_PUBLIC_API_URL: "https://public.example.test/api",
    });
    expect([...values.keys()].sort()).toEqual([
      "BASIC_AUTH",
      "DIRECT_URL",
      "SHADOW_DATABASE_URL",
      "SMTP_PASS",
      "SUPABASE_DB_URL",
      "UPSTASH_REDIS_REST_URL",
    ]);
  });
});

describe("collectPublicValues", () => {
  it("collects EXPO_PUBLIC_ values of 8+ chars only", () => {
    const publicValues = collectPublicValues({
      EXPO_PUBLIC_MAPS_KEY: GOOGLE_KEY,
      EXPO_PUBLIC_SHORT: "abc",
      EXPO_PUBLIC_API_URL: "https://example.test/api",
      EXPO_TOKEN: "expo-token-value",
      SECRET_KEY: "secret-value-long",
    });
    expect(publicValues).toBeInstanceOf(Set);
    expect([...publicValues].sort()).toEqual(
      [GOOGLE_KEY, "https://example.test/api"].sort(),
    );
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

  it("flags compressed source maps and env files", () => {
    const flagged = forbiddenFiles([
      "_expo/static/js/web/a.js.map.gz",
      "_expo/static/js/web/a.js.map.br",
      ".env",
      "nested/.env.local",
      "index.html",
    ]);
    expect(flagged.map((entry) => entry.path)).toEqual([
      "_expo/static/js/web/a.js.map.gz",
      "_expo/static/js/web/a.js.map.br",
      ".env",
      "nested/.env.local",
    ]);
    expect(flagged[0].reason).toContain("source map");
    expect(flagged[2].reason).toContain("env file");
  });

  it("does not flag paths that merely contain dotenv in a name", () => {
    expect(forbiddenFiles(["assets/env.png", "docs/environment.md"])).toEqual(
      [],
    );
  });

  it("ignores files that merely contain the word atlas without .jsonl", () => {
    expect(forbiddenFiles(["atlas.png", "notes/atlas.json"])).toEqual([]);
  });
});
