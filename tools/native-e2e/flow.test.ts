import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";
import { parseAllDocuments } from "yaml";

/**
 * Pins .maestro/smoke.yaml to the app's real copy and the bundled Cotijuba
 * fixtures (Phase 05, task 8). A flow that hardcodes its own copy drifts
 * silently: the emulator run would fail hours later, on a schedule, instead
 * of here. Derive every expected string from its source and assert it
 * appears in the flow, so a copy or fixture change breaks this test first.
 */

const root = join(import.meta.dirname, "..", "..");

const flowRaw = readFileSync(join(root, ".maestro", "smoke.yaml"), "utf8");

const en = JSON.parse(
  readFileSync(
    join(root, "apps", "app", "src", "i18n", "locales", "en.json"),
    "utf8",
  ),
) as {
  index: { title: string };
  locales: { en: string };
  places: { listTitle: string };
};

const destination = JSON.parse(
  readFileSync(
    join(root, "packages", "fixtures", "cotijuba", "destination.json"),
    "utf8",
  ),
) as { name: string };

const places = JSON.parse(
  readFileSync(
    join(root, "packages", "fixtures", "cotijuba", "places.json"),
    "utf8",
  ),
) as {
  content: Record<string, { name: string; summary: string } | undefined>;
}[];

const firstPlace = places[0];
if (!firstPlace) throw new Error("the cotijuba fixture has no place");
const firstPlaceEn = firstPlace.content.en;
if (!firstPlaceEn) {
  throw new Error("the first cotijuba fixture place has no English content");
}

// The flow matches the detail summary with a regex, so pin only the opening
// words: the rest of the sentence may legitimately change.
const summaryPrefix = firstPlaceEn.summary.split(" ").slice(0, 7).join(" ");

const documents = parseAllDocuments(flowRaw).map((document) => document.toJS());
const config = documents[0] as { appId?: string };
const commands = documents[1] as unknown[];

interface LaunchAppOptions {
  clearState?: boolean;
  stopApp?: boolean;
}

const launch = commands.find(
  (command) =>
    typeof command === "object" && command !== null && "launchApp" in command,
) as { launchApp: LaunchAppOptions } | undefined;

describe(".maestro/smoke.yaml", () => {
  it("is a config document plus a command list", () => {
    expect(documents).toHaveLength(2);
    expect(Array.isArray(commands)).toBe(true);
    expect(commands.length).toBeGreaterThan(0);
  });

  it("targets the preview app id", () => {
    // Split on purpose: appId is la.guia.app plus the preview suffix.
    expect(config.appId).toBe("la.guia.app." + "preview");
  });

  it("launches without clearing state or force-stopping", () => {
    // run-flows.sh clears the app state before each iteration and waits for
    // the process to exit. Doing it inside launchApp races Android's task
    // cleanup against the launch and can kill the freshly started process.
    expect(launch).toBeDefined();
    expect(launch?.launchApp.clearState).toBe(false);
    expect(launch?.launchApp.stopApp).toBe(false);
  });

  it("waits for the language picker", () => {
    expect(flowRaw).toContain(en.index.title);
  });

  it("opens English and waits for the Cotijuba list", () => {
    expect(flowRaw).toContain(en.locales.en);
    expect(flowRaw).toContain(
      en.places.listTitle.replace("{{destination}}", destination.name),
    );
    expect(flowRaw).toContain('id: "places-list"');
  });

  it("opens the first fixture place and waits for its summary", () => {
    expect(flowRaw).toContain(firstPlaceEn.name);
    expect(flowRaw).toContain(summaryPrefix);
  });

  it("takes a screenshot at every checkpoint", () => {
    for (const name of ["01-app-opens", "02-destination", "03-place-detail"]) {
      expect(flowRaw).toContain(name);
    }
  });
});
