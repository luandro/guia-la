// The launch build: the SQL that loads content, the site Cloudflare gets, and
// both running together in one Worker under wrangler dev, offline.
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { MAX_EXCEPTIONS } from "../../apps/api/src/boats";
import {
  MAX_BOAT_EXCEPTIONS,
  parseCheckedContent,
  type CheckedContent,
} from "../../packages/contracts/src/checked-content";
import { CATEGORY_IDS, UI_LOCALES } from "../../packages/core/src/index";
import { checkSite } from "./check-site";
import { contentSql, editedSql, literal } from "./content-sql";
import { startLocalSite, type LocalSite } from "./local-site";
import { sampleContent } from "./sample-content";
import { headersFile, prepareSite } from "./site";
import { repoRoot, workerConfig } from "./worker-config";

const scratch = mkdtempSync(join(tmpdir(), "launch-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

function sample(): CheckedContent {
  const parsed = parseCheckedContent(sampleContent(new Date()), "pt-BR");
  if (!parsed.ok) throw new Error(parsed.error.message);
  return parsed.value;
}

/** A small export with the files Expo writes for its own router. */
function exportDir(): string {
  const dir = join(scratch, "export");
  const page = (path: string, text: string) => {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), `<!doctype html><p>${text}</p>`);
  };
  page("index.html", "home");
  page("pt-BR/index.html", "hoje");
  page("en/places/index.html", "places");
  page("en/places/beach.html", "beach");
  for (const locale of ["pt-BR", "es", "fr", "nl", "de"]) {
    page(`${locale}/places/index.html`, "lugares");
  }
  page("sw.js", "an older worker");
  page("photos/beach.jpg", "a photo");
  const script = (name: string) =>
    `<script src="/_expo/static/js/web/${name}.js" defer></script>`;
  for (const { slug } of sample().places) {
    page(`pt-BR/places/${slug}.html`, `lugar${script("[slug]-abc123")}`);
  }
  for (const locale of UI_LOCALES) page(`${locale}/privacy.html`, "privacy");
  page("pt-BR/places/sem-codigo.html", `lugar${script("[slug]-gone")}`);
  page("+not-found.html", "not found");
  page("_sitemap.html", "route list");
  page("[locale]/places.html", "template");
  page("en/(widgets)/widgets/tides.html", "copy");
  page("_expo/static/js/app-abc123.js", "script");
  // The code of the page every place shares: Expo names it after the route.
  page("_expo/static/js/web/[slug]-abc123.js", "place script");
  page("_expo/.routes.json", "{}");
  return dir;
}

function database(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  const dir = join(repoRoot, "packages/db/drizzle");
  const migrations = readdirSync(dir).filter((name) => name.endsWith(".sql"));
  for (const name of migrations.sort()) {
    db.exec(readFileSync(join(dir, name), "utf8"));
  }
  return db;
}

