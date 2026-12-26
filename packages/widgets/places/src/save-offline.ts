/**
 * "Save for offline" (web): keeps the guide's pages in the visitor's
 * language, the photos and the island's map on the phone. The worker in
 * tools/offline/sw.js serves them back; the cache names and the mark are
 * shared with it and the offline E2E spec holds the two together.
 *
 * It runs only when the visitor presses the button: the map is several
 * megabytes, and OpenFreeMap allows a download only when a person starts it
 * (packages/map/src/offline-map.ts quotes the terms).
 */
import {
  OFFLINE_LIMITS,
  openFreeMapLiberty,
  planOfflineMap,
  tileJsonUrls,
  type BBox,
  type MapStyle,
  type TileJson,
} from "@guia-la/map";

const MAP_CACHE = "guia-map-v1";
const PHOTO_CACHE = "guia-photos-v1";
const MARK = "/__saved-for-offline";
const PHOTO_VERSION = "X-Guia-Photo";
/** OpenFreeMap has no tile past this zoom; closer views enlarge it. */
const MAX_ZOOM = 14;

export interface SavedCopy {
  /** ISO time of the last complete save. */
  at: string;
}

/** Whether this browser can keep a copy at all. Never true on a phone app. */
export function canSaveOffline(): boolean {
  return (
    typeof navigator !== "undefined" &&
    "serviceWorker" in navigator &&
    typeof caches !== "undefined"
  );
}

export async function readSavedCopy(): Promise<SavedCopy | null> {
  const mark = await (await caches.open(MAP_CACHE)).match(MARK);
  return mark ? ((await mark.json()) as SavedCopy) : null;
}

async function fetchOk(url: string): Promise<Response> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response;
}

/** Ask the worker for the pages; it knows which ones the site has. */
async function savePages(locale: string): Promise<void> {
  // Where the site has no worker this fails; waiting for one would never end.
  await navigator.serviceWorker.register("/sw.js");
  const { active } = await navigator.serviceWorker.ready;
  if (!active) throw new Error("no offline worker");
  await new Promise<void>((resolve, reject) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = ({ data }: MessageEvent<{ ok: boolean }>) => {
      port1.close();
      if (data.ok) resolve();
      else reject(new Error("the pages were not saved"));
    };
    active.postMessage({ type: "save-pages", locale }, [port2]);
  });
}

export async function saveForOffline({
  locale,
  bounds,
  onProgress,
}: {
  locale: string;
  bounds: BBox;
  /** From 0 to 1. */
  onProgress: (done: number) => void;
}): Promise<SavedCopy> {
  await savePages(locale);
  const site = (await (await fetchOk("/offline.json")).json()) as {
    map: string[];
    photos: string[];
    photoVersions: Record<string, string>;
  };

  const { styleUrl } = openFreeMapLiberty;
  const styleResponse = await fetchOk(styleUrl);
  const style = (await styleResponse.clone().json()) as MapStyle;
  const tileLists = new Map(
    await Promise.all(
      tileJsonUrls(style).map(
        async (url) => [url, await (await fetchOk(url)).text()] as const,
      ),
    ),
  );
  const plan = planOfflineMap(
    style,
    Object.fromEntries(
      [...tileLists].map(([url, text]) => [url, JSON.parse(text) as TileJson]),
    ),
    bounds,
    MAX_ZOOM,
  );

  const map = await caches.open(MAP_CACHE);
  const photos = await caches.open(PHOTO_CACHE);
  // An address changes with its content, so a second press picks up where a
  // lost signal stopped the first. The style and the tile lists are the
  // exception: they go in at the end.
  const jobs = [
    ...[...site.map, ...plan.assets, ...plan.tiles]
      .filter((url) => !tileLists.has(url))
      .map((url) => ({ cache: map, url })),
    ...site.photos.map((url) => ({ cache: photos, url })),
  ];
  const provided = new Set([...plan.assets, ...plan.tiles]);
  const total = jobs.length;
  let bytes = 0;
  let done = 0;
  let stopped = false;
  const count = (cache: Cache, size: number) => {
    if (cache !== map) return;
    bytes += size;
    if (bytes > OFFLINE_LIMITS.bytes) {
      throw new Error("the map passes the provider's size limit");
    }
  };
  const keep = async ({ cache, url }: { cache: Cache; url: string }) => {
    const saved = await cache.match(url);
    if (saved) return count(cache, (await saved.blob()).size);
    // A photo's address stays when its picture changes, so that is checked.
    const response = await fetch(
      url,
      cache === photos ? { cache: "no-cache" } : undefined,
    );
    // The provider has no file for this font range or empty sea tile; the
    // map draws without it, online too. The guide's own map code is needed.
    if (provided.has(url) && response.status === 404) return;
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
    const body = await response.blob();
    count(cache, body.size);
    const headers = new Headers(response.headers);
    // The worker replaces a saved photo whose version is no longer this one.
    if (cache === photos) headers.set(PHOTO_VERSION, site.photoVersions[url]!);
    await cache.put(url, new Response(body, { headers }));
  };
  const work = async () => {
    try {
      for (let job = jobs.shift(); job; job = jobs.shift()) {
        await keep(job);
        done += 1;
        if (!stopped) onProgress(done / total);
      }
    } catch (error) {
      // The other downloads stop too, and say no more about their progress.
      stopped = true;
      jobs.length = 0;
      throw error;
    }
  };
  await Promise.all(Array.from({ length: OFFLINE_LIMITS.parallel }, work));

  // The style and the tile lists go in after everything they point at, and
  // the mark last: a save that stops halfway never looks finished, and leaves
  // an earlier map as it was.
  for (const [url, text] of tileLists) {
    await map.put(
      url,
      new Response(text, { headers: { "Content-Type": "application/json" } }),
    );
  }
  await map.put(styleUrl, styleResponse);
  const current = new Set([styleUrl, ...provided]);
  const host = new URL(styleUrl).origin;
  for (const { url } of await map.keys()) {
    // Tiles of an earlier map version, which nothing asks for any more.
    if (url.startsWith(host) && !current.has(url)) await map.delete(url);
  }
  const copy: SavedCopy = { at: new Date().toISOString() };
  await map.put(MARK, Response.json(copy));
  // Ask the browser not to clear the copy when the phone runs low on space.
  await navigator.storage?.persist?.().catch(() => false);
  return copy;
}
