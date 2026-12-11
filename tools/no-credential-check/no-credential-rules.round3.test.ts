import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it } from "vitest";

import { findCredentialPrompts } from "./no-credential-rules.mjs";

const rules = (html: string, options?: object) =>
  findCredentialPrompts(html, options).map((f) => f.rule);

describe("no negation suppression: a prompt is a prompt", () => {
  it("flags every negated or conditional sentence in all locales", () => {
    for (const t of [
      "Sign-in is not required",
      "No sign in is required",
      "Das Anmelden ist nicht nötig",
      "Don't forget to sign in",
      "Sign in to not lose your data",
      "Sign in if you don't have an account",
      "Sign in and never miss updates",
      "Não esqueça de entrar na sua conta",
      "Entre na sua conta para não perder seus favoritos",
      "No olvides iniciar sesión",
      "Inicia sesión si no estás conectado",
      "No olvides tu contraseña",
      "Se connecter pour ne rien perdre",
      "Connectez-vous pour ne rien manquer",
      "Vergeet niet je wachtwoord in te vullen",
      "Inloggen als je niet bent ingelogd",
      "Passwort nie weitergeben",
      "Anmelden wenn Sie nicht eingeloggt sind",
      "Problemas no login",
      "Continuar no login",
    ]) {
      expect(rules(`<p>${t}</p>`), t).toContain("login-prompt");
    }
  });

  it("flags prompts after another element or a separator", () => {
    for (const html of [
      "<span>Page not found</span><span>Sign in</span>",
      "<p><span>Nicht angemeldet</span> <span>Anmelden</span></p>",
      "<p>Not signed in — Sign in</p>",
      "<p>Nicht angemeldet | Einloggen</p>",
    ]) {
      expect(rules(html), html).toContain("login-prompt");
    }
  });
});

describe("phrase forms", () => {
  it("matches the forms reviewers found missing, per locale", () => {
    for (const t of [
      // en
      "Signup",
      "Create your account",
      "Sign into your account",
      "Log into the app",
      "Signing in",
      "Logging in",
      // pt
      "Entrar na sua conta",
      "Entre na conta",
      "Cadastre-se",
      "Fazer cadastro",
      "Criar sua conta",
      "Acesse sua conta",
      "Inicie sessão",
      "Código de segurança",
      // es
      "Inicie sesión",
      "Crea tu cuenta",
      "Regístrate",
      "Acceder a tu cuenta",
      "Código de seguridad",
      // fr
      "Veuillez vous connecter",
      "Me connecter",
      "Créez un compte",
      "S'inscrire",
      "Inscrivez-vous",
      "Code de sécurité",
      // nl
      "Je moet in te loggen",
      "Aanmelden",
      "Meld je aan",
      "Log nu in",
      "Registreren",
      "Maak een account aan",
      "Beveiligingscode",
      "Eenmalige code",
      // de
      "Es ist nötig, sich anzumelden",
      "Melden Sie sich an",
      "Loggen Sie sich ein",
      "Anmeldung",
      "Registrierung",
      "Kennwort",
      "Konto anlegen",
      "Sicherheitscode",
      "Einmalcode",
    ]) {
      expect(rules(`<p>${t}</p>`), t).toContain("login-prompt");
    }
  });

  it("does not match Spanish verificación as Portuguese", () => {
    const hits = findCredentialPrompts("<p>Código de verificación</p>");
    expect(hits).toHaveLength(1);
  });
});

describe("offsets", () => {
  it("keeps tag blanking aligned after literal astral characters", () => {
    expect(rules("<p>🔒</p><p>Sign in</p>")).toContain("login-prompt");
    expect(rules("<p>🏝️🚤</p><button>Sign in</button>")).toContain(
      "login-prompt",
    );
  });

  it("maps decoded astral entities to the right source line", () => {
    const html =
      "<p>" + "&#x1F512;".repeat(20) + "Password</p>\n<p>nothing here</p>";
    const [f] = findCredentialPrompts(html);
    expect(f?.line).toBe(1);
  });

  it("keeps a phrase from spanning block boundaries", () => {
    expect(rules("<p>Sign<div>in</div></p>")).toEqual([]);
    expect(rules("<div>Sign</div>in")).toEqual([]);
    expect(rules("<p>Sign\nin</p>")).toContain("login-prompt");
  });

  it("blanks comments, scripts and styles in one pass", () => {
    const html =
      "<script>var a='<!--';</script><p>Sign in</p><!-- real comment -->";
    expect(rules(html)).toContain("login-prompt");
  });
});

describe("allowlist", () => {
  it("skips an element whose whole visible text is an allowed phrase", () => {
    const allowlist = [
      { phrase: "Password reset is not offered", reason: "x" },
    ];
    expect(
      rules("<p>Password reset is not offered</p>", { allowlist }),
    ).toEqual([]);
    expect(
      rules("<p>Password reset is not offered. Sign in</p>", { allowlist }),
    ).toContain("login-prompt");
    expect(rules("<p>Password reset is not offered</p>")).toContain(
      "login-prompt",
    );
  });

  it("matches the phrase exactly, after whitespace collapse", () => {
    const allowlist = [{ phrase: "Tour sign in", reason: "x" }];
    expect(rules("<p>Tour\n  sign   in</p>", { allowlist })).toEqual([]);
    expect(rules("<p>tour sign in</p>", { allowlist })).toContain(
      "login-prompt",
    );
  });

  it("allows an attribute whose value is the allowed phrase", () => {
    const allowlist = [{ phrase: "Tour sign in", reason: "x" }];
    expect(rules('<a title="Tour sign in">x</a>', { allowlist })).toEqual([]);
  });
});

describe("allowlist file in the CLI", () => {
  const CLI = join(
    dirname(fileURLToPath(import.meta.url)),
    "no-credential-check.mjs",
  );
  const dirs: string[] = [];
  afterEach(() => {
    while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
  });
  const run = (allowlist: unknown) => {
    const dir = mkdtempSync(join(tmpdir(), "no-cred-allow-"));
    dirs.push(dir);
    writeFileSync(join(dir, "index.html"), "<p>Tour sign in</p>");
    const file = join(dir, "allow.json");
    writeFileSync(file, JSON.stringify(allowlist));
    return spawnSync("node", [CLI, dir, "--allowlist", file], {
      encoding: "utf8",
    });
  };

  it("accepts a reasoned entry", () => {
    const r = run({ entries: [{ phrase: "Tour sign in", reason: "booking" }] });
    expect(r.status).toBe(0);
  });

  it("rejects an entry without a reason, exit 2", () => {
    expect(run({ entries: [{ phrase: "Tour sign in" }] }).status).toBe(2);
    expect(
      run({ entries: [{ phrase: "Tour sign in", reason: "  " }] }).status,
    ).toBe(2);
  });

  it("still fails without the entry", () => {
    expect(run({ entries: [] }).status).toBe(1);
  });
});
