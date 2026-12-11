import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it } from "vitest";

import { findCredentialPrompts } from "./no-credential-rules.mjs";

const rules = (html: string, options?: object) =>
  findCredentialPrompts(html, options).map((f) => f.rule);

describe("call-to-action imperatives and compounds", () => {
  it("matches the CTA forms reviewers listed, per locale", () => {
    for (const t of [
      // en
      "Create a new account",
      "Create a free account",
      "Sign-on",
      "Single sign-on",
      "Log on",
      "Passphrase",
      "Enter the OTP",
      // pt
      "Crie uma conta",
      "Crie sua conta",
      "Criar a sua conta",
      "Entre em sua conta",
      "Entrar em sua conta",
      "Faça cadastro",
      "Faça seu cadastro",
      "Código de confirmação",
      // es
      "Accede a tu cuenta",
      "Acceda a su cuenta",
      "Acceder a su cuenta",
      "Cree una cuenta",
      "Crear su cuenta",
      "Regístrese",
      "Código de un solo uso",
      // fr
      "S'identifier",
      "Identifiez-vous",
      "Créer mon compte",
      "Crée un compte",
      "M'inscrire",
      "Inscris-toi",
      // nl
      "Je moet aan te melden",
      "Maak je account aan",
      "Maak uw account aan",
      "Account maken",
      "Registreer je",
      "Inloggegevens",
      "Inlogcode",
      // de
      "Melde dich an",
      "Logge dich ein",
      "Logg dich ein",
      "Registriere dich",
      "Erstelle ein Konto",
      "Erstellen Sie ein Konto",
      "Zugangsdaten",
      "Anmeldedaten",
    ]) {
      expect(rules(`<p>${t}</p>`), t).toContain("login-prompt");
    }
  });

  it("matches de/nl compounds without word boundaries", () => {
    for (const t of [
      "Einmalpasswort",
      "Benutzerkonto erstellen",
      "Kundenkonto erstellen",
      "Logindaten",
      "Wachtwoordherstel",
      "Passwortschutz",
    ]) {
      expect(rules(`<p>${t}</p>`), t).toContain("login-prompt");
    }
  });

  it("still ignores unrelated words", () => {
    for (const t of [
      "Passagem de barco",
      "Passengers",
      "Compass",
      "Tidewater",
    ]) {
      expect(rules(`<p>${t}</p>`), t).toEqual([]);
    }
  });
});

describe("parsing gaps", () => {
  it("joins phrases split by inline tags around a hyphen", () => {
    for (const html of [
      "<button><span>Sign</span>-<span>in</span></button>",
      "<button><span>Connectez</span>-<span>vous</span></button>",
      "<p>Cadastre<!-- -->-<!-- -->se</p>",
      "<p>Sign <!-- -->in</p>",
    ]) {
      expect(rules(html), html).toContain("login-prompt");
    }
  });

  it("decodes curly apostrophe entities", () => {
    expect(rules("<button>S&rsquo;inscrire</button>")).toContain(
      "login-prompt",
    );
    expect(rules("<button>S&#8217;inscrire</button>")).toContain(
      "login-prompt",
    );
  });

  it("does not parse malformed numeric entities", () => {
    expect(rules("<p>Sign&#10a;in</p>")).toEqual([]);
  });

  it("strips U+001F so it cannot fake a block boundary", () => {
    expect(rules("<p>Sign\u001fin</p>")).toContain("login-prompt");
    expect(rules("<p>Sign&#31;in</p>")).toContain("login-prompt");
  });
});

describe("comments", () => {
  it("ignores a phrase inside a comment and flags one after it", () => {
    expect(rules("<!-- Sign in --><p>Welcome</p>")).toEqual([]);
    expect(rules("<!-- Sign in --><p>Sign in</p>")).toContain("login-prompt");
  });
});

describe("allowlist scope", () => {
  const allowlist = [{ phrase: "Tour sign in", reason: "booking" }];

  it("keeps an attribute that merely contains the phrase flagged", () => {
    expect(rules('<a title="Tour sign in now">x</a>', { allowlist })).toContain(
      "login-prompt",
    );
  });

  it("hides the phrase when it is a whole link or block element", () => {
    expect(rules('<a href="/t">Tour sign in</a>', { allowlist })).toEqual([]);
    expect(rules("<div>Tour sign in</div>", { allowlist })).toEqual([]);
  });

  it("never hides structural rules", () => {
    expect(
      rules('<p>Tour sign in</p><input type="password">', { allowlist }),
    ).toEqual(["password-input"]);
  });
});

describe("credential field names", () => {
  it("splits acronym-prefixed camelCase and localized names", () => {
    for (const n of [
      "OTPCode",
      "userOTPInput",
      "PWDField",
      "totp",
      "mfaCode",
      "senha",
      "contrasena",
      "kennwort",
      "wachtwoord",
    ]) {
      expect(rules(`<div><input name="${n}"></div>`), n).toContain(
        "credential-field",
      );
    }
  });
});

describe("CLI allowlist path", () => {
  const CLI = join(
    dirname(fileURLToPath(import.meta.url)),
    "no-credential-check.mjs",
  );
  const dirs: string[] = [];
  afterEach(() => {
    while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
  });

  it("exits 2 when an explicit --allowlist file is missing", () => {
    const dir = mkdtempSync(join(tmpdir(), "no-cred-r4-"));
    dirs.push(dir);
    writeFileSync(join(dir, "index.html"), "<p>ok</p>");
    const r = spawnSync(
      "node",
      [CLI, dir, "--allowlist", join(dir, "missing.json")],
      { encoding: "utf8" },
    );
    expect(r.status).toBe(2);
  });
});
