// Contracts of the editor place routes under /v1/admin (07-6a). Looked up by
// name, so a missing schema fails an assertion here instead of breaking the
// import. What is valid is never read from the schemas: each test says it.
import { UI_LOCALES } from "@guia-la/core";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

import * as contracts from "./index";
import type { Operation } from "./operations";

type Schema = z.ZodType;

const byName = (name: string): Schema => {
  const found = (contracts as unknown as Record<string, unknown>)[name];
  expect(found, `contracts.${name}`).toBeDefined();
  return found as Schema;
};
const operation = (id: string): Operation => {
  const found = (contracts.OPERATIONS as Record<string, Operation | undefined>)[
    id
  ];
  expect(found, `OPERATIONS.${id}`).toBeDefined();
  return found as Operation;
};
/** A schema's verdict, so a table reads as one assertion per value. */
const accepts = (schema: Schema, value: unknown) =>
  schema.safeParse(value).success;
const createBodyFor = (defaultLocale: string): Schema =>
  (byName("adminPlaceCreateBody") as unknown as (l: string) => Schema)(
    defaultLocale,
  );
const updateBodyFor = (defaultLocale: string): Schema =>
  (byName("adminPlaceUpdateBody") as unknown as (l: string) => Schema)(
    defaultLocale,
  );

const META = {
  destination: "cotijuba",
  locale: "en",
  fallback: false,
  generated_at: "2026-12-06T12:00:00.000Z",
  source: "d1",
  valid_until: null,
  cache: "private-no-store",
} as const;
const ENTRY = {
  name: "Praia do Sol",
  summary: "A long beach west of town.",
  machineTranslated: false,
};
const CREATE = {
  slug: "praia-do-sol",
  category_id: "beach",
  lat: -1.2,
  lng: -48.6,
  source: "synthetic",
  source_url: "https://example.invalid/praia-do-sol",
  checked_at: "2026-11-01T00:00:00.000Z",
  license: "CC-BY-4.0",
  content: { en: ENTRY },
};
const PLACE = {
  id: "6f1c9d2e-3b4a-4c5d-8e9f-0a1b2c3d4e5f",
  slug: CREATE.slug,
  category_id: "beach",
  lat: -1.2,
  lng: -48.6,
  content: { en: ENTRY },
  source: "synthetic",
  source_url: "https://example.invalid/praia-do-sol",
  checked_at: "2026-11-01T00:00:00.000Z",
  license: "CC-BY-4.0",
  status: "draft",
  version: 1,
};
const over = (base: object, change: object) => ({ ...base, ...change });

describe("the four admin place operations", () => {
  it("are listed once each, with their method, body, success status and errors, behind the Access header", () => {
    expect(operation("listAdminPlaces")).toMatchObject({
      method: "GET",
      path: "/v1/admin/destinations/:slug/places",
      errors: [400, 401, 403, 500],
      security: "cfAccess",
    });
    expect(operation("createAdminPlace")).toMatchObject({
      method: "POST",
      path: "/v1/admin/destinations/:slug/places",
      successStatus: 201,
      errors: [400, 401, 403, 409, 422, 500],
      security: "cfAccess",
    });
    expect(operation("getAdminPlace")).toMatchObject({
      method: "GET",
      path: "/v1/admin/destinations/:slug/places/:placeId",
      errors: [400, 401, 403, 404, 500],
      security: "cfAccess",
    });
    expect(operation("updateAdminPlace")).toMatchObject({
      method: "PATCH",
      path: "/v1/admin/destinations/:slug/places/:placeId",
      errors: [400, 401, 403, 404, 409, 422, 500],
      security: "cfAccess",
    });
    // No read answers 404 for an unknown destination: that is a 403.
    expect(operation("listAdminPlaces").errors).not.toContain(404);
    // Only the two writes carry a body.
    expect(operation("listAdminPlaces").body).toBeUndefined();
    expect(operation("getAdminPlace").body).toBeUndefined();
    expect(operation("createAdminPlace").body).toBe(
      byName("adminPlaceCreateBodySchema"),
    );
    expect(operation("updateAdminPlace").body).toBe(
      byName("adminPlaceUpdateBodySchema"),
    );
    expect(operation("createAdminPlace").response).toBe(
      byName("adminPlaceResponseSchema"),
    );
    expect(operation("listAdminPlaces").response).toBe(
      byName("adminPlaceListResponseSchema"),
    );
  });

  it("reuse the exported params and query schemas; only the list takes query keys", () => {
    const list = operation("listAdminPlaces");
    expect(list.params).toBe(contracts.destinationParamsSchema);
    // The list pages, so it is the one route with a query of its own.
    expect(list.query).toBe(byName("adminPlaceListQuerySchema"));
    const detail = operation("getAdminPlace");
    expect(detail.params).toBe(byName("adminPlaceParamsSchema"));
    expect(detail.query).toBe(byName("adminPlaceQuerySchema"));
    expect(operation("createAdminPlace").params).toBe(list.params);
    expect(operation("updateAdminPlace").params).toBe(detail.params);
    expect(
      accepts(detail.params!, { slug: "cotijuba", placeId: PLACE.id }),
    ).toBe(true);
    for (const bad of [
      { slug: "cotijuba", placeId: "pa-praia" },
      { slug: "cotijuba", placeId: "6f1c9d2e3b4a4c5d8e9f0a1b2c3d4e5f" },
      { slug: "cotijuba", placeId: "" },
      { slug: "Not_A_Slug", placeId: PLACE.id },
      { slug: "cotijuba" },
      { slug: "cotijuba", placeId: PLACE.id, extra: 1 },
    ]) {
      expect(accepts(detail.params!, bad), JSON.stringify(bad)).toBe(false);
    }
    expect(accepts(list.query!, {})).toBe(true);
    for (const key of ["destination", "locale", "limit", "status"]) {
      expect(accepts(list.query!, { [key]: "x" }), key).toBe(false);
    }
  });
});

