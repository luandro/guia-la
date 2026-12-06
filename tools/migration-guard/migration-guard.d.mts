export interface Finding {
  line: number;
}
export function findPragmaRebuilds(sql: string): Finding[];
export function findVirtualTables(sql: string): Finding[];
