import { z } from "zod";

/**
 * Tide tables that an authority publishes for a whole year, as highs and lows
 * with nothing in between. A stored series names its table by `source`; what
 * is written here is what visitors read about it. A table is no feed: it
 * holds until its last day, however long ago it was copied.
 */
export const tideTableSchema = z.strictObject({
  /** Where the times hold: a place name, often not the destination itself. */
  station: z.string().min(1),
  publisher: z.string().min(1),
  url: z.url({ protocol: /^https$/ }),
  license: z.string().min(1),
  license_url: z.url({ protocol: /^https$/ }),
});
export type TideTable = z.infer<typeof tideTableSchema>;

const TIDE_TABLES: Readonly<
  Record<string, { stationId: string; table: TideTable }>
> = {
  "marinha-chm-2027": {
    stationId: "ilha-do-mosqueiro",
    table: {
      station: "Ilha do Mosqueiro",
      publisher: "Marinha do Brasil, Centro de Hidrografia da Marinha",
      url: "https://www.marinha.mil.br/chm/tabuas-de-mare-2027",
      license: "CC BY-ND 3.0",
      license_url: "https://creativecommons.org/licenses/by-nd/3.0/deed.pt_BR",
    },
  },
};

/** The published table a series was copied from, or null for any other source. */
export function tideTableOf(series: {
  source: string;
  stationId: string;
}): TideTable | null {
  if (!Object.hasOwn(TIDE_TABLES, series.source)) return null;
  const known = TIDE_TABLES[series.source];
  return known?.stationId === series.stationId ? known.table : null;
}
