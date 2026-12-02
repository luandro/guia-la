// Detection rules for the no-credential-prompt check (D-13a approved: no
// account is required to read public information; D-13b proposed: no visitor
// accounts in v1). Pure functions over an HTML string, so they are unit
// tested on small fixtures; the CLI walks apps/app/dist.
//
// Rules (each finding names its rule, line and the matched snippet):
//   password-input         <input type=password>
//   credential-autocomplete autocomplete token current-password,
//                          new-password or one-time-code on any element
//   credential-form        <form method=post> holding a field whose name or id
//                          looks like a credential (pass, pwd, otp, token,
//                          secret, credential)
//   login-prompt           visible text, or a label-like attribute (aria-label,
//                          title, placeholder, alt), that asks the visitor to
//                          sign in or enter a password, in en, pt-BR, es, fr,
//                          nl or de
//
// Scripts, styles and comments are blanked first: a bundle may legitimately
// contain the word "login" in code; the check is about what the page shows.

const LOGIN_PHRASES = [
  "sign[ -]?in",
  "log[ -]?in",
  "password",
  "passcode",
  "senha",
  "entre na sua conta",
  "entrar na conta",
  "iniciar ses(?:são|sao|ión|ion)",
  "contrase(?:ñ|n)a",
  "se connecter",
  "connexion",
  "mot de passe",
  "inloggen",
  "wachtwoord",
  "anmelden",
  "einloggen",
  "passwort",
];
const LOGIN_RE = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:${LOGIN_PHRASES.join("|")})(?![\\p{L}\\p{N}])`,
  "iu",
);

const CREDENTIAL_NAME = /pass|pwd|otp|token|secret|credential/i;
const CREDENTIAL_AUTOCOMPLETE =
  /(?:^|\s)(?:current-password|new-password|one-time-code)(?:\s|$)/i;
const LABEL_ATTRS = ["aria-label", "title", "placeholder", "alt"];

/** Replace matches by spaces, keeping newlines so line numbers survive. */
function blank(html, re) {
  return html.replace(re, (m) => m.replace(/[^\n]/g, " "));
}

function lineOf(source, index) {
  let line = 1;
  for (let i = 0; i < index; i += 1) if (source.charCodeAt(i) === 10) line += 1;
  return line;
}

/** Attribute value of a start-tag string, or null. */
function attr(tag, name) {
  const re = new RegExp(
    `(?:^|[\\s"'/])${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`,
    "i",
  );
  const m = re.exec(tag);
  return m ? (m[1] ?? m[2] ?? m[3] ?? "") : null;
}

const snippet = (s) => s.replace(/\s+/g, " ").slice(0, 80);

/**
 * @param {string} html
 * @returns {{ rule: string, line: number, snippet: string }[]}
 */
export function findCredentialPrompts(html) {
  const src = blank(
    blank(blank(html, /<!--[\s\S]*?-->/g), /<script\b[\s\S]*?<\/script\s*>/gi),
    /<style\b[\s\S]*?<\/style\s*>/gi,
  );
  const findings = [];
  const add = (rule, index, text) =>
    findings.push({ rule, line: lineOf(src, index), snippet: snippet(text) });

  const tagRe = /<([a-zA-Z][\w:-]*)\b([^>]*)>/g;
  let m;
  while ((m = tagRe.exec(src))) {
    const [tag, name] = m;
    const lower = name.toLowerCase();
    if (lower === "input") {
      const type = attr(tag, "type");
      if (type && type.trim().toLowerCase() === "password") {
        add("password-input", m.index, tag);
      }
    }
    const ac = attr(tag, "autocomplete");
    if (ac && CREDENTIAL_AUTOCOMPLETE.test(ac)) {
      add("credential-autocomplete", m.index, tag);
    }
    for (const a of LABEL_ATTRS) {
      const v = attr(tag, a);
      if (v && LOGIN_RE.test(v)) add("login-prompt", m.index, `${a}="${v}"`);
    }
    if (lower === "form") {
      const method = (attr(tag, "method") ?? "").trim().toLowerCase();
      if (method === "post") {
        const end = src.toLowerCase().indexOf("</form", m.index);
        const body = src.slice(m.index, end === -1 ? undefined : end);
        const fieldRe = /<(?:input|textarea|select)\b[^>]*>/gi;
        let f;
        while ((f = fieldRe.exec(body))) {
          const id = `${attr(f[0], "name") ?? ""} ${attr(f[0], "id") ?? ""}`;
          if (CREDENTIAL_NAME.test(id)) {
            add("credential-form", m.index, tag);
            break;
          }
        }
      }
    }
  }

  // Visible text: remove tags (newlines kept), then look for prompt phrases.
  const text = blank(src, /<[^>]*>/g);
  const textRe = new RegExp(LOGIN_RE.source, "giu");
  while ((m = textRe.exec(text))) add("login-prompt", m.index, m[0]);

  return findings.sort((a, b) => a.line - b.line);
}