describe("contentSql", () => {
  it("quotes text and refuses what SQL text cannot hold", () => {
    expect(literal("d'água")).toBe("'d''água'");
    expect(literal(null)).toBe("NULL");
    expect(() => literal("a\0b")).toThrow("NUL");
    expect(() => literal(Number.NaN)).toThrow("not a number");
  });

  it("loads into the real schema, and loading again replaces the rows", () => {
    const db = database();
    const content = sample();
    db.exec(contentSql(content, "test"));
    const [first, ...rest] = content.places;
    if (!first) throw new Error("the sample has places");
    const renamed = {
      ...content,
      places: rest,
      boats: [{ ...content.boats[0]!, operator: "Outra; DROP TABLE places" }],
    };
    db.exec(contentSql(renamed, "test"));
    const count = (table: string) =>
      db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()?.n;
    // One draft stands for "moto-taxi", for the drivers to belong to.
    expect(count("places WHERE status = 'published'")).toBe(rest.length);
    expect(count("places")).toBe(rest.length + 1);
    expect(count("boat_schedules")).toBe(1);
    expect(db.prepare("SELECT operator FROM boat_schedules").get()).toEqual({
      operator: "Outra; DROP TABLE places",
    });
  });

  it("maps weekdays to the database's mask", () => {
    const db = database();
    const content = sample();
    const boat = { ...content.boats[0]!, days: ["mon", "sun"] as const };
    db.exec(
      contentSql(
        { ...content, boats: [{ ...boat, days: [...boat.days] }] },
        "test",
      ),
    );
    expect(
      db.prepare("SELECT days_of_week AS d FROM boat_schedules").get(),
    ).toEqual({ d: 65 });
  });

  it("keeps the record of a driver's yes in the file, and takes a driver out for good", () => {
    const db = database();
    const content = sample();
    const sql = contentSql(content, "test");
    db.exec(sql);
    const [driver] = content.services;
    if (!driver) throw new Error("the sample has a driver");
    expect(sql).toContain(driver.phone);
    expect(sql).not.toContain(driver.consent.scope);
    expect(sql).not.toContain(driver.consent.recordedBy);
    // What the drivers belong to has no text: the API publishes no such place.
    expect(
      db
        .prepare("SELECT content, status FROM places WHERE slug = 'moto-taxi'")
        .get(),
    ).toEqual({ content: "{}", status: "draft" });
    db.exec(contentSql({ ...content, services: [] }, "test"));
    const left = db.prepare("SELECT COUNT(*) AS n FROM local_services").get();
    expect(left).toEqual({ n: 0 });
  });

  it("has a category for every kind of place the app knows", () => {
    const db = database();
    const content = sample();
    const places = CATEGORY_IDS.map((category) => ({
      ...content.places[0]!,
      slug: category,
      category,
    }));
    db.exec(contentSql({ ...content, places, services: [] }, "test"));
    expect(db.prepare("SELECT COUNT(*) AS n FROM places").get()).toEqual({
      n: places.length,
    });
  });

  it("never turns made-up content into rows for the live site", () => {
    expect(() => contentSql(sample(), "live")).toThrow("made-up");
    expect(contentSql({ ...sample(), sample: false }, "live")).toContain(
      "INSERT INTO places",
    );
  });

  it("allows a boat as many exceptions as the API serves", () => {
    expect(MAX_BOAT_EXCEPTIONS).toBe(MAX_EXCEPTIONS);
  });

  it("can tell when editors have already worked in the database", () => {
    const db = database();
    db.exec(contentSql(sample(), "test"));
    const edited = () => db.prepare(editedSql("cotijuba")).get();
    expect(edited()).toEqual({ edited: 0 });
    db.exec(
      "INSERT INTO editor_roles (id, email, destination_id, role) VALUES ('r', 'a@example.org', 'cotijuba', 'editor')",
    );
    expect(edited()).toEqual({ edited: 1 });
  });

  it("stores place details separately so an older version of the site still runs on the new database", () => {
    const db = database();
    const content = sample();
    const basePlace = { ...content.places[0]! };
    delete basePlace.offers;
    delete basePlace.howToGetThere;
    delete basePlace.tips;
    const oldPlace = { ...basePlace, slug: "old-place" };
    const detailedPlace = {
      ...basePlace,
      slug: "detailed-place",
      category: "culture" as const,
      offers: ["toilets", "wheelchair"] as const,
      howToGetThere: { "pt-BR": "Caminhe do trapiche." },
      tips: { "pt-BR": "Leve água." },
    };
    // Cast as checked input before implementation updates the type.
    db.exec(
      contentSql(
        {
          ...content,
          places: [oldPlace, detailedPlace as unknown as typeof oldPlace],
        },
        "test",
      ),
    );
    // (a) Older pre-0005 SELECT reads content with no extra keys leaked in.
    const row = db
      .prepare(
        "SELECT id, destination_id, slug, category_id, lat, lng, content, status, source, source_url, checked_at, license, version FROM places WHERE slug = 'detailed-place'",
      )
      .get() as { content: string; category_id: string };
    expect(row.category_id).toBe("culture");
    const parsedContent = JSON.parse(row.content) as Record<
      string,
      Record<string, unknown>
    >;
    for (const entry of Object.values(parsedContent)) {
      expect(entry).not.toHaveProperty("offers");
      expect(entry).not.toHaveProperty("howToGetThere");
      expect(entry).not.toHaveProperty("tips");
    }
    const storedDetails = db
      .prepare("SELECT details FROM places WHERE slug = 'detailed-place'")
      .get() as { details: string | null };
    expect(JSON.parse(storedDetails.details ?? "null")).toEqual({
      offers: ["toilets", "wheelchair"],
      howToGetThere: { "pt-BR": "Caminhe do trapiche." },
      tips: { "pt-BR": "Leve água." },
    });
    const oldRow = db
      .prepare("SELECT details FROM places WHERE slug = 'old-place'")
      .get() as { details: string | null };
    expect(oldRow.details).toBeNull();
    // (b) Older INSERT omitting details succeeds.
    db.exec(
      "INSERT INTO places (id, destination_id, slug, category_id, lat, lng, content, status, source, source_url, checked_at, license) VALUES ('old-insert', 'cotijuba', 'old-insert', 'beach', -1.24, -48.55, '{}', 'draft', 'Synthetic', 'https://example.invalid', 1797768000000, 'CC0-1.0')",
    );
    expect(
      db.prepare("SELECT details FROM places WHERE id = 'old-insert'").get(),
    ).toEqual({ details: null });
    // (c) Older UPDATE omitting details preserves details.
    db.exec(
      "UPDATE places SET slug = 'detailed-place-updated' WHERE slug = 'detailed-place'",
    );
    expect(
      (
        db
          .prepare(
            "SELECT details FROM places WHERE slug = 'detailed-place-updated'",
          )
          .get() as { details: string | null }
      ).details,
    ).toBe(storedDetails.details);
  });
});

