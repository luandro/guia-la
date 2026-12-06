import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it } from "vitest";

import { findCredentialPrompts } from "./no-credential-rules.mjs";

/**
 * No-credential-prompt check (D-13a/D-13b, PR 05-7a): a public exported page
 * must never ask a visitor for a password, one-time code or login.
 */

const ruleIds = (html: string) =>
  findCredentialPrompts(html).map((f) => f.rule);

describe("findCredentialPrompts", () => {
  it("accepts a plain public page", () => {
    const html =
      '<html><body><h1>Cotijuba</h1><a href="/en/places/">Places</a>' +
      '<input type="search" name="q"><script>var password="x"</script></body></html>';
    expect(findCredentialPrompts(html)).toEqual([]);
  });

  it("flags input type=password in any quoting or case", () => {
    for (const tag of [
      '<input type="password">',
      "<input type='password'>",
      "<INPUT TYPE=password name=p>",
      '<input name="x" type = "Password" />',
    ]) {
      expect(ruleIds(`<body>${tag}</body>`)).toContain("password-input");
    }
  });

  it("flags credential autocomplete tokens on any element", () => {
    expect(ruleIds('<input autocomplete="current-password">')).toContain(
      "credential-autocomplete",
    );
    expect(ruleIds('<input autocomplete="username new-password">')).toContain(
      "credential-autocomplete",
    );
    expect(ruleIds('<input autoComplete="one-time-code">')).toContain(
      "credential-autocomplete",
    );
  });

  it("flags a form that posts credential-named fields", () => {
    expect(
      ruleIds('<form method="post" action="/x"><input name="pwd"></form>'),
    ).toContain("credential-form");
    expect(ruleIds('<form method="get"><input name="q"></form>')).not.toContain(
      "credential-form",
    );
    expect(
      ruleIds('<form method="post"><input name="q"></form>'),
    ).not.toContain("credential-form");
  });

  it("flags sign-in prompts in visible text, in every locale", () => {
    for (const text of [
      "Sign in to continue",
      "Please log in",
      "Login",
      "Entre na sua conta",
      "Iniciar sesión",
      "Se connecter",
      "Inloggen",
      "Anmelden",
      "Password",
      "Senha",
    ]) {
      expect(ruleIds(`<body><button>${text}</button></body>`)).toContain(
        "login-prompt",
      );
    }
  });

  it("ignores prompt words inside script, style and comments", () => {
    const html =
      "<script>const t='Sign in'</script><style>.login{}</style>" +
      "<!-- Sign in --><body><p>Welcome</p></body>";
    expect(findCredentialPrompts(html)).toEqual([]);
  });

  it("reports line numbers", () => {
    const [f] = findCredentialPrompts("<body>\n\n<input type=password>");
    expect(f?.line).toBe(3);
  });
});

describe("no-credential-check CLI", () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const CLI = join(here, "no-credential-check.mjs");
  const dirs: string[] = [];
  afterEach(() => {
    while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
  });
  const site = (files: Record<string, string>) => {
    const dir = mkdtempSync(join(tmpdir(), "no-cred-"));
    dirs.push(dir);
    for (const [p, c] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, p)), { recursive: true });
      writeFileSync(join(dir, p), c);
    }
    return dir;
  };
  const run = (dir: string) =>
    spawnSync("node", [CLI, dir], { encoding: "utf8" });

  it("exits 0 on clean pages", () => {
    const r = run(site({ "index.html": "<body><h1>Hi</h1></body>" }));
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("OK");
  });

  it("exits 1 naming file, line and rule", () => {
    const r = run(
      site({
        "index.html": "<body>ok</body>",
        "en/places/index.html": "<body>\n<input type=password></body>",
      }),
    );
    expect(r.status).toBe(1);
    expect(r.stdout + r.stderr).toMatch(
      /en\/places\/index\.html:2.*password-input/,
    );
  });

  it("exits 2 when there are no pages to check", () => {
    expect(run(site({ "a.js": "x" })).status).toBe(2);
    expect(run("/nonexistent-dir-for-test").status).toBe(2);
  });
});
