/* eslint-disable @typescript-eslint/no-unused-vars */
// Stub for the red run: the API shape exists, every call throws until the
// stand-in is implemented.
export interface D1Options {
  maxBoundParameters?: number;
  maxQueriesPerInvocation?: number;
  maxStatementBytes?: number;
  foreignKeys?: boolean;
}
type Row = Record<string, unknown>;
export interface D1Result<T = Row> {
  success: true;
  results: T[];
  meta: Record<string, number | string | boolean>;
}
const nope = (): never => {
  throw new Error("not implemented");
};
export class D1PreparedStatement {
  bind(..._values: unknown[]): D1PreparedStatement {
    return nope();
  }
  first<T = Row>(_column?: string): Promise<T | null> {
    return nope();
  }
  all<T = Row>(): Promise<D1Result<T>> {
    return nope();
  }
  raw<T = unknown[]>(_options?: { columnNames?: boolean }): Promise<T[]> {
    return nope();
  }
  run<T = Row>(): Promise<D1Result<T>> {
    return nope();
  }
}
export class TestD1 {
  prepare(_sql: string): D1PreparedStatement {
    return nope();
  }
  batch<T = Row>(_statements: D1PreparedStatement[]): Promise<D1Result<T>[]> {
    return nope();
  }
  exec(_sql: string): Promise<{ count: number; duration: number }> {
    return nope();
  }
  resetInvocation(): void {
    nope();
  }
}
export function createTestD1(_options?: D1Options): TestD1 {
  return nope();
}
