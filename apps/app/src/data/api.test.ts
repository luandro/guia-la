import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  BoatProvenanceData,
  BoatRouteData,
  BoatScheduleListData,
  BoatSchedulePayload,
} from "@guia-la/contracts";

import {
  getApiClient,
  hasApi,
  readBoatRoute,
  readBoatSchedules,
  readNextBoats,
} from "./api";

/**
 * The app's API seam (spec mvp-cotijuba 3, 4): one client for the build and
 * one reader per boat read. The build's config stands in for what Expo
 * publishes as `expo.extra`, and a settable `Platform.OS` stands in for the
 * platform. The real address rule, client and contracts run under them: every
 * assertion reads the request a reader made or what it settled to.
 */

// The build's config as Expo publishes it; each test sets its own.
const build = vi.hoisted(() => ({ extra: {} as Record<string, unknown> }));
vi.mock("expo-constants", () => ({
  default: {
    get expoConfig() {
      return { extra: build.extra };
    },
  },
}));

// api.ts tells web (same origin) from native (no API without APP_API_URL) by
// Platform.OS.
const platform = vi.hoisted(() => ({ os: "web" }));
vi.mock("react-native", () => ({
  Platform: {
    get OS() {
      return platform.os;
    },
  },
}));

const EXTRA = {
  appEnv: "development",
  appVariant: "cotijuba-web",
  destinationId: "cotijuba",
  apiUrl: "https://api.example.test",
};

const ROUTE_ID = "r-0123456789abcdef";
const META = {
  destination: "cotijuba",
  locale: "en",
  fallback: false,
  generated_at: "2026-12-23T12:00:00.000Z",
  source: "seed",
  valid_until: null,
  cache: "public-short",
} as const;

// Synthetic answers in the contracts' shapes. Every name is made up, and the
// client validates each answer, so a wrong shape fails the read here.
const PROVENANCE = {
  source: "Synthetic River Line timetable",
  source_url: "https://example.org/synthetic-timetable",
  checked_at: "2026-11-01T12:00:00.000Z",
  license: "CC-BY-4.0",
};
const LEG = {
  route_from: "Synthetic Pier A",
  route_to: "Synthetic Pier B",
};

const NEXT: BoatProvenanceData = {
  data_available: true,
  timezone: "America/Belem",
  local_date: "2026-12-23",
  departures: [
    {
      ...LEG,
      ...PROVENANCE,
      schedule_id: "fx-boat-002",
      operator: "Synthetic River Line",
      departs_at: "2026-12-23T17:00:00.000Z",
      local_date: "2026-12-23",
      local_time: "14:00",
      day: "today",
    },
  ],
  next_service_date: null,
};

const SCHEDULE: BoatSchedulePayload = {
  schedule_id: "fx-boat-002",
  operator: "Synthetic River Line",
  days: ["sat", "sun"],
  departures: ["08:00", "14:00"],
  valid_from: "2026-01-05",
  valid_until: "2026-12-20",
  validity: "current",
  exceptions: [],
  ...PROVENANCE,
};

const SCHEDULES: BoatScheduleListData = {
  data_available: true,
  timezone: "America/Belem",
  local_date: "2026-12-23",
  routes: [{ route_id: ROUTE_ID, ...LEG, schedules: [SCHEDULE] }],
};

const ROUTE: BoatRouteData = {
  data_available: true,
  timezone: "America/Belem",
  local_date: "2026-12-23",
  route: { route_id: ROUTE_ID, ...LEG },
  schedules: [SCHEDULE],
  days: [
    {
      local_date: "2026-12-23",
      weekday: "wed",
      day: "today",
      exception: false,
      departures: [
        {
          schedule_id: "fx-boat-002",
          operator: "Synthetic River Line",
          local_time: "14:00",
          departs_at: "2026-12-23T17:00:00.000Z",
          departed: false,
        },
      ],
    },
  ],
};

const READERS = [
  ["next boats", () => readNextBoats()],
  ["schedule list", () => readBoatSchedules()],
  ["one route", () => readBoatRoute(ROUTE_ID)],
] as const;

const fetchMock =
  vi.fn<(input: string, init?: RequestInit) => Promise<Response>>();

