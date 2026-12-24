/**
 * API reads for widget hosts (spec mvp-cotijuba 4): one read per input,
 * bounded by a deadline, with retry.
 */

export const API_READ_DEADLINE_MS = 5_000;

export type ApiReadError =
  | { kind: "timeout" }
  | { kind: "failed"; message: string }
  | { kind: "unavailable" };

export type ApiReadState<T> =
  | { status: "loading" }
  | { status: "loaded"; data: T }
  | { status: "error"; error: ApiReadError };

export type ApiReadReader<T> = () => Promise<T>;

export function startApiReadAttempt<T>(
  _read: ApiReadReader<T>,
  _settle: (state: ApiReadState<T>) => void,
): () => void {
  return () => {};
}

export function useApiRead<T>(
  _input: string,
  _read: ApiReadReader<T> | null,
): { state: ApiReadState<T>; retry: () => void } {
  return { state: { status: "loading" }, retry: () => {} };
}
