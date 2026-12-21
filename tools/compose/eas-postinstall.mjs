import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// EAS evaluates apps/app/app.config.ts before per-package lifecycle hooks run.
// Run compose from the repo root during install only on EAS workers.
if (process.env.EAS_BUILD === "true") {
  const composePath = fileURLToPath(new URL("./compose.mjs", import.meta.url));
  const result = spawnSync(
    process.execPath,
    [
      "--import",
      "./tools/d1-parity/ts-resolve.mjs",
      composePath,
      "--profile",
      "flagship",
    ],
    { stdio: "inherit" },
  );

  process.exit(result.status ?? 1);
}
