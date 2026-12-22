import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { UI_LOCALES } from "../packages/core/src/index";
import { REQUIRED_LOCALES } from "../tools/i18n-check/i18n-check.mjs";
import { ogLocale } from "../apps/app/src/lib/metadata";

// Repo root relative to this test file, so the guard also runs from a
// disposable copy of the tree (no cwd assumption).
const repoRoot = join(import.meta.dirname, "..");

const S1_ASSERT = "scripts/s1-assert.sh";
const S1_CLUSTER = "scripts/s1-cluster-check.mjs";

function readScript(file: string): string {
  return readFileSync(join(repoRoot, file), "utf8");
}

// Sources LOCALE_PARITY_BASH_SOURCE in a child Bash, with the side-effectful
// builtins and commands s1-assert.sh uses stubbed so only shell state changes,
// then prints the effective LOCALES array. The source path travels through the
// environment, not a positional parameter, so the sourced script sees normal
// invocation semantics (no $1) and its default arguments stay intact unless a
// destination is passed explicitly. $0 is the real S1 script path, not `bash`,
// so `cd "$(dirname "$0")/.."` lands on the repo root.
const BASH_WRAPPER = [
  "set -euo pipefail",
  // The real exit stops the script: a stub that returns 0 would let S1's
  // fail() continue as if the export were valid. Returning 1 keeps the
  // outcome (a failed run) while letting the shell unwind normally.
  "exit() { return 1; }",
  "node() {",
  '  if [ "${1:-}" = "-e" ]; then',
  '    command "${LOCALE_PARITY_NODE:-node}" "$@"',
  "    return $?",
  "  fi",
  "  return 0",
  "}",
  "find() { return 0; }",
  // S1's own output is kept, not dropped: a run that fails must report why.
  // It goes to a log replayed on failure only, so the success channel stays
  // the LOCALES array alone. (The source runs in this shell: LOCALES must
  // survive it, so it cannot be captured through command substitution.)
  'source "$LOCALE_PARITY_BASH_SOURCE" >"$LOCALE_PARITY_BASH_LOG" 2>&1',
  'printf "%s\\n" "${LOCALES[@]}"',
].join("\n");

/**
 * LOCALES as Bash actually executes it, not as the static parser reads it.
 * The source is sourced in a child Bash, so quoted read targets, line
 * continuations and indirect writes mutate the array exactly as they would in
 * the real script while its own output is suppressed. The static parser stays
 * as a tripwire that names the offending line. An explicit `destination` is
 * passed as the sourced script's `$1`, like the real invocation; omitting it
 * leaves `$1` unset so the script's default destination applies.
 */
function executeBashLocales(
  source: string,
  destination?: string,
  { brokenPage = false }: { brokenPage?: boolean } = {},
): string[] {
  const directory = mkdtempSync(join(tmpdir(), "locale-parity-bash-"));
  const file = join(directory, "source.sh");
  // The sourced script walks its own root (`cd "$(dirname "$0")/.."`), so a run
  // against the checkout would read the checkout's real apps/app/dist and
  // depend on unrelated local build state. Give it a disposable root instead,
  // shaped like the repo, with a representative export and fixture: the same
  // tree the JS runner gets. The script is copied verbatim, so it is the same
  // code under test.
  const root = join(directory, "root");
  const script = join(root, S1_ASSERT);
  const dest = destination ?? "cotijuba";
  try {
    writeFileSync(file, source);
    mkdirSync(join(root, "scripts"), { recursive: true });
    writeFileSync(script, readScript(S1_ASSERT));
    const dist = join(root, "apps", "app", "dist");
    mkdirSync(join(dist, "og"), { recursive: true });
    writeFileSync(join(dist, "og", "default.png"), "fixture");
    // A representative export, complete enough for the S1 script's own checks
    // (cluster shape, og:image, one h1, reciprocity): the guard must exercise
    // the script's real control flow, not skip it on the first missing file.
    const ogLocale = {
      en: "en_US",
      "pt-BR": "pt_BR",
      es: "es_ES",
      fr: "fr_FR",
      nl: "nl_NL",
      de: "de_DE",
    };
    const page = ({ locale, langs, xDefault, h1, links = [] }) =>
      [
        `<!doctype html><html lang="${locale}"><head><title>fixture</title>`,
        '<meta property="og:title" content="fixture">',
        '<meta property="og:description" content="fixture">',
        `<meta property="og:locale" content="${ogLocale[locale]}">`,
        '<meta property="og:image" content="/og/default.png">',
        '<meta property="og:image:width" content="1200">',
        '<meta property="og:image:height" content="630">',
        ...Object.entries(langs).map(
          ([lang, href]) =>
            `<link rel="alternate" hreflang="${lang}" href="${href}">`,
        ),
        ...(xDefault === null
          ? []
          : [`<link rel="alternate" hreflang="x-default" href="${xDefault}">`]),
        `</head><body><h1>${h1}</h1>${links.join("")}</body></html>`,
      ].join("");
    const listLangs = Object.fromEntries(
      UI_LOCALES.map((locale) => [locale, `/${locale}/places`]),
    );
    const detailLangs = Object.fromEntries(
      UI_LOCALES.map((locale) => [locale, `/${locale}/places/fixture-place`]),
    );
    writeFileSync(
      join(dist, "index.html"),
      // A broken page option lets S1's own check fail, so the guard proves it
      // reports that failure instead of returning LOCALES anyway.
      brokenPage
        ? '<!doctype html><html lang="en"><head></head><body></body></html>'
        : page({
            locale: "en",
            langs: listLangs,
            xDefault: null,
            h1: "fixture",
          }),
    );
    for (const locale of UI_LOCALES) {
      mkdirSync(join(dist, locale, "places"), { recursive: true });
      writeFileSync(
        join(dist, locale, "places", "index.html"),
        page({
          locale,
          langs: listLangs,
          xDefault: "/",
          h1: `fixture ${locale}`,
          links: [`<a href="/${locale}/places/fixture-place">detail</a>`],
        }),
      );
      writeFileSync(
        join(dist, locale, "places", "fixture-place.html"),
        page({
          locale,
          langs: detailLangs,
          xDefault: "/pt-BR/places/fixture-place",
          h1: `fixture ${locale}`,
        }),
      );
    }
    const fixture = join(root, "packages", "fixtures", dest);
    mkdirSync(fixture, { recursive: true });
    writeFileSync(
      join(fixture, "places.json"),
      JSON.stringify([{ slug: "fixture-place" }]),
    );
    writeFileSync(
      join(fixture, "destination.json"),
      JSON.stringify({ defaultLocale: "pt-BR" }),
    );
    const run = spawnSync(
      "bash",
      [
        "-c",
        BASH_WRAPPER,
        script,
        ...(destination === undefined ? [] : [destination]),
      ],
      {
        // The real invocation runs from the repo root (S1 cd's there first),
        // so the disposable root stands in for it: nothing in the checkout is
        // reachable by a relative path.
        cwd: root,
        env: {
          ...process.env,
          LOCALE_PARITY_BASH_SOURCE: file,
          LOCALE_PARITY_BASH_LOG: join(directory, "output.log"),
          LOCALE_PARITY_NODE: process.execPath,
        },
        encoding: "utf8",
        timeout: 10_000,
      },
    );
    if (run.error) {
      throw new Error(`could not execute Bash source: ${run.error.message}`);
    }
    if (run.status !== 0) {
      // S1's own output is the reason a run failed: replay the log it wrote.
      const log = existsSync(join(directory, "output.log"))
        ? readFileSync(join(directory, "output.log"), "utf8").trim()
        : run.stderr.trim();
      throw new Error(`Bash source exited with status ${run.status}: ${log}`);
    }
    const stdout = run.stdout.replace(/\n$/, "");
    return stdout.length === 0 ? [] : stdout.split("\n");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

type ExecutedJsGlobals = { LOCALES: unknown; OG_LOCALES: unknown };

// Nonempty representative export HTML: a guard that reads a file's contents
// (rather than only checking it exists) must see real bytes, or its guarded
// statement is skipped and the check passes for the wrong reason.
const FIXTURE_HTML =
  '<!doctype html><html lang="en"><head><title>S1 fixture</title></head><body><h1>S1 fixture</h1></body></html>';

// Evaluates a module body in a child Node with its imports and shebang
// removed, inside a function whose parameters stub the globals the S1 cluster
// script touches (filesystem, argv, exit, console), then prints the final
// LOCALES/OG_LOCALES as JSON.
const JS_RUNNER = String.raw`
const { existsSync, readFileSync } = require("node:fs");
const { join } = require("node:path");
const source = readFileSync(0, "utf8")
  .replace(/^#!.*\n/, "")
  .replace(/^import\s+[\s\S]*?\bfrom\s+["'][^"']+["'];?[ \t]*$/gm, "")
  .replace(/^import\s+["'][^"']+["'];?[ \t]*$/gm, "");
const fn = new Function(
  "existsSync",
  "readFileSync",
  "join",
  "process",
  "console",
  '"use strict";\n' +
    source +
    '\nreturn { LOCALES: typeof LOCALES === "undefined" ? undefined : LOCALES, OG_LOCALES: typeof OG_LOCALES === "undefined" ? undefined : OG_LOCALES };',
);
const result = fn(
  existsSync,
  readFileSync,
  join,
  {
    argv: [
      "node",
      "scripts/s1-cluster-check.mjs",
      process.env.LOCALE_PARITY_JS_DIST,
      process.env.LOCALE_PARITY_JS_FIXTURE,
    ],
    env: process.env,
    exit: () => undefined,
  },
  { log() {}, error() {} },
);
process.stdout.write(JSON.stringify(result));
`;

/**
 * LOCALES and OG_LOCALES as Node actually executes them. Catches writes the
 * static parser cannot follow (a parenthesised length assignment, a
 * destructuring write through a computed key, an interpolation side effect)
 * because every statement after the declarations runs, with the S1 script's
 * argv, exit and console stubbed and a real filesystem behind it.
 */
function executeJsGlobals(
  source: string,
  destination = "cotijuba",
): ExecutedJsGlobals {
  // A real tree so the S1 script's own reads succeed: the export it walks
  // (dist) and the fixture it parses. dist exists with nonempty files, so a
  // guard such as `existsSync(process.argv[2])` or a content read behaves as
  // it does under Node. The fixture path ends in the destination, like the real
  // one, so a destination-specific guard (`process.argv[3].endsWith("serra")`)
  // is evaluated against the destination under test.
  const directory = mkdtempSync(join(tmpdir(), "locale-parity-js-"));
  const distDir = join(directory, "dist");
  const fixtureDir = join(directory, "fixtures", destination);
  try {
    mkdirSync(join(distDir, "og"), { recursive: true });
    writeFileSync(join(distDir, "og", "default.png"), "fixture");
    writeFileSync(join(distDir, "index.html"), FIXTURE_HTML);
    for (const locale of UI_LOCALES) {
      mkdirSync(join(distDir, locale, "places"), { recursive: true });
      writeFileSync(
        join(distDir, locale, "places", "index.html"),
        FIXTURE_HTML,
      );
      writeFileSync(
        join(distDir, locale, "places", "fixture-place.html"),
        FIXTURE_HTML,
      );
    }
    mkdirSync(fixtureDir, { recursive: true });
    writeFileSync(
      join(fixtureDir, "places.json"),
      JSON.stringify([{ slug: "fixture-place" }]),
    );
    writeFileSync(
      join(fixtureDir, "destination.json"),
      JSON.stringify({ defaultLocale: "pt-BR" }),
    );
    const run = spawnSync(process.execPath, ["-e", JS_RUNNER], {
      input: source,
      encoding: "utf8",
      timeout: 10_000,
      env: {
        ...process.env,
        LOCALE_PARITY_JS_DIST: distDir,
        LOCALE_PARITY_JS_FIXTURE: fixtureDir,
      },
    });
    if (run.error) {
      throw new Error(`could not execute JS source: ${run.error.message}`);
    }
    if (run.status !== 0) {
      throw new Error(
        `JS source exited with status ${run.status}: ${run.stderr.trim()}`,
      );
    }
    return JSON.parse(run.stdout) as ExecutedJsGlobals;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

/**
 * Bash source with the contents of single and double quoted strings replaced
 * by spaces (quotes and newlines kept, so offsets and line numbers are exact).
 * `note="LOCALES"` names no variable: only the unquoted text is code.
 */
function maskBashStringContents(source: string): string {
  let out = "";
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i] ?? "";
    if (quote === "'") {
      out += char === "'" || char === "\n" ? char : " ";
      if (char === "'") quote = null;
      continue;
    }
    if (quote === '"') {
      if (char === "\\") {
        const next = source[i + 1] ?? "";
        out += " " + (next === "\n" ? "\n" : " ");
        i += 1;
        continue;
      }
      out += char === '"' ? char : char === "\n" ? char : " ";
      if (char === '"') quote = null;
      continue;
    }
    if (char === '"' || char === "'") quote = char;
    out += char;
  }
  return out;
}

/**
 * Bash source with comments removed: a `# ...` outside quotes, whole-line or
 * trailing, is dropped while the line structure (and so line numbers) is kept.
 * The scan runs over the whole source with one quote state carried across
 * newlines, so a `#` inside a multiline quoted string is text, not a comment.
 * `#` starts a comment at the start of the source or after a shell word
 * separator (whitespace, newline, `;`, `&`, `|`, `(`, `)`), but not after `{`
 * or `$`, so parameter expansions like `${#LOCALES[@]}` and `$#` keep working.
 * Single and double quotes are honoured, with escapes inside double quotes, so
 * a quoted `"#keep"` survives.
 */
function stripBashComments(source: string): string {
  let out = "";
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i] ?? "";
    if (quote === "'") {
      out += char;
      if (char === "'") quote = null;
      continue;
    }
    if (quote === '"') {
      if (char === "\\") {
        out += char + (source[i + 1] ?? "");
        i += 1;
        continue;
      }
      out += char;
      if (char === '"') quote = null;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      out += char;
      continue;
    }
    if (
      char === "#" &&
      (i === 0 || /[ \t;&|()\n\r]/.test(source[i - 1] ?? ""))
    ) {
      while (i < source.length && source[i] !== "\n") i += 1;
      if (i < source.length) out += "\n";
      continue;
    }
    out += char;
  }
  return out;
}

