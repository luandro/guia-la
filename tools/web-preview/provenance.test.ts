import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  appendFileSync,
  chmodSync,
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  artifactName,
  buildRecord,
  main,
  PROFILE,
  recordArtifactName,
  SUMS_FILE,
  verifyChecksums,
  writeChecksums,
  writeRecord,
} from "./provenance.mjs";

/**
 * Web preview provenance (Phase 04, PR 04-4).
 *
 * The export artifact is named after the commit, SHA256SUMS lists every file
 * it holds (hidden files included), the deploy verifies it, and the
 * live-commit record names what was deployed. The record tool never prints or
 * writes an env value it did not validate.
 */

const SHA = "0123456789abcdef0123456789abcdef01234567";
const OTHER_SHA = "fedcba9876543210fedcba9876543210fedcba98";
const URL = "https://pr-12.guia-la-preview.workers.dev";
const REPO = "owner/guia.la";
const ARTIFACT_DIGEST = "a".repeat(64);
const SUMS_DIGEST = "b".repeat(64);
const tempDirs: string[] = [];
const stdout: string[] = [];

beforeEach(() => {
  stdout.length = 0;
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    stdout.push(String(chunk));
    return true;
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { force: true, recursive: true });
  }
});

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function writeDistFile(dist: string, path: string, content: string): void {
  mkdirSync(join(dist, dirname(path)), { recursive: true });
  writeFileSync(join(dist, path), content);
}

function makeDist(files: Record<string, string> = {}): string {
  const dist = tempDir("web-preview-provenance-");
  for (const [path, content] of Object.entries({
    "index.html": "<html></html>",
    ...files,
  })) {
    writeDistFile(dist, path, content);
  }
  return dist;
}

/** A dist stamped with `sha` and checksummed: what the deploy job downloads. */
function stampedDist(files: Record<string, string> = {}, sha = SHA): string {
  const dist = makeDist(files);
  writeFileSync(
    join(dist, "live-commit.json"),
    JSON.stringify({ commit: sha }),
  );
  writeChecksums(dist);
  return dist;
}

function sumsPaths(dist: string): string[] {
  return readFileSync(join(dist, SUMS_FILE), "utf8")
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => line.slice(66));
}

/** A dist root spelled so its ".." crosses a symlink. */
function aliasDotDotRoot(): string {
  const root = tempDir("web-preview-alias-");
  const dist = join(root, "dist");
  writeDistFile(dist, "index.html", "<html></html>");
  writeFileSync(
    join(dist, "live-commit.json"),
    JSON.stringify({ commit: SHA }),
  );
  writeChecksums(dist);
  mkdirSync(join(root, "other", "sub"), { recursive: true });
  mkdirSync(join(root, "other", "dist"));
  writeFileSync(join(root, "other", "dist", "other.txt"), "other\n");
  symlinkSync(join(root, "other", "sub"), join(root, "alias"));
  // Concatenated because join collapses "..".
  return `${root}/alias/../dist`;
}

/** The record env and its files; CLOUDFLARE_API_TOKEN is a dummy, not real. */
function recordEnv(dist: string) {
  const SECRET = "dummy-cloudflare-token-not-real";
  const dir = tempDir("web-preview-record-");
  const recordPath = join(dir, "record.json");
  const summary = join(dir, "summary.md");
  const output = join(dir, "output.txt");
  writeFileSync(summary, "");
  writeFileSync(output, "");
  // A deploy-only re-run: attempt 2 writes the record for the artifact
  // that the build of attempt 1 produced.
  const env: Record<string, string> = {
    PR_NUMBER: "12",
    HEAD_SHA: SHA,
    DEPLOYED_URL: URL,
    ARTIFACT_NAME: `web-export-${SHA}-preview-1`,
    ARTIFACT_ID: "7",
    ARTIFACT_DIGEST,
    DIST: dist,
    RECORD_PATH: recordPath,
    GITHUB_REPOSITORY: REPO,
    GITHUB_SERVER_URL: "https://github.com",
    GITHUB_RUN_ID: "42",
    GITHUB_RUN_ATTEMPT: "2",
    BUILD_RUN_ATTEMPT: "1",
    GITHUB_STEP_SUMMARY: summary,
    GITHUB_OUTPUT: output,
    CLOUDFLARE_API_TOKEN: SECRET,
  };
  return { SECRET, dir, recordPath, summary, output, env };
}

