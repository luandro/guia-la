// GENERATED from the OpenAPI document of @guia-la/contracts (packages/contracts/openapi.json) by pnpm api:generate. Do not edit.

/** Runtime operation metadata: HTTP method, OpenAPI path template, parameter names, whether a body is sent. */
export const operations = {
  createAdminPlace: {
    method: "POST",
    path: "/v1/admin/destinations/{slug}/places",
    params: ["slug"],
    query: [],
    body: true,
  },
  getAdminCost: {
    method: "GET",
    path: "/v1/admin/destinations/{slug}/cost",
    params: ["slug"],
    query: ["from", "to"],
    body: false,
  },
  getAdminPlace: {
    method: "GET",
    path: "/v1/admin/destinations/{slug}/places/{placeId}",
    params: ["slug", "placeId"],
    query: [],
    body: false,
  },
  getAdminWhoami: {
    method: "GET",
    path: "/v1/admin/destinations/{slug}/whoami",
    params: ["slug"],
    query: [],
    body: false,
  },
  getDestination: {
    method: "GET",
    path: "/v1/destinations/{slug}",
    params: ["slug"],
    query: [],
    body: false,
  },
  getMetaBuild: {
    method: "GET",
    path: "/v1/meta/build",
    params: [],
    query: [],
    body: false,
  },
  getNextBoats: {
    method: "GET",
    path: "/v1/destinations/{slug}/boats/next",
    params: ["slug"],
    query: ["limit", "provenance"],
    body: false,
  },
  getPlace: {
    method: "GET",
    path: "/v1/destinations/{slug}/places/{placeSlug}",
    params: ["slug", "placeSlug"],
    query: ["locale"],
    body: false,
  },
  getTides: {
    method: "GET",
    path: "/v1/destinations/{slug}/tides",
    params: ["slug"],
    query: [],
    body: false,
  },
  listAdminPlaces: {
    method: "GET",
    path: "/v1/admin/destinations/{slug}/places",
    params: ["slug"],
    query: ["limit", "cursor"],
    body: false,
  },
  listBoatSchedules: {
    method: "GET",
    path: "/v1/destinations/{slug}/boats/schedules",
    params: ["slug"],
    query: [],
    body: false,
  },
  listPlaces: {
    method: "GET",
    path: "/v1/destinations/{slug}/places",
    params: ["slug"],
    query: ["locale", "category", "limit"],
    body: false,
  },
  publishAdminPlace: {
    method: "POST",
    path: "/v1/admin/destinations/{slug}/places/{placeId}/publish",
    params: ["slug", "placeId"],
    query: [],
    body: true,
  },
  registerAdminMedia: {
    method: "POST",
    path: "/v1/admin/destinations/{slug}/places/{placeId}/media",
    params: ["slug", "placeId"],
    query: [],
    body: true,
  },
  unpublishAdminPlace: {
    method: "POST",
    path: "/v1/admin/destinations/{slug}/places/{placeId}/unpublish",
    params: ["slug", "placeId"],
    query: [],
    body: true,
  },
  updateAdminPlace: {
    method: "PATCH",
    path: "/v1/admin/destinations/{slug}/places/{placeId}",
    params: ["slug", "placeId"],
    query: [],
    body: true,
  },
} as const;

export type OperationId = keyof typeof operations;
