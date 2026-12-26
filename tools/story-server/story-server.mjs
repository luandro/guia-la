#!/usr/bin/env node
// Shared static file server for the phase-03 gates. Extracted unchanged from
// tools/a11y-check/a11y-check.mjs so a second gate (the visual-diff runner)
// can serve the same built Storybook the same way. No new dependencies.
//
// API: startStoryServer({ root, port, host, notFoundFallback, localApi }) ->
//      Promise<{ url, port, close(), localApi? }>
// CLI: node tools/story-server/story-server.mjs --root <dir> --port <n>
//      serves until killed (used by Playwright's `webServer`).
//
// localApi (CLI: --local-api; M2, web E2E against the real API): the server
// starts the local API command (tools/local-api) as a child, the real API
// Worker in workerd, and forwards every /v1/* request to it. The browser then
// reaches the API on the export's own origin (the API sends no CORS headers)
// and gets the Worker's own answers, never a mocked response. Everything else
// is the export, as without the option. The resolved object gains `localApi`
// { url(), state(), stop(), start() }, and POST /__e2e/local-api/stop|start
// let a spec stop the API and bring it back, with start?tides=none without a
// tide series; GET /__e2e/local-api answers 200
// only while the API runs (Playwright's readiness check). close() stops the
// child. Without the option nothing of this exists. With it --host
// has to be the loopback: the control route stops and starts a process.

import { createServer, request as httpRequest } from "node:http";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { startLocalApi } from "./local-api.mjs";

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

/** Every path of the API: forwarded to the local API when --local-api is on. */
export const isApiPath = (pathname) =>
  pathname === "/v1" || pathname.startsWith("/v1/");

/** The control route of the local API child; it exists only with --local-api. */
export const LOCAL_API_CONTROL = "/__e2e/local-api";

/** The only addresses --local-api may listen on: its control route stops and starts a process. */
const LOOPBACK = ["127.0.0.1", "localhost", "::1"];

/** The origin of a server on `host`: an IPv6 address goes in brackets. */
export const originOf = (host, port) =>
  `http://${host.includes(":") ? `[${host}]` : host}:${port}`;

/** Hop-by-hop headers of an upstream answer: never passed on as they are. */
const HOP_BY_HOP = [
  "connection",
  "keep-alive",
  "transfer-encoding",
  "te",
  "trailer",
  "upgrade",
  "proxy-authorization",
  "proxy-authenticate",
];

/** An answer that is not the API's: never cached, safe to retry. */
function refuse(res, status, text) {
  res.writeHead(status, {
    "content-type": "text/plain; charset=utf-8",
    "cache-control": "no-store",
    "retry-after": "1",
  });
  res.end(text);
}

/** Forward one request to the API at `target` and pass its answer on as it is. */
export function forwardRequest(target, req, res) {
  const upstream = httpRequest(
    {
      hostname: "127.0.0.1",
      port: target.port,
      path: req.url,
      method: req.method,
      headers: { ...req.headers, host: target.host, connection: "close" },
      // A connection of its own: workerd closes an idle one after 5 s without
      // a hint, and a request sent on it at that moment would be reset.
      agent: false,
    },
    (answer) => {
      const headers = Object.fromEntries(
        Object.entries(answer.headers).filter(
          ([name]) => !HOP_BY_HOP.includes(name),
        ),
      );
      res.writeHead(answer.statusCode ?? 502, headers);
      // pipe() ends the answer only on a complete body: one that is cut has
      // to be cut for the browser too, or it would wait for the rest.
      answer.once("close", () => {
        if (!answer.complete) res.destroy();
      });
      answer.pipe(res);
    },
  );
  // A browser that goes away ends the API's work on its request too.
  res.once("close", () => {
    if (!res.writableFinished) upstream.destroy();
  });
  upstream.on("error", (error) => {
    if (res.destroyed) return;
    console.error(
      "story-server: the local API did not answer %s — %s",
      req.url,
      error.code ?? error.message,
    );
    if (res.headersSent) res.destroy();
    else refuse(res, 502, "local api did not answer");
  });
  req.pipe(upstream);
}

