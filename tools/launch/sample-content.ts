// Made-up content for a test site, in the same shape as the checked file, so
// the test site is loaded exactly the way the live one is. Places are the
// app's own fixtures: the site and the API then show the same list.
import places from "../../packages/fixtures/cotijuba/places.json" with { type: "json" };

const SOURCE = {
  source: "Synthetic sample",
  sourceUrl: "https://example.invalid/sample",
  license: "CC0-1.0",
};

const plusDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000)
    .toISOString()
    .slice(0, 10);

/** The sample as of `now`: its boats run every day around that date. */
export function sampleContent(now: Date): unknown {
  // The calendar day in Belém (UTC-3, no daylight saving).
  const today = new Date(now.getTime() - 3 * 3_600_000)
    .toISOString()
    .slice(0, 10);
  const boat = (
    slug: string,
    from: string,
    to: string,
    departures: string[],
  ) => ({
    slug,
    from,
    to,
    operator: "Barco de exemplo (fictício)",
    days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"],
    departures,
    validFrom: plusDays(today, -30),
    validUntil: plusDays(today, 90),
    checkedAt: today,
    ...SOURCE,
  });
  const belem = "Belém (exemplo)";
  const island = "Cotijuba (exemplo)";
  return {
    destination: "cotijuba",
    sample: true,
    places: places.map((place) => ({
      slug: place.slug,
      category: place.category,
      location: place.location,
      content: place.content,
      ...("offers" in place && place.offers ? { offers: place.offers } : {}),
      ...("howToGetThere" in place && place.howToGetThere
        ? { howToGetThere: place.howToGetThere }
        : {}),
      ...("tips" in place && place.tips ? { tips: place.tips } : {}),
      checkedAt: place.verifiedAt,
      ...SOURCE,
    })),
    boats: [
      boat("exemplo-ida", belem, island, ["07:30", "11:00", "14:30", "18:00"]),
      boat("exemplo-volta", island, belem, [
        "06:30",
        "09:30",
        "13:00",
        "16:30",
      ]),
    ],
    services: [
      {
        slug: "condutor-de-exemplo",
        name: "Condutor de exemplo (fictício)",
        vehicle: "motorrete",
        // No real line has the area code 00.
        phone: "+55 00 00000-0001",
        whatsapp: true,
        consent: {
          consentedAt: today,
          recordedBy: "Nobody: a made-up record",
          scope: "made-up name and number",
        },
        hours: { days: ["fri", "sat", "sun"], from: "07:00", until: "19:00" },
        area: "Ilha toda",
        priceFrom: 10,
        payments: ["pix", "cash"],
        checkedAt: today,
        ...SOURCE,
      },
    ],
  };
}
