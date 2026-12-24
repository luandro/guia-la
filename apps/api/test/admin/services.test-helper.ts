// TEST-ONLY: the request bodies of the /v1/admin service routes (08-5c).
// Synthetic values only; each destination's body names its own place.
import { IDS } from "../seed.test-helper";

/** A complete create body for destination t, or with fields replaced. */
export const serviceBody = (
  t: "a" | "b" = "a",
  over: Record<string, unknown> = {},
) => ({
  slug: "novo-servico",
  place_id: t === "a" ? IDS.a.place : IDS.b.place,
  content:
    t === "a"
      ? { en: { name: "SEED-A new", summary: "s", machineTranslated: false } }
      : {
          "pt-BR": {
            name: "SEED-B novo",
            summary: "s",
            machineTranslated: false,
          },
        },
  contact_phone: null,
  contact_email: null,
  contact_consent: false,
  publish_contact: false,
  source: "s",
  source_url: "https://example.invalid/s",
  checked_at: "2026-11-01T00:00:00.000Z",
  license: "CC0-1.0",
  ...over,
});
