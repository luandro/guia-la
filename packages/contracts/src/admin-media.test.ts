// Contracts of the media registration route (07-6b). Looked up by name, so a
// missing schema fails an assertion instead of breaking the import.
import { describe, expect, it } from "vitest";
import type { z } from "zod";

import * as contracts from "./index";

type Schema = z.ZodType;
const byName = (name: string): Schema => {
  const found = (contracts as unknown as Record<string, unknown>)[name];
  expect(found, `contracts.${name}`).toBeDefined();
  return found as Schema;
};
const accepts = (schema: Schema, value: unknown) =>
  schema.safeParse(value).success;

const ALT = { en: { text: "the beach at sunset", machineTranslated: false } };
const MEDIA = {
  storage_key: "media/praia.jpg",
  attribution: "A photographer",
  rights_note: "CC-BY-4.0, credited on the photo page",
  alt: ALT,
  source: "synthetic",
  source_url: "https://example.invalid/media",
  checked_at: "2026-11-01T00:00:00.000Z",
  license: "CC-BY-4.0",
};
const ROW = {
  id: "6f1c9d2e-3b4a-4c5d-8e9f-0a1b2c3d4e5f",
  place_id: "1f0e6d4c-2b3a-4c5d-8e9f-0a1b2c3d4e01",
  ...MEDIA,
  status: "draft",
};

describe("media registration", () => {
  it("accepts a complete body", () => {
    expect(accepts(byName("adminMediaCreateBodySchema"), MEDIA)).toBe(true);
  });

  it("leaves license and attribution to the route, which answers 422 for them", () => {
    // The column requires both; the route's refusal is 422, not a 400 shape
    // error, so the schema itself must not reject them.
    const rest: Record<string, unknown> = { ...MEDIA };
    delete rest.license;
    delete rest.attribution;
    expect(accepts(byName("adminMediaCreateBodySchema"), rest)).toBe(true);
  });

  it("refuses unknown keys, a bad alt locale and unvalidated values", () => {
    for (const [name, over] of [
      ["an unknown key", { place_id: ROW.place_id }],
      ["an unknown alt locale", { alt: { xx: ALT.en } }],
      ["a partial alt entry", { alt: { en: { text: "x" } } }],
      ["an http source", { source_url: "http://example.invalid/x" }],
      ["a checked_at before the epoch", { checked_at: "1969-12-31T00:00:00Z" }],
      ["an empty storage key", { storage_key: "" }],
      ["a storage key climbing out", { storage_key: "../x" }],
      ["a storage key with a dot dot", { storage_key: "photos/../c.jpg" }],
      ["a storage key with a double slash", { storage_key: "a//b" }],
      ["a storage key with a trailing slash", { storage_key: "photos/" }],
      ["a storage key with a dot segment", { storage_key: "a/./b" }],
      ["a storage key ending in a dot segment", { storage_key: "a/." }],
      ["a storage key that is a URL", { storage_key: "https://x" }],
      ["an upper-case storage key", { storage_key: "Upper.jpg" }],
      ["a 256-character storage key", { storage_key: "a".repeat(256) }],
      ["a rights note that is not text", { rights_note: 7 }],
      ["a source that is not text", { source: [] }],
    ] as const) {
      expect(
        accepts(byName("adminMediaCreateBodySchema"), { ...MEDIA, ...over }),
        name,
      ).toBe(false);
    }
    // A blank rights field is well formed: the route answers 422, not 400.
    expect(
      accepts(byName("adminMediaCreateBodySchema"), {
        ...MEDIA,
        rights_note: "\t",
        source: "\u00a0",
      }),
    ).toBe(true);
  });

  it("admits structurally valid blank values for the route to refuse with 422", () => {
    const body = byName("adminMediaCreateBodySchema");
    // The route answers 422 for these; the schema must not answer 400 first.
    expect(accepts(body, { ...MEDIA, alt: {} })).toBe(true);
    expect(
      accepts(body, {
        ...MEDIA,
        alt: { en: { text: "", machineTranslated: false } },
      }),
    ).toBe(true);
    expect(
      accepts(body, {
        ...MEDIA,
        attribution: " ".repeat(501),
        license: "\t".repeat(501),
      }),
    ).toBe(true);
    // Invisible characters are blank too, by the same rule as isBlank.
    for (const invisible of ["\u200b", "\u0085", "\u00ad", "\u2800"]) {
      expect(
        accepts(body, {
          ...MEDIA,
          attribution: invisible.repeat(501),
          license: invisible.repeat(501),
        }),
        JSON.stringify(invisible),
      ).toBe(true);
    }
    // One visible character among them is text, and over the limit.
    expect(
      accepts(body, {
        ...MEDIA,
        license: "\u200b".repeat(500) + "a",
      }),
    ).toBe(false);
    // A non-blank value keeps the 500-character cap.
    expect(accepts(body, { ...MEDIA, attribution: "a".repeat(501) })).toBe(
      false,
    );
    // Stored and response schemas stay strict.
    const row = byName("adminMediaDataSchema");
    expect(accepts(row, { ...ROW, alt: {} })).toBe(false);
    expect(
      accepts(row, {
        ...ROW,
        alt: { en: { text: "", machineTranslated: false } },
      }),
    ).toBe(false);
  });

  it("admits a blank non-default alt entry for the route, and the stored shape refuses it", () => {
    const alt = {
      en: { text: "the beach", machineTranslated: false },
      "pt-BR": { text: "", machineTranslated: true },
    };
    // Structurally valid: the route owns the blank check and answers 422.
    expect(
      accepts(byName("adminMediaCreateBodySchema"), { ...MEDIA, alt }),
    ).toBe(true);
    // The stored shape is strict: a blank entry can never be committed.
    expect(accepts(byName("adminMediaDataSchema"), { ...ROW, alt })).toBe(
      false,
    );
  });

  it("serves a registered row: uuid ids, the metadata and a draft status", () => {
    expect(accepts(byName("adminMediaDataSchema"), ROW)).toBe(true);
    expect(
      accepts(byName("adminMediaDataSchema"), { ...ROW, status: "published" }),
    ).toBe(false);
    expect(
      accepts(byName("adminMediaResponseSchema"), {
        data: ROW,
        meta: {
          destination: "cotijuba",
          locale: "en",
          fallback: false,
          generated_at: "2026-12-06T12:00:00.000Z",
          source: "d1",
          valid_until: null,
          cache: "private-no-store",
        },
      }),
    ).toBe(true);
  });
});
