import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

/**
 * Absence guard for a Phase 08 contract that does not exist yet.
 *
 * Failure class served: a pending regression trap that quietly stays green
 * forever because it probes a path Phase 08 never creates. The trap index
 * (docs/quality/traps.md) pins the exact module and export; this helper makes
 * the guard fail loudly the moment that export appears, so Phase 08 has to
 * activate the real behaviour test instead of leaving a `todo` behind.
 *
 * Only a module-not-found error counts as absent. A module that exists but
 * fails to load (syntax error, missing internal dependency) is re-thrown: the
 * guard must not mistake a broken module for an unwritten one.
 */

export interface PinnedExport {
  /** Trap id, e.g. "legacy-62-tide-rollover". */
  trapId: string;
  /** File URL of the pinned module, resolved from the test file. */
  source: URL;
  /** Export Phase 08 must add, e.g. "resolveTideDay". */
  exportName: string;
}

/**
 * Resolve when the pinned export is absent from both the source module and
 * the `@guia-la/core` package root. Throw with an activation message when it
 * exists, or when the source module exists but cannot be imported.
 */
export async function assertPinnedExportAbsent(
  pinned: PinnedExport,
): Promise<void> {
  const { trapId, source, exportName } = pinned;
  let sourceModule: Record<string, unknown> | undefined;

  try {
    sourceModule = (await import(/* @vite-ignore */ source.href)) as Record<
      string,
      unknown
    >;
  } catch (error) {
    const path = fileURLToPath(source);
    const absent = isModuleNotFound(error) && !existsSync(path);
    if (!absent) {
      throw new Error(
        `${trapId}: pinned module ${path} exists but failed to import; only a missing module counts as absent`,
        { cause: error },
      );
    }
  }

  if (sourceModule && exportName in sourceModule) {
    throw activationError(trapId, exportName, source.pathname);
  }

  // The activation contract also requires a package-root re-export, so a
  // consumer importing `@guia-la/core` sees the function.
  const core = (await import("@guia-la/core")) as unknown as Record<
    string,
    unknown
  >;
  if (exportName in core) {
    throw activationError(trapId, exportName, "@guia-la/core");
  }
}

function isModuleNotFound(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const code = (error as { code?: unknown }).code;
  return code === "ERR_MODULE_NOT_FOUND" || code === "MODULE_NOT_FOUND";
}

function activationError(
  trapId: string,
  exportName: string,
  where: string,
): Error {
  return new Error(
    `Phase 08 contract exists — activate ${trapId} (found ${exportName} in ${where})`,
  );
}