describe("the create body", () => {
  const body = () => byName("adminPlaceCreateBodySchema");

  it("accepts a place and refuses a key the server owns, an unknown key, or a missing field", () => {
    expect(accepts(body(), CREATE)).toBe(true);
    for (const key of [
      "id",
      "destination_id",
      "status",
      "version",
      "created_by",
      "actor_role",
    ]) {
      expect(accepts(body(), over(CREATE, { [key]: "x" })), key).toBe(false);
    }
    for (const key of Object.keys(CREATE)) {
      const rest: Record<string, unknown> = { ...CREATE };
      delete rest[key];
      expect(accepts(body(), rest), "without " + key).toBe(false);
    }
    for (const notAnObject of [null, [], "place", 42]) {
      expect(accepts(body(), notAnObject)).toBe(false);
    }
  });

  it("checks every field", () => {
    const bad: [string, object][] = [
      ["an empty slug", { slug: "" }],
      ["an upper-case slug", { slug: "Praia" }],
      ["an underscore in the slug", { slug: "praia_sol" }],
      ["a slug of 201 characters", { slug: "a".repeat(201) }],
      ["an empty category", { category_id: "" }],
      ["a category id that is not text", { category_id: 7 }],
      ["latitude 91", { lat: 91 }],
      ["latitude -91", { lat: -91 }],
      ["a NaN latitude", { lat: NaN }],
      ["a latitude as text", { lat: "1" }],
      ["longitude 181", { lng: 181 }],
      ["longitude -181", { lng: -181 }],
      ["an empty source", { source: "" }],
      ["a blank source", { source: "   " }],
      ["an http source", { source_url: "http://example.invalid/x" }],
      ["a source without a host", { source_url: "https://" }],
      ["a source without slashes", { source_url: "https:example.invalid" }],
      ["a source without a scheme", { source_url: "example.invalid/x" }],
      ["an ftp source", { source_url: "ftp://example.invalid/x" }],
      ["a source that is not a URL", { source_url: "not a url" }],
      ["a checked_at without a zone", { checked_at: "2026-11-01T00:00:00" }],
      [
        "a checked_at with an offset",
        { checked_at: "2026-11-01T00:00:00+02:00" },
      ],
      ["a checked_at that is a date only", { checked_at: "2026-11-01" }],
      [
        "a checked_at that is not a date",
        { checked_at: "2026-11-01T00:00:00Z!" },
      ],
      ["a checked_at before the epoch", { checked_at: "1969-12-31T23:59:59Z" }],
      ["a checked_at that is text", { checked_at: "last Tuesday" }],
      ["an empty license", { license: "" }],
      ["content without a locale", { content: {} }],
      ["content that is not an object", { content: [] }],
      ["a locale outside the six", { content: { xx: ENTRY } }],
      ["a partial entry", { content: { en: { name: "N" } } }],
      [
        "an entry with an extra key",
        { content: { en: { ...ENTRY, notes: "x" } } },
      ],
      ["an empty name", { content: { en: { ...ENTRY, name: "" } } }],
      ["an empty summary", { content: { en: { ...ENTRY, summary: "" } } }],
      [
        "a machineTranslated that is text",
        { content: { en: { ...ENTRY, machineTranslated: "no" } } },
      ],
    ];
    for (const [name, change] of bad) {
      expect(accepts(body(), over(CREATE, change)), name).toBe(false);
    }
  });

  it("takes the whole range of a coordinate, and a slug of up to 100 characters like every path and query slug", () => {
    expect(accepts(body(), over(CREATE, { lat: 90, lng: -180 }))).toBe(true);
    expect(accepts(body(), over(CREATE, { lat: -90, lng: 180 }))).toBe(true);
    expect(accepts(body(), { ...CREATE, lat: 0, lng: 0 })).toBe(true);
    // 07-6a round 2: the public routes' own constraint, so a slug a write
    // stores is one a path can look up.
    expect(accepts(body(), over(CREATE, { slug: "a".repeat(100) }))).toBe(true);
    expect(accepts(body(), over(CREATE, { slug: "a".repeat(101) }))).toBe(
      false,
    );
    expect(
      accepts(updateBodyFor("en"), { version: 1, slug: "a".repeat(100) }),
    ).toBe(true);
    expect(
      accepts(updateBodyFor("en"), { version: 1, slug: "a".repeat(101) }),
    ).toBe(false);
    // The six locales, each a complete entry; a translation may be machine translated.
    const all = Object.fromEntries(
      ["en", "pt-BR", "es", "fr", "nl", "de"].map((l) => [
        l,
        l === "en" ? ENTRY : { ...ENTRY, machineTranslated: true },
      ]),
    );
    expect(accepts(body(), over(CREATE, { content: all }))).toBe(true);
    // An instant at the epoch's first millisecond is storable.
    expect(
      accepts(body(), over(CREATE, { checked_at: "1970-01-01T00:00:00.001Z" })),
    ).toBe(true);
  });
});

