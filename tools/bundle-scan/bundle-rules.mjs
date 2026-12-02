// Secret-shaped string rules for the exported web bundle (Phase 04, PR 04-5).
// Pure: no I/O, no globals beyond the arguments. The CLI lives in
// bundle-scan.mjs; the contract is pinned by bundle-rules.test.ts.
//
// Failure class it catches: "a live credential in the shipped bundle" — an
// inline API key, a personal token, a private key, or a CI env var that
// leaked into the exported JS. Once `expo export` writes apps/app/dist, that
// bundle is public: anyone can download it, so the only safe gate is one
// that refuses to ship the artifact at all.
//
// Two deliberate constraints:
// - findings never carry the matched text. A scanner that echoes the secret
//   into CI logs has just published it a second time.
// - rules stay narrow enough that a real minified bundle produces zero
//   findings (pinned by the clean-bundle tests). A rule that flags hashes,
//   uuids, base64 font data or the word "task-list" would be trained away by
//   allowlists and stop protecting anything.

/** Secret shapes that must never appear in a bundle. */
export const RULES = Object.freeze([
  {
    id: "aws-access-key",
    description: "AWS access key id (AKIA/ASIA + 16 upper-case alphanumerics)",
    regex: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
  },
  {
    id: "github-token",
    description: "GitHub token (ghp_/gho_/ghu_/ghs_/ghr_ or github_pat_)",
    regex: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,})\b/g,
  },
  {
    id: "slack-token",
    description: "Slack token (xoxa/xoxb/xoxp/xoxr/xoxs prefix)",
    regex: /\bxox[abprs]-[0-9A-Za-z-]{10,}\b/g,
  },
  {
    id: "anthropic-key",
    description: "Anthropic API key (sk-ant- prefix)",
    regex: /\bsk-ant-[A-Za-z0-9_-]{16,}/g,
  },
  {
    id: "openai-key",
    description:
      "OpenAI API key (sk-, sk-proj-, sk-svcacct- or sk-admin- + 32 url-safe chars)",
    regex:
      /\bsk-(?!ant-)(?:(?:proj|svcacct|admin)-)?[A-Za-z0-9_-]{32,}(?![A-Za-z0-9_-])/g,
    // A long kebab-case word ("sk-risk-assessment-and-…") is a CSS class, not
    // a key: real key bodies are one unbroken base62 run. Reject only when the
    // body is three or more all-lowercase words joined by hyphens.
    accept: (matched) =>
      !/^(?:[a-z0-9]+-){2,}[a-z0-9]+$/.test(
        matched.replace(/^sk-(?:(?:proj|svcacct|admin)-)?/, ""),
      ),
  },
  {
    id: "stripe-key",
    description: "Stripe secret or restricted key (sk_/rk_ + live/test)",
    regex: /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{24,}(?![A-Za-z0-9])/g,
  },
  {
    id: "supabase-secret-key",
    description: "Supabase secret key (sb_secret_ + 20 url-safe characters)",
    regex: /\bsb_secret_[A-Za-z0-9_-]{20,}/g,
  },
  {
    id: "google-api-key",
    description: "Google API key (AIza + 35 url-safe characters)",
    // No trailing \b: a key may end in "-" or "_", both word characters, and
    // \b would then demand a word character after it. The lookahead rejects
    // only a longer key body.
    regex: /\bAIza[0-9A-Za-z_-]{35}(?![A-Za-z0-9_-])/g,
  },
  {
    id: "private-key",
    description: "PEM private key header",
    regex: /-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----/g,
  },
  {
    id: "jwt",
    description: "JSON Web Token (three base64url segments)",
    regex: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
  },
  {
    id: "guiala-canary",
    description: "Guia.la bundle canary (GUIALA_CANARY_ + 16 upper-case)",
    regex: /\bGUIALA_CANARY_[A-Z0-9]{16,}\b/g,
  },
  {
    id: "url-credentials",
    description:
      "URL with a password in its userinfo (scheme://user:password@host)",
    // A connection string pasted into an env var or a constant. The user part
    // excludes ":" and the password part excludes "@", so the match stops at
    // the userinfo boundary; mailto: and a bare user@host have no "://".
    regex: /\b[a-z][a-z0-9+.-]*:\/\/[^\s:\/@'"]+:[^\s@\/'"]+@/g,
  },
  {
    id: "inline-source-map",
    description: "Inline source map (sourceMappingURL=data:)",
    // A data: source map carries the original sources and comments of the
    // bundle; like a .map file it must not ship. Matched by prefix only, so
    // the report never echoes the embedded map.
    regex: /sourceMappingURL=data:/g,
  },
]);

