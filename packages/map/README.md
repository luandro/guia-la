# @guia-la/map

The map contract for guia.la widgets (D-05, phase 08 task 1).

- `contract.ts` — zod schemas and types every map surface shares:
  coordinates, bounding boxes, GeoJSON line geometry (trails), markers, the
  tile source and the map view props.
- `external-links.ts` — "open in maps" links (geo, Google, Apple) for a place.
- `tile-sources.ts` — `openFreeMapLiberty`, the pilot tile source the owner
  chose on 2026-12-19 (no key, no account, no SLA).
- `map.web.tsx` — the MapLibre web adapter (`maplibre-gl` 6.19.0). Interactive
  mode only; it renders no text of its own and calls `onTilesUnavailable` once
  if the style or tiles fail, so the widget shows its localized notice while
  markers stay usable. If the remote style never loads, it switches to an empty
  local style so trail lines still draw.

## Modes

| Mode | Renders | When |
| --- | --- | --- |
| `interactive` | MapLibre (`maplibre-gl` on web, `@maplibre/maplibre-react-native` on native) | Only after spike S6 gives qualifying evidence (08-1d) |
| `static` | Static image plus external maps links | The review A4 fallback; always available |

Interactive mode requires a tile source. Static mode may omit one.

## Rules the contract enforces

- Tile styles are `https` and never point at `tile.openstreetmap.org`
  (OSMF tile usage policy; SPEC.md §8, ADR-0006).
- Every tile source carries a non-empty attribution, shown on the map (ODbL).
- Geometry uses GeoJSON `[lng, lat(, elevation)]` order; malformed or
  out-of-range positions are rejected.
- Marker ids are slugs and unique within one map.

## Not here yet

- Native adapter (`map.native.tsx`, 08-1c). It needs the S6 dev build first.
- Accessible marker names: the places widget (08-2c) supplies localized labels.

Offline regions are native only in v1 (D-10); web ignores `offlineRegion`.