describe("artifact names", () => {
  it("uses the preview profile and the SHA256SUMS file name", () => {
    expect(PROFILE).toBe("preview");
    expect(SUMS_FILE).toBe("SHA256SUMS");
  });

  it("names the export per attempt and the live-commit record after the commit", () => {
    expect(artifactName(SHA, 2)).toBe(`web-export-${SHA}-preview-2`);
    expect(artifactName(SHA, "2")).toBe(`web-export-${SHA}-preview-2`);
    expect(recordArtifactName(SHA, "2")).toBe(
      `web-preview-live-commit-${SHA}-preview-2`,
    );
    expect(recordArtifactName(SHA, 2)).toBe(
      `web-preview-live-commit-${SHA}-preview-2`,
    );
  });

  it.each(["0123456789ABCDEF0123456789abcdef01234567", "abc", ""])(
    "names the sha argument without echoing the bad value %j",
    (bad) => {
      let message = "";
      try {
        artifactName(bad, 1);
      } catch (caught) {
        message = caught instanceof Error ? caught.message : String(caught);
      }
      expect(message).toMatch(/sha/);
      expect(message).toMatch(/40 lowercase hex/);
      if (bad !== "") {
        expect(message).not.toContain(bad);
      }
    },
  );

  it.each([0, -1, "x", "1.5"])("rejects the export attempt %j", (attempt) => {
    expect(() => artifactName(SHA, attempt)).toThrow(/attempt/);
  });

  it.each(["", "1.5", "-1", "2a"])("rejects attempt %j", (attempt) => {
    expect(() => recordArtifactName(SHA, attempt)).toThrow(/attempt/);
  });
});