/**
 * Env names whose values must never reach the bundle. `process.env` names
 * outside this list are still secret when they match SECRET_ENV_PATTERN —
 * see isSecretEnvName.
 */
export const SECRET_ENV_NAMES = Object.freeze([
  "EXPO_TOKEN",
  "CLOUDFLARE_API_TOKEN",
  "CF_API_TOKEN",
  "CLAUDE_CODE_OAUTH_TOKEN",
  "GITHUB_TOKEN",
  "GH_TOKEN",
  "SENTRY_AUTH_TOKEN",
]);

/** A `*_TOKEN`, `*_SECRET`, password, key or auth token by name. */
const SECRET_ENV_PATTERN =
  /(SECRET|TOKEN|PASSWORD|PASSWD|PRIVATE_KEY|API_KEY|ACCESS_KEY|_KEY$|DSN|CREDENTIAL|CONNECTION_STRING|SERVICE_ROLE|_PASS$|_AUTH$)/;

/**
 * A connection target whose name is the only hint that it is a credential:
 * any name ending _URL/_URI that carries a database/cache keyword, so a
 * prefixed name (SUPABASE_DB_URL, UPSTASH_REDIS_REST_URL,
 * SHADOW_DATABASE_URL) is caught too, plus NEXT's DIRECT_URL.
 */
const DATABASE_ENV_PATTERN =
  /(?:^DIRECT_URL$|(?:DATABASE|DB|REDIS|MONGO|POSTGRES|PG|MYSQL)[A-Z0-9_]*_(?:URL|URI)$)/;

/** EXPO_PUBLIC_* values are inlined into the bundle on purpose (D-14). */
const PUBLIC_ENV_PREFIX = "EXPO_PUBLIC_";

/** Minimum length for an env value to be worth searching for. */
const MIN_ENV_VALUE_LENGTH = 8;

/** Is this env var's value forbidden from the bundle? */
// An EXPO_PUBLIC_ prefix does not make a credential public: the name after
// the prefix is judged the same way, so EXPO_PUBLIC_DATABASE_PASSWORD is a
// secret (review of #38). Only values that are public by design pass, see
// isPublicSafeValue.
export function isSecretEnvName(name) {
  const base = name.startsWith(PUBLIC_ENV_PREFIX)
    ? name.slice(PUBLIC_ENV_PREFIX.length)
    : name;
  return (
    SECRET_ENV_NAMES.includes(base) ||
    SECRET_ENV_PATTERN.test(base) ||
    DATABASE_ENV_PATTERN.test(base)
  );
}

/** Decoded JWT payload role, or undefined when it does not decode. */
function jwtRole(matched) {
  const payload = matched.split(".")[1];
  if (!payload) return undefined;
  try {
    const decoded = Buffer.from(payload, "base64url").toString("utf8");
    return JSON.parse(decoded)?.role;
  } catch {
    return undefined;
  }
}

const GOOGLE_KEY_WHOLE = /^AIza[0-9A-Za-z_-]{35}$/;
const JWT_WHOLE =
  /^eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}$/;

/**
 * Values that are public by design when set through EXPO_PUBLIC_*: a Google
 * browser/mobile API key (restricted by referrer or app, not by secrecy) and
 * a JWT whose role is exactly "anon" (Supabase's publishable key). Any other
 * JWT role (service_role, authenticated, custom, none) is not exempt.
 */
export function isPublicSafeValue(value) {
  if (GOOGLE_KEY_WHOLE.test(value)) return true;
  return JWT_WHOLE.test(value) && jwtRole(value) === "anon";
}

/**
 * The secret env vars actually present in `env` with a non-empty value long
 * enough to matter. Callers pass `process.env`; tests pass a plain object.
 */
export function collectEnvValues(env) {
  const values = new Map();
  for (const [name, raw] of Object.entries(env ?? {})) {
    if (typeof raw !== "string") continue;
    if (raw.length < MIN_ENV_VALUE_LENGTH) continue;
    if (!isSecretEnvName(name)) continue;
    if (name.startsWith(PUBLIC_ENV_PREFIX) && isPublicSafeValue(raw)) continue;
    values.set(name, raw);
  }
  return values;
}

/**
 * Values that EXPO_PUBLIC_* vars carry into the bundle by design. A Google
 * key or a JWT whose role claim is exactly "anon", and whose whole text is
 * one of these, is expected, not a leak — see scanText. Every other rule
 * still reports a public value.
 */