/**
 * Serve `root` on `host:port` (0 picks an ephemeral port) and resolve with
 * the reachable URL, the actual port, and an async `close()`.
 */
export function startStoryServer({
  root,
  port = 0,
  host = "127.0.0.1",
  notFoundFallback = false,
  localApi = false,
  signal,
} = {}) {
  if (signal?.aborted) {
    return Promise.reject(new Error("story server start was cancelled"));
  }
  if (localApi && !LOOPBACK.includes(host)) {
    return Promise.reject(
      new Error(`--local-api needs a loopback --host, not ${host}`),
    );
  }
  // --local-api: the real API Worker as a child (tools/local-api). `running`
  // holds it while it is up; the control route and close() change that.
  let running = null;
  let starting = null;
  let startAbort = null;
  // The stops under way: close() waits for one that it did not start.
  let stopping = Promise.resolve();
  let closing;
  const startApi = async ({ tides = true } = {}) => {
    // A child started now would outlive the server that stops it.
    if (closing !== undefined) throw new Error("story server is closing");
    if (running !== null) return;
    if (starting === null) {
      const abort = new AbortController();
      startAbort = abort;
      starting = (async () => {
        try {
          const api = await startLocalApi({ signal: abort.signal, tides });
          // A crashed API is reported by the next read (502) and the control
          // route; a later start brings a fresh one.
          void api.exited.then(() => {
            if (running === api) running = null;
          });
          running = api;
        } finally {
          if (startAbort === abort) startAbort = null;
          starting = null;
        }
      })();
    }
    await starting;
  };
  const stopApi = async () => {
    // A start still in flight is stopped first, so it cannot undo the stop
    // and its child does not outlive the server.
    if (starting !== null) {
      startAbort?.abort();
      await starting.catch(() => {});
    }
    const api = running;
    running = null;
    if (api !== null) stopping = Promise.all([stopping, api.stop()]);
    await stopping;
  };
  const apiState = () =>
    running !== null ? "running" : starting !== null ? "starting" : "stopped";

  const forwardApi = (req, res) => {
    const api = running;
    if (api === null) return refuse(res, 503, "local api is not running");
    forwardRequest(api.url, req, res);
  };

  const controlApi = async (req, res, action) => {
    const answer = (status, body) => {
      res.writeHead(status, {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "no-store",
      });
      res.end(JSON.stringify(body));
    };
    if (action === "") {
      // The readiness check (Playwright's webServer.url): 200 only while the
      // API runs.
      if (req.method !== "GET" && req.method !== "HEAD") {
        return answer(405, { error: "GET reports the state of the local API" });
      }
      return answer(running === null ? 503 : 200, {
        state: apiState(),
        url: running === null ? null : running.url.href,
      });
    }
    if (action !== "/stop" && action !== "/start") {
      return answer(404, { error: "unknown local API action" });
    }
    if (req.method !== "POST") {
      return answer(405, { error: "use POST" });
    }
    const authority = req.headers.host;
    const listeningPort = server.address().port;
    const allowedHosts = [
      `127.0.0.1:${listeningPort}`,
      `localhost:${listeningPort}`,
      `[::1]:${listeningPort}`,
    ];
    if (
      !allowedHosts.includes(authority?.toLowerCase()) ||
      (req.headers.origin !== undefined &&
        req.headers.origin !== originOf(host, listeningPort))
    ) {
      return answer(403, { error: "forbidden" });
    }
    const tides = new URL(req.url, "http://localhost").searchParams.get(
      "tides",
    );
    if (tides !== null && (action !== "/start" || tides !== "none")) {
      return answer(400, { error: "only start?tides=none is known" });
    }
    try {
      await (action === "/stop"
        ? stopApi()
        : startApi({ tides: tides === null }));
      return answer(200, {
        state: apiState(),
        url: running === null ? null : running.url.href,
      });
    } catch (error) {
      console.error(`story-server: local API ${action} failed —`, error);
      return answer(500, {
        state: apiState(),
        url: null,
        error: "local API action failed",
      });
    }
  };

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
    const target = req.url ?? "/";
    if (localApi && (!target.startsWith("/") || target.startsWith("//"))) {
      res.writeHead(400).end("bad request");
      return;
    }
    try {
      urlPath = decodeURIComponent((req.url ?? "/").split("?")[0]);
    } catch {
      res.writeHead(400).end("bad request");
      return;
    }
    if (
      localApi &&
      (urlPath.includes("\\") ||
        urlPath.split("/").some((part) => part === "." || part === ".."))
    ) {
      res.writeHead(400).end("bad request");
      return;
    }
    // --local-api: the API's paths go to the real Worker and the control
    // route exists; everything else is the export, as without the option.
    if (localApi && isApiPath(urlPath)) {
      forwardApi(req, res);
      return;
    }
    if (
      localApi &&
      (urlPath === LOCAL_API_CONTROL ||
        urlPath.startsWith(`${LOCAL_API_CONTROL}/`))
    ) {
      void controlApi(req, res, urlPath.slice(LOCAL_API_CONTROL.length));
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

  /** Stop the local API (with --local-api), then the server. Idempotent. */
  const close = () => {
    closing ??= (async () => {
      await stopApi();
      await new Promise((resolveClose, rejectClose) =>
        server.close((error) => (error ? rejectClose(error) : resolveClose())),
      );
    })();
    return closing;
  };

  return new Promise((resolvePromise, rejectPromise) => {
    // Cancelled before it listens, the server never calls back: the start is
    // rejected here, once everything is closed. After the start this only
    // closes, because the promise is settled.
    signal?.addEventListener(
      "abort",
      () => {
        void close()
          .catch(() => {})
          .then(() =>
            rejectPromise(new Error("story server start was cancelled")),
          );
      },
      { once: true },
    );
    server.once("error", rejectPromise);
    server.listen(port, host, () => {
      server.off("error", rejectPromise);
      const { port: listeningPort } = server.address();
      (async () => {
        // The server listens first, but the caller gets it (and Playwright's
        // readiness check turns 200) only once the API runs.
        if (localApi) await startApi();
        return {
          url: originOf(host, listeningPort),
          port: listeningPort,
          close,
          ...(localApi
            ? {
                localApi: {
                  /** The API's own address, or null while it is not running. */
                  url: () => (running === null ? null : running.url.href),
                  state: apiState,
                  stop: stopApi,
                  start: startApi,
                },
              }
            : {}),
        };
      })().then(resolvePromise, async (error) => {
        await close().catch(() => {});
        rejectPromise(error);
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
  const localApi = process.argv.includes("--local-api");
  const cancel = new AbortController();
  let server;
  let stopping = false;
  // The API is a child of this process: a signal stops it with the server,
  // also while the child is still starting.
  const stop = () => {
    if (stopping) return;
    stopping = true;
    cancel.abort();
    if (server !== undefined) {
      server.close().then(
        () => process.exit(0),
        () => process.exit(1),
      );
    }
  };
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
  startStoryServer({
    root,
    port,
    host,
    notFoundFallback,
    localApi,
    signal: cancel.signal,
  }).then(
    (started) => {
      server = started;
      if (stopping) {
        server.close().then(
          () => process.exit(0),
          () => process.exit(1),
        );
        return;
      }
      console.log(`story-server: listening on ${started.url}`);
      if (started.localApi === undefined) return;
      console.error(`story-server: local API on ${started.localApi.url()}`);
    },
    (error) => {
      if (stopping) {
        process.exit(0);
        return;
      }
      console.error("story-server: ERROR —", error?.stack ?? error);
      process.exit(1);
    },
  );
}
