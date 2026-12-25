// The local API server behind the command: bundle and start the real Worker,
// then seed it. Kept apart from the command (local-api.ts) so a bad argument
// can exit before Miniflare, esbuild and the repository sources are loaded.
import type { D1Like } from "../../packages/db/src/d1.ts";
import { startLocalWorker } from "../d1-parity/local-worker.ts";
import type { LocalApiOptions } from "./local-api.ts";
import { seedSynthetic } from "./synthetic-seed.ts";

export interface LocalApi {
  /** Where the API answers. */
  readonly url: URL;
  /** Stop the isolate and remove its state. Safe to call more than once. */
  stop(): Promise<void>;
}

/**
 * Bundle and start the Worker on host:port, then seed it as of `now`
 * (the dates of the seed follow that instant).
 */
export async function startLocalApi(
  options: LocalApiOptions,
  now: () => Date = () => new Date(),
): Promise<LocalApi> {
  const worker = await startLocalWorker({
    host: options.host,
    port: options.port,
    tmpPrefix: "local-api-",
    logToStderr: true,
    // The stop is the command's own (exit 0, state removed), not the exit
    // hook's.
    gracefulSignals: true,
  });
  try {
    await seedSynthetic(worker.d1 as unknown as D1Like, now(), {
      tides: options.tides,
    });
  } catch (error) {
    await worker.dispose();
    throw error;
  }
  return { url: worker.url, stop: () => worker.dispose() };
}