export function collectPublicValues(env) {
  const values = new Set();
  for (const [name, raw] of Object.entries(env ?? {})) {
    if (typeof raw !== "string") continue;
    if (!name.startsWith(PUBLIC_ENV_PREFIX)) continue;
    if (raw.length < MIN_ENV_VALUE_LENGTH) continue;
    values.add(raw);
  }
  return values;
}

/** 1-based line/column of `index` in `text`. */
function positionOf(text, index) {
  let line = 1;
  let lineStart = 0;
  for (let i = 0; i < index; i += 1) {
    if (text.charCodeAt(i) === 10) {
      line += 1;
      lineStart = i + 1;
    }
  }
  return { line, column: index - lineStart + 1 };
}

/**
 * Scan one text blob. Returns findings sorted by position as
 * `{rule, index, line, column}` — never the matched text.
 *
 * `envValues` is a name -> value Map (see collectEnvValues); any value of
 * 8+ characters that occurs verbatim is reported as `env:<NAME>`. The map is
 * filtered again here so a caller that passes the raw environment cannot
 * leak EXPO_PUBLIC_* into the report.
 *
 * `publicValues` is the Set from collectPublicValues: only a google-api-key
 * or a JWT whose role claim is exactly "anon", and whose whole match equals a
 * public value, is skipped; every other rule reports a public value too.
 */
export function scanText(
  text,
  { envValues = new Map(), publicValues = new Set() } = {},
) {
  const findings = [];
  if (typeof text !== "string") return findings;

  for (const rule of RULES) {
    // Fresh regex per scan: the shared rule regexes are stateful with /g.
    const regex = new RegExp(rule.regex.source, rule.regex.flags);
    for (const match of text.matchAll(regex)) {
      const matched = match[0];
      if (rule.accept && !rule.accept(matched)) continue;
      // A public value is a reason to ship the string, not a reason to stop
      // looking: only a Google key (mobile/web keys are public by design) and
      // a JWT whose role claim is exactly "anon" may pass. An
      // OpenAI/Stripe/AWS/GitHub/Slack key, a PEM header or the canary is a
      // secret even when marked public.
      const publiclyAllowed =
        (rule.id === "google-api-key" || rule.id === "jwt") &&
        isPublicSafeValue(matched);
      if (publiclyAllowed && publicValues.has(matched)) continue;
      const index = match.index ?? 0;
      findings.push({ rule: rule.id, index, ...positionOf(text, index) });
    }
  }

  for (const [name, value] of envValues) {
    if (typeof value !== "string" || !isSecretEnvName(name)) continue;
    if (name.startsWith(PUBLIC_ENV_PREFIX) && isPublicSafeValue(value))
      continue;
    if (value.length < MIN_ENV_VALUE_LENGTH) continue;
    // A bundle inlines the value inside a JS string literal, so a quote,
    // backslash or newline is JSON-escaped there and the raw value never
    // occurs verbatim. Search both forms.
    const escaped = JSON.stringify(value).slice(1, -1);
    const needles = escaped === value ? [value] : [value, escaped];
    for (const needle of needles) {
      let index = text.indexOf(needle);
      while (index !== -1) {
        findings.push({
          rule: `env:${name}`,
          index,
          ...positionOf(text, index),
        });
        index = text.indexOf(needle, index + needle.length);
      }
    }
  }

  return findings.sort(
    (a, b) => a.index - b.index || a.rule.localeCompare(b.rule),
  );
}

/**
 * Files that must never ship at all: source maps (they carry original
 * sources and comments), compressed source maps, `.env` files (an env file is
 * a credential bundle by definition) and Expo Atlas bundles (they carry the
 * full module graph). Checked before content scanning — a `.map` is a
 * violation even when it contains no secret.
 */
export function forbiddenFiles(relPaths) {
  const forbidden = [];
  for (const path of relPaths) {
    const base = path.slice(path.lastIndexOf("/") + 1);
    if (/\.map$/i.test(path)) {
      forbidden.push({ path, reason: "source map must not ship" });
      continue;
    }
    if (/\.map\.(?:gz|br)$/i.test(path)) {
      forbidden.push({ path, reason: "compressed source map must not ship" });
      continue;
    }
    if (base.startsWith(".env")) {
      forbidden.push({ path, reason: "env file must not ship" });
      continue;
    }
    if (/atlas/i.test(path) && /\.jsonl$/i.test(path)) {
      forbidden.push({ path, reason: "Expo Atlas file must not ship" });
    }
  }
  return forbidden;
}
