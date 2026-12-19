import { createServer, request as httpRequest } from "node:http";
import {
  mkdtempSync,
  mkdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startStoryServer } from "./story-server.mjs";

/**
 * The shared static server used by both phase-03 gates. These pin the
 * behaviour `pnpm a11y` relied on when the server lived inline in
 * a11y-check.mjs: serve the built Storybook from disk, keep traversal
 * inside the root (PR #20 sibling-prefix bug), and hand back an
 * address that Playwright's webServer can also use via the CLI.
 */

let base: string;
let root: string;

beforeAll(() => {
  base = mkdtempSync(join(tmpdir(), "story-server-"));
  root = join(base, "dist");
  mkdirSync(join(root, "assets"), { recursive: true });
  writeFileSync(
    join(root, "index.html"),
    "<!doctype html><title>story server</title>",
  );
  writeFileSync(
    join(root, "assets", "theme.css"),
    "body { color: rebeccapurple; }",
  );
  // The original bug: a sibling whose name shares the root's prefix was
  // served because containment used startsWith(root).
  const sibling = join(base, "dist-other");
  mkdirSync(sibling, { recursive: true });
  writeFileSync(join(sibling, "secret.txt"), "SIBLING SECRET");
  writeFileSync(join(base, "secret.txt"), "PARENT SECRET");
});

afterAll(() => {
  rmSync(base, { recursive: true, force: true });
});

/** fetch() normalises `/..`, so send the raw path over the wire instead. */
function rawGet(
  url: string,
  path: string,
): Promise<{ status: number; body: string }> {
  const parsed = new URL(url);
  return new Promise((resolve, reject) => {
    const request = httpRequest(
      {
        hostname: parsed.hostname,
        port: Number(parsed.port),
        path,
        method: "GET",
      },
      (response) => {
        let body = "";
        response.setEncoding("utf8");
        response.on("data", (chunk: string) => {
          body += chunk;
        });
        response.on("end", () =>
          resolve({ status: response.statusCode ?? 0, body }),
        );
      },
    );
    request.on("error", reject);
    request.end();
  });
}

/** Pick a port that is free right now for the fixed-port case. */
async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const { port } = probe.address() as AddressInfo;
  await new Promise<void>((resolve, reject) =>
    probe.close((error) => (error ? reject(error) : resolve())),
  );
  return port;
}

describe("startStoryServer", () => {
  it("serves index.html at / and nested assets with a content type", async () => {
    const server = await startStoryServer({ root });
    try {
      const index = await fetch(server.url);
      expect(index.status).toBe(200);
      expect(index.headers.get("content-type")).toContain("text/html");
      expect(await index.text()).toContain("<title>story server</title>");

      const asset = await fetch(`${server.url}/assets/theme.css`);
      expect(asset.status).toBe(200);
      expect(asset.headers.get("content-type")).toContain("text/css");
      expect(await asset.text()).toContain("rebeccapurple");
    } finally {
      await server.close();
    }
  });

  it("serves an exported .html file for its extensionless route", async () => {
    mkdirSync(join(root, "en", "places"), { recursive: true });
    writeFileSync(
      join(root, "en", "places", "beach.html"),
      "<!doctype html><title>beach detail</title>",
    );
    const server = await startStoryServer({ root });
    try {
      // Static hosting serves /en/places/beach from beach.html; the exported
      // app's router resolves the same extensionless URL, so the gate must
      // request that form rather than the file name (the .html URL renders
      // the app's not-found page).
      const detail = await fetch(`${server.url}/en/places/beach`);
      expect(detail.status).toBe(200);
      expect(detail.headers.get("content-type")).toContain("text/html");
      expect(await detail.text()).toContain("beach detail");

      const missing = await fetch(`${server.url}/en/places/forest`);
      expect(missing.status).toBe(404);
    } finally {
      await server.close();
    }
  });

  it("returns 404 for a missing file", async () => {
    const server = await startStoryServer({ root });
    try {
      const missing = await fetch(`${server.url}/does-not-exist.js`);
      expect(missing.status).toBe(404);
    } finally {
      await server.close();
    }
  });

  it("refuses raw and encoded traversal without leaking a file outside root", async () => {
    const server = await startStoryServer({ root });
    try {
      for (const path of [
        "/../secret.txt",
        "/%2e%2e/secret.txt",
        "/../dist-other/secret.txt",
        "/%2e%2e%2fdist-other%2fsecret.txt",
      ]) {
        const response = await rawGet(server.url, path);
        expect([403, 404]).toContain(response.status);
        expect(response.body).not.toContain("SECRET");
      }
    } finally {
      await server.close();
    }
  });

  it("resolves to {url, port, close} with an ephemeral port on 127.0.0.1", async () => {
    const server = await startStoryServer({ root, port: 0 });
    expect(server.port).toBeGreaterThan(0);
    expect(server.url).toBe(`http://127.0.0.1:${server.port}`);
    expect(typeof server.close).toBe("function");
    expect((await fetch(server.url)).status).toBe(200);
    await server.close();
    await expect(fetch(server.url)).rejects.toThrow();
  });

  it("binds the fixed port and host when supplied", async () => {
    const port = await freePort();
    const server = await startStoryServer({ root, port, host: "127.0.0.1" });
    expect(server.port).toBe(port);
    expect(server.url).toBe(`http://127.0.0.1:${port}`);
    expect((await fetch(server.url)).status).toBe(200);
    await server.close();
  });
});