/** A successful answer: the data in the API's success envelope. */
function answer(data: unknown, status = 200): Response {
  return new Response(JSON.stringify({ data, meta: META }), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/** The API's error envelope, as an answer that did not succeed. */
function refusal(status: number): Response {
  return new Response(
    JSON.stringify({
      error: {
        code: "not_found",
        reason: "not_found",
        message: "no destination",
        requestId: "req-1",
      },
    }),
    { status, headers: { "content-type": "application/json" } },
  );
}

/** The URL of the one request a read made. */
function requestedUrl(): string {
  expect(fetchMock).toHaveBeenCalledTimes(1);
  return String(fetchMock.mock.calls[0]?.[0]);
}

beforeEach(() => {
  build.extra = { ...EXTRA };
  platform.os = "web";
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("api client of the build", () => {
  it("reads through the API address the build publishes", async () => {
    expect(hasApi()).toBe(true);
    fetchMock.mockResolvedValue(answer(NEXT));

    await readNextBoats();

    expect(requestedUrl()).toMatch(/^https:\/\/api\.example\.test\//);
  });

  it("joins a published address that ends in a slash to the route without a gap", async () => {
    build.extra.apiUrl = "https://api.example.test/";
    fetchMock.mockResolvedValue(answer(SCHEDULES));

    await readBoatSchedules();

    expect(requestedUrl()).toBe(
      "https://api.example.test/v1/destinations/cotijuba/boats/schedules",
    );
  });

  it("is null when the build has no API: APP_API_URL is unset on native", () => {
    delete build.extra.apiUrl;
    platform.os = "ios";

    expect(getApiClient()).toBeNull();
    expect(hasApi()).toBe(false);
  });

  it("reads from the page's own origin on web when APP_API_URL is unset", async () => {
    delete build.extra.apiUrl;
    platform.os = "web";
    fetchMock.mockResolvedValue(answer(NEXT));

    await readNextBoats();

    expect(requestedUrl()).toBe(
      "/v1/destinations/cotijuba/boats/next?provenance=1",
    );
  });

  it("is still the web build when react-native-web renders outside a browser, as a static export does", async () => {
    // Platform.OS is "ssr" wherever react-native-web finds no window. The
    // exported page is that web build, so it has the API the hydrated page
    // has, and its raw HTML holds the loading state (spec mvp-cotijuba 6).
    delete build.extra.apiUrl;
    platform.os = "ssr";

    expect(hasApi()).toBe(true);

    fetchMock.mockResolvedValue(answer(SCHEDULES));
    await readBoatSchedules();
    expect(requestedUrl()).toBe("/v1/destinations/cotijuba/boats/schedules");
  });
});

describe("boat readers", () => {
  it("reads the next boats for the build's destination and asks for their provenance", async () => {
    // The card shows a source and a checked date only when the answer carries
    // them (spec mvp-cotijuba 5).
    fetchMock.mockResolvedValue(answer(NEXT));

    await expect(readNextBoats()).resolves.toEqual(NEXT);

    expect(requestedUrl()).toBe(
      "https://api.example.test/v1/destinations/cotijuba/boats/next?provenance=1",
    );
  });

  it("reads the schedule list for the build's destination", async () => {
    fetchMock.mockResolvedValue(answer(SCHEDULES));

    await expect(readBoatSchedules()).resolves.toEqual(SCHEDULES);

    expect(requestedUrl()).toBe(
      "https://api.example.test/v1/destinations/cotijuba/boats/schedules",
    );
  });

  it("reads one route of the build's destination by its id", async () => {
    fetchMock.mockResolvedValue(answer(ROUTE));

    await expect(readBoatRoute(ROUTE_ID)).resolves.toEqual(ROUTE);

    expect(requestedUrl()).toBe(
      `https://api.example.test/v1/destinations/cotijuba/boats/routes/${ROUTE_ID}`,
    );
  });

  it("reads for the destination the build serves", async () => {
    build.extra.destinationId = "serra";
    fetchMock.mockResolvedValue(answer(SCHEDULES));

    await readBoatSchedules();

    expect(requestedUrl()).toBe(
      "https://api.example.test/v1/destinations/serra/boats/schedules",
    );
  });
});

describe("a failed answer", () => {
  it.each(READERS)(
    "rejects the read of the %s with the status, code and message",
    async (_name, read) => {
      fetchMock.mockImplementation(() => Promise.resolve(refusal(404)));

      await expect(read()).rejects.toThrow(
        "API 404 not_found: no destination (request req-1)",
      );
    },
  );

  it("is a rejected read when the request itself fails", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));

    await expect(readNextBoats()).rejects.toThrow(
      "0 internal_error: network error",
    );
  });

  it("is a rejected read when the body is not the contract's shape", async () => {
    fetchMock.mockResolvedValue(
      new Response("<html>Bad Gateway</html>", {
        status: 502,
        headers: { "content-type": "text/html" },
      }),
    );

    await expect(readNextBoats()).rejects.toThrow(
      "502 internal_error: invalid response body",
    );
  });
});

describe("a build with no API", () => {
  it("rejects every reader, naming APP_API_URL, and makes no request", async () => {
    delete build.extra.apiUrl;
    platform.os = "android";

    for (const [, read] of READERS) {
      await expect(read()).rejects.toThrow(/APP_API_URL/);
    }

    expect(fetchMock).not.toHaveBeenCalled();
  });
});
