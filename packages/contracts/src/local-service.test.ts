import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  localServiceDataSchema,
  localServiceListQuerySchema,
  localServiceListResponseSchema,
  localServiceParamsSchema,
  servicePhoneSchema,
} from "./index";

const field = {
  value: "x",
  locale: "pt-BR",
  fallback: false,
  machineTranslated: false,
};
const service = {
  id: "s1",
  slug: "moto-taxi",
  category_id: "moto-taxi",
  name: field,
  summary: field,
  contact: { phone: "+55 91 90000-0001", email: null },
  source: "seed",
  source_url: "https://example.invalid/s1",
  checked_at: "2026-11-01T00:00:00.000Z",
  license: "CC0-1.0",
};

describe("local service contract (08-5)", () => {
  it("accepts a service with a contact, and one without", () => {
    expect(localServiceDataSchema.parse(service)).toEqual(service);
    expect(
      localServiceDataSchema.parse({ ...service, contact: null }).contact,
    ).toBeNull();
  });

  it("never carries the consent flags or a place id", () => {
    for (const extra of [
      { contact_consent: true },
      { publish_contact: true },
      { place_id: "p1" },
    ]) {
      expect(
        localServiceDataSchema.safeParse({ ...service, ...extra }).success,
      ).toBe(false);
    }
    expect(
      localServiceDataSchema.safeParse({
        ...service,
        contact: { ...service.contact, consent: true },
      }).success,
    ).toBe(false);
  });

  it.each([
    "+55 91 90000-0001",
    "(91) 90000-0001",
    "+5591900000001",
    "91.9000.0001",
    "(00) 0000-0001",
  ])("accepts the dialable phone %s", (phone) => {
    expect(servicePhoneSchema.safeParse(phone).success).toBe(true);
  });

  it.each([
    "",
    "call me",
    "12345",
    "+55 91 90000-0001 ext 2",
    "1234567890123456",
    "tel:+5591900000001",
    "+55  91 90000",
    "javascript:alert(1)",
    "++5591900000001",
    "-91 90000-0001",
    "91 90000-0001-",
  ])("refuses the phone %j", (phone) => {
    expect(servicePhoneSchema.safeParse(phone).success).toBe(false);
  });

  it("answers a long run of zeros at once (CodeQL js/redos)", () => {
    const started = performance.now();
    for (const input of ["0".repeat(31) + "!", "(0" + "0".repeat(29) + "x"]) {
      expect(servicePhoneSchema.safeParse(input).success).toBe(false);
    }
    expect(performance.now() - started).toBeLessThan(50);
  });

  it("requires provenance and a valid source URL", () => {
    for (const key of ["source", "checked_at", "license"] as const) {
      const rest: Record<string, unknown> = { ...service };
      delete rest[key];
      expect(localServiceDataSchema.safeParse(rest).success, key).toBe(false);
    }
    expect(
      localServiceDataSchema.safeParse({ ...service, source_url: "nope" })
        .success,
    ).toBe(false);
  });

  it("takes the list query of the places list and slug params", () => {
    expect(localServiceListQuerySchema.parse({ limit: "5" })).toEqual({
      limit: 5,
    });
    expect(
      localServiceListQuerySchema.safeParse({ contact: "1" }).success,
    ).toBe(false);
    expect(
      localServiceParamsSchema.safeParse({ slug: "cotijuba", serviceSlug: "A" })
        .success,
    ).toBe(false);
  });
});

describe("Cotijuba services fixture (08-5)", () => {
  const raw = JSON.parse(
    readFileSync(
      join(import.meta.dirname, "../../fixtures/cotijuba/services.json"),
      "utf8",
    ),
  ) as {
    generated_at: string;
    source: string;
    classification: string;
    services: unknown[];
  };

  it("is synthetic, dated and labelled with a fake source", () => {
    expect(raw.classification).toBe("synthetic");
    expect(new Date(raw.generated_at).toISOString()).toBe(raw.generated_at);
    expect(raw.source).toMatch(/synthetic/i);
  });

  it("mirrors the API list exactly, including a service with no published contact", () => {
    const services = localServiceListResponseSchema.shape.data.parse(
      raw.services,
    );
    expect(services.length).toBeGreaterThan(1);
    expect(services.some((s) => s.contact === null)).toBe(true);
    expect(services.some((s) => s.contact?.phone)).toBe(true);
    for (const s of services) {
      // Only reserved example domains, the (00) placeholder area code that
      // no real line has, and no email at all (scripts/check-legacy.sh
      // refuses any address or Brazilian number in fixtures).
      expect(s.source_url).toMatch(/\.example\.invalid\//);
      if (s.contact?.phone) expect(s.contact.phone).toMatch(/^\(00\) /);
      expect(s.contact?.email ?? null).toBeNull();
    }
  });
});
