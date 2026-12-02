import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it } from "vitest";

import { findCredentialPrompts } from "./no-credential-rules.mjs";

const rules = (html: string) => findCredentialPrompts(html).map((f) => f.rule);

describe("robust tag parsing", () => {
  it("is not fooled by other attributes' values", () => {
    expect(rules('<input data-note="type=text" type="password">')).toContain(
      "password-input",
    );
    expect(rules('<input data-x="type=password" type="text">')).toEqual([]);
    expect(rules('<a href="/en/title=login">Ok</a>')).toEqual([]);
  });

  it("handles self-closing unquoted values and > inside quotes", () => {
    expect(rules("<input type=password/>")).toContain("password-input");
    expect(rules("<input autocomplete=current-password/>")).toContain(
      "credential-autocomplete",
    );
    expect(rules('<input title="a > b" type="password">')).toContain(
      "password-input",
    );
  });
});

describe("login prompt coverage", () => {
  it("matches phrases split across inline tags, lines and entities", () => {
    expect(
      rules("<button><span>Sign</span> <span>in</span></button>"),
    ).toContain("login-prompt");
    expect(rules("<button>Sign\nin</button>")).toContain("login-prompt");
    expect(rules("<p>Iniciar sesi&oacute;n</p>")).toContain("login-prompt");
    expect(rules("<p>Contrase&#241;a</p>")).toContain("login-prompt");
  });

  it("checks the value of submit and button inputs", () => {
    expect(rules('<input type="submit" value="Sign in">')).toContain(
      "login-prompt",
    );
    expect(rules('<input type="button" value="Log in">')).toContain(
      "login-prompt",
    );
  });

  it("matches one-time codes and account creation", () => {
    for (const t of [
      "Enter the verification code",
      "Enter your one-time code",
      "Create an account",
      "Criar conta",
      "Crear cuenta",
      "Créer un compte",
      "Account aanmaken",
      "Konto erstellen",
    ]) {
      expect(rules(`<p>${t}</p>`), t).toContain("login-prompt");
    }
  });

  it("matches every locale phrase", () => {
    for (const t of [
      "Passcode",
      "Mot de passe",
      "Wachtwoord",
      "Connectez-vous",
      "Passwort",
      "Einloggen",
    ]) {
      expect(rules(`<p>${t}</p>`), t).toContain("login-prompt");
    }
  });

  it("does not flag ordinary travel copy", () => {
    for (const t of [
      "Pas de connexion internet",
      "Connexion Wi-Fi disponible",
      "Sign-in not required",
      "No sign in is required",
      "Das Anmelden ist nicht nötig",
      "Passengers board at nine",
      "Passagem de barco",
    ]) {
      expect(rules(`<p>${t}</p>`), t).toEqual([]);
    }
  });

  it("flags label-like attributes", () => {
    for (const a of ["aria-label", "title", "placeholder", "alt"]) {
      expect(rules(`<input ${a}="Password">`), a).toContain("login-prompt");
    }
  });
});

describe("credential fields", () => {
  it("flags credential fields in a form of any method, or outside a form", () => {
    expect(rules('<form><input name="pwd"></form>')).toContain(
      "credential-form",
    );
    expect(rules('<div><input name="otp"></div>')).toContain(
      "credential-field",
    );
    expect(rules('<div><textarea id="secret"></textarea></div>')).toContain(
      "credential-field",
    );
    expect(rules('<div><select name="userToken"></select></div>')).toContain(
      "credential-field",
    );
    expect(rules('<div><input id="one_time_password"></div>')).toContain(
      "credential-field",
    );
  });

  it("matches identifier segments, not substrings", () => {
    for (const n of [
      "footpath",
      "passeio",
      "passagem",
      "passenger",
      "secretaria",
    ]) {
      expect(rules(`<div><input name="${n}"></div>`), n).toEqual([]);
    }
    expect(rules('<div><input type="hidden" name="csrf_token"></div>')).toEqual(
      [],
    );
  });
});

describe("directory walk", () => {
  const dirs: string[] = [];
  afterEach(() => {
    while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
  });
  const CLI = join(
    dirname(fileURLToPath(import.meta.url)),
    "no-credential-check.mjs",
  );

  it("survives broken symlinks and cycles", () => {
    const dir = mkdtempSync(join(tmpdir(), "no-cred-sym-"));
    dirs.push(dir);
    writeFileSync(join(dir, "index.html"), "<body>ok</body>");
    mkdirSync(join(dir, "sub"));
    symlinkSync(join(dir, "missing"), join(dir, "broken"));
    symlinkSync(dir, join(dir, "sub", "loop"));
    const r = spawnSync("node", [CLI, dir], { encoding: "utf8" });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("1 page(s)");
  });
});