describe("writeChecksums", () => {
  it("writes SHA256SUMS lines as <64 hex>  <path>", () => {
    const dist = makeDist({
      "assets/app.js": "console.log(1);\n",
      "pt-BR/index.html": "<html lang=pt-BR></html>",
    });

    const result = writeChecksums(dist);

    expect(result.path).toBe(join(dist, SUMS_FILE));
    expect(result.files).toBe(3);
    const written = readFileSync(join(dist, SUMS_FILE));
    expect(result.sumsSha256).toBe(
      createHash("sha256").update(written).digest("hex"),
    );
    expect(written.toString("utf8")).toMatch(
      /^[0-9a-f]{64}  assets\/app\.js\n/,
    );
  });

  it("passes sha256sum --check --strict", () => {
    const dist = makeDist({ "assets/app.js": "x\n", "a b/c.txt": "y\n" });
    writeChecksums(dist);

    const check = spawnSync("sha256sum", ["--check", "--strict", SUMS_FILE], {
      cwd: dist,
      encoding: "utf8",
      // SHA256SUMS is locale-independent; the OK/SUCESSO text is not.
      env: { ...process.env, LC_ALL: "C" },
    });

    expect(check.status).toBe(0);
    expect(check.stdout).toContain("index.html: OK");
    expect(check.stderr).toBe("");
  });

  it("sorts lines by path in code-unit order", () => {
    const dist = makeDist({
      "z.txt": "z",
      "a/b.txt": "ab",
      "a.txt": "a",
      "A.txt": "A",
      "a-b.txt": "ab",
    });

    writeChecksums(dist);

    expect(sumsPaths(dist)).toEqual([
      "A.txt",
      "a-b.txt",
      "a.txt",
      "a/b.txt",
      "index.html",
      "z.txt",
    ]);
  });

  it("includes hidden files and directories", () => {
    const dist = makeDist({
      ".well-known/security.txt": "contact",
      "assets/__node_modules/.pnpm/pkg/index.js": "module",
    });

    const result = writeChecksums(dist);

    expect(result.files).toBe(3);
    expect(sumsPaths(dist)).toEqual([
      ".well-known/security.txt",
      "assets/__node_modules/.pnpm/pkg/index.js",
      "index.html",
    ]);
  });

  it("excludes SHA256SUMS from itself, even when one is already there", () => {
    const dist = makeDist();
    writeFileSync(join(dist, SUMS_FILE), "stale content\n");

    const result = writeChecksums(dist);

    expect(result.files).toBe(1);
    expect(readFileSync(join(dist, SUMS_FILE), "utf8")).not.toContain(
      SUMS_FILE,
    );
  });

  it.each(["bad\nname.txt", "bad\rname.txt", "bad\\name.txt"])(
    "throws for the path %j instead of writing an escaped line",
    (name) => {
      const dist = makeDist();
      writeFileSync(join(dist, name), "x");

      expect(() => writeChecksums(dist)).toThrow(/newline|carriage|backslash/i);
      expect(existsSync(join(dist, SUMS_FILE))).toBe(false);
    },
  );

  it("refuses a file name that is not valid UTF-8", () => {
    const dist = makeDist();
    writeFileSync(
      Buffer.concat([
        Buffer.from(`${dist}/`),
        Buffer.from([0xff]),
        Buffer.from(".txt"),
      ]),
      "x",
    );

    expect(() => writeChecksums(dist)).toThrow(/UTF-8/);
  });

  it("throws on a symlink to a file or a directory instead of following it", () => {
    const outside = tempDir("web-preview-outside-");
    writeFileSync(join(outside, "secret.txt"), "secret");
    mkdirSync(join(outside, "dir"));
    for (const target of ["secret.txt", "dir"]) {
      const dist = makeDist();
      symlinkSync(join(outside, target), join(dist, "link"));
      expect(() => writeChecksums(dist)).toThrow(/symlink/i);
    }
  });

  it("refuses a symlinked dist root spelled with a trailing slash", () => {
    const dist = stampedDist();
    const link = join(tempDir("web-preview-link-"), "dist");
    symlinkSync(dist, link);
    // Unreadable, so following the link fails with EACCES when it writes
    // instead of reaching the walk that refuses the root.
    chmodSync(join(dist, SUMS_FILE), 0o000);

    expect(() => writeChecksums(`${link}/`)).toThrow(/symlink/);
  });

  it("refuses a dist root whose .. crosses a symlink", () => {
    expect(() => writeChecksums(aliasDotDotRoot())).toThrow(/ambiguous/);
  });

  it("replaces a SHA256SUMS hard-linked to index.html without changing index.html", () => {
    const dist = stampedDist();
    const index = join(dist, "index.html");
    const original = readFileSync(index, "utf8");
    unlinkSync(join(dist, SUMS_FILE));
    linkSync(index, join(dist, SUMS_FILE));

    writeChecksums(dist);

    expect(readFileSync(index, "utf8")).toBe(original);
    expect(verifyChecksums(dist, SHA).files).toBe(2);
  });

  it.each(["/.", "/./", "/.//."])(
    "refuses a symlinked dist root spelled with %s",
    (suffix) => {
      const dist = stampedDist();
      const link = join(tempDir("web-preview-link-"), "dist");
      symlinkSync(dist, link);
      // Unreadable, so following the link fails with EACCES when it writes
      // instead of reaching the walk that refuses the root.
      chmodSync(join(dist, SUMS_FILE), 0o000);

      expect(() => writeChecksums(`${link}${suffix}`)).toThrow(/symlink/);
    },
  );

  it("refuses a symlinked dist root spelled with a real sub/..", () => {
    const dist = stampedDist();
    mkdirSync(join(dist, "sub"));
    const link = join(tempDir("web-preview-link-"), "dist");
    symlinkSync(dist, link);
    chmodSync(join(dist, SUMS_FILE), 0o000);

    expect(() => writeChecksums(`${link}/sub/..`)).toThrow(/symlink/);
  });

  it("still accepts a real dist root spelled with a trailing dot segment", () => {
    const dist = makeDist();

    const result = writeChecksums(`${dist}/.`);

    expect(result.files).toBe(1);
    expect(existsSync(join(dist, SUMS_FILE))).toBe(true);
  });

  it("refuses a file under a drive-letter directory like C:", () => {
    const dist = makeDist({ "C:/file.txt": "x" });

    expect(() => writeChecksums(dist)).toThrow(/unsafe/i);
    expect(existsSync(join(dist, SUMS_FILE))).toBe(false);
  });

  it("throws when index.html is missing", () => {
    const dist = tempDir("web-preview-no-index-");
    writeFileSync(join(dist, "other.txt"), "x");

    expect(() => writeChecksums(dist)).toThrow(/index\.html/);
  });

  it("throws when index.html is a directory", () => {
    const dist = tempDir("web-preview-dir-index-");
    mkdirSync(join(dist, "index.html"));
    writeFileSync(join(dist, "other.txt"), "x");

    expect(() => writeChecksums(dist)).toThrow(/index\.html.*missing/);
  });

  it("throws when the dist is empty", () => {
    const dist = tempDir("web-preview-empty-");

    expect(() => writeChecksums(dist)).toThrow(/empty/i);
  });

  it("refuses a root-level file named - in SHA256SUMS", () => {
    const dist = makeDist({ "-": "stdin\n" });

    expect(() => writeChecksums(dist)).toThrow(/standard input/);
    expect(existsSync(join(dist, SUMS_FILE))).toBe(false);
  });

  it("still accepts a nested file named sub/-", () => {
    const dist = stampedDist({ "sub/-": "x\n" });

    expect(sumsPaths(dist)).toContain("sub/-");
    expect(verifyChecksums(dist, SHA).files).toBe(3);
  });

  it("throws when the dist does not exist", () => {
    expect(() =>
      writeChecksums(join(tmpdir(), "web-preview-does-not-exist")),
    ).toThrow(/does not exist/);
  });
});

