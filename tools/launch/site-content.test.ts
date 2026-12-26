// The content file as the site build reads it.
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { parseCheckedContent } from "../../packages/contracts/src/checked-content";
import { destinations } from "../../packages/core/src";
import {
  copyPhotos,
  MAX_PHOTO_BYTES,
  readContentFile,
  refuseMadeUp,
  siteContent,
  writeSiteContent,
} from "./site-content";

const scratch = mkdtempSync(join(tmpdir(), "launch-content-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

const provenance = {
  source: "Associação de moradores",
  sourceUrl: "https://example.org/praias",
  checkedAt: "2026-12-20",
  license: "Used with permission",
};
const photo = {
  file: "cachoeira.jpg",
  width: 1600,
  height: 1200,
  alt: { "pt-BR": "A queda" },
  credit: "Nome de exemplo",
  license: "Used with permission",
  checkedAt: "2026-12-20",
  permissionOn: "2026-12-19",
};
const raw = {
  destination: "cotijuba",
  contact: { name: "Associação de exemplo", email: "guia@example.org" },
  places: [
    {
      slug: "cachoeira-de-teste",
      category: "waterfall",
      location: { lat: -1.24, lng: -48.55 },
      content: {
        "pt-BR": {
          name: "Cachoeira",
          summary: "Uma queda.",
          machineTranslated: false,
        },
      },
      photos: [photo],
      ...provenance,
    },
  ],
};
const parsed = parseCheckedContent(raw, "pt-BR");
if (!parsed.ok) throw new Error(parsed.error.message);
const content = parsed.value;

describe("siteContent", () => {
  it("is a destination the app's own loader accepts, with only its places", () => {
    const files = siteContent(content);
    const loaded = destinations.cotijuba.fixtureLoader.loadDestination({
      destination: files["destination.json"],
      categories: files["categories.json"],
      places: files["places.json"],
    });
    if (!loaded.ok) throw new Error(loaded.error.message);
    expect(loaded.value.categories.map((c) => c.id)).toEqual(["waterfall"]);
    expect(loaded.value.destination.contact).toEqual(raw.contact);
    expect(loaded.value.places).toHaveLength(1);
    expect(loaded.value.places[0]).toMatchObject({
      id: "cotijuba-cachoeira-de-teste",
      verifiedAt: "2026-12-20",
      source: provenance.source,
      photos: [{ file: "cachoeira.jpg" }],
    });
  });

  it("covers every file the app's bundle reads, so no fixture is left in it", () => {
    const profile = readFileSync(
      join(
        import.meta.dirname,
        "../../packages/fixtures/src/profiles/cotijuba.ts",
      ),
      "utf8",
    );
    const read = [...profile.matchAll(/cotijuba\/(\w+\.json)"/g)].map(
      (match) => match[1],
    );
    expect(read.length).toBeGreaterThan(0);
    expect(Object.keys(siteContent(content)).sort()).toEqual(read.sort());
  });

  it("keeps the record of the author's permission out of the site", () => {
    const dir = join(scratch, "content");
    writeSiteContent(content, dir);
    const places = readFileSync(join(dir, "cotijuba/places.json"), "utf8");
    expect(places).toContain("Nome de exemplo");
    expect(places).not.toContain("permissionOn");
  });
});

describe("copyPhotos", () => {
  const from = join(scratch, "photos");
  const to = join(scratch, "export");
  mkdirSync(from);

  it("names a photo that is missing", () => {
    expect(() => copyPhotos(content, from, to)).toThrow("cachoeira.jpg");
  });

  const jpeg = "\xff\xd8\xff\xe0..";

  it.each([
    ["EXIF", "Exif\0\0"],
    ["XMP", "http://ns.adobe.com/xap/1.0/\0"],
    ["IPTC", "Photoshop 3.0\0"],
    ["a PNG text profile", "Raw profile type exif"],
  ])(
    "refuses a photo with %s, which can say where it was taken",
    (_kind, mark) => {
      writeFileSync(join(from, photo.file), jpeg + mark, "latin1");
      expect(() => copyPhotos(content, from, to)).toThrow("camera data");
    },
  );

  it("refuses a file that isn't the kind of image its name says", () => {
    writeFileSync(join(from, photo.file), "\x89PNG\r\n\x1a\n", "latin1");
    expect(() => copyPhotos(content, from, to)).toThrow("isn't a .jpg image");
  });

  it("refuses a photo that is too heavy for a weak signal", () => {
    writeFileSync(
      join(from, photo.file),
      jpeg.padEnd(MAX_PHOTO_BYTES + 1),
      "latin1",
    );
    expect(() => copyPhotos(content, from, to)).toThrow("500 KB");
  });

  it("copies the photos the places name", () => {
    writeFileSync(join(from, photo.file), jpeg, "latin1");
    copyPhotos(content, from, to);
    expect(existsSync(join(to, "photos/cachoeira.jpg"))).toBe(true);
  });
});

describe("refuseMadeUp", () => {
  it("finds a fixture anywhere in the site", () => {
    const dir = join(scratch, "site");
    mkdirSync(join(dir, "_expo"), { recursive: true });
    writeFileSync(join(dir, "index.html"), "home");
    refuseMadeUp(dir);
    writeFileSync(join(dir, "_expo/app.js"), '{id:"fx-cotijuba-001"}');
    expect(() => refuseMadeUp(dir)).toThrow("_expo/app.js");
  });
});

describe("readContentFile", () => {
  it("says what is wrong in the file, by name", () => {
    const path = join(scratch, "launch.json");
    writeFileSync(path, JSON.stringify({ ...raw, places: [] }));
    expect(() => readContentFile(path)).toThrow("places");
    writeFileSync(path, "{");
    expect(() => readContentFile(path)).toThrow("launch.json");
    writeFileSync(path, JSON.stringify(raw));
    expect(readContentFile(path)).toEqual(content);
  });
});
