#!/usr/bin/env node
// pnpm launch:local — the exported site and the API together at
// http://127.0.0.1:8788, with made-up content and the export that is there
// (pnpm export:web). With --content <file> it builds the site from that file
// first, the way the live one is built. Stop it with Ctrl+C.
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

import { parseCheckedContent } from "../../packages/contracts/src/checked-content.ts";
import { exportSite } from "./build.ts";
import { startLocalSite } from "./local-site.ts";
import { sampleContent } from "./sample-content.ts";
import { readContentFile } from "./site-content.ts";
import { buildRoot, repoRoot } from "./worker-config.ts";

const { values } = parseArgs({ options: { content: { type: "string" } } });
const path =
  values.content && resolve(process.env.INIT_CWD ?? ".", values.content);
const parsed = path
  ? { ok: true as const, value: readContentFile(path) }
  : parseCheckedContent(sampleContent(new Date()), "pt-BR");
if (!parsed.ok) throw new Error(parsed.error.message);
const content = parsed.value;
// From before the start, so stopping it halfway leaves nothing running.
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => process.exit(0));
}
const site = await startLocalSite({
  exportDir: path
    ? exportSite("local", { path, content })
    : join(repoRoot, "apps/app/dist"),
  content,
  root: join(buildRoot, "local"),
  port: 8788,
});
console.log(`launch: the site and the API answer on ${site.origin}`);