type BashWord = { raw: string; value: string; line: number };
type BashCommand = {
  name: string;
  nameRaw: string;
  args: BashWord[];
  line: number;
};

/**
 * Commands in comment-stripped Bash text, with quote state carried across
 * newlines: a newline inside a quote stays in the same word, so
 * `note='first\nunset LOCALES'` is one assignment, not an `unset` command.
 * Single and double quotes (with escapes) are removed from a word's `value`
 * while `raw` keeps the source text. `lineNumbers[index]` is the original
 * logical line of combined line `index`, so a word that spans newlines still
 * reports the line it started on.
 */
function scanBashCommands(text: string, lineNumbers: number[]): BashCommand[] {
  const commands: BashCommand[] = [];
  let lineIndex = 0;
  let quote: '"' | "'" | null = null;
  let word: BashWord | null = null;
  let command: BashCommand | null = null;
  let expectCommand = true;
  let redirectTarget = false;
  // A wrapper (`command`, `env`, ...) is in front of the command word: its
  // options and assignment prefixes are skipped until the real command. The
  // wrapper word is kept because `command -v`/`-V` is a lookup query whose
  // operands are data, not commands.
  let wrapperPending: string | null = null;
  let wrapperOptionsEnded = false;

  const startWord = (): BashWord =>
    (word = {
      raw: "",
      value: "",
      line: lineNumbers[lineIndex] ?? lineIndex + 1,
    });

  const finishWord = (): void => {
    if (word === null) return;
    const current = word;
    word = null;
    // The word after a redirection operator is its target, not an argument.
    if (redirectTarget) {
      redirectTarget = false;
      return;
    }
    if (expectCommand) {
      // Assignment prefixes (`NAME=...`, `NAME[...]=...`), reserved starters
      // (`if`, `then`, `!`, `{`, ...) and wrappers (`command`, `env`, ...) leave
      // the next word at command position; enders (`fi`, `done`, ...) close it.
      if (/^[A-Za-z_][A-Za-z0-9_]*(?:\[[^\]]*\])?\+?=/.test(current.raw))
        return;
      if (
        /^(?:if|then|elif|else|do|while|until|!|time|\{)$/.test(current.value)
      ) {
        return;
      }
      if (/^(?:fi|done|esac|\})$/.test(current.value)) return;
      if (/^(?:command|builtin|exec|env)$/.test(current.value)) {
        wrapperPending = current.value;
        wrapperOptionsEnded = false;
        return;
      }
      if (wrapperPending !== null) {
        // The wrapper's options (`-p`, `--`, ...) are not the command; `--`
        // ends them, so the next word is still at command position.
        if (!wrapperOptionsEnded) {
          if (current.value === "--") {
            wrapperOptionsEnded = true;
            return;
          }
          if (current.value.startsWith("-")) {
            // `command -v`/`-V`, alone or combined with other flags
            // (`-pv`), only asks whether a command exists: its operands are
            // data, not executed commands.
            if (
              wrapperPending === "command" &&
              /^-[A-Za-z]*[vV]/.test(current.value)
            ) {
              wrapperPending = null;
              wrapperOptionsEnded = false;
              expectCommand = false;
              return;
            }
            return;
          }
        }
        wrapperPending = null;
        wrapperOptionsEnded = false;
      }
      command = {
        name: current.value,
        nameRaw: current.raw,
        args: [],
        line: current.line,
      };
      expectCommand = false;
      return;
    }
    command?.args.push(current);
  };

  const finishCommand = (): void => {
    finishWord();
    if (command !== null) commands.push(command);
    command = null;
    expectCommand = true;
    wrapperPending = null;
    wrapperOptionsEnded = false;
  };

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i] ?? "";
    if (quote === "'") {
      if (word === null) startWord();
      word.raw += char;
      if (char === "'") quote = null;
      else word.value += char;
      if (char === "\n") lineIndex += 1;
      continue;
    }
    if (quote === '"') {
      if (word === null) startWord();
      if (char === "\\") {
        const next = text[i + 1] ?? "";
        word.raw += char + next;
        word.value += next;
        if (next === "\n") lineIndex += 1;
        i += 1;
        continue;
      }
      word.raw += char;
      if (char === '"') quote = null;
      else word.value += char;
      if (char === "\n") lineIndex += 1;
      continue;
    }
    if (char === "\\") {
      if (word === null) startWord();
      const next = text[i + 1] ?? "";
      word.raw += char + next;
      word.value += next;
      if (next === "\n") lineIndex += 1;
      i += 1;
      continue;
    }
    if (char === "'" || char === '"') {
      if (word === null) startWord();
      word.raw += char;
      quote = char;
      continue;
    }
    if (char === "\n") {
      finishCommand();
      lineIndex += 1;
      continue;
    }
    if (
      char === ";" ||
      char === "&" ||
      char === "|" ||
      char === "(" ||
      char === ")"
    ) {
      finishCommand();
      // `;;`, `&&` and `||` are one separator.
      if (
        (char === ";" || char === "&" || char === "|") &&
        text[i + 1] === char
      ) {
        i += 1;
      }
      continue;
    }
    if (char === "<" || char === ">") {
      // An all-digit word before the operator is a file descriptor (`2>`).
      if (word !== null && /^\d+$/.test(word.raw)) word = null;
      finishWord();
      if (text[i + 1] === char) i += 1;
      if (text[i + 1] === "&") {
        i += 1;
        while (/\d/.test(text[i + 1] ?? "")) i += 1;
      } else {
        redirectTarget = true;
      }
      continue;
    }
    if (/\s/.test(char)) {
      finishWord();
      continue;
    }
    if (word === null) startWord();
    word.raw += char;
    word.value += char;
  }
  finishCommand();
  return commands;
}