describe("verifyChecksums", () => {
  it("accepts an untouched export and returns its file count and sums digest", () => {
    const dist = stampedDist({ "assets/app.js": "x\n" });
    const sums = readFileSync(join(dist, SUMS_FILE));

    expect(verifyChecksums(dist, SHA)).toEqual({
      files: 3,
      sumsSha256: createHash("sha256").update(sums).digest("hex"),
    });
  });

  it("throws when a file changed after the checksums were written", () => {
    const dist = stampedDist();
    writeFileSync(join(dist, "index.html"), "<html>changed</html>");

    expect(() => verifyChecksums(dist, SHA)).toThrow(/index\.html.*checksum/);
  });

  it("refuses a listed path under a symlinked directory before reading through it", () => {
    const dist = stampedDist({ "sub/x.txt": "x" });
    const outside = tempDir("web-preview-outside-");
    writeFileSync(join(outside, "x.txt"), "outside content");
    rmSync(join(dist, "sub"), { recursive: true, force: true });
    symlinkSync(outside, join(dist, "sub"));

    // The walk must refuse the symlink first: a hash mismatch message
    // would mean the file behind the link was already read.
    expect(() => verifyChecksums(dist, SHA)).toThrow(/sub.*symlink/);
  });

  it("throws when a listed file is missing", () => {
    const dist = stampedDist({ "assets/app.js": "x" });
    unlinkSync(join(dist, "assets/app.js"));

    expect(() => verifyChecksums(dist, SHA)).toThrow(
      /assets\/app\.js.*missing/,
    );
  });

  it("throws when index.html is missing", () => {
    const dist = stampedDist();
    unlinkSync(join(dist, "index.html"));
    const hash = createHash("sha256")
      .update(readFileSync(join(dist, "live-commit.json")))
      .digest("hex");
    writeFileSync(join(dist, SUMS_FILE), `${hash}  live-commit.json\n`);

    expect(() => verifyChecksums(dist, SHA)).toThrow(/index\.html/);
  });

  it("throws when index.html is a directory", () => {
    const dist = stampedDist();
    unlinkSync(join(dist, "index.html"));
    mkdirSync(join(dist, "index.html"));
    const hash = createHash("sha256")
      .update(readFileSync(join(dist, "live-commit.json")))
      .digest("hex");
    writeFileSync(join(dist, SUMS_FILE), `${hash}  live-commit.json\n`);

    expect(() => verifyChecksums(dist, SHA)).toThrow(/index\.html/);
  });

  it("refuses a symlink inside the export named with a newline without a raw newline in the error", () => {
    const dist = stampedDist();
    const target = join(tempDir("web-preview-outside-"), "x.txt");
    writeFileSync(target, "x");
    symlinkSync(target, join(dist, "a\n::warning::spoof"));

    let message = "";
    try {
      verifyChecksums(dist, SHA);
    } catch (caught) {
      message = caught instanceof Error ? caught.message : String(caught);
    }

    expect(message).toMatch(/symlink/);
    expect(message).not.toContain("\n");
  });

  it("refuses a dist root whose .. crosses a symlink", () => {
    expect(() => verifyChecksums(aliasDotDotRoot(), SHA)).toThrow(/ambiguous/);
  });

  it("refuses a file name that is not valid UTF-8", () => {
    const dist = stampedDist();
    // Listed by hand: the writer refuses this name too.
    const name = `${String.fromCodePoint(0xfffd)}.txt`;
    writeFileSync(join(dist, name), "replacement");
    const hash = createHash("sha256").update("replacement").digest("hex");
    appendFileSync(join(dist, SUMS_FILE), `${hash}  ${name}\n`);
    writeFileSync(
      Buffer.concat([
        Buffer.from(`${dist}/`),
        Buffer.from([0xff]),
        Buffer.from(".txt"),
      ]),
      "bad",
    );

    expect(() => verifyChecksums(dist, SHA)).toThrow(/UTF-8/);
  });

  it("throws naming an extra file that SHA256SUMS does not list", () => {
    const dist = stampedDist();
    writeFileSync(join(dist, "extra.txt"), "x");

    expect(() => verifyChecksums(dist, SHA)).toThrow(/extra\.txt.*not listed/);
  });

  it("refuses a root-level file named - listed by hand in SHA256SUMS", () => {
    const dist = makeDist();
    const live = JSON.stringify({ commit: SHA });
    writeFileSync(join(dist, "live-commit.json"), live);
    writeFileSync(join(dist, "-"), "stdin\n");
    const entries: [string, string][] = [
      ["-", "stdin\n"],
      ["index.html", "<html></html>"],
      ["live-commit.json", live],
    ];
    const manifest = entries
      .map(
        ([path, content]) =>
          `${createHash("sha256").update(content).digest("hex")}  ${path}\n`,
      )
      .join("");
    writeFileSync(join(dist, SUMS_FILE), manifest);

    expect(() => verifyChecksums(dist, SHA)).toThrow(/standard input/);
  });

  it("throws on a malformed line", () => {
    const dist = stampedDist();
    appendFileSync(join(dist, SUMS_FILE), "not a checksum line\n");

    expect(() => verifyChecksums(dist, SHA)).toThrow(/malformed/);
  });

  it("throws on a duplicate path", () => {
    const dist = stampedDist();
    const first = readFileSync(join(dist, SUMS_FILE), "utf8").split("\n")[0];
    appendFileSync(join(dist, SUMS_FILE), `${first}\n`);

    expect(() => verifyChecksums(dist, SHA)).toThrow(/twice/);
  });

  it.each(["/etc/passwd", "../escape.txt", "a/../../escape.txt"])(
    "throws on the unsafe path %j",
    (path) => {
      const dist = stampedDist();
      appendFileSync(join(dist, SUMS_FILE), `${"0".repeat(64)}  ${path}\n`);

      expect(() => verifyChecksums(dist, SHA)).toThrow(/unsafe/i);
    },
  );

  it("throws when SHA256SUMS is missing", () => {
    const dist = makeDist();

    expect(() => verifyChecksums(dist, SHA)).toThrow(/SHA256SUMS.*missing/);
  });

  it("refuses a symlinked SHA256SUMS before reading it", () => {
    const dist = stampedDist();
    const manifest = readFileSync(join(dist, SUMS_FILE));
    const outside = tempDir("web-preview-outside-");
    const target = join(outside, SUMS_FILE);
    writeFileSync(target, manifest);
    unlinkSync(join(dist, SUMS_FILE));
    symlinkSync(target, join(dist, SUMS_FILE));
    // The target is a valid manifest of dist, so a read would verify: only
    // the walk can reject the link. Making it unreadable proves the read
    // never happens: an implementation that reads first fails with EACCES.
    chmodSync(target, 0o000);

    expect(() => verifyChecksums(dist, SHA)).toThrow(/symlink/);
  });

  it("refuses a symlinked dist root before reading its SHA256SUMS", () => {
    const dist = stampedDist();
    const link = join(tempDir("web-preview-link-"), "dist");
    symlinkSync(dist, link);
    // Unreadable, so reading through the link fails with EACCES instead of
    // reaching the walk that refuses the root.
    chmodSync(join(dist, SUMS_FILE), 0o000);

    expect(() => verifyChecksums(link, SHA)).toThrow(/symlink/);
  });

  it("refuses a symlinked dist root spelled with a trailing slash before reading", () => {
    const dist = stampedDist();
    const link = join(tempDir("web-preview-link-"), "dist");
    symlinkSync(dist, link);
    // Unreadable, so reading through the link fails with EACCES instead of
    // reaching the walk that refuses the root.
    chmodSync(join(dist, SUMS_FILE), 0o000);

    expect(() => verifyChecksums(`${link}/`, SHA)).toThrow(/symlink/);
  });

  it.each(["/.", "/./", "/.//."])(
    "refuses a symlinked dist root spelled with %s before reading",
    (suffix) => {
      const dist = stampedDist();
      const link = join(tempDir("web-preview-link-"), "dist");
      symlinkSync(dist, link);
      // Unreadable, so reading through the link fails with EACCES instead of
      // reaching the walk that refuses the root.
      chmodSync(join(dist, SUMS_FILE), 0o000);

      expect(() => verifyChecksums(`${link}${suffix}`, SHA)).toThrow(/symlink/);
    },
  );

  it("refuses a symlinked dist root spelled with a real sub/.. before reading", () => {
    const dist = stampedDist();
    mkdirSync(join(dist, "sub"));
    const link = join(tempDir("web-preview-link-"), "dist");
    symlinkSync(dist, link);
    chmodSync(join(dist, SUMS_FILE), 0o000);

    expect(() => verifyChecksums(`${link}/sub/..`, SHA)).toThrow(/symlink/);
  });

  it("still accepts a real dist root spelled with a trailing dot segment", () => {
    const dist = stampedDist();

    expect(verifyChecksums(`${dist}/.`, SHA).files).toBe(2);
  });

  it("refuses a manifest path the writer would refuse before reading it", () => {
    const dist = stampedDist();
    const name = "bad\\name.txt";
    writeFileSync(join(dist, name), "x");
    // Unreadable, so an implementation that hashes it first fails with
    // EACCES instead of the writer's path rule.
    chmodSync(join(dist, name), 0o000);
    const hash = createHash("sha256").update("x").digest("hex");
    appendFileSync(join(dist, SUMS_FILE), `${hash}  ${name}\n`);

    expect(() => verifyChecksums(dist, SHA)).toThrow(
      /cannot be written to SHA256SUMS/,
    );
  });

  it("refuses a FIFO SHA256SUMS instead of blocking on the read", () => {
    const dist = stampedDist();
    const fifo = join(dist, SUMS_FILE);
    unlinkSync(fifo);
    expect(spawnSync("mkfifo", [fifo]).status).toBe(0);
    // A writer so an implementation that reads the FIFO first cannot
    // block this test forever: a blocked synchronous read ignores the
    // vitest timeout. It writes a malformed manifest, so reading first
    // fails with /malformed/ instead of the walk's /not a regular file/.
    const writer = spawn(
      process.execPath,
      [
        "-e",
        `require("node:fs").writeFileSync(${JSON.stringify(fifo)}, "not a manifest\\n")`,
      ],
      { stdio: "ignore" },
    );
    try {
      expect(() => verifyChecksums(dist, SHA)).toThrow(
        /not a regular file|special/,
      );
    } finally {
      writer.kill();
    }
  }, 5000);

  it("throws when live-commit.json names another commit", () => {
    const dist = stampedDist({}, OTHER_SHA);

    expect(() => verifyChecksums(dist, SHA)).toThrow(
      /live-commit\.json names another commit/,
    );
  });

  it("throws when live-commit.json is not valid JSON", () => {
    const dist = stampedDist();
    writeFileSync(join(dist, "live-commit.json"), "not json");
    writeChecksums(dist);

    expect(() => verifyChecksums(dist, SHA)).toThrow(/live-commit\.json.*JSON/);
  });

  it("throws for a bad sha argument", () => {
    const dist = stampedDist();

    expect(() => verifyChecksums(dist, "ABC")).toThrow(/40 lowercase hex/);
  });
});

