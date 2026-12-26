/**
 * Where the site serves MapLibre's worker file. tools/map-assets copies it
 * there from the installed package, and its test keeps the two versions
 * equal: a worker of another version draws nothing.
 */
export const MAP_WORKER_URL = "/map/maplibre-gl-worker-6.19.0.mjs";
