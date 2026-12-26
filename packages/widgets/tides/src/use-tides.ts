// Loads the tide answer with a hard deadline (legacy #60: no screen spins
// forever) and keeps the view honest while it stays open: when the answer's
// validity ends, the curve or table is replaced by the unavailable state without a new
// request. The shared AsyncState of 08-8a replaces the local deadline later.
import type { ApiClient, ApiResult } from "@guia-la/api-client";
import type { TideData } from "@guia-la/contracts";
import { useCallback, useEffect, useState } from "react";

import { toTidesView, type TidesView } from "./view";

/** A hung read becomes an error with retry after this long (phase 08 gate). */
export const TIDE_DEADLINE_MS = 5000;
/** setTimeout's largest delay; a longer wait is re-armed. */
const MAX_TIMER_MS = 2 ** 31 - 1;

export type TideLoader = () => Promise<ApiResult<TideData>>;

/** A loader bound to one destination; widgets never fetch arbitrary URLs. */
export function tideLoader(
  client: Pick<ApiClient, "getTides">,
  slug: string,
): TideLoader {
  return () => client.getTides({ slug });
}

/**
 * The loader is the resource identity: a new loader (another destination)
 * restarts the read and drops the previous one's answer. Keep it stable for
 * one destination, for example by creating it with tideLoader in a useMemo.
 */
export function useTides(
  load: TideLoader,
  deadlineMs: number = TIDE_DEADLINE_MS,
): { view: TidesView; retry: () => void } {
  // The result is kept with the loader that produced it, so the render right
  // after a loader change shows loading instead of the previous answer.
  const [stored, setStored] = useState<{
    load: TideLoader;
    value: ApiResult<TideData> | "loading" | "failed";
  }>({ load, value: "loading" });
  const setResult = useCallback(
    (value: ApiResult<TideData> | "loading" | "failed") =>
      setStored({ load, value }),
    [load],
  );
  const result = stored.load === load ? stored.value : "loading";
  const [attempt, setAttempt] = useState(0);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let current = true;
    setResult("loading");
    const deadline = setTimeout(() => {
      if (current) setResult("failed");
      current = false;
    }, deadlineMs);
    load().then(
      (value) => {
        if (!current) return;
        current = false;
        clearTimeout(deadline);
        setResult(value);
      },
      () => {
        if (!current) return;
        current = false;
        clearTimeout(deadline);
        setResult("failed");
      },
    );
    return () => {
      current = false;
      clearTimeout(deadline);
    };
  }, [load, attempt, deadlineMs, setResult]);

  const view: TidesView =
    result === "loading"
      ? { kind: "loading" }
      : result === "failed"
        ? { kind: "error" }
        : toTidesView(result, new Date());

  // Re-render when the tides' validity ends, so the expiry check runs again.
  const expiresAt =
    view.kind === "curve" || view.kind === "table"
      ? Date.parse(view.validUntil)
      : null;
  useEffect(() => {
    if (expiresAt === null) return;
    const wait = Math.max(0, expiresAt - Date.now());
    const timer = setTimeout(
      () => setTick((tick) => tick + 1),
      Math.min(wait, MAX_TIMER_MS),
    );
    return () => clearTimeout(timer);
  }, [expiresAt, tick]);

  const retry = useCallback(() => setAttempt((value) => value + 1), []);
  return { view, retry };
}