describe("paths with line or paragraph separators", () => {
  // Built at run time: a literal separator in source is invisible (and a
  // hook may rewrite the escape), so the code point is spelled out.
  const SEPARATORS: [string, string][] = [
    ["U+2028 LINE SEPARATOR", String.fromCodePoint(0x2028)],
    ["U+2029 PARAGRAPH SEPARATOR", String.fromCodePoint(0x2029)],
  ];

  it.each(SEPARATORS)(
    "round-trips a file name with %s through SHA256SUMS",
    (_label, separator) => {
      const name = `sep${separator}name.txt`;
      const dist = stampedDist({ [name]: "x\n" });

      const lines = readFileSync(join(dist, SUMS_FILE), "utf8")
        .split("\n")
        .filter((line) => line !== "");
      expect(lines.filter((line) => line.endsWith(name))).toHaveLength(1);

      // The writer accepted the name, so the verifier must too.
      expect(verifyChecksums(dist, SHA).files).toBe(3);
    },
  );

  it("passes sha256sum --check --strict for a file name with U+2028", () => {
    const name = `sep${String.fromCodePoint(0x2028)}name.txt`;
    const dist = makeDist({ [name]: "x\n" });
    writeChecksums(dist);

    const check = spawnSync("sha256sum", ["--check", "--strict", SUMS_FILE], {
      cwd: dist,
      encoding: "utf8",
      env: { ...process.env, LC_ALL: "C" },
    });

    expect(check.status).toBe(0);
    expect(check.stderr).toBe("");
  });
});

