// Detection rules for the no-credential-prompt check (D-13a approved: no
// account is required to read public information; D-13b approved: no visitor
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
// There is no negation handling: "sign-in not required" is still a prompt
// phrase. Legitimate copy that trips the list is listed in allowlist.json
// (exact visible text of one element or attribute, plus a reason).
//
// Scripts, styles and comments are blanked first: a bundle may legitimately
// contain the word "login" in code; the check is about what the page shows.
// One left-to-right scanner finds them, following the HTML tokenizer (see
// blankHidden).
// Not covered: fields created only by client JavaScript after load, non-text
// prompts (images), script data double escaping ("<!--<script>" inside a
// script), and the full tree builder for foreign content (svg, math): only
// enough of it is tracked to err towards showing text.

const S = "(?:\\s*-\\s*|\\s+)"; // word gap: whitespace (incl. newlines) or hyphen

// Prompt phrases per locale. The list is best-effort: the structural checks
// (password input, autocomplete tokens, credential fields) are the hard
// signals. There is deliberately no negation handling: "sign-in not required"
// is still a sign-in prompt to the checker, because a false negative hides a
// real prompt while a false positive only costs a reworded string or an
// allowlist entry (allowlist.json, exact phrase + reason).
const LOCALES = {
  en: [
    `sign(?:ing)?${S}?(?:in|into|up|on)`,
    `log(?:ging)?${S}?(?:in|into|on)`,
    "password",
    "passcode",
    "passphrase",
    "otp",
    `(?:one${S}time|verification|security)${S}code`,
    `create${S}(?:an?${S}|your${S}|my${S})?(?:(?:new|free)${S})?account`,
  ],
  pt: [
    "senha",
    `entr(?:e|ar)${S}(?:na|em)${S}(?:sua${S})?conta`,
    `acess(?:e|ar)${S}(?:a${S})?(?:sua${S})?conta`,
    `cadastre${S}se`,
    "cadastrar",
    `fa(?:zer|ça)${S}(?:seu${S}|o${S})?cadastro`,
    `cri(?:ar|e)${S}(?:uma${S}|a${S}|sua${S}|a${S}sua${S})?(?:nova${S})?conta`,
    `inici(?:ar|e)${S}sess(?:ão|ao)`,
    `c[óo]digo${S}de${S}(?:verifica(?:ç[ãa]o)|confirma(?:ç[ãa]o)|seguran[çc]a|uso${S}[úu]nico)`,
  ],
  es: [
    `cre(?:ar|a|e)${S}(?:una${S}|tu${S}|su${S})?(?:nueva${S})?cuenta`,
    `inici(?:a|e|ar)${S}ses(?:ión|ion)`,
    `contrase(?:ñ|n)a`,
    "reg[ií]stra(?:te|rse)",
    "reg[ií]strese",
    `acced(?:er|e|a)${S}a${S}(?:tu|su)${S}cuenta`,
    `c[óo]digo${S}de${S}(?:verificaci[óo]n|seguridad|un${S}solo${S}uso)`,
  ],
  fr: [
    `(?:se|me|vous|te)${S}connecter`,
    `connectez${S}vous`,
    `connecte${S}toi`,
    "[smt]['’]identifier",
    `identifiez${S}vous`,
    `identifie${S}toi`,
    `page${S}de${S}connexion`,
    `mot${S}de${S}passe`,
    `(?:cr[ée]er|cr[ée]ez|cr[ée]e)${S}(?:un${S}|votre${S}|son${S}|mon${S}|ton${S})?compte`,
    "[smt]['’]inscrire",
    `inscrivez${S}vous`,
    `inscris${S}toi`,
    `code${S}de${S}(?:v[ée]rification|s[ée]curit[ée])`,
    `code${S}[àa]${S}usage${S}unique`,
  ],
  nl: [
    "inloggen",
    `in${S}te${S}loggen`,
    "aanmelden",
    `aan${S}te${S}melden`,
    `meld${S}(?:je|u)${S}aan`,
    `log${S}(?:nu|hier|je|u)${S}in`,
    "registreren",
    "registreer",
    `account${S}aanmaken`,
    `account${S}maken`,
    `maak${S}(?:(?:je|uw|een|jouw)${S})?account${S}aan`,
    "verificatiecode",
    "beveiligingscode",
    `eenmalige${S}code`,
  ],
  de: [
    "anmelden",
    "anzumelden",
    `melden${S}sie${S}sich${S}an`,
    `melde${S}dich${S}an`,
    "einloggen",
    "einzuloggen",
    `loggen${S}sie${S}sich${S}ein`,
    `logg?e?${S}dich${S}ein`,
    "registrier(?:en|ung)",
    `registriere${S}dich`,
    `erstell(?:e|en)${S}(?:sie${S})?(?:ein${S}|dein${S}|ihr${S})?(?:konto|account)`,
    "best[äa]tigungscode",
    "verifizierungscode",
    "sicherheitscode",
    "einmalcode",
  ],
};
// German and Dutch build compounds ("Einmalpasswort", "Benutzerkonto
// erstellen", "Wachtwoordherstel"): these stems match with no word boundary.
const COMPOUND_STEMS = [
  "passwort",
  "kennwort",
  "wachtwoord",
  "anmeldung",
  "anmeldedaten",
  "logindaten",
  "zugangsdaten",
  "inloggegevens",
  "inlogcode",
  `(?:konto|account)${S}(?:erstellen|anlegen)`,
];
const PHRASE_RE = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:${Object.values(LOCALES).flat().join("|")})(?![\\p{L}\\p{N}])|${COMPOUND_STEMS.join("|")}`,
  "giu",
);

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
  "totp",
  "mfa",
  "senha",
  "contrasena",
  "kennwort",
  "wachtwoord",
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
  rsquo: "’",
  lsquo: "‘",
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
    if (n === 0x1f) return " "; // U+001F is the internal block-break marker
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
      const m = /^&(#[xX][0-9a-fA-F]+|#[0-9]+|[a-zA-Z][a-zA-Z0-9]*);/.exec(
        s.slice(i, i + 12),
      );
      const ch = m ? decodeEntity(m[1]) : null;
      if (m && ch !== null) {
        for (let k = 0; k < ch.length; k += 1) {
          text += ch[k];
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

// HTML whitespace only: not \s, which also takes NBSP and vertical tab.
const HTML_SPACE = new Set(["\t", "\n", "\f", "\r", " "]);
const endsName = (c) => HTML_SPACE.has(c) || c === "/" || c === ">";
// Their content is never shown as written.
const BLANKED_ELEMENTS = new Set([
  "script",
  "style",
  "iframe",
  "noembed",
  "noframes",
]);
// Their content is shown as text: "<!--" or "<script" in it opens nothing.
const TEXT_ELEMENTS = new Set(["textarea", "title", "xmp"]);
// In svg and math these two are ordinary elements: markup inside them is
// parsed, and a self-closed one has no body.
const FOREIGN_HIDDEN = new Set(["script", "style"]);
const FOREIGN_ROOTS = new Set(["svg", "math"]);
// Elements of a foreign root whose content is HTML again.
const INTEGRATION_POINTS = {
  svg: new Set(["foreignobject", "desc", "title"]),
  math: new Set(["mi", "mo", "mn", "ms", "mtext"]),
};
// <font> breaks out only with one of these attributes.
const FONT_BREAKOUT = /[\t\n\f\r /](?:color|face|size)(?=[\t\n\f\r /=>])/i;
const HTML_ENCODING =
  /[\t\n\f\r /]encoding[\t\n\f\r ]*=[\t\n\f\r ]*["']?(?:text\/html|application\/xhtml\+xml)(?=["'\t\n\f\r />])/i;
// Start tags (and the end tags </p>, </br>) that break out of foreign content.
const BREAKOUT = new Set(
  (
    "b big blockquote body br center code dd div dl dt em embed h1 h2 h3 h4 " +
    "h5 h6 head hr i img li listing menu meta nobr ol p pre ruby s small span " +
    "strong strike sub sup table tt u ul var font"
  ).split(" "),
);

/**
 * Consume the tag whose name ends at `i`: `end` is just past its ">", or the
 * length of `src` if unterminated. A quote opens a value only after "=".
 */
function tagEnd(src, i) {
  const n = src.length;
  const skipSpace = () => {
    while (i < n && HTML_SPACE.has(src[i])) i += 1;
  };
  while (i < n) {
    let slash = false; // "/" right before ">" makes the tag self-closing
    while (i < n && (HTML_SPACE.has(src[i]) || src[i] === "/")) {
      slash = src[i] === "/";
      i += 1;
    }
    if (i >= n) break;
    if (src[i] === ">") return { end: i + 1, selfClosing: slash };
    i += 1; // first char of an attribute name, even if it is a quote or "="
    while (i < n && !endsName(src[i]) && src[i] !== "=") i += 1;
    skipSpace();
    if (src[i] !== "=") continue;
    i += 1;
    skipSpace();
    if (src[i] === '"' || src[i] === "'") {
      const close = src.indexOf(src[i], i + 1);
      if (close === -1) break;
      i = close + 1;
    } else {
      while (i < n && !HTML_SPACE.has(src[i]) && src[i] !== ">") i += 1;
    }
  }
  return { end: n, selfClosing: false };
}

/** Index just past the comment opened by the "<!--" at `lt`. */
function commentEnd(src, lt) {
  if (src[lt + 4] === ">") return lt + 5;
  if (src.startsWith("->", lt + 4)) return lt + 6;
  const close = /--!?>/g;
  close.lastIndex = lt + 4;
  return close.exec(src) ? close.lastIndex : src.length;
}

/** Index of the end tag closing raw text from `from`, or the length of `src`. */
function rawTextEnd(src, name, from) {
  const close = new RegExp(`</${name}[\\t\\n\\f\\r />]`, "gi");
  close.lastIndex = from;
  return close.exec(src)?.index ?? src.length;
}

/**
 * Replace comments and never-rendered elements by spaces, keeping newlines so
 * line numbers survive. A single left-to-right, linear pass: each construct is
 * consumed before the next one is looked for, so "<!--" inside a script or a
 * quoted attribute value opens nothing. Unterminated ones run to the end of the
 * file.
 *
 * `open` holds the svg and math roots and their integration points. An end tag
 * pops only the innermost entry; a breakout tag pops every root above the
 * nearest integration point, as a browser does.
 */
function blankHidden(src) {
  const n = src.length;
  const out = [];
  let kept = 0; // start of the text not yet copied to `out`
  const blank = (start, end) => {
    out.push(
      src.slice(kept, start),
      src.slice(start, end).replace(/[^\n]/g, " "),
    );
    kept = end;
  };
  const open = [];
  let hidden = null; // script or style being read inside svg or math
  const reveal = (end) => {
    blank(hidden.start, end);
    hidden = null;
  };
  const tagOpen = /<(?:!--|!\[CDATA\[|[!?]|(\/?)([a-zA-Z])|\/)/g;
  let m;
  while ((m = tagOpen.exec(src))) {
    const lt = m.index;
    let foreign = FOREIGN_ROOTS.has(open.at(-1));
    let next;
    if (m[0] === "<!--") {
      next = commentEnd(src, lt);
      if (!hidden) blank(lt, next);
    } else if (m[0] === "<![CDATA[" && open.length > 0) {
      const close = src.indexOf("]]>", tagOpen.lastIndex);
      next = close === -1 ? n : close + 3;
    } else if (m[2]) {
      let i = tagOpen.lastIndex;
      while (i < n && !endsName(src[i])) i += 1;
      const name = src.slice(lt + 1 + m[1].length, i).toLowerCase();
      const isEnd = m[1] === "/";
      const { end, selfClosing } = tagEnd(src, i);
      next = end;
      const breaksOut = isEnd
        ? name === "p" || name === "br"
        : name === "font"
          ? FONT_BREAKOUT.test(decode(src.slice(i, end)).text)
          : BREAKOUT.has(name);
      if (hidden) {
        if (isEnd && name === hidden.name) reveal(end);
        else if (
          breaksOut ||
          // Only the end tag of the svg or math that holds it; a nested one
          // closes itself.
          (isEnd && FOREIGN_ROOTS.has(name) && open.length <= hidden.depth)
        ) {
          reveal(lt);
        }
      }
      // A breakout tag ends foreign content, back to the nearest integration
      // point, and is then read as HTML.
      if (breaksOut) {
        while (FOREIGN_ROOTS.has(open.at(-1))) open.pop();
        foreign = false;
      }
      const parent = open.at(-1);
      if (isEnd) {
        if (name === parent) open.pop();
      } else if (
        FOREIGN_ROOTS.has(name) ||
        INTEGRATION_POINTS[parent]?.has(name) ||
        // HTML resumes here only with an HTML encoding.
        (parent === "math" &&
          name === "annotation-xml" &&
          HTML_ENCODING.test(decode(src.slice(i, end)).text))
      ) {
        if (!selfClosing) open.push(name);
      } else if (foreign) {
        if (!hidden && !selfClosing && FOREIGN_HIDDEN.has(name)) {
          hidden = { name, start: lt, depth: open.length };
        }
      } else if (BLANKED_ELEMENTS.has(name)) {
        // HTML ignores "/>" here: a self-closed <style/> still opens raw text.
        const close = rawTextEnd(src, name, end);
        next = close === n ? n : tagEnd(src, close + name.length + 2).end;
        // iframe, noembed and noframes keep their start tag: its title and
        // aria-label are still announced, only the content is never rendered.
        const from = name === "script" || name === "style" ? lt : end;
        if (!hidden) blank(from, next);
      } else if (TEXT_ELEMENTS.has(name)) {
        next = rawTextEnd(src, name, end); // text stays visible to the check
      }
    } else {
      // Doctype, bogus comment or "</>": ends at the first ">". Left in place.
      const gt = src.indexOf(">", lt + 2);
      next = gt === -1 ? n : gt + 1;
    }
    tagOpen.lastIndex = next;
  }
  if (hidden) reveal(n);
  out.push(src.slice(kept));
  return out.join("");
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
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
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
 * @param {{ allowlist?: { phrase: string, reason: string }[] }} [options]
 * @returns {{ rule: string, line: number, snippet: string }[]}
 */
export function findCredentialPrompts(html, options = {}) {
  const allowed = new Set(
    (options.allowlist ?? []).map((e) => normalize(e.phrase)),
  );
  // Keep U+001F for our own block-break marker only.
  const src = blankHidden(html.replace(/\u001f/g, " "));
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
      if (v && !allowed.has(normalize(v)) && matchesPrompt(v)) {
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

  // Visible text: blank every tag span (newlines kept). Block-level and
  // interactive tags leave a U+001F clause break so a phrase or negation never
  // spans two elements; inline formatting tags become plain spaces so
  // "<span>Sign</span> <span>in</span>" is still one phrase.
  const chars = src.split(""); // UTF-16 units: offsets match parseTags
  const blankSpan = (start, end, brk) => {
    for (let k = start; k < end; k += 1) {
      if (chars[k] !== "\n") chars[k] = " ";
    }
    if (brk && start < end && chars[start] === " ") chars[start] = "\u001f";
  };
  for (const tag of tags)
    blankSpan(tag.start, tag.end, !INLINE_TAGS.has(tag.name));
  const rest = chars.join("");
  // "|$" consumes an unterminated match once instead of rescanning to the end
  // from every later "<"; such a match is left unblanked.
  const closeRe =
    /<\/([a-zA-Z][^\s>]*)[^>]*(?:>|$)|<![^>]*(?:>|$)|<\?[^>]*(?:>|$)/g;
  let c;
  while ((c = closeRe.exec(rest))) {
    if (!c[0].endsWith(">")) break;
    blankSpan(
      c.index,
      c.index + c[0].length,
      !INLINE_TAGS.has((c[1] ?? "").toLowerCase()),
    );
  }
  const { text, map } = decode(chars.join(""));
  for (const hit of promptsIn(text)) {
    if (allowed.has(normalize(segmentAt(text, hit.index)))) continue;
    add("login-prompt", map[hit.index] ?? 0, hit.text);
  }
  return findings.sort((a, b) => a.line - b.line);
}

const INLINE_TAGS = new Set([
  "span",
  "b",
  "i",
  "em",
  "strong",
  "u",
  "small",
  "mark",
  "sub",
  "sup",
  "abbr",
  "code",
  "font",
  "cite",
  "q",
  "s",
  "del",
  "ins",
  "time",
]);

/** Prompt phrases in `text`. */
function promptsIn(text) {
  const hits = [];
  PHRASE_RE.lastIndex = 0;
  let m;
  while ((m = PHRASE_RE.exec(text))) {
    hits.push({ index: m.index, text: m[0] });
  }
  return hits;
}

// Attribute values are already entity-decoded by parseTags.
const matchesPrompt = (value) => promptsIn(value).length > 0;

const normalize = (s) => s.replace(/\s+/g, " ").trim();

/** The visible text of the element (block-boundary run) holding `index`. */
function segmentAt(text, index) {
  let from = index;
  while (from > 0 && text[from - 1] !== "\u001f") from -= 1;
  let to = index;
  while (to < text.length && text[to] !== "\u001f") to += 1;
  return text.slice(from, to);
}