/**
 * Whether a command can write a variable through indirection: a shell that
 * evaluates or sources code, an unset, an array read (`read -a`,
 * `mapfile`/`readarray`), `printf -v`, or a declaring builtin whose target is
 * quoted or expanded (`local "$target"`; `local file="$1"` keeps its static
 * name and stays allowed).
 */
function isBannedBashCommand(command: BashCommand): boolean {
  const { name, args } = command;
  if (/^(?:eval|source|\.|unset|mapfile|readarray)$/.test(name)) return true;
  if (name === "printf") {
    // Only an option `-v` writes; after the format string (`printf '%s' '-v'`)
    // or after `--` it is data.
    for (const arg of args) {
      if (arg.value === "--" || !arg.value.startsWith("-")) break;
      // `-v` writes; an attached target (`-v'LOCALES[0]'` -> `-vLOCALES[0]`)
      // is the same option.
      if (arg.value.startsWith("-v")) return true;
    }
  }
  if (name === "read" && args.some((arg) => /^-[A-Za-z]*a/.test(arg.value))) {
    return true;
  }
  if (/^(?:declare|typeset|local|let)$/.test(name)) {
    const target = args.find((arg) => !/^-[A-Za-z]+$/.test(arg.value));
    if (
      target !== undefined &&
      (/^['"]/.test(target.raw) || target.value.startsWith("$"))
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Values of the single-line Bash declaration `LOCALES=("en" "pt-BR" ...)`.
 * Never evaluates the script: only quoted elements separated by whitespace
 * are accepted; anything else is a named syntax error.
 */
function parseBashLocales(source: string, file: string): string[] {
  const declaration = "LOCALES";
  // Two aligned views of the same source: `stripped` keeps quotes and values
  // (for the full-line declaration parser), `masked` blanks quoted contents
  // (for reference scans) while preserving length, newlines and quote chars.
  const stripped = stripBashComments(source);
  const masked = maskBashStringContents(stripped);
  const physicalText = stripped.split(/\r?\n/);
  const physicalCode = masked.split(/\r?\n/);

  // Bash joins a physical line ending in a backslash with the next one before
  // parsing anything, so `unset \` + `  "LOCALES[5]"` is a single command.
  // Everything below works on logical lines (`text` and its aligned `code`
  // plus the 1-based `line` the logical line starts on) so a continuation can
  // neither hide a write nor move a diagnostic to the wrong line.
  const lines: Array<{ text: string; code: string; line: number }> = [];
  let pending: { text: string; code: string; line: number } | null = null;
  physicalText.forEach((text, index) => {
    const code = physicalCode[index] ?? "";
    const current = pending ?? { text: "", code: "", line: index + 1 };
    if (text.endsWith("\\")) {
      pending = {
        text: current.text + text.slice(0, -1),
        code: current.code + code.slice(0, -1),
        line: current.line,
      };
      return;
    }
    pending = null;
    lines.push({
      text: current.text + text,
      code: current.code + code,
      line: current.line,
    });
  });
  if (pending) lines.push(pending);

  // Count anchored assignment starts independently of the full-line parser:
  // a second assignment like `LOCALES=("en") # override` would be silently
  // ignored by the full-line match while Bash would use it. The masked view
  // is used so a `LOCALES=` inside a multiline quoted string is not a start.
  const starts: number[] = [];
  for (const logical of lines) {
    if (logical.code.startsWith(`${declaration}=`)) starts.push(logical.line);
  }
  if (starts.length > 1) {
    throw new Error(
      `${file}:${starts[1]}: duplicate ${declaration} declarations (${starts.length})`,
    );
  }
  const declarationLine = starts[0];

  // Every other mention of LOCALES must be a proven read-only expansion.
  // Anything left after stripping those is a write Bash would honour but the
  // single-line parser would not: assignment or append (indented, indexed or
  // after `then`), declare/read, unset, and a quoted target (`printf -v
  // "LOCALES[0]"`). Commands that can write through indirection without
  // naming LOCALES fail closed too: eval/source, read/mapfile/readarray into
  // an array, and printf -v.
  const readOnly = /\$\{#?LOCALES(?:\[[@*]\])?\}|\$LOCALES\b/g;
  // Command words and their arguments, scanned with quote state carried over
  // newlines so a quoted newline cannot turn text into a command.
  const commands = scanBashCommands(
    lines.map((logical) => logical.text).join("\n"),
    lines.map((logical) => logical.line),
  );
  for (const logical of lines) {
    if (logical.line === declarationLine) continue;
    // Quoted text is data, not a variable reference: `note="LOCALES"` is no
    // write. This token scan reads the masked code, so a name inside quotes is
    // not a reference, while an unquoted write (`LOCALES[6]=`, `unset
    // LOCALES`) fails closed by file and line.
    if (/\bLOCALES\b/.test(logical.code.replace(readOnly, ""))) {
      throw new Error(
        `${file}:${logical.line}: unexpected write to ${declaration} (only one anchored declaration and read-only expansions are allowed)`,
      );
    }
    // The command scanner reads the quote-preserving text instead: a command
    // word is a command whether quoted or not (`'mapfile' -t LOCALES`), while
    // quoted argument text (`echo "mapfile"`) is only an argument.
    const indirection = commands.find(
      (command) =>
        command.line === logical.line && isBannedBashCommand(command),
    );
    if (indirection !== undefined) {
      throw new Error(
        `${file}:${indirection.line}: unparseable ${declaration} indirection (eval, source, read/mapfile into an array or printf -v can write ${declaration})`,
      );
    }
  }

  if (declarationLine === undefined) {
    throw new Error(`${file}: missing ${declaration} declaration`);
  }
  const declarationText =
    lines.find((logical) => logical.line === declarationLine)?.text ?? "";
  const match = /^LOCALES=\((.*)\)[ \t]*$/.exec(declarationText);
  if (!match) {
    throw new Error(
      `${file}:${declarationLine}: ${declaration} declaration is unparseable or multiline (expected a single-line LOCALES=("...") array)`,
    );
  }
  const inner = match[1]?.trim() ?? "";
  const values: string[] = [];
  let rest = inner;
  while (rest.length > 0) {
    const token = /^(?:"([^"]*)"|'([^']*)')(?:[ \t]+|$)/.exec(rest);
    if (!token) {
      throw new Error(
        `${file}: ${declaration} has unexpected syntax near ${JSON.stringify(rest)}`,
      );
    }
    values.push(token[1] ?? token[2] ?? "");
    rest = rest.slice(token[0].length);
  }
  const seen = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) {
      throw new Error(
        `${file}: duplicate ${declaration} entry ${JSON.stringify(value)}`,
      );
    }
    seen.add(value);
  }
  return values;
}

/**
 * Whether a `/` after `previous` (the last significant character) starts a
 * regex literal rather than a division: true unless it follows something a
 * value can end with (identifier, number, closing bracket, string).
 */
function regexCanStartAfter(previous: string): boolean {
  if (previous === "") return true;
  return !/[A-Za-z0-9_$)\]"'`]/.test(previous);
}

/** 1-based line number of `offset` in `source` (counts the newlines before it). */
function lineNumberAt(source: string, offset: number): number {
  let line = 1;
  for (let i = 0; i < offset; i += 1) {
    if (source[i] === "\n") line += 1;
  }
  return line;
}

/**
 * Whether the code immediately before an identifier turns the would-be read
 * into a write: a prefix/postfix `++`/`--` (`--LOCALES.length`) or the
 * `delete` keyword (`delete OG_LOCALES[key]`). Both mutate whatever follows,
 * so they are rejected before the read allowlist is applied.
 */
function isMutationPrefix(before: string): boolean {
  return /(?:\+\+|--)\s*$/.test(before) || /\bdelete\s*$/.test(before);
}

/**
 * JS source with `// ...` and `/* ... *\/` comments removed, preserving
 * newlines so line numbers stay exact. Single, double and backtick strings
 * (with escapes) and regex literals are skipped, so quotes and slashes inside
 * them never fool the scanner. With `maskLiterals` the contents of those
 * literals are replaced by spaces (newlines kept) while every other character
 * maps one-to-one, so the result has the same length and line structure as the
 * default output and can be used for structural token scans. Template literal
 * text is masked the same way, but the code inside `${ ... }` stays visible
 * (its own strings and comments masked, braces balanced) so an executable
 * interpolation still reaches the token scan.
 */
function stripJsComments(source: string, maskLiterals = false): string {
  const length = source.length;
  let out = "";
  let previous = "";
  let i = 0;

  // Mask-mode template scan: literal text becomes one space per character
  // (newlines kept) while `${ ... }` expressions are kept visible.
  function maskTemplate(): void {
    out += " ";
    i += 1;
    while (i < length) {
      const char = source[i] ?? "";
      if (char === "\\") {
        const escaped = source[i + 1] ?? "";
        out += escaped === "\n" ? " \n" : "  ";
        i += 2;
        continue;
      }
      if (char === "`") {
        out += " ";
        i += 1;
        return;
      }
      if (char === "$" && (source[i + 1] ?? "") === "{") {
        out += "${";
        i += 2;
        maskExpression();
        continue;
      }
      out += char === "\n" ? "\n" : " ";
      i += 1;
    }
  }

  // Consumes up to the `}` that closes the current interpolation, masking
  // nested strings/templates and turning comments into spaces so the masked
  // output keeps the default output's length and line structure.
  function maskExpression(): void {
    let depth = 1;
    while (i < length && depth > 0) {
      const char = source[i] ?? "";
      const next = source[i + 1] ?? "";
      if (char === "/" && next === "/") {
        while (i < length && source[i] !== "\n") {
          out += " ";
          i += 1;
        }
        continue;
      }
      if (char === "/" && next === "*") {
        out += "  ";
        i += 2;
        while (i < length && !(source[i] === "*" && source[i + 1] === "/")) {
          out += source[i] === "\n" ? "\n" : " ";
          i += 1;
        }
        if (i < length) {
          out += "  ";
          i += 2;
        }
        continue;
      }
      if (char === '"' || char === "'") {
        const quote = char;
        out += " ";
        i += 1;
        while (i < length) {
          const inner = source[i] ?? "";
          if (inner === "\\") {
            const escaped = source[i + 1] ?? "";
            out += escaped === "\n" ? " \n" : "  ";
            i += 2;
            continue;
          }
          out += inner === "\n" ? "\n" : " ";
          i += 1;
          if (inner === quote) break;
        }
        continue;
      }
      if (char === "`") {
        maskTemplate();
        continue;
      }
      if (char === "{") depth += 1;
      if (char === "}") {
        depth -= 1;
        if (depth === 0) {
          out += "}";
          i += 1;
          continue;
        }
      }
      out += char;
      i += 1;
    }
  }

  while (i < length) {
    const char = source[i] ?? "";
    const next = source[i + 1] ?? "";
    if (char === "/" && next === "/") {
      while (i < length && source[i] !== "\n") i += 1;
      continue;
    }
    if (char === "/" && next === "*") {
      i += 2;
      while (i < length && !(source[i] === "*" && source[i + 1] === "/")) {
        if (source[i] === "\n") out += "\n";
        i += 1;
      }
      i += 2;
      continue;
    }
    if (char === '"' || char === "'" || char === "`") {
      if (char === "`" && maskLiterals) {
        maskTemplate();
        previous = "`";
        continue;
      }
      const quote = char;
      out += maskLiterals ? " " : char;
      i += 1;
      while (i < length) {
        const inner = source[i] ?? "";
        if (inner === "\\") {
          const escaped = source[i + 1] ?? "";
          out += maskLiterals
            ? " " + (escaped === "\n" ? "\n" : " ")
            : inner + escaped;
          i += 2;
          continue;
        }
        out += maskLiterals && inner !== "\n" ? " " : inner;
        i += 1;
        if (inner === quote) break;
      }
      previous = quote;
      continue;
    }
    if (char === "/" && regexCanStartAfter(previous)) {
      out += maskLiterals ? " " : char;
      i += 1;
      let inClass = false;
      while (i < length) {
        const inner = source[i] ?? "";
        if (inner === "\n") break;
        if (inner === "\\") {
          const escaped = source[i + 1] ?? "";
          out += maskLiterals
            ? " " + (escaped === "\n" ? "\n" : " ")
            : inner + escaped;
          i += 2;
          continue;
        }
        out += maskLiterals ? " " : inner;
        i += 1;
        if (inner === "[") inClass = true;
        else if (inner === "]") inClass = false;
        else if (inner === "/" && !inClass) break;
      }
      while (i < length && /[a-z]/.test(source[i] ?? "")) {
        out += maskLiterals ? " " : (source[i] ?? "");
        i += 1;
      }
      previous = "/";
      continue;
    }
    out += char;
    if (!/\s/.test(char)) previous = char;
    i += 1;
  }
  return out;
}

/**
 * JS source with `\uXXXX` and `\u{X...}` escapes decoded when they spell an
 * identifier character (`[A-Za-z0-9_$]`), and any other escape replaced by a
 * single space. `L\u004fCALES` names the same binding as `LOCALES`, but the
 * escape hides it from a token scan; one space per other escape keeps every
 * newline and line number exact. Only the masked reference views use it:
 * declaration parsing stays on the raw, string-preserving text.
 */
function normalizeJsUnicodeEscapes(code: string): string {
  return code.replace(
    /\\u(?:\{([0-9A-Fa-f]+)\}|([0-9A-Fa-f]{4}))/g,
    (_match, braced: string | undefined, fixed: string | undefined) => {
      const char = String.fromCodePoint(
        Number.parseInt(braced ?? fixed ?? "", 16),
      );
      return /^[A-Za-z0-9_$]$/.test(char) ? char : " ";
    },
  );
}

/**
 * Whether the identifier at `index` in the masked code is the target of a
 * destructuring assignment rather than a read. An enclosing `[` or `{` whose
 * matching close is followed by `=` (`[LOCALES.length] = [1]`,
 * `({ key: OG_LOCALES[x] } = y)`) is an assignment pattern, so the token inside
 * it is written. A top-level default `=` between that opener and the token
 * (`const [x = LOCALES.length] = arr`) makes the token a default value read,
 * not a target, so it stays a read. `(` is tracked only to keep nesting
 * balanced: `foo([LOCALES.length])` and `(LOCALES.length) === 1` stay reads.
 */
function isDestructuringAssignmentTarget(
  source: string,
  index: number,
): boolean {
  // Unmatched enclosing delimiters before the token, innermost last.
  const openers: Array<{ char: string; position: number }> = [];
  for (let i = 0; i < index; i += 1) {
    const char = source[i] ?? "";
    if (char === "[" || char === "{" || char === "(") {
      openers.push({ char, position: i });
    } else if (char === "]" || char === "}" || char === ")") {
      openers.pop();
    }
  }
  for (const opener of openers) {
    if (opener.char !== "[" && opener.char !== "{") continue;
    // Matching close of this opener, honouring nested delimiters.
    const expected = [opener.char === "[" ? "]" : "}"];
    let close = -1;
    for (let i = opener.position + 1; i < source.length; i += 1) {
      const char = source[i] ?? "";
      if (char === "[" || char === "{" || char === "(") {
        expected.push(char === "[" ? "]" : char === "{" ? "}" : ")");
      } else if (char === "]" || char === "}" || char === ")") {
        if (char === expected[expected.length - 1]) {
          expected.pop();
          if (expected.length === 0) {
            close = i;
            break;
          }
        }
      }
    }
    if (close < 0) continue;
    const after = source.slice(close + 1).trimStart();
    if (!/^=(?!=|>)/.test(after)) continue;
    // A top-level default `=` before the token makes it a default value read.
    let depth = 0;
    let hasDefault = false;
    for (let i = opener.position + 1; i < index; i += 1) {
      const char = source[i] ?? "";
      if (char === "[" || char === "{" || char === "(") {
        depth += 1;
      } else if (char === "]" || char === "}" || char === ")") {
        depth -= 1;
      } else if (depth === 0 && char === "=") {
        const previous = source[i - 1] ?? "";
        const next = source[i + 1] ?? "";
        if (next !== "=" && next !== ">" && !/[<>!=]/.test(previous)) {
          hasDefault = true;
        }
      } else if (depth === 0 && char === ",") {
        // Each destructuring element starts fresh: a default in a sibling
        // element (`[x = 0, LOCALES.length]`) does not make this one a read.
        hasDefault = false;
      }
    }
    if (!hasDefault) return true;
  }
  return false;
}

/**
 * Values of the single-line JS declaration `const LOCALES = [...];`, parsed
 * as JSON text (no script evaluation).
 */
function parseJsLocales(source: string, file: string): string[] {
  const declaration = "LOCALES";
  const stripped = stripJsComments(source);
  const masked = normalizeJsUnicodeEscapes(stripJsComments(source, true));
  const lines = stripped.split(/\r?\n/);
  const starts: number[] = [];
  lines.forEach((line, index) => {
    if (/^const\s+LOCALES\s*=/.test(line)) starts.push(index + 1);
  });
  if (starts.length === 0) {
    throw new Error(`${file}: missing ${declaration} declaration`);
  }
  if (starts.length > 1) {
    throw new Error(
      `${file}: duplicate ${declaration} declarations (${starts.length})`,
    );
  }
  const declarationLine = starts[0] ?? 0;

  // Every other mention of LOCALES must be in a proven read-only position:
  //   a. `.map(...)` with a single-parameter arrow callback
  //      (LOCALES.map((l) => ...) or LOCALES.map(l => ...)),
  //   b. a `for (const ... of LOCALES)` header,
  //   c. `.length` that is not followed by a write operator (++/--/assignment;
  //      `==`/`===` are comparisons, not writes).
  // The scan is structural over the masked source (string and regex literal
  // contents blanked, template text blanked but `${...}` code visible,
  // everything else one-to-one): any other identifier token fails closed,
  // including a prefix mutation (`--LOCALES.length`) and bracket-property
  // mutations (LOCALES["push"](...)), multiline property writes and Reflect
  // calls. The declaration token itself is skipped; a stray occurrence on
  // that line is already rejected by the full-line declaration regex below. A
  // mention inside a string literal is not a reference.
  for (const match of masked.matchAll(/\bLOCALES\b/g)) {
    const index = match.index ?? 0;
    const lineNumber = lineNumberAt(masked, index);
    if (lineNumber === declarationLine) continue;
    const before = masked.slice(0, index);
    const after = masked.slice(index + match[0].length);
    if (isMutationPrefix(before)) {
      throw new Error(
        `${file}:${lineNumber}: unsupported reference or write to ${declaration}`,
      );
    }
    const lengthRead = /^\s*\.\s*length\b/.exec(after);
    const readOnly =
      /^\s*\.\s*map\s*\(\s*(?:\(\s*[A-Za-z_$][\w$]*\s*\)|[A-Za-z_$][\w$]*)\s*=>/.test(
        after,
      ) ||
      (/\bof\s+$/.test(before) && /^\s*\)/.test(after)) ||
      (lengthRead !== null &&
        !/^(?:\s*\))*\s*(?:\+\+|--|(?:[+\-*/%&|^]|\*\*|<<|>>|>>>|&&|\|\||\?\?)?=(?!=))/.test(
          after.slice(lengthRead[0].length),
        ));
    if (!readOnly) {
      throw new Error(
        `${file}:${lineNumber}: unsupported reference or write to ${declaration}`,
      );
    }
    if (isDestructuringAssignmentTarget(masked, index)) {
      throw new Error(
        `${file}:${lineNumber}: unsupported reference or write to ${declaration}`,
      );
    }
  }

  const declarationText = lines[declarationLine - 1] ?? "";
  const match = /^const LOCALES\s*=\s*(\[[^\n]*\]);[ \t]*$/.exec(
    declarationText,
  );
  if (!match) {
    throw new Error(
      `${file}:${declarationLine}: ${declaration} declaration is unparseable or multiline (expected a single-line const LOCALES = [...]; array)`,
    );
  }
  const literal = match[1] ?? "";
  let parsed: unknown;
  try {
    parsed = JSON.parse(literal);
  } catch (error) {
    throw new Error(
      `${file}: ${declaration} is not parseable JSON (${(error as Error).message})`,
    );
  }
  if (
    !Array.isArray(parsed) ||
    parsed.some((value) => typeof value !== "string" || value.length === 0)
  ) {
    throw new Error(
      `${file}: ${declaration} must be an array of non-empty strings`,
    );
  }
  const values = parsed as string[];
  const seen = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) {
      throw new Error(
        `${file}: duplicate ${declaration} entry ${JSON.stringify(value)}`,
      );
    }
    seen.add(value);
  }
  return values;
}

