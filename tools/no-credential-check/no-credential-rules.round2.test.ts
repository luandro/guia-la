import { describe, expect, it } from "vitest";

import {
  CREDENTIAL_SEGMENTS,
  findCredentialPrompts,
} from "./no-credential-rules.mjs";

const rules = (html: string) => findCredentialPrompts(html).map((f) => f.rule);

describe("negation counts only next to the phrase, in one text node", () => {
  it("still flags prompts beside unrelated negations in other elements", () => {
    for (const html of [
      "<div><h1>Page not found</h1><button>Sign in</button></div>",
      "<div><h1>Página não encontrada</h1><button>Entrar na conta</button></div>",
      "<button>Sign in</button><span>No account yet</span>",
      '<button data-expr="1 > 0" data-flag="no">Sign in</button>',
      "<div><p>Seiten nicht gefunden</p><p>Anmelden</p></div>",
    ]) {
      expect(rules(html), html).toContain("login-prompt");
    }
  });

  it("does not let Portuguese 'no' hide a prompt", () => {
    for (const t of [
      "Entre na sua conta no guia.la",
      "Criar conta no aplicativo",
      "Digite sua senha no campo abaixo",
      "Iniciar sessão no portal",
      "Faça login no aplicativo",
      "No campo abaixo digite sua senha",
    ]) {
      expect(rules(`<p>${t}</p>`), t).toContain("login-prompt");
    }
  });

  it("uses each locale's own negation words", () => {
    for (const t of [
      "Sign-in is not required",
      "Sign in isn't needed",
      "You can use the app without a password",
      "Não é preciso criar conta",
      "Sem senha",
      "No es necesario iniciar sesión",
      "Sin contraseña",
      "Aucun mot de passe requis, sans mot de passe",
      "Geen wachtwoord nodig",
      "Zonder wachtwoord",
      "Kein Passwort nötig",
      "Ohne Passwort",
    ]) {
      expect(rules(`<p>${t}</p>`), t).toEqual([]);
    }
  });

  it("flags real prompts in every locale next to harmless words", () => {
    for (const t of [
      "Please sign in to continue",
      "Faça login para continuar",
      "Inicia sesión para continuar",
      "Connectez-vous pour continuer",
      "Log in om door te gaan",
      "Bitte anmelden",
    ]) {
      expect(rules(`<p>${t}</p>`), t).toContain("login-prompt");
    }
  });
});

describe("visible text uses the real tag spans", () => {
  it("does not leak attribute text after a quoted >", () => {
    expect(rules('<a title="a > b" href="/en/login">Ok</a>')).toEqual([]);
  });

  it("keeps line numbers across decoded entities and astral characters", () => {
    const [f] = findCredentialPrompts(
      "<p>&#x1F512; &#x1F512;</p>\n<p>Password</p>",
    );
    expect(f?.line).toBe(2);
  });

  it("decodes attribute entities once", () => {
    expect(rules('<input title="&amp;oacute;">')).toEqual([]);
    expect(rules('<input title="Contrase&#241;a">')).toContain("login-prompt");
  });
});

describe("field segments", () => {
  it("flags a bare 'pass' segment and keeps the set pinned", () => {
    expect(CREDENTIAL_SEGMENTS.has("pass")).toBe(true);
    expect(rules('<div><input name="pass"></div>')).toContain(
      "credential-field",
    );
    expect(rules('<div><input name="user_pass"></div>')).toContain(
      "credential-field",
    );
  });
});