describe("buildRecord", () => {
  const NOW = new Date("2026-12-17T12:34:56.000Z");

  function recordInput(over: Record<string, unknown> = {}) {
    return {
      pr: 12,
      commit: SHA,
      previewUrl: URL,
      artifact: `web-export-${SHA}-preview-2`,
      artifactId: "7",
      artifactDigest: ARTIFACT_DIGEST,
      sumsSha256: SUMS_DIGEST,
      runId: "42",
      runAttempt: "2",
      buildAttempt: "2",
      repository: REPO,
      serverUrl: "https://github.com",
      now: NOW,
      ...over,
    };
  }

  it("builds exactly the record keys and values", () => {
    expect(buildRecord(recordInput())).toEqual({
      schema: 1,
      pr: 12,
      commit: SHA,
      profile: "preview",
      preview_url: URL,
      artifact: `web-export-${SHA}-preview-2`,
      artifact_id: 7,
      artifact_url: `https://github.com/${REPO}/actions/runs/42/artifacts/7`,
      build_attempt: 2,
      artifact_digest: `sha256:${ARTIFACT_DIGEST}`,
      sums_sha256: SUMS_DIGEST,
      run_url: `https://github.com/${REPO}/actions/runs/42`,
      run_attempt: 2,
      recorded_at: "2026-12-17T12:34:56.000Z",
    });
  });

  it("keeps the build attempt when a deploy-only rerun reuses the build artifact", () => {
    const record = buildRecord(
      recordInput({
        runAttempt: "2",
        buildAttempt: "1",
        artifact: `web-export-${SHA}-preview-1`,
      }),
    );

    expect(record.build_attempt).toBe(1);
    expect(record.run_attempt).toBe(2);
    expect(record.artifact).toBe(`web-export-${SHA}-preview-1`);
  });

  it("normalizes the artifact id", () => {
    expect(buildRecord(recordInput({ artifactId: 7 })).artifact_id).toBe(7);
  });

  it("normalizes the artifact digest to the sha256: form", () => {
    expect(
      buildRecord(recordInput({ artifactDigest: `sha256:${ARTIFACT_DIGEST}` }))
        .artifact_digest,
    ).toBe(`sha256:${ARTIFACT_DIGEST}`);
    expect(
      buildRecord(recordInput({ artifactDigest: ARTIFACT_DIGEST }))
        .artifact_digest,
    ).toBe(`sha256:${ARTIFACT_DIGEST}`);
  });

  it("normalizes the PR number", () => {
    expect(buildRecord(recordInput({ pr: "12" })).pr).toBe(12);
  });

  it.each([
    ["pr 0", { pr: 0 }],
    ["pr negative", { pr: -1 }],
    ["pr fraction", { pr: 1.5 }],
    ["pr text", { pr: "12a" }],
    ["uppercase commit", { commit: SHA.toUpperCase() }],
    ["short commit", { commit: "abc" }],
    ["foreign preview url", { previewUrl: "https://example.com" }],
    ["preview url with a path", { previewUrl: `${URL}/places` }],
    [
      "artifact for another commit",
      { artifact: `web-export-${OTHER_SHA}-preview-2` },
    ],
    [
      "artifact for another attempt",
      { artifact: `web-export-${SHA}-preview-3` },
    ],
    [
      "artifact for another build attempt",
      { buildAttempt: "1", artifact: `web-export-${SHA}-preview-2` },
    ],
    ["build attempt zero", { buildAttempt: 0 }],
    ["build attempt negative", { buildAttempt: "-1" }],
    ["build attempt fraction", { buildAttempt: "1.5" }],
    ["artifact id zero", { artifactId: 0 }],
    ["artifact id negative", { artifactId: "-1" }],
    ["artifact id text", { artifactId: "x" }],
    ["artifact id fraction", { artifactId: "1.5" }],
    ["digest not hex", { artifactDigest: "sha256:xyz" }],
    [
      "digest with another algorithm",
      { artifactDigest: `md5:${ARTIFACT_DIGEST}` },
    ],
    ["sums digest short", { sumsSha256: "abc" }],
    ["run id not digits", { runId: "4a" }],
    ["run attempt negative", { runAttempt: "-1" }],
    ["repository not owner/repo", { repository: "owner" }],
    ["foreign server", { serverUrl: "https://github.example.com" }],
    ["unreadable now", { now: "not a date" }],
  ])("throws for %s", (_label, over) => {
    expect(() =>
      buildRecord(recordInput(over as Record<string, unknown>)),
    ).toThrow();
  });
});