/**
 * Entries of the JS block `const OG_LOCALES = { ... };`, parsed line by line
 * (no script evaluation). Keys are identifiers or double-quoted strings;
 * values must be double-quoted strings.
 */
function parseOgLocales(source: string, file: string): Record<string, string> {
  const declaration = "OG_LOCALES";
  const stripped = stripJsComments(source);
  const masked = normalizeJsUnicodeEscapes(stripJsComments(source, true));
  const matches = [
    ...stripped.matchAll(/^const OG_LOCALES = \{\r?\n([\s\S]*?)^\};[ \t]*$/gm),
  ];
  if (matches.length === 0) {
    throw new Error(`${file}: missing ${declaration} declaration`);
  }
  if (matches.length > 1) {
    throw new Error(
      `${file}: duplicate ${declaration} declarations (${matches.length})`,
    );
  }
  const body = matches[0]?.[1] ?? "";
  const entries: Array<[string, string]> = [];
  const seen = new Set<string>();
  for (const line of body.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed.length === 0) continue;
    const entry =
      /^(?:"([^"]+)"|([A-Za-z_$][A-Za-z0-9_$]*))\s*:\s*"([^"]*)"\s*,?$/.exec(
        trimmed,
      );
    if (!entry) {
      throw new Error(
        `${file}: ${declaration} has unparsed entry ${JSON.stringify(trimmed)}`,
      );
    }
    const key = entry[1] ?? entry[2] ?? "";
    const value = entry[3] ?? "";
    if (seen.has(key)) {
      throw new Error(
        `${file}: duplicate ${declaration} key ${JSON.stringify(key)}`,
      );
    }
    seen.add(key);
    entries.push([key, value]);
  }

  // Every later mention of OG_LOCALES must be a proven read-only bracket read
  // with a simple identifier key (OG_LOCALES[expectedLocale]) followed by a
  // read terminator or end of source. The declaration header is skipped by
  // line number: normalization can change the masked length, so an index
  // range from the stripped source cannot be applied to it, and the header is
  // the only token inside the declaration block. Anything else fails closed:
  // prefix mutations (`delete OG_LOCALES[key]`, `--OG_LOCALES.length`),
  // property writes, quoted keys and method calls
  // (OG_LOCALES["__defineGetter__"](...)), Reflect/Object helper mutations,
  // and assignments on a later line. String literal contents are masked, so
  // text inside a string is not a reference.
  const headerLine = lineNumberAt(stripped, matches[0]?.index ?? 0);
  for (const match of masked.matchAll(/\bOG_LOCALES\b/g)) {
    const index = match.index ?? 0;
    const lineNumber = lineNumberAt(masked, index);
    if (lineNumber === headerLine) continue;
    if (isMutationPrefix(masked.slice(0, index))) {
      throw new Error(
        `${file}:${lineNumber}: unsupported reference or write to ${declaration}`,
      );
    }
    const after = masked.slice(index + match[0].length);
    const bracketRead = /^\s*\[\s*[A-Za-z_$][\w$]*\s*\]/.exec(after);
    const remainder = bracketRead
      ? after.slice(bracketRead[0].length).trimStart()
      : "";
    // A closing `)`/`}` before a write operator is a parenthesized write
    // target: `(OG_LOCALES[key]) = "x"`. A bare `)` stays a read terminator
    // (`foo(OG_LOCALES[key])`).
    const parenthesizedWrite =
      /^(?:\s*[)}])+\s*(?:\+\+|--|(?:[+\-*/%&|^]|\*\*|<<|>>|>>>|&&|\|\||\?\?)?=(?!=))/.test(
        remainder,
      );
    const terminated = remainder.length === 0 || /^[;),\]}]/.test(remainder);
    if (
      bracketRead === null ||
      parenthesizedWrite ||
      !terminated ||
      isDestructuringAssignmentTarget(masked, index)
    ) {
      throw new Error(
        `${file}:${lineNumber}: unsupported reference or write to ${declaration}`,
      );
    }
  }

  return Object.fromEntries(entries);
}

