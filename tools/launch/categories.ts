// The labels a visitor reads for each kind of place.
import type { CategoryId } from "../../packages/core/src/index.ts";
import fixtures from "../../packages/fixtures/cotijuba/categories.json" with { type: "json" };

/** The app's own labels, and those the fixtures have no place in. */
export const CATEGORIES = [
  ...fixtures,
  {
    id: "waterfall" satisfies CategoryId,
    label: {
      "pt-BR": "Cachoeira",
      en: "Waterfall",
      es: "Cascada",
      fr: "Cascade",
      nl: "Waterval",
      de: "Wasserfall",
    },
  },
];
