import type { ApiClient } from "@guia-la/api-client";
import type { LocalServiceData } from "@guia-la/contracts";

/** What the directory can show after one read. */
export type LocalServicesResult =
  | { state: "ready"; services: LocalServiceData[]; fetchedAt: string }
  | { state: "empty"; fetchedAt: string }
  | { state: "error"; reason: "timeout" | "network" | "server" | "invalid" };

export type LoadOptions = {
  /** Destination slug, e.g. "cotijuba". */
  destination: string;
  /** Requested locale; the API answers with its own fallback flags. */
  locale?: string;
  /** Only this category (the linked place's), e.g. "moto-taxi". */
  category?: string;
  /** Give up and show the error card after this long; default 4000 ms. */
  timeoutMs?: number;
};

/** The phase rule: an error card with retry within 5 s, never a spinner. */
export const DEFAULT_TIMEOUT_MS = 4000;

const TIMEOUT = Symbol("timeout");

/**
 * Read the directory once through the typed client. Never fabricates rows:
 * a failed or slow read is an error the screen shows with retry, and an
 * empty list is an honest empty state. Connectivity is judged by the read
 * itself, never by navigator.onLine (legacy #66); cached snapshots are 08-6.
 */
export async function loadLocalServices(
  client: Pick<ApiClient, "listLocalServices">,
  options: LoadOptions,
): Promise<LocalServicesResult> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<typeof TIMEOUT>((resolve) => {
    timer = setTimeout(() => resolve(TIMEOUT), timeoutMs);
  });
  try {
    const result = await Promise.race([
      client.listLocalServices(
        { slug: options.destination },
        {
          ...(options.locale ? { locale: options.locale } : {}),
          ...(options.category ? { category: options.category } : {}),
          limit: "100",
        },
      ),
      timeout,
    ]);
    if (result === TIMEOUT) return { state: "error", reason: "timeout" };
    if (!result.ok) {
      if (result.status === 0) return { state: "error", reason: "network" };
      if (result.status >= 500) return { state: "error", reason: "server" };
      return { state: "error", reason: "invalid" };
    }
    const fetchedAt = result.meta.generated_at;
    return result.data.length === 0
      ? { state: "empty", fetchedAt }
      : { state: "ready", services: result.data, fetchedAt };
  } catch {
    return { state: "error", reason: "network" };
  } finally {
    clearTimeout(timer);
  }
}
