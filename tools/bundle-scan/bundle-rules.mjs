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
    description: "OpenAI API key (sk-proj- or sk- + 32 alphanumerics)",
    regex: /\bsk-(?:proj-)?[A-Za-z0-9]{32,}\b/g,
  },
  {
    id: "google-api-key",
    description: "Google API key (AIza + 35 url-safe characters)",
    regex: /\bAIza[0-9A-Za-z_-]{35}\b/g,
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
const SECRET_ENV_PATTERN = /(SECRET|TOKEN|PASSWORD|PRIVATE_KEY|API_KEY)/;

/** EXPO_PUBLIC_* values are inlined into the bundle on purpose (D-14). */
const PUBLIC_ENV_PREFIX = "EXPO_PUBLIC_";

/** Minimum length for an env value to be worth searching for. */
const MIN_ENV_VALUE_LENGTH = 8;

/** Is this env var's value forbidden from the bundle? */
export function isSecretEnvName(name) {
  if (name.startsWith(PUBLIC_ENV_PREFIX)) return false;
  return SECRET_ENV_NAMES.includes(name) || SECRET_ENV_PATTERN.test(name);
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
    values.set(name, raw);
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
 */
export function scanText(text, { envValues = new Map() } = {}) {
  const findings = [];
  if (typeof text !== "string") return findings;

  for (const rule of RULES) {
    // Fresh regex per scan: the shared rule regexes are stateful with /g.
    const regex = new RegExp(rule.regex.source, rule.regex.flags);
    for (const match of text.matchAll(regex)) {
      const index = match.index ?? 0;
      findings.push({ rule: rule.id, index, ...positionOf(text, index) });
    }
  }

  for (const [name, value] of envValues) {
    if (typeof value !== "string" || !isSecretEnvName(name)) continue;
    if (value.length < MIN_ENV_VALUE_LENGTH) continue;
    let index = text.indexOf(value);
    while (index !== -1) {
      findings.push({
        rule: `env:${name}`,
        index,
        ...positionOf(text, index),
      });
      index = text.indexOf(value, index + value.length);
    }
  }

  return findings.sort(
    (a, b) => a.index - b.index || a.rule.localeCompare(b.rule),
  );
}

/**
 * Files that must never ship at all: source maps (they carry original
 * sources and comments) and Expo Atlas bundles (they carry the full module
 * graph). Checked before content scanning — a `.map` is a violation even
 * when it contains no secret.
 */
export function forbiddenFiles(relPaths) {
  const forbidden = [];
  for (const path of relPaths) {
    if (/\.map$/i.test(path)) {
      forbidden.push({ path, reason: "source map must not ship" });
      continue;
    }
    if (/atlas/i.test(path) && /\.jsonl$/i.test(path)) {
      forbidden.push({ path, reason: "Expo Atlas file must not ship" });
    }
  }
  return forbidden;
}
