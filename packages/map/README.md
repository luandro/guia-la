# @guia-la/map

The map contract for guia.la widgets (D-05, phase 08 task 1).

- `contract.ts` — zod schemas and types every map surface shares:
  coordinates, bounding boxes, GeoJSON line geometry (trails), markers, the
  tile source and the map view props.
- `external-links.ts` — "open in maps" links (geo, Google, Apple) for a place.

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

- Web adapter (`map.web.tsx`, 08-1b) and native adapter (`map.native.tsx`,
  08-1c). They import this contract and add no other map dependency.
- The tile provider: D-05 picks it after the S6 report and the tile cost
  worksheet (`docs/spikes/S6.md`).

Offline regions are native only in v1 (D-10); web ignores `offlineRegion`.
