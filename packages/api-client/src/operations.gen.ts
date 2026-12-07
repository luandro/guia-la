// RED stub (07-4d): pnpm api:generate writes the real table.
export const operations = {
  getMetaBuild: {
    method: "GET",
    path: "/v1/meta/build",
    params: [],
    query: [],
  },
  getDestination: {
    method: "GET",
    path: "/v1/destinations/{slug}",
    params: ["slug"],
    query: [],
  },
  listPlaces: {
    method: "GET",
    path: "/v1/destinations/{slug}/places",
    params: ["slug"],
    query: ["locale", "category", "limit"],
  },
  getPlace: {
    method: "GET",
    path: "/v1/destinations/{slug}/places/{placeSlug}",
    params: ["slug", "placeSlug"],
    query: ["locale"],
  },
  getNextBoats: {
    method: "GET",
    path: "/v1/destinations/{slug}/boats/next",
    params: ["slug"],
    query: ["limit"],
  },
  getTides: {
    method: "GET",
    path: "/v1/destinations/{slug}/tides",
    params: ["slug"],
    query: [],
  },
};

export type OperationId = keyof typeof operations;