/**
 * Containment after the extensionless fallback: the final file a request
 * resolves to may be a symlink, and the lexical `escapesRoot` check only
 * inspects the requested path. These fixtures live outside the served root.
 */
describe("startStoryServer symlink containment", () => {
  let symlinkBase: string;
  let symlinkRoot: string;
  let outside: string;

  beforeAll(() => {
    symlinkBase = mkdtempSync(join(tmpdir(), "story-server-symlink-"));
    symlinkRoot = join(symlinkBase, "dist");
    outside = join(symlinkBase, "outside");
    mkdirSync(symlinkRoot, { recursive: true });
    mkdirSync(outside, { recursive: true });
    writeFileSync(join(outside, "secret.html"), "OUTSIDE SECRET HTML");
    writeFileSync(join(outside, "secret.txt"), "OUTSIDE SECRET TEXT");
    // A file alias and a directory alias, both pointing outside the root.
    symlinkSync(join(outside, "secret.html"), join(symlinkRoot, "alias.html"));
    symlinkSync(outside, join(symlinkRoot, "linked-dir"), "dir");
    // A decoy that must never be served for a missing .js request.
    writeFileSync(join(symlinkRoot, "page.js.html"), "SCRIPT HTML DECOY");
  });

  afterAll(() => {
    rmSync(symlinkBase, { recursive: true, force: true });
  });

  it("refuses a symlinked file that points outside the root", async () => {
    const server = await startStoryServer({ root: symlinkRoot });
    try {
      for (const path of ["/alias.html", "/alias"]) {
        const response = await fetch(`${server.url}${path}`);
        expect([403, 404]).toContain(response.status);
        expect(await response.text()).not.toContain("OUTSIDE SECRET");
      }
    } finally {
      await server.close();
    }
  });

  it("refuses a symlinked directory that points outside the root", async () => {
    const server = await startStoryServer({ root: symlinkRoot });
    try {
      for (const path of ["/linked-dir/secret.txt", "/linked-dir/secret"]) {
        const response = await fetch(`${server.url}${path}`);
        expect([403, 404]).toContain(response.status);
        expect(await response.text()).not.toContain("OUTSIDE SECRET");
      }
    } finally {
      await server.close();
    }
  });

  it("does not serve a missing .js from its .html file", async () => {
    const server = await startStoryServer({ root: symlinkRoot });
    try {
      const response = await fetch(`${server.url}/page.js`);
      expect(response.status).toBe(404);
      expect(await response.text()).not.toContain("SCRIPT HTML DECOY");
    } finally {
      await server.close();
    }
  });
});

describe("startStoryServer opt-in not-found fallback", () => {
  const fallback = "<!doctype html><title>branded not found</title>";
  const exported = "<!doctype html><title>included route</title>";
  let fixture: string;
  let withoutFallback: string;

  beforeAll(() => {
    fixture = mkdirSync(join(base, "fallback-export"), { recursive: true })!;
    withoutFallback = mkdirSync(join(base, "no-fallback-export"), {
      recursive: true,
    })!;
    writeFileSync(join(fixture, "+not-found.html"), fallback);
    writeFileSync(join(fixture, "included.html"), exported);
  });

  it.each([
    {
      name: "serves the branded HTML at the original missing route with status 404",
      path: "/en/widgets/trails",
      enabled: true,
      hasFallback: true,
      status: 404,
      body: fallback,
    },
    {
      name: "prefers an exported HTML file over the fallback",
      path: "/included",
      enabled: true,
      hasFallback: true,
      status: 200,
      body: exported,
    },
    {
      name: "returns plain 404 for a missing script",
      path: "/missing.js",
      enabled: true,
      hasFallback: true,
      status: 404,
      body: "not found",
    },
    {
      name: "returns plain 404 by default even with fallback HTML present",
      path: "/en/widgets/trails",
      enabled: false,
      hasFallback: true,
      status: 404,
      body: "not found",
    },
    {
      name: "returns plain 404 when the enabled fallback file is absent",
      path: "/en/widgets/trails",
      enabled: true,
      hasFallback: false,
      status: 404,
      body: "not found",
    },
  ])("$name", async ({ path, enabled, hasFallback, status, body }) => {
    const options = { root: hasFallback ? fixture : withoutFallback };
    const serverOptions = enabled
      ? { ...options, notFoundFallback: true }
      : options;
    const server = await startStoryServer(serverOptions);
    try {
      const requested = `${server.url}${path}`;
      const response = await fetch(requested, { redirect: "error" });
      expect(response.url).toBe(requested);
      expect(response.status).toBe(status);
      expect(await response.text()).toBe(body);
      if (body !== "not found") {
        expect(response.headers.get("content-type")).toContain("text/html");
      }
    } finally {
      await server.close();
    }
  });
});
