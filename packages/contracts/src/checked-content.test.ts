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
const consent = {
  consentedAt: "2026-12-20",
  recordedBy: "Equipe do guia",
  scope: "name and phone number on cotiju.app",
};
const service = {
  slug: "condutor-a",
  name: "Condutor A",
  vehicle: "moto",
  phone: "(00) 0000-0001",
  consent,
  ...provenance,
};
const contact = { name: "Associação de exemplo", email: "guia@example.org" };
const file = { destination: "cotijuba", contact, places: [place] };
const parse = (raw: unknown) => parseCheckedContent(raw, "pt-BR");
const problem = (raw: unknown) => {
  const result = parse(raw);
  return result.ok ? "" : result.error.message;
};

describe("parseCheckedContent", () => {
  it("accepts places, boats and moto-taxi drivers with their provenance", () => {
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
      problem({ ...file, places: [{ ...place, content: english }] }),
    ).toContain("places.0.content: needs text in pt-BR");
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

  it("refuses a driver without the full record of their yes (D-31)", () => {
    const driver = (change: object) =>
      problem({ ...file, services: [{ ...service, ...change }] });
    expect(driver({})).toBe("");
    expect(driver({ consent: undefined })).toContain("services.0.consent");
    expect(driver({ consent: { ...consent, scope: undefined } })).toContain(
      "services.0.consent.scope",
    );
    expect(driver({ phone: undefined })).toContain("services.0.phone");
  });

  it("lists a driver as a person: no position, and what they chose to tell", () => {
    const driver = (change: object) =>
      problem({ ...file, services: [{ ...service, ...change }] });
    expect(
      driver({
        vehicle: "motorrete",
        phone: "+55 00 00000-0001",
        whatsapp: true,
        hours: { days: ["fri", "sat"], from: "07:00", until: "19:00" },
        area: "Vila e Farol",
        priceFrom: 10,
        payments: ["cash", "pix"],
      }),
    ).toBe("");
    expect(driver({ location: place.location })).toContain("location");
    expect(driver({ vehicle: "car" })).toContain("services.0.vehicle");
    expect(driver({ priceFrom: 0 })).toContain("services.0.priceFrom");
    expect(driver({ payments: ["pix", "pix"] })).toContain("repeated");
    // A WhatsApp link only works with the country's code in the number.
    expect(driver({ whatsapp: true })).toContain("+55");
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
    expect(
      problem({ ...file, services: [{ ...service, phone: "call me" }] }),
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
    expect(problem({ ...file, places: [...many, place] })).toContain(
      "places: at most 100",
    );
    const drivers = Array.from({ length: 101 }, (_, n) => ({
      ...service,
      slug: `condutor-${n}`,
    }));
    // Drivers are no places, so neither list takes room from the other.
    expect(problem({ ...file, places: many, services: drivers.slice(1) })).toBe(
      "",
    );
    expect(problem({ ...file, services: drivers })).toContain(
      "services: at most 100",
    );

    const fleet = Array.from({ length: 1001 }, (_, n) => ({
      ...boat,
      slug: `ida-${n}`,
      operator: `Cooperativa ${n}`,
    }));
    expect(problem({ ...file, boats: fleet.slice(1) })).toBe("");
    expect(problem({ ...file, boats: fleet })).toContain("boats: at most 1000");

    // The database keeps the drivers under this name.
    const taken = { ...place, slug: "moto-taxi" };
    expect(problem({ ...file, places: [taken] })).toContain("places.0.slug");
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

  it.each(["culture", "attraction", "service"])(
    "accepts the new place kind %s and refuses an unknown kind",
    (category) => {
      expect(problem({ ...file, places: [{ ...place, category }] })).toBe("");
      expect(
        problem({ ...file, places: [{ ...place, category: "casino" }] }),
      ).toContain("places.0.category");
    },
  );

  it("keeps an existing content file without offers, howToGetThere or tips valid", () => {
    const result = parse(file);
    expect(result.ok).toBe(true);
  });

  it("accepts valid offers, howToGetThere and tips", () => {
    const detailed = {
      ...place,
      offers: [
        "food",
        "drinks",
        "toilets",
        "shower",
        "shade",
        "parking",
        "stay",
        "wheelchair",
        "card",
        "pix",
      ],
      howToGetThere: {
        "pt-BR": "Caminhe 15 min do trapiche.",
        en: "Walk 15 min from the pier.",
      },
      tips: {
        "pt-BR": "Leve água.",
      },
    };
    expect(problem({ ...file, places: [detailed] })).toBe("");
  });

  it("refuses unknown, blank, or repeated offers", () => {
    for (const bad of [
      ["unknown"],
      [""],
      [" "],
      ["\u200B"],
      ["food", "food"],
    ]) {
      expect(
        problem({ ...file, places: [{ ...place, offers: bad }] }),
        JSON.stringify(bad),
      ).toContain("places.0.offers");
    }
  });

  it.each(["howToGetThere", "tips"])(
    "refuses blank, empty, unknown-locale, or default-locale-missing %s",
    (field) => {
      expect(
        problem({ ...file, places: [{ ...place, [field]: {} }] }),
      ).toContain(`places.0.${field}`);
      for (const blank of ["", " ", "\u200B"]) {
        expect(
          problem({
            ...file,
            places: [{ ...place, [field]: { "pt-BR": blank } }],
          }),
        ).toContain(`places.0.${field}`);
      }
      expect(
        problem({
          ...file,
          places: [{ ...place, [field]: { "pt-BR": "Ok.", xx: "No." } }],
        }),
      ).toContain(`places.0.${field}`);
      expect(
        problem({
          ...file,
          places: [{ ...place, [field]: { en: "Missing Portuguese." } }],
        }),
      ).toContain(`places.0.${field}: needs text in pt-BR`);
    },
  );
});
