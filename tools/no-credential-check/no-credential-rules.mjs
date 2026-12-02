// Detection rules for the no-credential-prompt check (D-13a approved: no
// account is required to read public information; D-13b proposed: no visitor
// accounts in v1). Pure functions over an HTML string, so they are unit
// tested on small fixtures; the CLI walks apps/app/dist.
//
// Rules (each finding names its rule, line and the matched snippet):
//   password-input          <input type=password>
//   credential-autocomplete autocomplete token current-password,
//                           new-password or one-time-code on any element
//   credential-form         a <form> holding a credential field (any method)
//   credential-field        a credential field outside any form (react-native-web
//                           renders bare inputs)
//   login-prompt            visible text, or a label-like attribute
//                           (aria-label, title, placeholder, alt, aria-placeholder,
//                           the value of submit/button inputs), that asks the
//                           visitor to sign in, enter a password or code, or
//                           create an account, in en, pt-BR, es, fr, nl or de
//
// A credential field is an input, textarea or select (not type=hidden) whose
// name or id has an identifier segment (split on non-alphanumerics and camel
// case) in CREDENTIAL_SEGMENTS: "footpath" or "passenger" do not match.
// A prompt phrase inside a clause that also holds a negation ("sign-in not
// required", "Das Anmelden ist nicht nötig") is not a prompt.
//
// Scripts, styles and comments are blanked first: a bundle may legitimately
// contain the word "login" in code; the check is about what the page shows.
// Not covered: fields created only by client JavaScript after load, and
// non-text prompts (images).

