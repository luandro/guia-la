/**
 * @guia-la/map contract (PR 08-1a, D-05). One typed contract shared by the
 * web and native adapters, and by the static-image fallback that review A4
 * keeps available if spike S6 fails. Lives outside the Expo route tree.
 *
 * Coordinates are {lat, lng} objects; GeoJSON geometry keeps the GeoJSON
 * [lng, lat(, elevation)] position order.
 */
import { CATEGORY_IDS, isSlug } from "@guia-la/core";
import { z } from "zod";

const latitude = z.number().min(-90).max(90);
const longitude = z.number().min(-180).max(180);

export const latLngSchema = z.object({ lat: latitude, lng: longitude });
export type LatLng = z.infer<typeof latLngSchema>;

/** A bounding box that does not cross the antimeridian. */
export const bboxSchema = z
  .object({
    west: longitude,
    south: latitude,
    east: longitude,
    north: latitude,
  })
  .refine((b) => b.west < b.east, { message: "west must be less than east" })
  .refine((b) => b.south < b.north, {
    message: "south must be less than north",
  });
export type BBox = z.infer<typeof bboxSchema>;

const position = z.union([
  z.tuple([longitude, latitude]),
  z.tuple([longitude, latitude, z.number()]),
]);

/** GeoJSON LineString; an optional third value is elevation in metres. */
export const lineStringSchema = z.object({
  type: z.literal("LineString"),
  coordinates: z.array(position).min(2),
});
export type LineString = z.infer<typeof lineStringSchema>;

export const mapMarkerSchema = z.object({
  id: z.string().refine(isSlug, { message: "marker id must be a slug" }),
  position: latLngSchema,
  /** The place's name in the visitor's language: the pin's accessible name. */
  label: z.string().trim().min(1).optional(),
  /** Optional pin fill color (#RGB or #RRGGBB) from the theme's kind palette. */
  color: z
    .string()
    .regex(/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, "hex color")
    .optional(),
  /** Optional place kind id so the pin shows the same icon as the list and home. */
  icon: z.enum(CATEGORY_IDS).optional(),
});
export type MapMarker = z.infer<typeof mapMarkerSchema>;

// The OSMF tile usage policy forbids heavy app use and bulk offline download
// of tile.openstreetmap.org (SPEC.md §8, ADR-0006), so no style may point there.
const OSMF_TILE_HOST = "tile.openstreetmap.org";

function isOsmfTileHost(url: string): boolean {
  // No DOM lib here, so read the authority by hand; z.url() already checked
  // the shape and normalized it. Strip userinfo, port and trailing dots.
  const authority = /^[a-z]+:\/\/([^/?#]*)/i.exec(url)?.[1] ?? "";
  const host = authority
    .replace(/^.*@/, "")
    .replace(/:\d*$/, "")
    .replace(/\.+$/, "")
    .toLowerCase();
  return host === OSMF_TILE_HOST || host.endsWith(`.${OSMF_TILE_HOST}`);
}

export const tileSourceSchema = z.object({
  styleUrl: z
    // normalize decodes percent-encoding and lowercases the host first.
    .url({ protocol: /^https$/, normalize: true })
    .refine((url) => !isOsmfTileHost(url), {
      message: "tile.openstreetmap.org is not allowed (OSMF tile policy)",
    }),
  /** Provider and ODbL attribution, shown on every rendered map. */
  attribution: z.string().trim().min(1),
});
export type TileSource = z.infer<typeof tileSourceSchema>;

/**
 * interactive: MapLibre (selected only with qualifying S6 evidence).
 * static: static image plus external maps links (review A4 fallback).
 */
export const mapModes = ["interactive", "static"] as const;
export type MapMode = (typeof mapModes)[number];

const markers = z
  .array(mapMarkerSchema)
  .refine((list) => new Set(list.map((m) => m.id)).size === list.length, {
    message: "marker ids must be unique",
  });

const shared = {
  center: latLngSchema,
  zoom: z.number().min(0).max(22),
  markers,
  lines: z.array(lineStringSchema).optional(),
  /** How far the visitor can pan; the map cannot leave this box. */
  bounds: bboxSchema.optional(),
  /** Native only in v1; web ignores it (D-10). */
  offlineRegion: bboxSchema.optional(),
};

export const mapViewPropsSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("interactive"),
    ...shared,
    tiles: tileSourceSchema,
  }),
  z.object({
    mode: z.literal("static"),
    ...shared,
    tiles: tileSourceSchema.optional(),
  }),
]);
export type MapViewData = z.infer<typeof mapViewPropsSchema>;

/** Props every adapter (web, native, static fallback) accepts. */
export type MapViewProps = MapViewData & {
  onMarkerPress?: (id: string) => void;
  /** The pin to highlight. Changing it does not redraw the map. */
  selectedId?: string;
  /** Called once when the style or tiles fail to load; the pins still work. */
  onTilesUnavailable?: () => void;
  /** Called once when the first of the map itself is there, not only pins. */
  onMapDrawn?: () => void;
  /** Called once when none of the map could be drawn, only the pins. */
  onMapBlank?: () => void;
  /** Called when no map can be drawn at all (no WebGL, or no adapter yet). */
  onMapUnavailable?: () => void;
};
