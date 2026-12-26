// What a visitor of the old cotiju.app meets when they follow an old link. A
// phone that still opens the old app from its saved copy is in
// tools/offline/offline.test.ts and apps/app/e2e/old-app-copy.spec.ts.
import { describe, expect, it } from "vitest";

import { OLD_LINKS, redirectsFile } from "./old-app";

describe("redirectsFile", () => {
  it("sends every address of the old app to a page of the new one", () => {
    // Every <Route path> of the old app's src/App.tsx, 2026-12-25.
    const routes = [
      "/moto-taxi /perfil /perfil/meus-negocios /registrar-moto-taxi",
      "/vincular-negocio /vincular-negocio/7 /mapa /locais/avaliacoes",
      "/locais/7 /sugerir /editar-local/7 /admin /transporte /clima /mare",
      "/locais /hospedagem /restaurantes /atividades /eventos /evento/7",
      "/evento/criar /perfil/eventos /evento/7/editar /taxi /emergencia",
      "/menu /configuracoes /sobre /login /desconectado /suggest",
      "/edit-place/7 /transport /weather /tide /locations /accommodations",
      "/restaurants /activities /events /emergency /profile /settings",
      "/about /offline",
    ].flatMap((line) => line.split(" "));
    const covers = (rule: string, path: string) =>
      rule.endsWith("/*") ? path.startsWith(rule.slice(0, -1)) : rule === path;
    for (const path of routes) {
      const rule = OLD_LINKS.find(([from]) => covers(from, path));
      expect(rule, path).toBeDefined();
      expect(rule?.[1]).toMatch(
        /^\/(pt-BR|en)\/(places|privacy|widgets\/[a-z-]+)$/,
      );
    }
  });

  it("leads the old map to the new one", () => {
    expect(OLD_LINKS).toContainEqual(["/mapa", "/pt-BR/widgets/places"]);
  });

  it("leads weather links to the screen that says weather isn't there yet", () => {
    // Its weather card and those words: packages/widgets/tides.
    const to = Object.fromEntries(OLD_LINKS);
    expect(to["/clima"]).toBe("/pt-BR/widgets/tides");
    expect(to["/weather"]).toBe("/en/widgets/tides");
  });

  it("never catches a page of the new site", () => {
    for (const [from] of OLD_LINKS) {
      expect(from).not.toMatch(
        /^\/(\*|(en|pt-BR|es|fr|nl|de|v1|photos|_expo)(\/|$))/,
      );
    }
  });

  it("asks browsers not to remember, so going back to the old site works", () => {
    const lines = redirectsFile().trim().split("\n");
    expect(lines).toHaveLength(OLD_LINKS.length);
    for (const line of lines) expect(line).toMatch(/^\S+ \S+ 302$/);
  });
});
