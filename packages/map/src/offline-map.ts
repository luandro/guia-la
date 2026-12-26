/**
 * What "Save for offline" downloads so the island's map opens without signal
 * (launch unit L-2, web only). Pure planning: no request is made here.
 *
 * OpenFreeMap's terms (dated 2026-12-19) allow it: "Your app may let users
 * download areas for offline use if each download is" started by the user,
 * "at most 3,000 tiles and at most 50 MB", "made with at most 4 parallel
 * requests". "Web apps don't need to set a User-Agent". OFFLINE_LIMITS holds
 * those numbers and the caller must enforce the byte and parallel ones.
 */
import type { BBox } from "./contract";

export const OFFLINE_LIMITS = {
  tiles: 3000,
  bytes: 50 * 1024 * 1024,
  parallel: 4,
} as const;

export interface TileId {
  z: number;
  x: number;
  y: number;
}

/** Web Mercator stops here; a tile row above it does not exist. */
const MAX_LATITUDE = 85.0511;

function tileX(lng: number, z: number): number {
  const count = 2 ** z;
  const x = Math.floor(((lng + 180) / 360) * count);
  return Math.min(Math.max(x, 0), count - 1);
}

function tileY(lat: number, z: number): number {
  const count = 2 ** z;
  const clamped = Math.min(Math.max(lat, -MAX_LATITUDE), MAX_LATITUDE);
  const rad = (clamped * Math.PI) / 180;
  const y = Math.floor(((1 - Math.asinh(Math.tan(rad)) / Math.PI) / 2) * count);
  return Math.min(Math.max(y, 0), count - 1);
}

/** Every tile that touches `box`, from `minZoom` to `maxZoom`. */
export function tilesIn(box: BBox, minZoom: number, maxZoom: number): TileId[] {
  const tiles: TileId[] = [];
  for (let z = minZoom; z <= maxZoom; z += 1) {
    for (let x = tileX(box.west, z); x <= tileX(box.east, z); x += 1) {
      // Row 0 is the northernmost.
      for (let y = tileY(box.north, z); y <= tileY(box.south, z); y += 1) {
        tiles.push({ z, x, y });
      }
    }
  }
  return tiles;
}

export interface TileJson {
  tiles: string[];
  minzoom?: number;
  maxzoom?: number;
}

/** The parts of a MapLibre style this reads; everything else is ignored. */
export interface MapStyle {
  sprite?: string | { url: string }[];
  glyphs?: string;
  sources: Record<string, { url?: string } & Partial<TileJson>>;
  layers: { layout?: Record<string, unknown> }[];
}

/** Tile lists the style points at: fetch these, then call planOfflineMap. */
export function tileJsonUrls(style: MapStyle): string[] {
  return Object.values(style.sources).flatMap(({ url }) => (url ? [url] : []));
}

const isStack = (value: unknown): value is string[] =>
  Array.isArray(value) &&
  value.length > 0 &&
  value.every((item) => typeof item === "string");

/** Font stacks named by any layer: a plain list, or literals in an expression. */
function fontStacks(style: MapStyle): string[] {
  const stacks = new Set<string>();
  const visit = (value: unknown): void => {
    if (!Array.isArray(value)) return;
    if (value[0] === "literal" && isStack(value[1])) {
      stacks.add(value[1].join(","));
      return;
    }
    value.forEach(visit);
  };
  for (const { layout } of style.layers) {
    const font = layout?.["text-font"];
    if (isStack(font)) stacks.add(font.join(","));
    else visit(font);
  }
  return [...stacks].sort();
}

// Latin letters with their accents, and typographic punctuation: what the six
// guide languages and Brazilian place names use.
const GLYPH_RANGES = ["0-255", "256-511", "8192-8447"];

export interface OfflineMapPlan {
  tiles: string[];
  /** Style parts: tile lists, sprite and fonts. */
  assets: string[];
}

/**
 * The addresses to save for `box`. Throws when the tiles would pass the
 * provider's limit, so a wrong box fails in a test and not on a phone.
 */
export function planOfflineMap(
  style: MapStyle,
  tileJson: Record<string, TileJson>,
  box: BBox,
  maxZoom: number,
): OfflineMapPlan {
  const tiles: string[] = [];
  for (const [name, source] of Object.entries(style.sources)) {
    const list = source.url ? tileJson[source.url] : source;
    if (!list?.tiles?.[0]) {
      if (source.url) throw new Error(`no tile list for source ${name}`);
      continue;
    }
    const template = list.tiles[0];
    const last = Math.min(maxZoom, list.maxzoom ?? maxZoom);
    for (const { z, x, y } of tilesIn(box, list.minzoom ?? 0, last)) {
      tiles.push(
        template
          .replace("{z}", String(z))
          .replace("{x}", String(x))
          .replace("{y}", String(y)),
      );
    }
  }
  if (tiles.length > OFFLINE_LIMITS.tiles) {
    throw new Error(
      `${tiles.length} tiles pass the provider's limit of ${OFFLINE_LIMITS.tiles}`,
    );
  }

  const sprites =
    typeof style.sprite === "string"
      ? [style.sprite]
      : (style.sprite ?? []).map(({ url }) => url);
  const { glyphs } = style;
  return {
    tiles,
    assets: [
      ...tileJsonUrls(style),
      ...sprites.flatMap((base) =>
        ["", "@2x"].flatMap((scale) =>
          ["json", "png"].map((type) => `${base}${scale}.${type}`),
        ),
      ),
      ...(glyphs
        ? fontStacks(style).flatMap((stack) =>
            GLYPH_RANGES.map((range) =>
              glyphs
                .replace("{fontstack}", encodeURIComponent(stack))
                .replace("{range}", range),
            ),
          )
        : []),
    ],
  };
}
