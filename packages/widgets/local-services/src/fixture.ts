import type { LocalServiceData } from "@guia-la/contracts";

// Story and test data only, never imported by the screen: the synthetic
// Cotijuba records of packages/fixtures/cotijuba/services.json, restated so
// the widget does not import another package's files. local-services.test.tsx
// checks both copies stay equal.
const field = (value: string, machineTranslated = false) => ({
  value,
  locale: "pt-BR" as const,
  fallback: false,
  machineTranslated,
});
const provenance = {
  source: "Synthetic Fixture Desk",
  source_url: "https://fixtures.example.invalid/cotijuba/services",
  license: "CC0-1.0",
};

export const SYNTHETIC_SERVICES: LocalServiceData[] = [
  {
    id: "fx-svc-001",
    slug: "moto-taxi-ponto-do-trapiche",
    category_id: "moto-taxi",
    name: field("Moto-táxi Ponto do Trapiche (fictício)"),
    summary: field(
      "Ponto fictício perto do trapiche, para testes do diretório.",
    ),
    contact: { phone: "(00) 0000-0001", email: null },
    ...provenance,
    checked_at: "2026-12-01T12:00:00.000Z",
  },
  {
    id: "fx-svc-002",
    slug: "moto-taxi-praia-do-farol",
    category_id: "moto-taxi",
    name: field("Moto-táxi Praia do Farol (fictício)"),
    summary: field("Ponto fictício na praia, só para testes.", true),
    contact: { phone: "(00) 0000-0002", email: null },
    ...provenance,
    checked_at: "2026-11-20T12:00:00.000Z",
  },
  {
    id: "fx-svc-003",
    slug: "moto-taxi-vila-sem-contato",
    category_id: "moto-taxi",
    name: field("Moto-táxi da Vila (fictício, sem contato publicado)"),
    summary: field(
      "Registro fictício sem contato publicado: o botão de ligar não aparece.",
    ),
    contact: null,
    ...provenance,
    checked_at: "2026-10-05T12:00:00.000Z",
  },
];
