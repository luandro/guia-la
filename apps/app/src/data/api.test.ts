import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  BoatProvenanceData,
  BoatRouteData,
  BoatScheduleListData,
  BoatSchedulePayload,
  LocalServiceData,
  TideData,
} from "@guia-la/contracts";

import {
  getApiClient,
  hasApi,
  listLocalServices,
  readBoatRoute,
  readBoatSchedules,
  readNextBoats,
  readTides,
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

// A synthetic tide day and directory in the contracts' shapes (spec
// mvp-cotijuba 7); every name is made up.
const TIDE_DAY: TideData = {
  data_available: true,
  timezone: "America/Belem",
  local_date: "2026-12-23",
  source: "Synthetic Harbour Office tide table",
  station_id: "synthetic-station-01",
  series: {
    fetched_at: "2026-11-01T12:00:00.000Z",
    valid_from: "2026-12-01T03:00:00.000Z",
    valid_until: "2026-12-31T02:59:59.000Z",
  },
  points: [
    { at: "2026-12-23T15:00:00.000Z", local_time: "12:00", height_m: 1.2 },
  ],
};

/** The server says why it has no curve and sends no point at all. */
const TIDE_UNAVAILABLE: TideData = {
  data_available: false,
  reason: "no_series",
  timezone: "America/Belem",
  local_date: "2026-12-23",
  last_good_fetch_at: null,
};

const SERVICES: LocalServiceData[] = [
  {
    id: "fx-svc-001",
    slug: "synthetic-pier-stand",
    category_id: "moto-taxi",
    name: {
      value: "Synthetic Pier Stand (fictitious)",
      locale: "pt-BR",
      fallback: false,
      machineTranslated: false,
    },
    summary: {
      value: "Fictitious stand near the pier, for tests only.",
      locale: "pt-BR",
      fallback: false,
      machineTranslated: false,
    },
    // The placeholder area code (00) is no real line's.
    contact: { phone: "(00) 0000-0001", email: null },
    source: "Synthetic Fixture Desk",
    source_url: "https://fixtures.example.invalid/cotijuba/services",
    license: "CC0-1.0",
    checked_at: "2026-12-01T12:00:00.000Z",
  },
  {
    id: "fx-svc-002",
    slug: "synthetic-village-stand",
    category_id: "moto-taxi",
    name: {
      value: "Synthetic Village Stand (fictitious)",
      locale: "pt-BR",
      fallback: false,
      machineTranslated: false,
    },
    summary: {
      value: "Fictitious record with no published contact.",
      locale: "pt-BR",
      fallback: false,
      machineTranslated: false,
    },
    contact: null,
    source: "Synthetic Fixture Desk",
    source_url: "https://fixtures.example.invalid/cotijuba/services",
    license: "CC0-1.0",
    checked_at: "2026-11-20T12:00:00.000Z",
  },
];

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

describe("tide reader", () => {
  it("reads the tides whole, for the build's destination, and sends no query key", async () => {
    // The whole result, envelope included: the tide screen compares
    // meta.valid_until with now and drops a curve that expired, so the reader
    // must not cut the answer down to its data.
    fetchMock.mockResolvedValue(answer(TIDE_DAY));

    await expect(readTides()).resolves.toEqual({
      ok: true,
      data: TIDE_DAY,
      meta: META,
    });

    // The local day comes from the server clock: a query key is a 400.
    expect(requestedUrl()).toBe(
      "https://api.example.test/v1/destinations/cotijuba/tides",
    );
  });

  it("reads for the destination the build serves", async () => {
    build.extra.destinationId = "serra";
    fetchMock.mockResolvedValue(answer(TIDE_DAY));

    await readTides();

    expect(requestedUrl()).toBe(
      "https://api.example.test/v1/destinations/serra/tides",
    );
  });

  it("keeps an unavailable answer whole: its reason is what the screen shows", async () => {
    fetchMock.mockResolvedValue(answer(TIDE_UNAVAILABLE));

    await expect(readTides()).resolves.toEqual({
      ok: true,
      data: TIDE_UNAVAILABLE,
      meta: META,
    });
  });

  it("settles a failed answer as the result instead of rejecting: the screen shows its own error and retry", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(refusal(404)));

    await expect(readTides()).resolves.toEqual({
      ok: false,
      status: 404,
      error: {
        code: "not_found",
        reason: "not_found",
        message: "no destination",
        requestId: "req-1",
      },
    });
  });

  it("settles a request that never reached the API as a failure, not as a rejection", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));

    await expect(readTides()).resolves.toEqual({
      ok: false,
      status: 0,
      error: {
        code: "internal_error",
        reason: "internal_error",
        message: "network error",
        requestId: "unknown",
      },
    });
  });
});

describe("local services reader", () => {
  it("lists the published services for the build's destination, in the route's locale, up to 100", async () => {
    fetchMock.mockResolvedValue(answer(SERVICES));

    await expect(listLocalServices("en")).resolves.toEqual(SERVICES);

    expect(requestedUrl()).toBe(
      "https://api.example.test/v1/destinations/cotijuba/services?locale=en&limit=100",
    );
  });

  it("asks in the locale it is given", async () => {
    fetchMock.mockResolvedValue(answer(SERVICES));

    await listLocalServices("pt-BR");

    expect(requestedUrl()).toBe(
      "https://api.example.test/v1/destinations/cotijuba/services?locale=pt-BR&limit=100",
    );
  });

  it("answers an empty directory as an empty list, not as a failure", async () => {
    fetchMock.mockResolvedValue(answer([]));

    await expect(listLocalServices("en")).resolves.toEqual([]);
  });

  it("is a rejected read when a record is not the contract's shape", async () => {
    // A record without its provenance is not a service the screen may show.
    const noSource: Record<string, unknown> = { ...SERVICES[0] };
    Reflect.deleteProperty(noSource, "source");
    fetchMock.mockResolvedValue(answer([noSource]));

    await expect(listLocalServices("en")).rejects.toThrow(
      "200 internal_error: invalid response body",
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

  it("rejects the tide and local services readers too, and makes no request", async () => {
    delete build.extra.apiUrl;
    platform.os = "android";

    await expect(readTides()).rejects.toThrow(/APP_API_URL/);
    await expect(listLocalServices("en")).rejects.toThrow(/APP_API_URL/);

    expect(fetchMock).not.toHaveBeenCalled();
  });
});
