// Where each address of the old cotiju.app leads now. The new site has fewer
// kinds of page, so the closest one answers. English names were shortcuts in
// the old app, so they lead to the English pages.

const places = "/pt-BR/places";
const widget = (id: string) => `/pt-BR/widgets/${id}`;

export const OLD_LINKS: readonly (readonly [from: string, to: string])[] = [
  ["/locais", places],
  ["/locais/*", places],
  ["/mapa", widget("places")],
  ["/hospedagem", places],
  ["/restaurantes", places],
  ["/atividades", places],
  ["/transporte", widget("transport")],
  ["/mare", widget("tides")],
  ["/clima", widget("tides")],
  ["/taxi", widget("local-services")],
  ["/moto-taxi", widget("local-services")],
  // Nothing in the new site answers these: events, the emergency page,
  // accounts and what visitors sent in.
  ["/eventos", places],
  ["/evento/*", places],
  ["/emergencia", places],
  ["/registrar-moto-taxi", places],
  ["/vincular-negocio", places],
  ["/vincular-negocio/*", places],
  ["/sugerir", places],
  ["/editar-local/*", places],
  ["/perfil", places],
  ["/perfil/*", places],
  ["/admin", places],
  ["/login", places],
  ["/menu", places],
  ["/configuracoes", places],
  ["/sobre", "/pt-BR/privacy"],
  ["/desconectado", places],

  ["/locations", "/en/places"],
  ["/accommodations", "/en/places"],
  ["/restaurants", "/en/places"],
  ["/activities", "/en/places"],
  ["/transport", "/en/widgets/transport"],
  ["/tide", "/en/widgets/tides"],
  ["/weather", "/en/widgets/tides"],
  ["/events", "/en/places"],
  ["/emergency", "/en/places"],
  ["/suggest", "/en/places"],
  ["/edit-place/*", "/en/places"],
  ["/profile", "/en/places"],
  ["/settings", "/en/places"],
  ["/about", "/en/privacy"],
  ["/offline", "/en/places"],
];

/**
 * Cloudflare's _redirects file. A browser keeps a 301 for good, which would
 * break these addresses if the old site had to come back, so these are 302.
 */
export const redirectsFile = (): string =>
  OLD_LINKS.map(([from, to]) => `${from} ${to} 302\n`).join("");
