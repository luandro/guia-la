import type { TileSource } from "./contract.js";

/**
 * OpenFreeMap "Liberty" style: the pilot tile source the owner chose on
 * 2026-12-19 (D-05 worksheet, docs/spikes/S6.md). No key, no account, no SLA.
 * The OpenMapTiles and OpenStreetMap credits are required by their licenses.
 * Offline downloads from this host must stay within its terms (at most 3,000
 * tiles and 50 MB per user-started download, a unique User-Agent): native only.
 */
export const openFreeMapLiberty: TileSource = {
  styleUrl: "https://tiles.openfreemap.org/styles/liberty",
  attribution: "OpenFreeMap © OpenMapTiles Data from OpenStreetMap",
};