describe("the draft list query", () => {
  const query = () => byName("adminPlaceListQuerySchema");
  /** A cursor as the wire carries it: the base64url of some text. */
  const cursorOf = (text: string) =>
    Buffer.from(text, "utf8").toString("base64url");

  it("takes the public list's own limit, an integer 1..100 left to its default of 50", () => {
    expect(query().safeParse({}).success).toBe(true);
    /** A query schema's fields, by name: the registry types them loosely. */
    const fields = (query: z.ZodObject) =>
      query.shape as Record<string, unknown>;
    expect(
      fields(contracts.OPERATIONS.listAdminPlaces.query!).limit,
      "the same limit as GET /v1/destinations/:slug/places",
    ).toBe(fields(contracts.OPERATIONS.listPlaces.query!).limit);
    for (const limit of ["1", "50", "100", "005"]) {
      expect(accepts(query(), { limit }), limit).toBe(true);
    }
    for (const limit of ["0", "101", "abc", "-1", "1.5", ""]) {
      expect(accepts(query(), { limit }), limit).toBe(false);
    }
  });

  it("takes an opaque cursor: base64url text, never empty, at most 800 characters", () => {
    expect(accepts(query(), { cursor: cursorOf("the last id read") })).toBe(
      true,
    );
    expect(accepts(query(), { limit: "5", cursor: cursorOf("x") })).toBe(true);
    // 800 characters is 600 bytes: an id of 200 characters of three bytes
    // each (U+20AC), the longest an id can be.
    expect(accepts(query(), { cursor: cursorOf("x".repeat(200)) })).toBe(true);
    expect(
      accepts(query(), {
        cursor: cursorOf(String.fromCodePoint(0x20ac).repeat(200)),
      }),
    ).toBe(true);
    expect(accepts(query(), { cursor: "A".repeat(800) })).toBe(true);
    for (const cursor of ["", "not a cursor", "a+b", "abc=", "A".repeat(801)]) {
      expect(accepts(query(), { cursor }), JSON.stringify(cursor)).toBe(false);
    }
  });

  it("takes no other key: no status, no destination, no offset", () => {
    for (const key of [
      "destination",
      "locale",
      "status",
      "category",
      "offset",
      "page",
      "after",
    ]) {
      expect(accepts(query(), { [key]: "x" }), key).toBe(false);
    }
  });
});