describe("locale parity", () => {
  it("catalog checker matches core", () => {
    expect(
      REQUIRED_LOCALES,
      "tools/i18n-check/i18n-check.mjs REQUIRED_LOCALES",
    ).toEqual([...UI_LOCALES]);
  });

  it("S1 page locales match core", () => {
    const source = readScript(S1_ASSERT);
    const locales = parseBashLocales(source, S1_ASSERT);
    expect(locales, `${S1_ASSERT} LOCALES`).toEqual([...UI_LOCALES]);
    for (const destination of ["cotijuba", "serra"]) {
      expect(
        executeBashLocales(source, destination),
        `${S1_ASSERT} executed LOCALES (${destination})`,
      ).toEqual([...UI_LOCALES]);
    }
  });

  it("S1 cluster locales match core", () => {
    const source = readScript(S1_CLUSTER);
    const locales = parseJsLocales(source, S1_CLUSTER);
    expect(locales, `${S1_CLUSTER} LOCALES`).toEqual([...UI_LOCALES]);
    for (const destination of ["cotijuba", "serra"]) {
      const executed = executeJsGlobals(source, destination);
      expect(
        executed.LOCALES,
        `${S1_CLUSTER} executed LOCALES (${destination})`,
      ).toEqual([...UI_LOCALES]);
    }
  });

  it("S1 territories match app metadata", () => {
    const source = readScript(S1_CLUSTER);
    const map = parseOgLocales(source, S1_CLUSTER);
    const expected = Object.fromEntries(
      UI_LOCALES.map((locale) => [locale, ogLocale(locale)]),
    );
    expect(map, `${S1_CLUSTER} OG_LOCALES`).toEqual(expected);
    for (const destination of ["cotijuba", "serra"]) {
      const executed = executeJsGlobals(source, destination);
      expect(
        executed.OG_LOCALES,
        `${S1_CLUSTER} executed OG_LOCALES (${destination})`,
      ).toEqual(expected);
    }
  });

  it("rejects a duplicate Bash declaration hidden by a trailing comment", () => {
    const source = [
      'LOCALES=("en" "pt-BR" "es" "fr" "nl" "de")',
      'LOCALES=("en") # override',
      "",
    ].join("\n");
    expect(() => parseBashLocales(source, "scripts/s1-assert.sh")).toThrow(
      /scripts\/s1-assert\.sh:2.*duplicate/,
    );
  });

  // Bash can write LOCALES in more ways than a column-0 `LOCALES=` start.
  // A bypass on line 2 must be reported by file and line, never silently
  // ignored while Bash would use it.
  const validDeclaration = 'LOCALES=("en" "pt-BR" "es" "fr" "nl" "de")';

  it.each([
    ["indented reassignment", '  LOCALES=("en")'],
    ["append assignment", 'LOCALES+=("it")'],
    ["indexed assignment", 'LOCALES[6]="it"'],
    ["declare builtin", "declare -a LOCALES=(en)"],
    ["read builtin", "read -r -a LOCALES"],
    ["one-line conditional assignment", 'if true; then LOCALES=("en"); fi'],
    ["unset of an array element", "unset 'LOCALES[5]'"],
    ["unset of the whole array", "unset LOCALES"],
  ])("rejects a Bash LOCALES bypass: %s", (_name, bypass) => {
    const source = [validDeclaration, bypass, ""].join("\n");
    expect(() => parseBashLocales(source, "scripts/s1-assert.sh")).toThrow(
      /scripts\/s1-assert\.sh:2.*LOCALES/,
    );
  });

  // A printf -v write into an element is a bypass too, and a line
  // continuation must not hide an unset of the array.
  it.each([["printf -v into an element", 'printf -v "LOCALES[0]" %s it']])(
    "rejects a Bash LOCALES bypass: %s",
    (_name, bypass) => {
      const source = [validDeclaration, bypass, ""].join("\n");
      expect(() => parseBashLocales(source, "scripts/s1-assert.sh")).toThrow(
        /scripts\/s1-assert\.sh:2.*LOCALES/,
      );
    },
  );

  it("rejects a Bash unset split by a line continuation", () => {
    const source = [validDeclaration, "unset \\", '  "LOCALES[5]"', ""].join(
      "\n",
    );
    expect(() => parseBashLocales(source, "scripts/s1-assert.sh")).toThrow(
      /scripts\/s1-assert\.sh:2.*LOCALES/,
    );
  });

  it("rejects an indirect Bash unset through a concatenated target", () => {
    const source = [
      validDeclaration,
      'target=LOC"ALES"; unset "$target"',
      "",
    ].join("\n");
    expect(() => parseBashLocales(source, "scripts/s1-assert.sh")).toThrow(
      /scripts\/s1-assert\.sh:2.*LOCALES/,
    );
  });

  // Writes and code execution the parser cannot follow must fail closed: the
  // target of these commands could be LOCALES, so they are rejected by file
  // and line instead of being silently ignored.
  it.each([
    ["printf -v target", "printf -v TARGET %s it"],
    ["read into an array", "read -a TARGET"],
    ["mapfile", "mapfile -t TARGET"],
    ["readarray", "readarray -t TARGET"],
    ["eval", 'eval "$CMD"'],
    ["source", "source ./override.sh"],
    ["dot source", ". ./override.sh"],
  ])("rejects a Bash fail-closed indirection: %s", (_name, bypass) => {
    const source = [validDeclaration, bypass, ""].join("\n");
    expect(() => parseBashLocales(source, "scripts/s1-assert.sh")).toThrow(
      /scripts\/s1-assert\.sh:2.*LOCALES/,
    );
  });

  it.each([
    ["source in if condition", "if source ./override.sh; then :; fi"],
    ["eval in if condition", 'if eval "$CMD"; then :; fi'],
  ])("rejects a Bash conditional indirection: %s", (_name, bypass) => {
    const source = [validDeclaration, bypass, ""].join("\n");
    expect(() => parseBashLocales(source, "scripts/s1-assert.sh")).toThrow(
      /scripts\/s1-assert\.sh:2.*LOCALES/,
    );
  });

  it("strips Bash comments outside quotes before matching LOCALES", () => {
    const source = [
      'LOCALES=("en" "pt-BR" "es" "fr" "nl" "de" "#keep") # comment',
      '# LOCALES=("it")',
      '  # LOCALES=("de")',
      "",
    ].join("\n");
    expect(parseBashLocales(source, "scripts/s1-assert.sh")).toEqual([
      "en",
      "pt-BR",
      "es",
      "fr",
      "nl",
      "de",
      "#keep",
    ]);
  });

  it("ignores a Bash comment after a semicolon", () => {
    const source = [validDeclaration, ":;# LOCALES=(it)", ""].join("\n");
    expect(parseBashLocales(source, "scripts/s1-assert.sh")).toEqual([
      "en",
      "pt-BR",
      "es",
      "fr",
      "nl",
      "de",
    ]);
  });

  it("names a multiline Bash LOCALES declaration as unparseable", () => {
    const source = [
      "LOCALES=(",
      '  "en" "pt-BR" "es" "fr" "nl" "de"',
      ")",
      "",
    ].join("\n");
    expect(() => parseBashLocales(source, "scripts/s1-assert.sh")).toThrow(
      /scripts\/s1-assert\.sh:1.*LOCALES.*(?:unparseable|multiline)/,
    );
  });

  it("ignores a JS block-commented LOCALES declaration and rejects the multiline live declaration", () => {
    const source = [
      "/*",
      'const LOCALES = ["en", "pt-BR", "es", "fr", "nl", "de"];',
      "*/",
      "const LOCALES = [",
      '  "en",',
      '  "pt-BR",',
      '  "es",',
      '  "fr",',
      '  "nl",',
      '  "de",',
      "];",
      "",
    ].join("\n");
    expect(() =>
      parseJsLocales(source, "scripts/s1-cluster-check.mjs"),
    ).toThrow(
      /scripts\/s1-cluster-check\.mjs.*LOCALES.*(?:unparseable|multiline)/,
    );
  });

  it("names a multiline JS LOCALES declaration as unparseable", () => {
    const source = [
      "const LOCALES = [",
      '  "en",',
      '  "pt-BR",',
      '  "es",',
      '  "fr",',
      '  "nl",',
      '  "de",',
      "];",
      "",
    ].join("\n");
    expect(() =>
      parseJsLocales(source, "scripts/s1-cluster-check.mjs"),
    ).toThrow(
      /scripts\/s1-cluster-check\.mjs.*LOCALES.*(?:unparseable|multiline)/,
    );
  });

  // A later write to LOCALES must be reported by file and line, never
  // silently ignored while the script would use the mutated value.
  const validJsDeclaration =
    'const LOCALES = ["en", "pt-BR", "es", "fr", "nl", "de"];';

  it.each([
    ["push mutation", 'LOCALES.push("it");'],
    ["indexed assignment", 'LOCALES[6] = "it";'],
  ])("rejects a later LOCALES %s", (_name, bypass) => {
    const source = [validJsDeclaration, bypass, ""].join("\n");
    expect(() =>
      parseJsLocales(source, "scripts/s1-cluster-check.mjs"),
    ).toThrow(/scripts\/s1-cluster-check\.mjs:2.*LOCALES/);
  });

  it("rejects a multiline LOCALES push mutation", () => {
    const source = [validJsDeclaration, "LOCALES", '  .push("it");', ""].join(
      "\n",
    );
    expect(() =>
      parseJsLocales(source, "scripts/s1-cluster-check.mjs"),
    ).toThrow(/scripts\/s1-cluster-check\.mjs:2.*LOCALES/);
  });

  it("rejects a bracket-property LOCALES mutation", () => {
    const source = [validJsDeclaration, 'LOCALES["push"]("it");', ""].join(
      "\n",
    );
    expect(() =>
      parseJsLocales(source, "scripts/s1-cluster-check.mjs"),
    ).toThrow(/scripts\/s1-cluster-check\.mjs:2.*LOCALES/);
  });

  it("rejects a prefix-decrement LOCALES mutation", () => {
    const source = [validJsDeclaration, "--LOCALES.length;", ""].join("\n");
    expect(() =>
      parseJsLocales(source, "scripts/s1-cluster-check.mjs"),
    ).toThrow(/scripts\/s1-cluster-check\.mjs:2.*LOCALES/);
  });

  it("rejects a map-callback array mutation", () => {
    const source = [
      validJsDeclaration,
      "LOCALES.map((x, i, a) => a.pop());",
      "",
    ].join("\n");
    expect(() =>
      parseJsLocales(source, "scripts/s1-cluster-check.mjs"),
    ).toThrow(/scripts\/s1-cluster-check\.mjs:2.*LOCALES/);
  });

  it("rejects a template-interpolation LOCALES mutation", () => {
    const source = [
      validJsDeclaration,
      "const x = `${LOCALES.pop()}`;",
      "",
    ].join("\n");
    expect(() =>
      parseJsLocales(source, "scripts/s1-cluster-check.mjs"),
    ).toThrow(/scripts\/s1-cluster-check\.mjs:2.*LOCALES/);
  });

  it("ignores LOCALES text inside a JS string literal", () => {
    const source = [
      validJsDeclaration,
      'const note = "LOCALES.push(";',
      "",
    ].join("\n");
    expect(parseJsLocales(source, "scripts/s1-cluster-check.mjs")).toEqual([
      "en",
      "pt-BR",
      "es",
      "fr",
      "nl",
      "de",
    ]);
  });

  it("ignores a JS block-commented OG_LOCALES block", () => {
    const source = [
      "/*",
      "const OG_LOCALES = {",
      '  en: "en_US",',
      '  "pt-BR": "pt_BR",',
      '  es: "es_ES",',
      '  fr: "fr_FR",',
      '  nl: "nl_NL",',
      '  de: "de_DE",',
      "};",
      "*/",
      "const OG_LOCALES = {",
      '  en: "en_GB",',
      '  "pt-BR": "pt_BR",',
      '  es: "es_ES",',
      '  fr: "fr_FR",',
      '  nl: "nl_NL",',
      '  de: "de_DE",',
      "};",
      "",
    ].join("\n");
    expect(parseOgLocales(source, "scripts/s1-cluster-check.mjs")).toEqual({
      en: "en_GB",
      "pt-BR": "pt_BR",
      es: "es_ES",
      fr: "fr_FR",
      nl: "nl_NL",
      de: "de_DE",
    });
  });

  // A later write to OG_LOCALES must be reported by file and line, never
  // silently ignored while the script would use the mutated value.
  const validOgDeclaration = [
    "const OG_LOCALES = {",
    '  en: "en_US",',
    '  "pt-BR": "pt_BR",',
    '  es: "es_ES",',
    '  fr: "fr_FR",',
    '  nl: "nl_NL",',
    '  de: "de_DE",',
    "};",
  ].join("\n");

  it.each([
    ["property assignment", 'OG_LOCALES.en = "en_GB";'],
    ["bracket assignment", 'OG_LOCALES["en"] = "en_GB";'],
  ])("rejects a later OG_LOCALES %s", (_name, bypass) => {
    const source = [validOgDeclaration, bypass, ""].join("\n");
    expect(() =>
      parseOgLocales(source, "scripts/s1-cluster-check.mjs"),
    ).toThrow(/scripts\/s1-cluster-check\.mjs:9.*OG_LOCALES/);
  });

  it("rejects a multiline OG_LOCALES property assignment", () => {
    const source = [
      validOgDeclaration,
      "OG_LOCALES.en",
      '  = "en_GB";',
      "",
    ].join("\n");
    expect(() =>
      parseOgLocales(source, "scripts/s1-cluster-check.mjs"),
    ).toThrow(/scripts\/s1-cluster-check\.mjs:9.*OG_LOCALES/);
  });

  it("rejects a Reflect.deleteProperty mutation of OG_LOCALES", () => {
    const source = [
      validOgDeclaration,
      'Reflect.deleteProperty(OG_LOCALES, "en");',
      "",
    ].join("\n");
    expect(() =>
      parseOgLocales(source, "scripts/s1-cluster-check.mjs"),
    ).toThrow(/scripts\/s1-cluster-check\.mjs:9.*OG_LOCALES/);
  });

  it("rejects a Reflect.set mutation of OG_LOCALES", () => {
    const source = [
      validOgDeclaration,
      'Reflect.set(OG_LOCALES, "en", "en_GB");',
      "",
    ].join("\n");
    expect(() =>
      parseOgLocales(source, "scripts/s1-cluster-check.mjs"),
    ).toThrow(/scripts\/s1-cluster-check\.mjs:9.*OG_LOCALES/);
  });

  it("rejects an OG_LOCALES bracket-property method mutation", () => {
    const source = [
      validOgDeclaration,
      'OG_LOCALES["__defineGetter__"]("en", () => "x");',
      "",
    ].join("\n");
    expect(() =>
      parseOgLocales(source, "scripts/s1-cluster-check.mjs"),
    ).toThrow(/scripts\/s1-cluster-check\.mjs:9.*OG_LOCALES/);
  });

  it("rejects a delete of an OG_LOCALES entry", () => {
    const source = [validOgDeclaration, "delete OG_LOCALES[key];", ""].join(
      "\n",
    );
    expect(() =>
      parseOgLocales(source, "scripts/s1-cluster-check.mjs"),
    ).toThrow(/scripts\/s1-cluster-check\.mjs:9.*OG_LOCALES/);
  });

  it("rejects a template-interpolation OG_LOCALES mutation", () => {
    const source = [
      validOgDeclaration,
      'const x = `${OG_LOCALES.en = "x"}`;',
      "",
    ].join("\n");
    expect(() =>
      parseOgLocales(source, "scripts/s1-cluster-check.mjs"),
    ).toThrow(/scripts\/s1-cluster-check\.mjs:9.*OG_LOCALES/);
  });

  it("rejects a parenthesized OG_LOCALES assignment", () => {
    const source = [
      validOgDeclaration,
      'const key = "en"; (OG_LOCALES[key]) = "en_GB";',
      "",
    ].join("\n");
    expect(() =>
      parseOgLocales(source, "scripts/s1-cluster-check.mjs"),
    ).toThrow(/scripts\/s1-cluster-check\.mjs:9.*OG_LOCALES/);
  });

  it("rejects a nested parenthesized OG_LOCALES assignment", () => {
    const source = [
      validOgDeclaration,
      'const key = "en"; ((OG_LOCALES[key]) ) = "en_GB";',
      "",
    ].join("\n");
    expect(() =>
      parseOgLocales(source, "scripts/s1-cluster-check.mjs"),
    ).toThrow(/scripts\/s1-cluster-check\.mjs:9.*OG_LOCALES/);
  });

  it("ignores OG_LOCALES text inside a JS string literal", () => {
    const source = [
      validOgDeclaration,
      'const note = "OG_LOCALES.en =";',
      "",
    ].join("\n");
    expect(parseOgLocales(source, "scripts/s1-cluster-check.mjs")).toEqual({
      en: "en_US",
      "pt-BR": "pt_BR",
      es: "es_ES",
      fr: "fr_FR",
      nl: "nl_NL",
      de: "de_DE",
    });
  });

  // The Bash guard must not read the checkout: its `exit` stub turns S1's
  // failures into a no-op, so a run walking the real apps/app/dist cannot fail
  // and its result says nothing about the code under test. The source runs with
  // the S1 script's root as cwd, so a checkout-only file must not be visible.
  it("runs Bash against a disposable tree, not the checkout", () => {
    const source = [
      validDeclaration,
      'if [ -f pnpm-lock.yaml ]; then LOCALES=("checkout"); fi',
      "",
    ].join("\n");
    expect(executeBashLocales(source)).toEqual([...UI_LOCALES]);
  });

  // S1's own validation must be able to fail: with `exit` stubbed to success,
  // a page check that calls fail() would otherwise return LOCALES as if the
  // export were valid, and the guard would pass on a broken page.
  it("fails when the S1 script rejects the export", () => {
    expect(() =>
      executeBashLocales(readScript(S1_ASSERT), "cotijuba", {
        brokenPage: true,
      }),
    ).toThrow(/FAIL/);
  });

  // The static parser reads the source; the guard must also compare what Bash
  // and Node actually execute, so a write it cannot follow still fails.
  it("uses executed Bash values when a quoted read modifies LOCALES", () => {
    const source = [validDeclaration, 'read -r LOC"ALES" <<< it', ""].join(
      "\n",
    );
    expect(executeBashLocales(source)).toEqual([
      "it",
      "pt-BR",
      "es",
      "fr",
      "nl",
      "de",
    ]);
  });

  it("uses executed JS values when a length assignment changes LOCALES", () => {
    const source = [validJsDeclaration, "(LOCALES.length) = 1;", ""].join("\n");
    expect(executeJsGlobals(source).LOCALES).toEqual(["en"]);
  });

  it("rejects a parenthesized LOCALES length assignment", () => {
    const source = [validJsDeclaration, "(LOCALES.length) = 1;", ""].join("\n");
    expect(() =>
      parseJsLocales(source, "scripts/s1-cluster-check.mjs"),
    ).toThrow(/scripts\/s1-cluster-check\.mjs:2.*LOCALES/);
  });

  // Whitespace between the closing parentheses hides nothing from JS:
  // `((LOCALES.length) ) = 1` still truncates the array.
  it("rejects a nested parenthesized LOCALES length assignment", () => {
    const source = [validJsDeclaration, "((LOCALES.length) ) = 1;", ""].join(
      "\n",
    );
    expect(() =>
      parseJsLocales(source, "scripts/s1-cluster-check.mjs"),
    ).toThrow(/scripts\/s1-cluster-check\.mjs:2.*LOCALES/);
  });

  // The guard reads a real file: an empty export HTML makes readFileSync
  // return "", so the guarded assignment is skipped and the check passes for
  // the wrong reason. The fixture must hold content for it to run.
  it("executes JS with nonempty export HTML so the guarded assignment runs", () => {
    const source = [
      validJsDeclaration,
      "const distDir = process.argv[2];",
      'if (readFileSync(join(distDir, "index.html"), "utf8")) (LOCALES.length) = 1;',
      "",
    ].join("\n");
    expect(executeJsGlobals(source).LOCALES).toEqual(["en"]);
  });

  // The runner must hand the module the real process environment, like Node
  // does: an empty stub makes a guard on process.env.PATH skip its write and
  // the check passes for the wrong reason.
  it("executes JS with the real process environment", () => {
    const source = [
      validJsDeclaration,
      "if (process.env.PATH) (LOCALES.length) = 1;",
      "",
    ].join("\n");
    expect(executeJsGlobals(source).LOCALES).toEqual(["en"]);
  });

  it("executes a JS module with a multiline import", () => {
    const source = [
      "import {",
      "  join,",
      '} from "node:path";',
      validJsDeclaration,
      "",
    ].join("\n");
    expect(executeJsGlobals(source).LOCALES).toEqual([
      "en",
      "pt-BR",
      "es",
      "fr",
      "nl",
      "de",
    ]);
  });

  // The runner must use the real filesystem, like Node does, so a guard on an
  // existing path still runs; and a unicode escape must not hide the write
  // from the static parser, which would otherwise accept it as a read.
  const escapedWriteSource = [
    validJsDeclaration,
    "if (existsSync(process.argv[2])) L\\u004fCALES.length = 1",
    "",
  ].join("\n");

  it("executes JS with a real filesystem so the escaped length assignment applies", () => {
    expect(executeJsGlobals(escapedWriteSource).LOCALES).toEqual(["en"]);
  });

  it("rejects a unicode-escaped JS write to LOCALES", () => {
    expect(() =>
      parseJsLocales(escapedWriteSource, "scripts/s1-cluster-check.mjs"),
    ).toThrow(/scripts\/s1-cluster-check\.mjs:2.*LOCALES/);
  });

  it("uses executed JS values when destructuring changes OG_LOCALES", () => {
    const source = [
      validOgDeclaration,
      'const key = "en";',
      '[OG_LOCALES[key]] = ["en_GB"];',
    ].join("\n");
    expect(executeJsGlobals(source).OG_LOCALES).toEqual({
      en: "en_GB",
      "pt-BR": "pt_BR",
      es: "es_ES",
      fr: "fr_FR",
      nl: "nl_NL",
      de: "de_DE",
    });
  });

  // A destination-specific guard must be evaluated against the destination
  // under test, not the temp fixture path: when it matches,
  // `[LOCALES.length, OG_LOCALES[key]] = [1, "en_GB"]` writes both globals.
  // The static parsers must reject that destructuring write on line 11.
  it("rejects destination-specific destructuring writes to LOCALES and OG_LOCALES", () => {
    const source = [
      validJsDeclaration,
      validOgDeclaration,
      'const key = "en";',
      'if (process.argv[3].endsWith("serra")) [LOCALES.length, OG_LOCALES[key]] = [1, "en_GB"];',
      "",
    ].join("\n");
    expect(() =>
      parseJsLocales(source, "scripts/s1-cluster-check.mjs"),
    ).toThrow(/scripts\/s1-cluster-check\.mjs:11.*LOCALES/);
    expect(() =>
      parseOgLocales(source, "scripts/s1-cluster-check.mjs"),
    ).toThrow(/scripts\/s1-cluster-check\.mjs:11.*OG_LOCALES/);
    const executed = executeJsGlobals(source, "serra");
    expect(executed.LOCALES).toEqual(["en"]);
    expect(executed.OG_LOCALES).toEqual({
      en: "en_GB",
      "pt-BR": "pt_BR",
      es: "es_ES",
      fr: "fr_FR",
      nl: "nl_NL",
      de: "de_DE",
    });
  });

  // A top-level default in one destructuring element must not turn a later
  // element into a read: `[x = 0, LOCALES.length, OG_LOCALES[key]] = ...`
  // still writes LOCALES and OG_LOCALES.
  it("rejects destructuring writes after a sibling default", () => {
    const source = [
      validJsDeclaration,
      validOgDeclaration,
      'let x = 0; const key = "en";',
      '[x = 0, LOCALES.length, OG_LOCALES[key]] = [0, 1, "en_GB"];',
      "",
    ].join("\n");
    expect(() =>
      parseJsLocales(source, "scripts/s1-cluster-check.mjs"),
    ).toThrow(/scripts\/s1-cluster-check\.mjs:11.*LOCALES/);
    expect(() =>
      parseOgLocales(source, "scripts/s1-cluster-check.mjs"),
    ).toThrow(/scripts\/s1-cluster-check\.mjs:11.*OG_LOCALES/);
    const executed = executeJsGlobals(source);
    expect(executed.LOCALES).toEqual(["en"]);
    expect(executed.OG_LOCALES).toEqual({
      en: "en_GB",
      "pt-BR": "pt_BR",
      es: "es_ES",
      fr: "fr_FR",
      nl: "nl_NL",
      de: "de_DE",
    });
  });

  // A sourced script sees the wrapper's positional parameters. The wrapper
  // must pass the real default destination (cotijuba), not the temp file path.
  it("executes Bash with its default destination argument", () => {
    const source = [
      validDeclaration,
      'DEST="${1:-cotijuba}"',
      "name=LOCA; name+=LES",
      'if [[ "$DEST" == cotijuba ]]; then : "$(( ${name}[5]=0 ))"; fi',
      "",
    ].join("\n");
    expect(executeBashLocales(source)).toEqual([
      "en",
      "pt-BR",
      "es",
      "fr",
      "nl",
      "0",
    ]);
  });

  // An explicit destination must reach the sourced script's positional
  // parameters: the serra branch only runs when $1 is serra.
  it("executes Bash with an explicit destination argument", () => {
    const source = [
      validDeclaration,
      'DEST="${1:-cotijuba}"',
      'if [[ "$DEST" == serra ]]; then read -r "LOCALES" <<< it; fi',
      "",
    ].join("\n");
    expect(executeBashLocales(source, "serra")).toEqual([
      "it",
      "pt-BR",
      "es",
      "fr",
      "nl",
      "de",
    ]);
  });

  // A sourced script must see its own path in $0, not the wrapper's `bash`:
  // `cd "$(dirname "$0")/.."` has to land on the repo root for the fixture
  // lookup to succeed.
  it("sources Bash with the real script path as $0", () => {
    const source = [
      validDeclaration,
      'cd "$(dirname "$0")/.."',
      'DEST="${1:-cotijuba}"',
      'FIXTURE="packages/fixtures/$DEST/places.json"',
      'if [[ -f "$FIXTURE" ]]; then read -r "LOCALES" <<< it; fi',
      "",
    ].join("\n");
    expect(executeBashLocales(source)).toEqual([
      "it",
      "pt-BR",
      "es",
      "fr",
      "nl",
      "de",
    ]);
  });

  it("accepts the name inside a quoted string beside the declaration", () => {
    const source = [validDeclaration, 'note="LOCALES"', ""].join("\n");
    expect(parseBashLocales(source, "scripts/s1-assert.sh")).toEqual([
      "en",
      "pt-BR",
      "es",
      "fr",
      "nl",
      "de",
    ]);
  });

  it("ignores the LOCALES name inside Bash string literals", () => {
    const source = [
      validDeclaration,
      'note="LOCALES"',
      "other='LOCALES'",
      "",
    ].join("\n");
    expect(parseBashLocales(source, "scripts/s1-assert.sh")).toEqual([
      "en",
      "pt-BR",
      "es",
      "fr",
      "nl",
      "de",
    ]);
  });

  it("executes a Bash multiline quoted string without a false duplicate", () => {
    const source = [
      validDeclaration,
      'printf "%s\\n" "LOCALES=(it)',
      'LOCALES=(de)" >/dev/null',
      "",
    ].join("\n");
    expect(executeBashLocales(source)).toEqual([
      "en",
      "pt-BR",
      "es",
      "fr",
      "nl",
      "de",
    ]);
  });

  it("parses a Bash multiline quoted string without a false duplicate", () => {
    const source = [
      validDeclaration,
      'printf "%s\\n" "LOCALES=(it)',
      'LOCALES=(de)" >/dev/null',
      "",
    ].join("\n");
    expect(parseBashLocales(source, "scripts/s1-assert.sh")).toEqual([
      "en",
      "pt-BR",
      "es",
      "fr",
      "nl",
      "de",
    ]);
  });

  // A multiline quoted string before the declaration must not shift the
  // masked view off the declaration's line: masking keeps the newlines, so
  // the declaration still parses.
  it("parses a Bash single-quoted multiline string before the declaration", () => {
    const source = ["note='first", "LOCALES=(de)'", validDeclaration, ""].join(
      "\n",
    );
    expect(parseBashLocales(source, "scripts/s1-assert.sh")).toEqual([
      "en",
      "pt-BR",
      "es",
      "fr",
      "nl",
      "de",
    ]);
  });

  it("parses a Bash escaped newline inside a double-quoted string before the declaration", () => {
    const source = [
      'note="first\\',
      'LOCALES=(de)"',
      validDeclaration,
      "",
    ].join("\n");
    expect(parseBashLocales(source, "scripts/s1-assert.sh")).toEqual([
      "en",
      "pt-BR",
      "es",
      "fr",
      "nl",
      "de",
    ]);
  });

  // A command name inside a quoted string is data, not a command: the
  // fail-closed indirection scan must read the masked view, not the raw text.
  it("ignores a Bash command name inside a multiline quoted string", () => {
    const source = ["note='first", "unset LOCALES'", validDeclaration, ""].join(
      "\n",
    );
    expect(parseBashLocales(source, "scripts/s1-assert.sh")).toEqual([
      "en",
      "pt-BR",
      "es",
      "fr",
      "nl",
      "de",
    ]);
  });

  it("ignores Bash command names inside quoted arguments", () => {
    const source = [
      validDeclaration,
      'echo "mapfile eval read -a X printf -v Y source ./z"',
      "",
    ].join("\n");
    expect(parseBashLocales(source, "scripts/s1-assert.sh")).toEqual([
      "en",
      "pt-BR",
      "es",
      "fr",
      "nl",
      "de",
    ]);
  });

  // A quoted command word is still a command: `'mapfile' -t 'LOCALES'` writes
  // LOCALES even though the masked scan cannot see either word.
  it("rejects a quoted Bash command word that writes LOCALES", () => {
    const source = [
      validDeclaration,
      'DEST="serra"',
      "if [[ $DEST == serra ]]; then 'mapfile' -t 'LOCALES' <<< en; fi",
      "",
    ].join("\n");
    expect(() => parseBashLocales(source, "scripts/s1-assert.sh")).toThrow(
      /scripts\/s1-assert\.sh:3.*LOCALES/,
    );
    expect(executeBashLocales(source)).toEqual(["en"]);
  });

  // `command -- 'mapfile' ...` runs mapfile: `--` ends the wrapper's options,
  // so the quoted word after it is the command, not an argument. The static
  // parser must name line 3, and because the slug loop really runs, Bash
  // execution must show the write too.
  it("rejects wrapper-option quoted Bash commands inside a slug loop", () => {
    const source = [
      validDeclaration,
      "slugs=$(node -e 'console.log(\"slug\")')",
      "for slug in $slugs; do command -- 'mapfile' -t 'LOCALES' <<< en; done",
      "",
    ].join("\n");
    expect(() => parseBashLocales(source, "scripts/s1-assert.sh")).toThrow(
      /scripts\/s1-assert\.sh:3.*LOCALES/,
    );
    for (const destination of ["cotijuba", "serra"]) {
      expect(executeBashLocales(source, destination)).toEqual(["en"]);
    }
  });

  // A `-v` that is printf data, not an option: after a format string it is an
  // argument, and `printf -- '-v'` ends the options explicitly. Neither writes
  // LOCALES.
  it("allows printf format arguments that look like -v", () => {
    const source = [
      validDeclaration,
      "printf '%s\\n' '-v'",
      "printf -- '-v'",
      "",
    ].join("\n");
    expect(parseBashLocales(source, "scripts/s1-assert.sh")).toEqual([
      "en",
      "pt-BR",
      "es",
      "fr",
      "nl",
      "de",
    ]);
  });

  // `-v` attached to its quoted target is still printf's write option: Bash
  // reads `-v'LOCALES[0]'` as `-vLOCALES[0]` and sets element 0, but a check
  // that only matches the bare option word misses it.
  it("rejects printf -v with an attached quoted target", () => {
    const source = [validDeclaration, "printf -v'LOCALES[0]' %s it", ""].join(
      "\n",
    );
    expect(() => parseBashLocales(source, "scripts/s1-assert.sh")).toThrow(
      /scripts\/s1-assert\.sh:2.*LOCALES/,
    );
    expect(executeBashLocales(source)).toEqual([
      "it",
      "pt-BR",
      "es",
      "fr",
      "nl",
      "de",
    ]);
  });

  // `command -v`/`-V` only ask whether a command exists: the queried word is
  // data, not an executed command, so a mapfile/readarray query is not an
  // array write.
  it("allows command -v availability queries", () => {
    const source = [
      validDeclaration,
      "command -v mapfile >/dev/null",
      "command -V readarray >/dev/null",
      "",
    ].join("\n");
    expect(parseBashLocales(source, "scripts/s1-assert.sh")).toEqual([
      "en",
      "pt-BR",
      "es",
      "fr",
      "nl",
      "de",
    ]);
  });

  it("allows combined command lookup options", () => {
    const source = [
      validDeclaration,
      "command -pv mapfile >/dev/null",
      "command -pV readarray >/dev/null",
      "",
    ].join("\n");
    expect(parseBashLocales(source, "scripts/s1-assert.sh")).toEqual([
      "en",
      "pt-BR",
      "es",
      "fr",
      "nl",
      "de",
    ]);
  });
});