describe("prepareSite", () => {
  it("drops the router's own files and adds the 404 page and headers", () => {
    const site = join(scratch, "prepared");
    prepareSite(exportDir(), site, "test");
    for (const gone of [
      "[locale]",
      "en/(widgets)",
      "_sitemap.html",
      "_expo/.routes.json",
      "+not-found.html",
    ]) {
      expect(existsSync(join(site, gone)), gone).toBe(false);
    }
    expect(readFileSync(join(site, "404.html"), "utf8")).toContain("not found");
    expect(existsSync(join(site, "en/places/beach.html"))).toBe(true);
    // Without it a place's page breaks as soon as its code runs.
    expect(existsSync(join(site, "_expo/static/js/web/[slug]-abc123.js"))).toBe(
      true,
    );
  });

  it("gives phones the guide and its photos to keep, as the site serves them", () => {
    const site = join(scratch, "offline");
    prepareSite(exportDir(), site, "live");
    const worker = readFileSync(join(site, "sw.js"), "utf8");
    expect(worker).not.toContain("an older worker");
    // Photos arrive after the export, so an earlier list would miss them.
    expect(worker).toContain('"/photos/beach.jpg"');
    expect(worker).toContain('"/en/places/beach"');
    for (const asset of [
      "manifest.webmanifest",
      "icons/icon-192.png",
      "icons/icon-512.png",
      "icons/apple-touch-icon.png",
    ]) {
      expect(existsSync(join(site, asset)), asset).toBe(true);
      expect(worker).toContain(`"/${asset}"`);
    }
    // The first page asks for every file named here: one that is gone from
    // the site would stop the whole copy.
    expect(worker).not.toMatch(/\/\[locale\]|\(widgets\)|_sitemap/);
  });

  it("keeps every site but the live one out of search results", () => {
    expect(headersFile("test")).toContain("X-Robots-Tag: noindex");
    expect(headersFile("live")).not.toContain("noindex");
  });

  it("says what to run when there is no export", () => {
    expect(() =>
      prepareSite(join(scratch, "nothing"), join(scratch, "x"), "test"),
    ).toThrow("pnpm export:web");
  });
});

