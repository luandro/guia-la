// What a visitor of the old cotiju.app meets: old links, and a phone that
// still opens the old app from its saved copy.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";

import { describe, expect, it, vi } from "vitest";

import { OLD_LINKS, redirectsFile } from "./old-app";
import { repoRoot } from "./worker-config";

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

describe("old-app-sw.js", () => {
  it("clears what the old app saved, lets go of the phone and reloads it", async () => {
    const saved = new Set([
      "workbox-precache-v2-https://cotiju.app/",
      "supabase-rest",
      "osm-tiles",
      "guia-pages-1",
    ]);
    const handlers: Record<string, (event: object) => void> = {};
    const navigate = vi.fn(async () => null);
    const self = {
      addEventListener: (type: string, handler: () => void) => {
        handlers[type] = handler;
      },
      skipWaiting: vi.fn(async () => {}),
      registration: { unregister: vi.fn(async () => true) },
      clients: {
        matchAll: async () => [
          { url: "https://cotiju.app/mare", navigate },
          // A page the browser won't let the worker move.
          { url: "x", navigate: async () => Promise.reject(new Error("no")) },
        ],
      },
    };
    const caches = {
      keys: async () => [...saved],
      delete: async (name: string) => saved.delete(name),
    };
    runInNewContext(
      readFileSync(join(repoRoot, "tools/launch/old-app-sw.js"), "utf8"),
      { self, caches },
    );
    const fire = async (type: string) => {
      const pending: Promise<unknown>[] = [];
      handlers[type]?.({ waitUntil: (p: Promise<unknown>) => pending.push(p) });
      await Promise.all(pending);
    };
    await fire("install");
    expect(self.skipWaiting).toHaveBeenCalled();
    await fire("activate");
    // The new site's own copies start with "guia-" and stay.
    expect([...saved]).toEqual(["guia-pages-1"]);
    expect(self.registration.unregister).toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith("https://cotiju.app/mare");
    // Every request goes to the network.
    expect(handlers).not.toHaveProperty("fetch");
  });
});
