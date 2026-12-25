import { describe, expect, it } from "vitest";

import { parseCheckedContent } from "./checked-content";

const provenance = {
  source: "Associação de barqueiros",
  sourceUrl: "https://example.org/horarios",
  checkedAt: "2026-12-20",
  license: "Used with permission",
};
const content = {
  "pt-BR": { name: "Praia", summary: "Uma praia.", machineTranslated: false },
};
const place = {
  slug: "praia-do-teste",
  category: "beach",
  location: { lat: -1.24, lng: -48.55 },
  content,
  ...provenance,
};
const boat = {
  slug: "ida",
  from: "Belém",
  to: "Cotijuba",
  operator: "Operadora",
  days: ["mon", "sun"],
  departures: ["07:30"],
  validFrom: "2026-12-01",
  validUntil: "2027-01-31",
  ...provenance,
};
const service = {
  slug: "ponto-do-trapiche",
  location: place.location,
  content,
  ...provenance,
};
const phoneConsent = {
  consentedAt: "2026-12-20",
  recordedBy: "Associação de mototaxistas",
  scope: "phone number on cotiju.app",
};
const contact = { name: "Associação de exemplo", email: "guia@example.org" };
const file = { destination: "cotijuba", contact, places: [place] };
const parse = (raw: unknown) => parseCheckedContent(raw, "pt-BR");
const problem = (raw: unknown) => {
  const result = parse(raw);
  return result.ok ? "" : result.error.message;
};

describe("parseCheckedContent", () => {
  it("accepts places, boats and moto-taxi stands with their provenance", () => {
    const result = parse({ ...file, boats: [boat], services: [service] });
    expect(result).toMatchObject({ ok: true, value: { sample: false } });
  });

  it.each(["source", "sourceUrl", "checkedAt", "license"])(
    "refuses an entry without its %s",
    (field) => {
      const incomplete: Record<string, unknown> = { ...place };
      delete incomplete[field];
      expect(problem({ ...file, places: [incomplete] })).toContain(
        `places.0.${field}`,
      );
    },
  );

  it("refuses a source link that is not http(s)", () => {
    expect(
      problem({ ...file, places: [{ ...place, sourceUrl: "mailto:a@b.c" }] }),
    ).toContain("places.0.sourceUrl");
  });

  it("refuses text missing in the language the others fall back to", () => {
    const english = { en: content["pt-BR"] };
    expect(
      problem({ ...file, services: [{ ...service, content: english }] }),
    ).toContain("services.0.content: needs text in pt-BR");
  });

  it("refuses made-up content unless the file says it is a sample", () => {
    const madeUp = { ...place, source: "Synthetic sample" };
    expect(problem({ ...file, places: [madeUp] })).toContain("sample: true");
    expect(parse({ ...file, sample: true, places: [madeUp] }).ok).toBe(true);
  });

  it("needs someone to write to, unless the content is a sample", () => {
    const without = { ...file, contact: undefined };
    expect(problem(without)).toContain("contact");
    expect(parse({ ...without, sample: true }).ok).toBe(true);
    expect(
      problem({ ...file, contact: { ...contact, email: "guia" } }),
    ).toContain("contact.email");
  });

  it("refuses a phone number without the full record of its owner's consent", () => {
    const phone = { ...service, phone: "(00) 0000-0001" };
    expect(problem({ ...file, services: [phone] })).toContain(
      "services.0.phoneConsent",
    );
    const partial = { ...phoneConsent, scope: undefined };
    expect(
      problem({ ...file, services: [{ ...phone, phoneConsent: partial }] }),
    ).toContain("services.0.phoneConsent.scope");
    expect(
      parse({
        ...file,
        services: [{ ...phone, phoneConsent }],
      }).ok,
    ).toBe(true);
  });

  it("needs the day a photo's author agreed in writing, and its text in the main language", () => {
    const photo = {
      file: "praia.jpg",
      width: 1600,
      height: 1200,
      alt: { "pt-BR": "A praia" },
      credit: "Nome de exemplo",
      license: "Used with permission",
      checkedAt: "2026-12-20",
      permissionOn: "2026-12-19",
    };
    const withPhoto = (change: object) =>
      problem({
        ...file,
        places: [{ ...place, photos: [{ ...photo, ...change }] }],
      });
    expect(withPhoto({})).toBe("");
    expect(withPhoto({ permissionOn: undefined })).toContain("permissionOn");
    expect(withPhoto({ alt: { en: "The beach" } })).toContain(
      "places.0.photos.0.alt: needs text in pt-BR",
    );
  });

  it.each(["name", "summary"])("refuses a blank %s", (field) => {
    // A space, and a character that shows as nothing.
    for (const blank of [" ", "\u200B"]) {
      const entry = { ...place.content["pt-BR"], [field]: blank };
      const blanked = { ...place, content: { "pt-BR": entry } };
      expect(problem({ ...file, places: [blanked] })).toContain(
        `places.0.content.pt-BR.${field}: is blank`,
      );
    }
    expect(
      problem({ ...file, places: [{ ...place, source: "\u200B" }] }),
    ).toContain("places.0.source: is blank");
  });

  it("refuses what the API or the database would refuse later", () => {
    const phone = { ...service, phoneConsent };
    expect(
      problem({ ...file, services: [{ ...phone, phone: "call me" }] }),
    ).toContain("services.0.phone: phone number");

    const exceptions = Array.from({ length: 401 }, () => ({
      date: "2026-12-25",
      kind: "cancelled",
    }));
    expect(problem({ ...file, boats: [{ ...boat, exceptions }] })).toContain(
      "boats.0.exceptions",
    );

    // The database keeps one timetable per route, operator and start date.
    expect(
      problem({ ...file, boats: [boat, { ...boat, slug: "ida-2" }] }),
    ).toContain("boats.1: the same route, operator and start date as boats.0");

    const many = Array.from({ length: 100 }, (_, n) => ({
      ...place,
      slug: `praia-${n}`,
    }));
    expect(problem({ ...file, places: many })).toBe("");
    expect(problem({ ...file, places: many, services: [service] })).toContain(
      "places: at most 100",
    );

    const fleet = Array.from({ length: 1001 }, (_, n) => ({
      ...boat,
      slug: `ida-${n}`,
      operator: `Cooperativa ${n}`,
    }));
    expect(problem({ ...file, boats: fleet.slice(1) })).toBe("");
    expect(problem({ ...file, boats: fleet })).toContain("boats: at most 1000");

    // Each stand is also a place, at ponto-<its slug>.
    const named = (length: number) => ({
      ...file,
      services: [{ ...service, slug: "a".repeat(length) }],
    });
    expect(problem(named(94))).toBe("");
    expect(problem(named(95))).toContain("services.0.slug: at most 94");
    const clash = { ...place, slug: "ponto-ponto-do-trapiche" };
    expect(
      problem({ ...file, places: [clash], services: [service] }),
    ).toContain("services.0.slug");
  });

  it("refuses a slug used twice, an ended window and an impossible date", () => {
    expect(problem({ ...file, places: [place, place] })).toContain(
      '"praia-do-teste" is used twice',
    );
    expect(
      problem({ ...file, boats: [{ ...boat, validUntil: "2026-11-30" }] }),
    ).toContain("boats.0.validUntil");
    expect(
      problem({ ...file, boats: [{ ...boat, validFrom: "2026-02-31" }] }),
    ).toContain("boats.0.validFrom");
  });

  it("refuses a field it does not know, so a typo is not dropped", () => {
    expect(problem({ ...file, bots: [] })).toContain("bots");
  });
});