const S = "(?:\\s+|-)"; // word gap: whitespace (incl. newlines) or hyphen
const LOGIN_PHRASES = [
  `sign${S}?in`,
  `sign${S}up`,
  `log${S}?in`,
  "password",
  "passcode",
  "senha",
  `(?:one${S}time|verification|security)${S}code`,
  `create${S}(?:an?${S})?account`,
  `entre${S}na${S}sua${S}conta`,
  `entrar${S}na${S}conta`,
  `criar${S}(?:uma${S})?conta`,
  `c[óo]digo${S}de${S}verifica(?:ç[ãa]o|ci[óo]n)`,
  `crear${S}(?:una${S})?cuenta`,
  `iniciar${S}ses(?:são|sao|ión|ion)`,
  `contrase(?:ñ|n)a`,
  `se${S}connecter`,
  `connectez${S}vous`,
  `page${S}de${S}connexion`,
  `mot${S}de${S}passe`,
  `cr[ée]er${S}un${S}compte`,
  `code${S}de${S}v[ée]rification`,
  "inloggen",
  "wachtwoord",
  `account${S}aanmaken`,
  "verificatiecode",
  "anmelden",
  "einloggen",
  "passwort",
  `konto${S}erstellen`,
  "best[äa]tigungscode",
  "verifizierungscode",
];
const LOGIN_RE = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:${LOGIN_PHRASES.join("|")})(?![\\p{L}\\p{N}])`,
  "iu",
);
const NEGATION =
  /(?<![\p{L}\p{N}])(?:not|no|never|without|nicht|kein(?:e|en)?|nie|ohne|geen|niet|zonder|sans|pas|jamais|nunca|sin|sem|n[ãa]o)(?![\p{L}\p{N}])/iu;

export const CREDENTIAL_SEGMENTS = new Set([
  "password",
  "passwd",
  "pass",
  "pwd",
  "passcode",
  "passphrase",
  "otp",
  "token",
  "secret",
  "credential",
  "credentials",
]);
const CREDENTIAL_AUTOCOMPLETE =
  /(?:^|\s)(?:current-password|new-password|one-time-code)(?:\s|$)/i;
const LABEL_ATTRS = [
  "aria-label",
  "aria-placeholder",
  "title",
  "placeholder",
  "alt",
];

const ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  aacute: "á",
  agrave: "à",
  acirc: "â",
  atilde: "ã",
  auml: "ä",
  eacute: "é",
  egrave: "è",
  ecirc: "ê",
  iacute: "í",
  icirc: "î",
  oacute: "ó",
  ocirc: "ô",
  otilde: "õ",
  ouml: "ö",
  uacute: "ú",
  uuml: "ü",
  ccedil: "ç",
  ntilde: "ñ",
  szlig: "ß",
};

function decodeEntity(body) {
  if (body[0] === "#") {
    const hex = body[1] === "x" || body[1] === "X";
    const n = Number.parseInt(body.slice(hex ? 2 : 1), hex ? 16 : 10);
    return Number.isFinite(n) && n > 0 && n < 0x110000
      ? String.fromCodePoint(n)
      : null;
  }
  return ENTITIES[body] ?? ENTITIES[body.toLowerCase()] ?? null;
}

/** Decode entities; `map[i]` is the source index of decoded char i. */
function decode(s, base = 0) {
  let text = "";
  const map = [];
  for (let i = 0; i < s.length;) {
    if (s[i] === "&") {
      const m = /^&(#[xX]?[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);/.exec(
        s.slice(i, i + 12),
      );
      const ch = m ? decodeEntity(m[1]) : null;
      if (m && ch !== null) {
        for (const c of ch) {
          text += c;
          map.push(base + i);
        }
        i += m[0].length;
        continue;
      }
    }
    text += s[i];
    map.push(base + i);
    i += 1;
  }
  return { text, map };
}

/** Replace matches by spaces, keeping newlines so line numbers survive. */
function blank(html, re) {
  return html.replace(re, (m) => m.replace(/[^\n]/g, " "));
}

function lineOf(source, index) {
  let line = 1;
  for (let i = 0; i < index; i += 1) if (source.charCodeAt(i) === 10) line += 1;
  return line;
}

/**
 * Tokenize start tags with a small state machine that respects quoted values
 * (a ">" inside quotes does not end the tag) and self-closing "/>".
 * @returns {{name:string, attrs:Map<string,string>, start:number, end:number, text:string}[]}
 */
function parseTags(src) {
  const tags = [];
  const n = src.length;
  let i = 0;
  while (i < n) {
    const lt = src.indexOf("<", i);
    if (lt === -1) break;
    const nm = /^<([a-zA-Z][^\s/>]*)/.exec(src.slice(lt, lt + 64));
    if (!nm) {
      i = lt + 1;
      continue;
    }
    const attrs = new Map();
    let j = lt + nm[0].length;
    for (;;) {
      while (j < n && (/\s/.test(src[j]) || src[j] === "/")) j += 1;
      if (j >= n || src[j] === ">") break;
      const an = /^[^\s=/>"']+|^["']/.exec(src.slice(j, j + 200));
      if (!an) break;
      j += an[0].length;
      const name = an[0].toLowerCase();
      while (j < n && /\s/.test(src[j])) j += 1;
      let value = "";
      if (src[j] === "=") {
        j += 1;
        while (j < n && /\s/.test(src[j])) j += 1;
        if (src[j] === '"' || src[j] === "'") {
          const q = src[j];
          const close = src.indexOf(q, j + 1);
          const stop = close === -1 ? n : close;
          value = src.slice(j + 1, stop);
          j = stop + 1;
        } else {
          let k = j;
          while (k < n && !/[\s>]/.test(src[k])) k += 1;
          // `type=password/>`: the slash closes the tag, it is not the value.
          if (src[k] === ">" && src[k - 1] === "/" && k - 1 >= j) k -= 1;
          value = src.slice(j, k);
          j = k;
        }
      }
      if (!attrs.has(name)) attrs.set(name, decode(value).text);
    }
    const end = Math.min(
      src.indexOf(">", j) === -1 ? n : src.indexOf(">", j) + 1,
      n,
    );
    tags.push({
      name: nm[1].toLowerCase(),
      attrs,
      start: lt,
      end,
      text: src.slice(lt, end),
    });
    i = end;
  }
  return tags;
}

const snippet = (s) => s.replace(/\s+/g, " ").slice(0, 80);

function segments(identifier) {
  return identifier
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

function isCredentialField(tag) {
  if (!["input", "textarea", "select"].includes(tag.name)) return false;
  if ((tag.attrs.get("type") ?? "").trim().toLowerCase() === "hidden") {
    return false;
  }
  return ["name", "id"].some((a) =>
    segments(tag.attrs.get(a) ?? "").some((s) => CREDENTIAL_SEGMENTS.has(s)),
  );
}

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

  const tags = parseTags(src);
  const lower = src.toLowerCase();
  const forms = tags
    .filter((t) => t.name === "form")
    .map((t) => {
      const close = lower.indexOf("</form", t.end);
      return { start: t.start, end: close === -1 ? src.length : close };
    });

  for (const tag of tags) {
    const type = (tag.attrs.get("type") ?? "").trim().toLowerCase();
    if (tag.name === "input" && type === "password") {
      add("password-input", tag.start, tag.text);
    }
    const ac = tag.attrs.get("autocomplete");
    if (ac && CREDENTIAL_AUTOCOMPLETE.test(ac)) {
      add("credential-autocomplete", tag.start, tag.text);
    }
    const labels = LABEL_ATTRS.map((a) => [a, tag.attrs.get(a)]);
    if (tag.name === "input" && ["submit", "button", "reset"].includes(type)) {
      labels.push(["value", tag.attrs.get("value")]);
    }
    for (const [a, v] of labels) {
      if (v && matchesPrompt(v)) {
        add("login-prompt", tag.start, `${a}="${v}"`);
      }
    }
    if (isCredentialField(tag)) {
      const inForm = forms.some(
        (f) => tag.start > f.start && tag.start < f.end,
      );
      if (inForm) {
        const form = forms
          .filter((f) => tag.start > f.start && tag.start < f.end)
          .at(-1);
        add("credential-form", form.start, tag.text);
      } else {
        add("credential-field", tag.start, tag.text);
      }
    }
  }

  // Visible text: blank tags (newlines kept), decode entities, then look for
  // prompt phrases clause by clause.
  const { text, map } = decode(blank(src, /<[^>]*>/g));
  const re = new RegExp(LOGIN_RE.source, "giu");
  let m;
  while ((m = re.exec(text))) {
    if (!negated(text, m.index, m.index + m[0].length)) {
      add("login-prompt", map[m.index] ?? 0, m[0]);
    }
  }
  return findings.sort((a, b) => a.line - b.line);
}

function matchesPrompt(value) {
  const re = new RegExp(LOGIN_RE.source, "giu");
  const text = decode(value).text;
  let m;
  while ((m = re.exec(text))) {
    if (!negated(text, m.index, m.index + m[0].length)) return true;
  }
  return false;
}

/** Does the clause around [start, end) hold a negation word? */
function negated(text, start, end) {
  let from = start;
  while (from > 0 && !/[.!?;:,\n]/.test(text[from - 1])) from -= 1;
  let to = end;
  while (to < text.length && !/[.!?;:,\n]/.test(text[to])) to += 1;
  return NEGATION.test(text.slice(from, to));
}
