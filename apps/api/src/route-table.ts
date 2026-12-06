// RED stub
export interface RouteRow {
  method: string;
  path: string;
  auth: "public" | "editor" | "admin";
  tenancy: "scoped" | "none";
  cacheClass: string;
}
export const ROUTE_TABLE: RouteRow[] = [];
export function diffRouteTable(
  mounted: { method: string; path: string }[],
  table: RouteRow[],
) {
  void mounted;
  void table;
  return { missing: [] as string[], extra: [] as string[] };
}