describe("the default locale is reviewed content, never machine translated", () => {
  const translated = (locale: string) => ({
    en: ENTRY,
    [locale]: { ...ENTRY, machineTranslated: true },
  });

  it("on create, for the destination's default locale only", () => {
    expect(
      accepts(
        createBodyFor("en"),
        over(CREATE, { content: translated("pt-BR") }),
      ),
    ).toBe(true);
    expect(
      accepts(
        createBodyFor("en"),
        over(CREATE, {
          content: { en: { ...ENTRY, machineTranslated: true } },
        }),
      ),
    ).toBe(false);
    // The same body is sound for a destination whose default locale is pt-BR.
    expect(
      accepts(
        createBodyFor("pt-BR"),
        over(CREATE, {
          content: {
            en: { ...ENTRY, machineTranslated: true },
            "pt-BR": ENTRY,
          },
        }),
      ),
    ).toBe(true);
    // And for that destination it is pt-BR whose entry may not be machine translated.
    expect(
      accepts(
        createBodyFor("pt-BR"),
        over(CREATE, {
          content: {
            en: ENTRY,
            "pt-BR": { ...ENTRY, machineTranslated: true },
          },
        }),
      ),
    ).toBe(false);
    // A draft with translations only is allowed: publishing is another gate.
    expect(
      accepts(
        createBodyFor("en"),
        over(CREATE, {
          content: { "pt-BR": { ...ENTRY, machineTranslated: true } },
        }),
      ),
    ).toBe(true);
  });

  it("on update, for the entry the patch sends", () => {
    expect(
      accepts(updateBodyFor("en"), {
        version: 1,
        content: translated("pt-BR"),
      }),
    ).toBe(true);
    expect(
      accepts(updateBodyFor("en"), {
        version: 1,
        content: { en: { ...ENTRY, machineTranslated: true } },
      }),
    ).toBe(false);
  });
});

describe("the update body", () => {
  const body = () => byName("adminPlaceUpdateBodySchema");

  it("carries a positive version and at least one field", () => {
    for (const good of [
      { version: 1, lat: 5 },
      { version: 12, content: { "pt-BR": ENTRY } },
      { ...CREATE, version: 3 },
      { version: 1, checked_at: "2026-11-02T00:00:00.000Z" },
    ]) {
      expect(accepts(body(), good), JSON.stringify(good)).toBe(true);
    }
    for (const bad of [
      { version: 1 },
      { lat: 5 },
      {},
      { version: 0, lat: 5 },
      { version: -1, lat: 5 },
      { version: 1.5, lat: 5 },
      { version: "1", lat: 5 },
      { version: 1, lat: 91 },
      { version: 1, content: {} },
      { version: 1, source_url: "http://example.invalid" },
    ]) {
      expect(accepts(body(), bad), JSON.stringify(bad)).toBe(false);
    }
  });

  it("refuses the keys the server owns and an unknown key", () => {
    for (const key of [
      "id",
      "destination_id",
      "status",
      "created_by",
      "actor_role",
      "owner",
    ]) {
      expect(accepts(body(), { version: 1, lat: 5, [key]: "x" }), key).toBe(
        false,
      );
    }
  });
});

