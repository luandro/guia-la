#!/usr/bin/env node
// Shared static file server for the phase-03 gates. Extracted unchanged from
// tools/a11y-check/a11y-check.mjs so a second gate (the visual-diff runner)
// can serve the same built Storybook the same way. No new dependencies.
//
// API: startStoryServer({ root, port = 0, host = "127.0.0.1" }) ->
//      Promise<{ url, port, close() }>
// CLI: node tools/story-server/story-server.mjs --root <dir> --port <n>
//      serves until killed (used by Playwright's `webServer`).

import { createServer } from "node:http";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { escapesRoot } from "./static-server-path.mjs";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ico": "image/x-icon",
};

/**
 * Serve `root` on `host:port` (0 picks an ephemeral port) and resolve with
 * the reachable URL, the actual port, and an async `close()`.
 */
export function startStoryServer({ root, port = 0, host = "127.0.0.1" } = {}) {
  // The canonical root: every served file is re-checked against this after
  // realpath, so a symlink inside the tree cannot expose a file outside it.
  let realRoot;
  try {
    realRoot = realpathSync(root);
  } catch {
    realRoot = resolve(root);
  }
  const realRootPrefix = realRoot.endsWith(sep)
    ? realRoot
    : `${realRoot}${sep}`;

  const server = createServer((req, res) => {
    let urlPath;
    try {
      urlPath = decodeURIComponent((req.url ?? "/").split("?")[0]);
    } catch {
      res.writeHead(400).end("bad request");
      return;
    }
    let filePath = join(root, urlPath === "/" ? "index.html" : urlPath);
    // Containment against a real path boundary, not a string prefix: a
    // sibling such as <root>-other/x starts with the same characters as
    // <root> and used to be served (PR #20 review).
    if (escapesRoot(root, filePath)) {
      res.writeHead(403).end("forbidden");
      return;
    }
    if (existsSync(filePath) && statSync(filePath).isDirectory()) {
      filePath = join(filePath, "index.html");
    }
    // Static hosting serves an extensionless route from its exported .html
    // file (e.g. /en/places/beach -> beach.html). The app's router resolves
    // that URL, not the file name: loading beach.html renders its not-found.
    if (!existsSync(filePath) && extname(filePath) === "") {
      filePath = `${filePath}.html`;
    }
    if (!existsSync(filePath)) {
      res.writeHead(404).end("not found");
      return;
    }
    // Canonicalize the final path (after the directory-index and .html
    // fallbacks) and re-check containment against the canonical root. The
    // lexical check above cannot see a symlink inside the root that points
    // outside it; realpath in the CodeQL js/path-injection fix (PR #50
    // review) makes the served path the one that was verified.
    let realFilePath;
    try {
      realFilePath = realpathSync(filePath);
    } catch {
      res.writeHead(404).end("not found");
      return;
    }
    if (realFilePath !== realRoot && !realFilePath.startsWith(realRootPrefix)) {
      res.writeHead(403).end("forbidden");
      return;
    }
    res.setHeader(
      "Content-Type",
      MIME[extname(realFilePath)] ?? "application/octet-stream",
    );
    res.end(readFileSync(realFilePath));
  });

  return new Promise((resolvePromise, rejectPromise) => {
    server.once("error", rejectPromise);
    server.listen(port, host, () => {
      server.off("error", rejectPromise);
      const { port: listeningPort } = server.address();
      resolvePromise({
        url: `http://${host}:${listeningPort}`,
        port: listeningPort,
        close: () =>
          new Promise((resolveClose, rejectClose) =>
            server.close((error) =>
              error ? rejectClose(error) : resolveClose(),
            ),
          ),
      });
    });
  });
}

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..", "..");

function argValue(flag, fallback) {
  const i = process.argv.indexOf(flag);
  return i !== -1 && i + 1 < process.argv.length
    ? process.argv[i + 1]
    : fallback;
}

const invokedDirectly =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) {
  const root = resolve(repoRoot, argValue("--root", "apps/storybook/dist"));
  const portArg = argValue("--port", "0");
  const port = Number(portArg);
  const host = argValue("--host", "127.0.0.1");
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    console.error(
      `story-server: invalid --port value ${JSON.stringify(portArg)}`,
    );
    process.exit(1);
  }
  startStoryServer({ root, port, host }).then(
    ({ url }) => console.log(`story-server: listening on ${url}`),
    (error) => {
      console.error("story-server: ERROR —", error?.stack ?? error);
      process.exit(1);
    },
  );
}
