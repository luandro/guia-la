/** What the offline worker keeps, from a finished web export. */
export interface OfflinePlan {
  core: string[];
  map: string[];
  photos: string[];
  pages: Record<string, string[]>;
  version: string;
}
export function pagePath(file: string): string | null;
export function planOffline(dist: string): OfflinePlan;
/** Writes sw.js and offline.json into `dist`. */
export function buildWorker(dist: string): OfflinePlan;
