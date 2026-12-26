// The site and the API in one Worker on this computer, from the same settings,
// migrations and content load that go online. No Cloudflare account is used.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import type { CheckedContent } from "../../packages/contracts/src/checked-content.ts";
import { contentSql } from "./content-sql.ts";
import { prepareSite } from "./site.ts";
import { runWrangler, startWrangler, writeConfig } from "./wrangler.ts";

export interface LocalSite {
  origin: string;
  /** The process group of wrangler dev and its workerd. */
  pid: number;
  stop(): Promise<void>;
}

async function freePort(): Promise<number> {
  const server = createServer().listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const address = server.address();
  await new Promise((resolve) => server.close(resolve));
  if (address === null || typeof address === "string") {
    throw new Error("no free port");
  }
  return address.port;
}

export async function startLocalSite(options: {
  exportDir: string;
  content: CheckedContent;
  /** Where the build and the database live; emptied first. */
  root: string;
  port?: number;
}): Promise<LocalSite> {
  const { exportDir, content, root } = options;
  rmSync(root, { recursive: true, force: true });
  mkdirSync(root, { recursive: true });
  const siteDir = join(root, "site");
  prepareSite(exportDir, siteDir, "local");
  const builtAt = new Date().toISOString();
  const config = writeConfig(
    {
      env: "local",
      siteDir,
      databaseId: "local",
      build: { commit: "local", builtAt },
    },
    root,
  );
  const state = ["--local", "--persist-to", join(root, "state")];
  const sql = join(root, "content.sql");
  writeFileSync(sql, contentSql(content, "local"));
  await runWrangler([
    "d1",
    "migrations",
    "apply",
    "DB",
    "-c",
    config,
    ...state,
  ]);
  await runWrangler([
    "d1",
    "execute",
    "DB",
    "-c",
    config,
    ...state,
    "--file",
    sql,
  ]);

  const port = options.port ?? (await freePort());
  const child = startWrangler([
    "dev",
    "-c",
    config,
    ...state,
    "--ip",
    "127.0.0.1",
    "--port",
    String(port),
    "--inspector-port",
    "0",
  ]);
  let log = "";
  child.stdout?.on("data", (chunk) => (log += chunk));
  child.stderr?.on("data", (chunk) => (log += chunk));
  const exited = new Promise<void>((resolve) =>
    child.once("exit", () => resolve()),
  );
  const pid = child.pid;
  if (pid === undefined) throw new Error("wrangler dev did not start");
  const kill = () => {
    if (child.exitCode === null && child.signalCode === null) {
      process.kill(-pid, "SIGTERM");
    }
  };
  // It runs in its own process group, so nothing else would end it.
  process.once("exit", kill);
  const stop = async () => {
    process.off("exit", kill);
    kill();
    await exited;
  };

  const origin = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline && child.exitCode === null) {
    // Another program may hold the port: only this build knows its own time.
    const answer = await fetch(`${origin}/v1/meta/build`, {
      signal: AbortSignal.timeout(5_000),
    })
      .then((res) => res.text())
      .catch(() => "");
    if (answer.includes(builtAt)) return { origin, pid, stop };
    await sleep(200);
  }
  await stop();
  throw new Error(`the local site did not start:\n${log}`);
}