describe("workerConfig", () => {
  const settings = {
    env: "live" as const,
    siteDir: "/site",
    databaseId: "id",
    build: { commit: "abc", builtAt: "2026-12-25T00:00:00.000Z" },
  };

  it("leaves domains alone unless one is given", () => {
    expect(workerConfig(settings)).not.toHaveProperty("routes");
    expect(workerConfig({ ...settings, domain: "cotiju.app" }).routes).toEqual([
      { pattern: "cotiju.app", custom_domain: true },
    ]);
  });

  it("keeps no request logs and asks for nothing outside the free plan", () => {
    const config = workerConfig(settings);
    expect(config.observability).toEqual({ enabled: false });
    expect(Object.keys(config).sort()).toEqual([
      "assets",
      "compatibility_date",
      "d1_databases",
      "define",
      "main",
      "name",
      "observability",
      "preview_urls",
      "workers_dev",
    ]);
  });

  it("starts no scheduled work: the API's own would load made-up tides", () => {
    // apps/api/src/scheduled.ts runs on a cron trigger only, and its one
    // provider is the synthetic fixture.
    for (const env of ["local", "test", "live"] as const) {
      expect(workerConfig({ ...settings, env })).not.toHaveProperty("triggers");
    }
  });
});

describe("the site and the API in one Worker", () => {
  const content = sample();
  let site: LocalSite;
  beforeAll(async () => {
    site = await startLocalSite({
      exportDir: exportDir(),
      content,
      root: join(scratch, "local"),
    });
  }, 120_000);
  afterAll(() => site?.stop());

  const get = (path: string) =>
    fetch(site.origin + path, { redirect: "manual" });
  const list = async (path: string) => {
    const res = await get(`/v1/destinations/cotijuba${path}`);
    expect(res.status).toBe(200);
    return ((await res.json()) as { data: { slug: string }[] }).data;
  };

  it("doesn't take another program on its port for the site", async () => {
    let asked = 0;
    const other = createServer((_, response) => {
      asked += 1;
      // One that answers like an older launch, then one that never answers.
      if (asked === 1) response.end(JSON.stringify({ data: { builtAt: "x" } }));
    }).listen(0, "127.0.0.1");
    await new Promise((resolve) => other.once("listening", resolve));
    try {
      await expect(
        startLocalSite({
          exportDir: exportDir(),
          content,
          root: join(scratch, "taken"),
          port: (other.address() as AddressInfo).port,
        }),
      ).rejects.toThrow("the local site did not start");
    } finally {
      other.closeAllConnections();
      other.close();
    }
  }, 60_000);

  it("serves pages at the addresses the site links to", async () => {
    for (const [path, text] of [
      ["/", "home"],
      ["/en/places", "places"],
      ["/en/places/beach", "beach"],
    ] as const) {
      const res = await get(path);
      expect(res.status, path).toBe(200);
      expect(await res.text()).toContain(text);
    }
    const slash = await get("/en/places/");
    expect(slash.headers.get("location")).toBe("/en/places");
    // The Worker redirects to the same name with its brackets encoded, and a
    // browser follows.
    const script = await fetch(
      `${site.origin}/_expo/static/js/web/[slug]-abc123.js`,
    );
    expect(script.status).toBe(200);
    expect(await script.text()).toContain("place script");
  });

  it("sends an old cotiju.app link to its page", async () => {
    for (const [from, to] of [
      ["/mare", "/pt-BR/widgets/tides"],
      ["/locais/123", "/pt-BR/places"],
      ["/transport", "/en/widgets/transport"],
    ] as const) {
      const res = await get(from);
      expect(res.status, from).toBe(302);
      expect(res.headers.get("location"), from).toBe(to);
    }
    expect((await get("/")).status).toBe(200);
  });

  it("serves the worker that replaces the old app's saved copy", async () => {
    const res = await get("/sw.js");
    expect(res.headers.get("content-type")).toContain("javascript");
    expect(res.headers.get("cache-control")).toContain("must-revalidate");
    expect(await res.text()).toContain("__GUIA_BUILD__");
  });

  it("answers an unknown page with the site's 404, and an unknown API path with the API's", async () => {
    const page = await get("/en/nowhere");
    expect(page.status).toBe(404);
    expect(await page.text()).toContain("not found");
    const api = await get("/v1/nowhere");
    expect(api.status).toBe(404);
    expect(await api.json()).toHaveProperty("error.code", "not_found");
  });

  it("serves every loaded place, boat and moto-taxi driver, and no driver as a place", async () => {
    const slugs = (rows: { slug: string }[]) => rows.map((r) => r.slug).sort();
    expect(slugs(await list("/places?limit=100"))).toEqual(
      content.places.map((p) => p.slug).sort(),
    );
    const [driver] = content.services;
    expect(await list("/services?locale=de")).toMatchObject([
      {
        slug: driver?.slug,
        // A person's name is the same in every language.
        name: { value: driver?.name, fallback: false },
        contact: { phone: driver?.phone },
        driver: { vehicle: driver?.vehicle, whatsapp: driver?.whatsapp },
      },
    ]);
    const boats = await get("/v1/destinations/cotijuba/boats/next");
    expect(await boats.json()).toMatchObject({
      data: { data_available: true },
    });
  });

  it("shows the Navy's tides in the year they cover, and none outside it", async () => {
    const res = await get("/v1/destinations/cotijuba/tides");
    const { data } = (await res.json()) as {
      data: { local_date: string; source?: string };
    };
    expect(data).toMatchObject(
      data.local_date.startsWith("2027-")
        ? {
            data_available: true,
            source: "marinha-chm-2027",
            table: { station: "Ilha do Mosqueiro" },
          }
        : { data_available: false },
    );
  });

  it("answers no editor route, because no editor sign-in is set up", async () => {
    expect((await get("/v1/admin/whoami")).status).toBe(401);
  });

  it("names the build it runs", async () => {
    const res = await get("/v1/meta/build");
    expect(await res.json()).toMatchObject({ data: { commit: "local" } });
  });

  it("passes the check a launch ends with", async () => {
    await checkSite(site.origin, { commit: "local", content });
  });

  it("fails that check when the version, a page or an entry is missing", async () => {
    await expect(
      checkSite(site.origin, { commit: "other", content }, 50),
    ).rejects.toThrow("doesn't show version other yet (it shows: local)");
    const [first] = content.places;
    if (!first) throw new Error("the sample has places");
    const photo = {
      file: "nova-praia.jpg",
      width: 16,
      height: 9,
      alt: { "pt-BR": "A praia" },
      credit: "Exemplo",
      license: "CC0-1.0",
      checkedAt: "2026-12-20",
      permissionOn: "2026-12-19",
    };
    const added = { ...first, slug: "nova-praia", photos: [photo] };
    const places = [...content.places, added];
    await expect(
      checkSite(site.origin, {
        commit: "local",
        content: { ...content, places },
      }),
    ).rejects.toThrow(
      /\/pt-BR\/places\/nova-praia answered 404\n.*photos\/nova-praia.jpg answered 404\n.*doesn't show nova-praia/,
    );
  });

  it("fails that check when a page names a script that isn't there", async () => {
    const [first] = content.places;
    if (!first) throw new Error("the sample has places");
    const places = [...content.places, { ...first, slug: "sem-codigo" }];
    await expect(
      checkSite(site.origin, {
        commit: "local",
        content: { ...content, places },
      }),
    ).rejects.toThrow("/_expo/static/js/web/[slug]-gone.js answered 404");
  });

  it("lets browsers keep hashed files and re-check pages", async () => {
    const script = await get("/_expo/static/js/app-abc123.js");
    expect(script.headers.get("cache-control")).toContain("immutable");
    const page = await get("/en/places");
    expect(page.headers.get("cache-control")).toContain("must-revalidate");
    expect(page.headers.get("x-content-type-options")).toBe("nosniff");
  });
});
