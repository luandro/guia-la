// The checked content file as the site build reads it: files in the shape of
// the app's fixtures, which Metro takes in their place (APP_CONTENT_DIR,
// apps/app/fixture-profile-resolver.cjs), and the photos.
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { extname, join, relative } from "node:path";

import { parseCheckedContent } from "../../packages/contracts/src/checked-content.ts";
import type { CheckedContent } from "../../packages/contracts/src/checked-content.ts";
import {
  destinations,
  placePhotoSchema,
  UI_LOCALES,
} from "../../packages/core/src/index.ts";
import type { Place } from "../../packages/core/src/index.ts";
import { CATEGORIES } from "./categories.ts";

/** Read and check the owner's content file. */
export function readContentFile(path: string): CheckedContent {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new Error(`can't read ${path}: ${(error as Error).message}`);
  }
  // Cotijuba is the one destination the launch build serves.
  const parsed = parseCheckedContent(raw, destinations.cotijuba.defaultLocale);
  if (!parsed.ok) throw new Error(parsed.error.message);
  if (parsed.value.destination !== "cotijuba") {
    throw new Error("the launch site is Cotijuba's: destination must say so");
  }
  return parsed.value;
}

/** Every JSON file the app's profile imports, from this content. */
export function siteContent(content: CheckedContent): Record<string, unknown> {
  const { id, name, defaultLocale, timeZone } =
    destinations[content.destination];
  const places: Place[] = content.places.map((row) => ({
    id: `${id}-${row.slug}`,
    slug: row.slug,
    category: row.category,
    location: row.location,
    source: row.source,
    sourceUrl: row.sourceUrl,
    license: row.license,
    verifiedAt: row.checkedAt,
    content: row.content,
    ...(row.offers && row.offers.length > 0 ? { offers: row.offers } : {}),
    ...(row.howToGetThere ? { howToGetThere: row.howToGetThere } : {}),
    ...(row.tips ? { tips: row.tips } : {}),
    // The permission's date is the owner's record, not the visitor's.
    photos: row.photos?.map((photo) => placePhotoSchema.strip().parse(photo)),
  }));
  const used = new Set<string>(places.map((place) => place.category));
  return {
    "destination.json": {
      id,
      name,
      defaultLocale,
      timeZone,
      locales: UI_LOCALES,
      source: "checked",
      contact: content.contact,
    },
    "categories.json": CATEGORIES.filter((category) => used.has(category.id)),
    "places.json": places,
    // The app reads these from the API.
    "boats.json": [],
    "tides.json": [],
  };
}

/** Write those files where APP_CONTENT_DIR will point. */
export function writeSiteContent(content: CheckedContent, dir: string): void {
  rmSync(dir, { recursive: true, force: true });
  const own = join(dir, content.destination);
  mkdirSync(own, { recursive: true });
  for (const [name, value] of Object.entries(siteContent(content))) {
    writeFileSync(join(own, name), JSON.stringify(value, null, 2) + "\n");
  }
}

/**
 * The heaviest photo the site takes. Visitors open it on the island's weak
 * signal, and "Save for offline" keeps every photo on the phone.
 */
export const MAX_PHOTO_BYTES = 500_000;

const JPEG = /^\xff\xd8\xff/;
const IMAGE_START: Record<string, RegExp> = {
  ".jpg": JPEG,
  ".jpeg": JPEG,
  ".png": /^\x89PNG\r\n\x1a\n/,
  ".webp": /^RIFF[^]{4}WEBP/,
};

/**
 * How EXIF, XMP and IPTC blocks begin in a JPEG, PNG or WebP. A camera or an
 * editor writes the place and the time of a photo there.
 */
const CAMERA_DATA = [
  "Exif\0\0",
  "eXIf",
  "EXIF",
  "http://ns.adobe.com/x",
  "XML:com.adobe.xmp",
  "XMP ",
  "Photoshop 3.0\0",
  "Raw profile type",
];

/** Put the photos the places name into the export, at /photos/. */
export function copyPhotos(
  content: CheckedContent,
  photosDir: string,
  exportDir: string,
): void {
  for (const { file } of content.places.flatMap((row) => row.photos ?? [])) {
    const from = join(photosDir, file);
    if (!existsSync(from)) throw new Error(`the photo ${from} is missing`);
    const bytes = readFileSync(from);
    const kind = extname(file).toLowerCase();
    if (!IMAGE_START[kind]?.test(bytes.toString("latin1", 0, 16))) {
      throw new Error(`the photo ${from} isn't a ${kind} image`);
    }
    if (CAMERA_DATA.some((mark) => bytes.includes(mark))) {
      throw new Error(
        `the photo ${from} still holds camera data, which can say where and when it was taken: save a copy without it`,
      );
    }
    if (bytes.length > MAX_PHOTO_BYTES) {
      throw new Error(
        `the photo ${from} has ${Math.ceil(bytes.length / 1000)} KB: save a smaller copy, up to ${MAX_PHOTO_BYTES / 1000} KB`,
      );
    }
    cpSync(from, join(exportDir, "photos", file));
  }
}

/** Refuse a site with a fixture anywhere in its pages or its code. */
export function refuseMadeUp(siteDir: string): void {
  for (const entry of readdirSync(siteDir, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (!entry.isFile() || !/\.(html|js|json|txt)$/.test(entry.name)) continue;
    const path = join(entry.parentPath, entry.name);
    if (/\bfx-(?:cotijuba|serra)-\d{3}\b/.test(readFileSync(path, "utf8"))) {
      throw new Error(
        `made-up content reached the site: ${relative(siteDir, path)}`,
      );
    }
  }
}
