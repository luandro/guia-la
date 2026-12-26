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
    places: places.map(({ slug, category, location, verifiedAt, content }) => ({
      slug,
      category,
      location,
      content,
      checkedAt: verifiedAt,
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
        slug: "mototaxi-de-exemplo",
        location: { lat: -1.243, lng: -48.549 },
        content: {
          "pt-BR": {
            name: "Mototáxi de exemplo (fictício)",
            summary: "Ponto fictício perto do trapiche, para testes.",
            machineTranslated: false,
          },
          en: {
            name: "Sample moto-taxi (made up)",
            summary: "A made-up stand near the pier, for testing.",
            machineTranslated: false,
          },
        },
        checkedAt: today,
        ...SOURCE,
      },
    ],
  };
}
