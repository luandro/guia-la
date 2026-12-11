import type { BuildInfo } from "@guia-la/contracts";

// Injected at bundle time (esbuild/wrangler define); undefined in tests.
declare const __BUILD_INFO__: unknown;

const UNKNOWN = "unknown";
const SAFE = /^[A-Za-z0-9._:+-]{1,100}$/;

export function injectedBuildInfo(): unknown {
  return typeof __BUILD_INFO__ === "undefined" ? undefined : __BUILD_INFO__;
}

/** Keeps only short, plain strings; anything else is the literal "unknown". */
export function parseBuildInfo(raw: unknown): BuildInfo {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<
    string,
    unknown
  >;
  const pick = (v: unknown) =>
    typeof v === "string" && SAFE.test(v) ? v : UNKNOWN;
  return {
    commit: pick(o.commit),
    builtAt: pick(o.builtAt),
    migrationHash: pick(o.migrationHash),
  };
}