describe("writeRecord", () => {
  it("writes the record file, the summary table and the record name, leaking no unvalidated env value", () => {
    const dist = stampedDist();
    const { SECRET, recordPath, summary, output, env } = recordEnv(dist);

    const record = writeRecord(env);

    const written = readFileSync(recordPath, "utf8");
    expect(written.endsWith("\n")).toBe(true);
    expect(JSON.parse(written)).toEqual(record);
    expect(record).toMatchObject({
      schema: 1,
      pr: 12,
      commit: SHA,
      profile: "preview",
      preview_url: URL,
      artifact: `web-export-${SHA}-preview-1`,
      artifact_id: 7,
      artifact_url: `https://github.com/${REPO}/actions/runs/42/artifacts/7`,
      artifact_digest: `sha256:${ARTIFACT_DIGEST}`,
      run_url: `https://github.com/${REPO}/actions/runs/42`,
      build_attempt: 1,
      run_attempt: 2,
    });
    expect(record.sums_sha256).toBe(verifyChecksums(dist, SHA).sumsSha256);
    expect(record.recorded_at).toMatch(
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/,
    );

    const summaryText = readFileSync(summary, "utf8");
    expect(summaryText).toContain("### Live commit");
    for (const field of [
      "PR",
      "Commit",
      "Profile",
      "Preview",
      "Artifact",
      "Artifact id",
      "Artifact URL",
      "Build attempt",
      "Artifact digest",
      "SHA256SUMS digest",
      "Run",
      "Attempt",
      "Recorded at",
    ]) {
      expect(summaryText).toContain(`| ${field} |`);
    }
    expect(summaryText).toContain(URL);
    expect(summaryText).toContain(SHA);
    expect(summaryText).toContain(
      `| Artifact URL | https://github.com/${REPO}/actions/runs/42/artifacts/7 |`,
    );
    expect(summaryText).toContain("| Build attempt | 1 |");

    expect(readFileSync(output, "utf8")).toBe(
      `record-name=web-preview-live-commit-${SHA}-preview-2\n`,
    );

    for (const text of [written, summaryText, stdout.join("")]) {
      expect(text).not.toContain(SECRET);
    }
    expect(stdout.join("")).toBe("");
  });

  it("writes no summary or output when the runner did not provide them", () => {
    const dist = stampedDist();
    const { recordPath, env } = recordEnv(dist);
    delete env.GITHUB_STEP_SUMMARY;
    delete env.GITHUB_OUTPUT;

    const record = writeRecord(env);

    expect(JSON.parse(readFileSync(recordPath, "utf8"))).toEqual(record);
  });

  it("fails before writing anything when the export does not verify", () => {
    const dist = stampedDist();
    const { recordPath, env } = recordEnv(dist);
    writeFileSync(join(dist, "index.html"), "changed");

    expect(() => writeRecord(env)).toThrow(/index\.html/);
    expect(existsSync(recordPath)).toBe(false);
  });

  it("fails when a required env value is missing", () => {
    const dist = stampedDist();
    const { env } = recordEnv(dist);
    delete env.RECORD_PATH;

    expect(() => writeRecord(env)).toThrow(/RECORD_PATH/);
  });

  it("fails naming ARTIFACT_ID when it is missing", () => {
    const dist = stampedDist();
    const { env } = recordEnv(dist);
    delete env.ARTIFACT_ID;

    expect(() => writeRecord(env)).toThrow(/ARTIFACT_ID/);
  });

  it("fails naming BUILD_RUN_ATTEMPT when it is missing or bad", () => {
    const dist = stampedDist();
    const { env } = recordEnv(dist);
    delete env.BUILD_RUN_ATTEMPT;
    expect(() => writeRecord(env)).toThrow(/BUILD_RUN_ATTEMPT/);
    env.BUILD_RUN_ATTEMPT = "0";
    expect(() => writeRecord(env)).toThrow(/BUILD_RUN_ATTEMPT/);
    env.BUILD_RUN_ATTEMPT = "x";
    expect(() => writeRecord(env)).toThrow(/BUILD_RUN_ATTEMPT/);
  });

  it("fails on a bad HEAD_SHA without echoing it", () => {
    const dist = stampedDist();
    const { env } = recordEnv(dist);
    const bad = "g".repeat(40);
    env.HEAD_SHA = bad;

    let message = "";
    try {
      writeRecord(env);
    } catch (caught) {
      message = caught instanceof Error ? caught.message : String(caught);
    }

    expect(message).toMatch(/HEAD_SHA/);
    expect(message).not.toContain(bad);
  });
});

