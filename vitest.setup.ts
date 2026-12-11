/**
 * Workspace test setup: pin the host timezone to UTC, the zone of CI runners
 * and of the server that runs schedule and tide math (SPEC.md §9). A test
 * that forgets an explicit zone is then deterministic on every machine, and
 * code that wrongly relies on the host's local date gets a UTC host, the
 * one it will meet in production, instead of a Belem host that would hide
 * the 21:00-local rollover bug (legacy #62).
 *
 * Helpers in `@guia-la/testing` never read the host zone: they compute
 * `America/Belem` through `Intl`, and a test proves that under
 * `Asia/Tokyo` in a child process.
 */
process.env.TZ = "UTC";

// The D1 stand-in (packages/testing/src/d1.ts) loads node:sqlite, which prints
// an ExperimentalWarning once per process. Drop only that warning, matched by
// type and message, so every other warning and error still reaches the output.
const emitWarning = process.emitWarning.bind(process);
process.emitWarning = ((warning: string | Error, ...args: unknown[]) => {
  const type =
    typeof warning === "string"
      ? typeof args[0] === "string"
        ? args[0]
        : (args[0] as { type?: string } | undefined)?.type
      : warning.name;
  const message = typeof warning === "string" ? warning : warning.message;
  if (type === "ExperimentalWarning" && /sqlite/i.test(message)) return;
  (emitWarning as (...a: unknown[]) => void)(warning, ...args);
}) as typeof process.emitWarning;