describe("the admin place response", () => {
  const data = () => byName("adminPlaceDataSchema");
  const envelope = () => byName("adminPlaceResponseSchema");

  it("is the stored place with its status and version", () => {
    expect(accepts(envelope(), { data: PLACE, meta: META })).toBe(true);
    expect(
      accepts(byName("adminPlaceListResponseSchema"), {
        data: [PLACE],
        meta: META,
        next_cursor: null,
      }),
    ).toBe(true);
    expect(
      accepts(byName("adminPlaceListResponseSchema"), {
        data: [],
        meta: META,
        next_cursor: "bGFzdA",
      }),
    ).toBe(true);
    // The list is a page: next_cursor is always there and is a cursor.
    for (const page of [
      { data: [PLACE], meta: META },
      { data: [PLACE], meta: META, next_cursor: "" },
      { data: [PLACE], meta: META, next_cursor: "not a cursor!" },
      { data: [PLACE], meta: META, next_cursor: null, extra: 1 },
    ]) {
      expect(
        accepts(byName("adminPlaceListResponseSchema"), page),
        JSON.stringify(page),
      ).toBe(false);
    }
    const bad: [string, object][] = [
      ["a live status", { status: "live" }],
      ["version 0", { version: 0 }],
      ["a missing version", { version: undefined }],
      ["a missing status", { status: undefined }],
      ["a version that is text", { version: "1" }],
      ["an id that is not a UUID", { id: "pa-praia" }],
      ["an extra key", { created_by: "x" }],
      ["a partial entry", { content: { en: { name: "N" } } }],
      ["no locale at all", { content: {} }],
      ["a lat out of range", { lat: 100 }],
      ["an empty license", { license: "" }],
      ["a checked_at that is not an instant", { checked_at: "yesterday" }],
    ];
    for (const [name, change] of bad) {
      expect(
        accepts(envelope(), { data: over(PLACE, change), meta: META }),
        name,
      ).toBe(false);
    }
    expect(Object.keys(data().parse(PLACE) as object).sort()).toEqual(
      Object.keys(PLACE).sort(),
    );
  });

  it("serves a published place and an http source as stored, though no write takes them", () => {
    expect(
      accepts(data(), over(PLACE, { status: "published", version: 4 })),
    ).toBe(true);
    expect(
      accepts(data(), over(PLACE, { source_url: "http://example.invalid/x" })),
    ).toBe(true);
    expect(accepts(byName("httpsUrlSchema"), "http://example.invalid/x")).toBe(
      false,
    );
    expect(accepts(byName("httpsUrlSchema"), "https://example.invalid/x")).toBe(
      true,
    );
  });

  // 07-6b: the editor says which translations they checked. The flag itself
  // is cleared by the server, never claimed by a client that did not review.
  const parse = (body: unknown) =>
    accepts(byName("adminPlaceUpdateBodySchema"), body);
  it("accepts reviewed locales, sent or not, but never one sent machine translated", () => {
    expect(
      parse({ version: 1, content: { en: ENTRY }, reviewed: ["en"] }),
    ).toBe(true);
    // reviewed may name a locale the patch does not send: it clears that flag.
    expect(parse({ version: 1, reviewed: ["pt-BR"] })).toBe(true);
    expect(
      parse({
        version: 1,
        content: { en: ENTRY, "pt-BR": { ...ENTRY, machineTranslated: true } },
        reviewed: ["pt-BR"],
      }),
    ).toBe(false);
  });

  // The reviewed list may name every supported locale: its cap is the locale
  // count, not a number that goes stale when core adds one.
  it("accepts every supported locale in reviewed", () => {
    expect(parse({ version: 1, reviewed: [...UI_LOCALES] })).toBe(true);
  });

  // The cap is the locale count, not a number that goes stale when core adds a
  // locale: with a seventh supported locale, reviewing all seven is valid.
  it("accepts a reviewed list as long as the supported locales", async () => {
    vi.resetModules();
    vi.doMock("@guia-la/core", async (importOriginal) => {
      const actual = await importOriginal<typeof import("@guia-la/core")>();
      return {
        ...actual,
        UI_LOCALES: [...actual.UI_LOCALES, "it"],
        localeSchema: z.enum([...actual.UI_LOCALES, "it"]),
      };
    });
    try {
      const fresh = await import("./admin-place");
      const body = { version: 1, reviewed: [...UI_LOCALES, "it"] };
      expect(fresh.adminPlaceUpdateBodySchema.safeParse(body).success).toBe(
        true,
      );
    } finally {
      vi.doUnmock("@guia-la/core");
      vi.resetModules();
    }
  });

  it("refuses a reviewed locale sent machine translated, a duplicate, or an unknown one", () => {
    const content = {
      en: ENTRY,
      "pt-BR": { ...ENTRY, machineTranslated: true },
    };
    for (const [name, body] of [
      [
        "sent machine translated",
        {
          version: 1,
          content: { "pt-BR": { ...ENTRY, machineTranslated: true } },
          reviewed: ["pt-BR"],
        },
      ],
      ["duplicate", { version: 1, content, reviewed: ["en", "en"] }],
      ["unknown", { version: 1, content, reviewed: ["xx"] }],
    ] as const) {
      expect(parse(body), name).toBe(false);
    }
  });
});
