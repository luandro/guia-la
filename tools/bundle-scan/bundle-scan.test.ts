import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it } from "vitest";

/**
 * CLI contract for `node tools/bundle-scan/bundle-scan.mjs [dir]` (Phase 04,
 * PR 04-5). Runs the real script against temp fixture directories:
 * exit 0 + the OK line for a clean bundle, exit 1 naming the file and rule
 * for a canary (without echoing the value), exit 2 for a missing directory
 * or an empty one, exit 1 for a shipped source map.
 *
 * The canary is assembled from fragments so this file never contains a
 * secret-shaped literal.
 */

const here = dirname(fileURLToPath(import.meta.url));
const CLI = join(here, "bundle-scan.mjs");
const CANARY = ["GUIALA", "_CANARY_", "Q".repeat(16)].join("");

const dirs: string[] = [];

function makeBundle(files: Record<string, string | Uint8Array>): string {
  const dir = mkdtempSync(join(tmpdir(), "bundle-scan-"));
  dirs.push(dir);
  for (const [relPath, content] of Object.entries(files)) {
    const path = join(dir, relPath);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }
  return dir;
}

function runCli(dir: string, extraArgs: string[] = []) {
  const result = spawnSync(process.execPath, [CLI, dir, ...extraArgs], {
    encoding: "utf8",
  });
  return { status: result.status, out: result.stdout, err: result.stderr };
}

afterEach(() => {
  while (dirs.length > 0) {
    const dir = dirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("bundle-scan CLI", () => {
  it("exits 0 and prints the OK line for a clean bundle", () => {
    const dir = makeBundle({
      "index.html": '<div id="root"></div>',
      "_expo/static/js/web/a.js": "console.log('task-list');",
      "assets/font.js": "export default 'data:font/woff2;base64,d09GMgAB';",
    });
    const { status, out } = runCli(dir);
    expect(status).toBe(0);
    expect(out).toContain("bundle-scan: OK — 0 findings across 3 file(s)");
    expect(out).not.toContain("GUIALA");
  });

  it("exits 1 naming the relative file and rule, never the value", () => {
    const dir = makeBundle({
      "_expo/static/js/web/a.js": `globalThis.__k="${CANARY}";`,
      "_expo/static/js/web/b.js": "console.log('clean');",
    });
    const { status, out } = runCli(dir);
    expect(status).toBe(1);
    expect(out).toContain("_expo/static/js/web/a.js:1:17 guiala-canary");
    expect(out).toContain("bundle-scan: FAIL");
    expect(out).not.toContain(CANARY);
    expect(out).not.toContain(CANARY.slice(14));
  });

  it("exits 1 when a source map ships", () => {
    const dir = makeBundle({
      "_expo/static/js/web/a.js": "console.log(1);",
      "_expo/static/js/web/a.js.map": "{}",
    });
    const { status, out } = runCli(dir);
    expect(status).toBe(1);
    expect(out).toContain("_expo/static/js/web/a.js.map");
    expect(out.toLowerCase()).toContain("source map");
  });

  it("scans extensionless text files and names the leak", () => {
    const dir = makeBundle({
      ".well-known/apple-app-site-association": `{"applinks":["${CANARY}"]}`,
      "data/places.csv": "name,city\nGuia,Cotijuba\n",
      "notes.md": "# notes\n",
    });
    const { status, out } = runCli(dir);
    expect(status).toBe(1);
    expect(out).toContain(".well-known/apple-app-site-association:1:");
    expect(out).toContain("guiala-canary");
    expect(out).not.toContain(CANARY);
  });

  it("exits 1 when a .env file ships", () => {
    const dir = makeBundle({
      "index.html": "<div></div>",
      ".env": "SOME_KEY=value\n",
    });
    const { status, out } = runCli(dir);
    expect(status).toBe(1);
    expect(out).toContain(".env forbidden-file");
  });

  it("exits 2 when every file is binary", () => {
    const dir = makeBundle({
      "assets/font.woff2": "\u0000binary-font",
      "assets/icon.png": "\u0000\u0000binary-icon",
    });
    const { status, err } = runCli(dir);
    expect(status).toBe(2);
    expect(err).toContain("no text files");
  });

  it("counts binaries separately from scanned text files", () => {
    const dir = makeBundle({
      "index.html": "<div></div>",
      "assets/font.woff2": "\u0000binary-font",
    });
    const { status, out } = runCli(dir);
    expect(status).toBe(0);
    expect(out).toContain("across 1 file(s)");
    expect(out).toContain("1 binary file(s)");
  });

  it("scans a UTF-16LE file (FF FE BOM) and names it on a finding", () => {
    const dir = makeBundle({
      "utf16/le.js": Buffer.concat([
        Buffer.from([0xff, 0xfe]),
        Buffer.from(`t="${CANARY}";`, "utf16le"),
      ]),
      "clean.js": "console.log('clean');",
    });
    const { status, out } = runCli(dir);
    expect(status).toBe(1);
    expect(out).toContain("utf16/le.js:1:4 guiala-canary");
    expect(out).not.toContain(CANARY);
    expect(out).not.toContain(CANARY.slice(14));
  });

  it("scans a UTF-16BE file (FE FF BOM) and names it on a finding", () => {
    const dir = makeBundle({
      "utf16/be.js": Buffer.concat([
        Buffer.from([0xfe, 0xff]),
        Buffer.from(`t="${CANARY}";`, "utf16le").swap16(),
      ]),
      "clean.js": "console.log('clean');",
    });
    const { status, out } = runCli(dir);
    expect(status).toBe(1);
    expect(out).toContain("utf16/be.js:1:4 guiala-canary");
    expect(out).not.toContain(CANARY);
  });

  it("keeps a NUL-containing file without a BOM binary", () => {
    const dir = makeBundle({
      "assets/blob.bin": Buffer.concat([
        Buffer.from("bin\u0000"),
        Buffer.from(CANARY),
      ]),
      "index.html": "<div></div>",
    });
    const { status, out } = runCli(dir);
    expect(status).toBe(0);
    expect(out).toContain("1 binary file(s)");
    expect(out).not.toContain(CANARY);
  });

  it("reports a secret env value loaded from the app dotenv files", () => {
    const envDir = mkdtempSync(join(tmpdir(), "bundle-env-"));
    dirs.push(envDir);
    const value = ["db-password-", "from-dotenv-", "9f3a2b"].join("");
    writeFileSync(
      join(envDir, ".env.production"),
      `DATABASE_PASSWORD=${value}\n`,
    );
    const dir = makeBundle({ "bundle.js": `globalThis.p="${value}";` });
    const { status, out } = runCli(dir, ["--env-dir", envDir]);
    expect(status).toBe(1);
    expect(out).toContain("bundle.js:1:15 env:DATABASE_PASSWORD");
    expect(out).not.toContain(value);
  });

  it("exits 2 when the directory is missing", () => {
    const missing = join(tmpdir(), `bundle-scan-missing-${process.pid}`);
    const { status, err } = runCli(missing);
    expect(status).toBe(2);
    expect(err).toContain("bundle-scan:");
    expect(err).toContain("not found");
  });

  it("exits 2 when the directory holds no files", () => {
    const dir = makeBundle({});
    const { status, err } = runCli(dir);
    expect(status).toBe(2);
    expect(err).toContain("no files");
  });
});
