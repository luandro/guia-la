import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

function files(dir: string, prefix = ""): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory()
      ? files(path, prefix + name + "/")
      : [prefix + name];
  });
}

/** sha256 over every file (SQL, meta/_journal.json, snapshots), in path order. */
export function hashMigrationDir(dir: string): string {
  const hash = createHash("sha256");
  for (const rel of files(dir).sort()) {
    hash.update(rel + "\0" + readFileSync(join(dir, rel), "utf8") + "\0");
  }
  return hash.digest("hex");
}
