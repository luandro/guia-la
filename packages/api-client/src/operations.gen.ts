// GENERATED from the OpenAPI document of @guia-la/contracts (packages/contracts/openapi.json) by pnpm api:generate. Do not edit.

/** Runtime operation metadata: HTTP method, OpenAPI path template, parameter names. */
export const operations = {
  getAdminWhoami: {
    method: "GET",
    path: "/v1/admin/destinations/{slug}/whoami",
    params: ["slug"],
    query: [],
  },
  getDestination: {
    method: "GET",
    path: "/v1/destinations/{slug}",
    params: ["slug"],
    query: [],
  },
  getMetaBuild: {
    method: "GET",
    path: "/v1/meta/build",
    params: [],
    query: [],
  },
  getNextBoats: {
    method: "GET",
    path: "/v1/destinations/{slug}/boats/next",
    params: ["slug"],
    query: ["limit"],
  },
  getPlace: {
    method: "GET",
    path: "/v1/destinations/{slug}/places/{placeSlug}",
    params: ["slug", "placeSlug"],
    query: ["locale"],
  },
  getTides: {
    method: "GET",
    path: "/v1/destinations/{slug}/tides",
    params: ["slug"],
    query: [],
  },
  listPlaces: {
    method: "GET",
    path: "/v1/destinations/{slug}/places",
    params: ["slug"],
    query: ["locale", "category", "limit"],
  },
} as const;

export type OperationId = keyof typeof operations;
