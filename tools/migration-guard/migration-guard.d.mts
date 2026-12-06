export interface Finding {
  line: number;
}
export function findVirtualTables(sql: string): Finding[];
