#!/usr/bin/env node
// pnpm launch:local — the exported site and the API together at
// http://127.0.0.1:8788, with made-up content. Stop it with Ctrl+C.
import { join } from "node:path";

import { parseCheckedContent } from "../../packages/contracts/src/checked-content.ts";
import { startLocalSite } from "./local-site.ts";
import { sampleContent } from "./sample-content.ts";
import { buildRoot, repoRoot } from "./worker-config.ts";

const content = parseCheckedContent(sampleContent(new Date()), "pt-BR");
if (!content.ok) throw new Error(content.error.message);
// From before the start, so stopping it halfway leaves nothing running.
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => process.exit(0));
}
const site = await startLocalSite({
  exportDir: join(repoRoot, "apps/app/dist"),
  content: content.value,
  root: join(buildRoot, "local"),
  port: 8788,
});
console.log(`launch: the site and the API answer on ${site.origin}`);