describe("main", () => {
  it("runs checksums, verify and record", async () => {
    const dist = makeDist();
    await main(["checksums", dist], {});
    expect(existsSync(join(dist, SUMS_FILE))).toBe(true);

    const stamped = stampedDist();
    const verified = await main(["verify", stamped, SHA], {});
    expect(verified.files).toBeGreaterThan(0);

    const { recordPath, env } = recordEnv(stamped);
    await main(["record"], env);
    expect(existsSync(recordPath)).toBe(true);
  });

  it("runs the CLI and exits 1 with a usage line for bad usage", () => {
    const cli = join(import.meta.dirname, "provenance.mjs");

    const unknown = spawnSync(process.execPath, [cli, "bogus"], {
      encoding: "utf8",
    });
    expect(unknown.status).toBe(1);
    expect(unknown.stderr).toMatch(/usage/);

    const incomplete = spawnSync(process.execPath, [cli, "verify", "dist"], {
      encoding: "utf8",
    });
    expect(incomplete.status).toBe(1);
    expect(incomplete.stderr).toMatch(/usage/);
  });

  it("runs the CLI when started through a symlink", () => {
    const cli = join(import.meta.dirname, "provenance.mjs");
    const link = join(tempDir("web-preview-cli-link-"), "provenance.mjs");
    symlinkSync(cli, link);
    const dist = stampedDist();
    writeFileSync(join(dist, "index.html"), "<html>changed</html>");

    const result = spawnSync(process.execPath, [link, "verify", dist, SHA], {
      encoding: "utf8",
    });

    expect(result.status).not.toBe(0);
    expect(result.stderr.trim()).not.toBe("");
  });

  it.each([
    ["no command", []],
    ["unknown command", ["bogus"]],
    ["checksums without a dist", ["checksums"]],
    ["checksums with two dists", ["checksums", "a", "b"]],
    ["verify without a sha", ["verify", "apps/app/dist"]],
  ])("rejects %s with a usage error", async (_label, argv) => {
    await expect(main(argv as string[], {})).rejects.toThrow(/usage/);
  });

  it("rejects when the command fails", async () => {
    await expect(
      main(["checksums", join(tmpdir(), "web-preview-missing")], {}),
    ).rejects.toThrow(/does not exist/);
  });
});
