#!/usr/bin/env node
// Shared static file server for the phase-03 gates. Extracted unchanged from
// tools/a11y-check/a11y-check.mjs so a second gate (the visual-diff runner)
// can serve the same built Storybook the same way. No new dependencies.
//
// API: startStoryServer({ root, port, host, notFoundFallback }) ->
//      Promise<{ url, port, close() }>
// CLI: node tools/story-server/story-server.mjs --root <dir> --port <n>
//      serves until killed (used by Playwright's `webServer`).

import { createServer } from "node:http";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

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
export function startStoryServer({
  root,
  port = 0,
  host = "127.0.0.1",
  notFoundFallback = false,
} = {}) {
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
    // Containment is checked on resolved paths against the canonical root,
    // with a separator-terminated prefix (a sibling such as <root>-other/x
    // must not match, PR #20 review), before every filesystem call. Each
    // derived candidate is re-checked the same way, and the final file is
    // re-checked after realpath so a symlink inside the tree cannot expose a
    // file outside it (PR #50 review, CodeQL js/path-injection).
    let candidate = resolve(realRoot, `.${sep}${urlPath}`);
    if (candidate === realRoot) {
      candidate = join(realRoot, "index.html");
    }
    if (!candidate.startsWith(realRootPrefix)) {
      res.writeHead(403).end("forbidden");
      return;
    }
    if (existsSync(candidate) && statSync(candidate).isDirectory()) {
      candidate = resolve(candidate, "index.html");
      if (
        notFoundFallback &&
        !existsSync(candidate) &&
        extname(urlPath) === ""
      ) {
        candidate = resolve(`${dirname(candidate)}.html`);
      }
    } else if (!existsSync(candidate) && extname(candidate) === "") {
      // Static hosting serves an extensionless route from its exported .html
      // file (e.g. /en/places/beach -> beach.html). The app's router resolves
      // that URL, not the file name: loading beach.html renders its not-found.
      candidate = resolve(`${candidate}.html`);
    }
    if (!candidate.startsWith(realRootPrefix)) {
      res.writeHead(403).end("forbidden");
      return;
    }
    let status = 200;
    if (!existsSync(candidate) && notFoundFallback && extname(urlPath) === "") {
      candidate = join(realRoot, "+not-found.html");
      status = 404;
    }
    if (!existsSync(candidate)) {
      res.writeHead(404).end("not found");
      return;
    }
    let realFilePath;
    try {
      realFilePath = realpathSync(candidate);
    } catch {
      res.writeHead(404).end("not found");
      return;
    }
    if (!realFilePath.startsWith(realRootPrefix)) {
      res.writeHead(403).end("forbidden");
      return;
    }
    if (status === 404 && !statSync(realFilePath).isFile()) {
      res.writeHead(404).end("not found");
      return;
    }
    res.statusCode = status;
    res.setHeader(
      "Content-Type",
      MIME[status === 404 ? ".html" : extname(realFilePath)] ??
        "application/octet-stream",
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
  const notFoundFallback = process.argv.includes("--not-found-fallback");
  startStoryServer({ root, port, host, notFoundFallback }).then(
    ({ url }) => console.log(`story-server: listening on ${url}`),
    (error) => {
      console.error("story-server: ERROR —", error?.stack ?? error);
      process.exit(1);
    },
  );
}
