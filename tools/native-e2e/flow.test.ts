import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { describe, expect, it } from "vitest";
import { parseAllDocuments } from "yaml";

import { weekdaysOf } from "../../apps/api/src/boat-schedules.ts";
import { API_READ_DEADLINE_MS } from "../../apps/app/src/hooks/use-api-read.ts";
import { TIDE_DEADLINE_MS } from "../../packages/widgets/tides/src/use-tides.ts";
import {
  SYNTHETIC_ROUTES,
  SYNTHETIC_SOURCE,
  syntheticRows,
} from "../local-api/synthetic-seed.ts";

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
  common: { backToList: string; retry: string };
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

/**
 * Pins .maestro/cotijuba.yaml (M4b): one flow over the five visitor
 * features that runs unchanged on the Android emulator and the iPhone
 * simulator. The smoke flow reads the bundled fixtures only; this one also
 * reads the local API, so its boat, tide and service strings come from the
 * seed (tools/local-api/synthetic-seed.ts).
 *
 * Failure classes: (1) a copy or seed change that only an emulator run,
 * hours later, would reveal; (2) a text Maestro would not read as the flow
 * means it: an exact string where the platform hands over one composed
 * label, or a regular expression without ".*", which Maestro matches
 * literally; (3) a next boat pinned to a time of day; (4) an unbounded
 * retry, or a wait that gives up before the app's read deadline; (5) the
 * call button or the system back used where the flow rules them out; (6) a
 * checkpoint without its screenshot, or a widget entered without its link
 * on the places list.
 */

const cotijubaPath = join(root, ".maestro", "cotijuba.yaml");
// An absent flow must fail every test below, not stop this file from
// loading: read an empty document instead.
const cotijubaRaw = existsSync(cotijubaPath)
  ? readFileSync(cotijubaPath, "utf8")
  : "";
const cotijubaDocuments = parseAllDocuments(cotijubaRaw).map((document) =>
  document.toJS(),
);

/** One Maestro command: its name as the only key, its options as the value. */
interface Command {
  [field: string]: unknown;
}

const cotijubaConfig = cotijubaDocuments[0] as { appId?: string } | undefined;
const cotijubaCommands = (cotijubaDocuments[1] ?? []) as Command[];

/** The English catalog of one widget, read as the type the caller names. */
function catalogOf<T>(widget: string): T {
  const path = join(root, "packages", "widgets", widget, "locales", "en.json");
  const parsed = JSON.parse(readFileSync(path, "utf8")) as {
    widgets: Record<string, T | undefined>;
  };
  const catalog = parsed.widgets[widget];
  if (catalog === undefined)
    throw new Error(`${path} has no ${widget} catalog`);
  return catalog;
}

const transport = catalogOf<{
  loading: string;
  title: string;
  next: { heading: string };
  day: { today: string; tomorrow: string };
  route: string;
  provenance: string;
  schedules: { heading: string };
  detail: { heading: string };
  weekday: Record<string, string>;
}>("transport");
const tides = catalogOf<{
  loading: string;
  title: string;
  retry: string;
  curveHeading: string;
  high: string;
  low: string;
  provenance: string;
}>("tides");
const services = catalogOf<{
  loading: string;
  title: string;
  call: string;
  retry: string;
}>("local-services");

// The dates of the seed follow the instant; the texts the flow matches do
// not, so any instant will do.
const seed = syntheticRows(new Date("2026-12-24T15:00:00Z"));

/** A route as the transport catalog writes it. */
const routeName = (route: { from: string; to: string }) =>
  transport.route.replace("{{from}}", route.from).replace("{{to}}", route.to);

/** A timetable line as the schedule list renders it: weekdays, then times. */
function timetableOf(schedule: {
  daysOfWeek: number;
  departures: string[];
}): string {
  const days: string[] = weekdaysOf(schedule.daysOfWeek).map((code) => {
    const label = transport.weekday[code];
    if (label === undefined) {
      throw new Error(`the transport catalog has no label for ${code}`);
    }
    return label;
  });
  return `${days.join(", ")} · ${schedule.departures.join(", ")}`;
}

const [, wayBack] = SYNTHETIC_ROUTES;
const crossingSchedule = seed.boatSchedules.find(
  (schedule) => schedule.id === "ba-syn-out-line",
);
const wayBackSchedule = seed.boatSchedules.find(
  (schedule) =>
    schedule.routeFrom === wayBack.from && schedule.routeTo === wayBack.to,
);
if (!crossingSchedule || !wayBackSchedule) {
  throw new Error("the synthetic seed has no crossing or no way back");
}
const tideSeries = seed.tideObservations[0];
if (!tideSeries) throw new Error("the synthetic seed has no tide series");

// The directory lists services by slug (packages/db, `list`), the way SQL
// orders text: the first with a published phone is the one the flow finds.
const callable = [...seed.localServices]
  .sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
  .find((service) => service.publishContact && service.contactPhone !== null);
if (!callable) {
  throw new Error("the synthetic seed has no service with a published phone");
}
const callButton = `local-service-call-${callable.slug}`;

const WIDGETS = ["transport", "tides", "local-services"];
/** The one place the places list's widget links are named (M4b, sibling change). */
const widgetLink = (id: string) => `widget-link-${id}`;

const RETRY_FLOWS = [
  "subflows/retry-transport.yaml",
  "subflows/retry-tides.yaml",
  "subflows/retry-services.yaml",
];
const LOADING_OF: Record<string, string> = {
  "subflows/retry-transport.yaml": transport.loading,
  "subflows/retry-tides.yaml": tides.loading,
  "subflows/retry-services.yaml": services.loading,
};
const BACK_FLOW = "subflows/back-to-places.yaml";
const SUBFLOW_PATHS = [...RETRY_FLOWS, BACK_FLOW];

/** One flow file: its two YAML documents, resolved from the repo root. */
interface FlowFile {
  path: string;
  documents: unknown[];
  config: { appId?: string } | undefined;
  commands: Command[];
}

function loadFlow(path: string): FlowFile {
  const full = join(root, ".maestro", path);
  const raw = existsSync(full) ? readFileSync(full, "utf8") : "";
  const documents = parseAllDocuments(raw).map((document) => document.toJS());
  return {
    path,
    documents,
    config: documents[0] as { appId?: string } | undefined,
    commands: (documents[1] ?? []) as Command[],
  };
}

const cotijubaFlow: FlowFile = {
  path: "cotijuba.yaml",
  documents: cotijubaDocuments,
  config: cotijubaConfig,
  commands: cotijubaCommands,
};
const cotijubaSubflows: Record<string, FlowFile> = Object.fromEntries(
  SUBFLOW_PATHS.map((path) => [path, loadFlow(path)]),
);
const allFlowFiles = [cotijubaFlow, ...Object.values(cotijubaSubflows)];

const cotijubaListTitle = en.places.listTitle.replace(
  "{{destination}}",
  destination.name,
);

/**
 * The texts the flow matches as a whole. Each one is a text node of its own
 * (a heading, a line in a card). Inside a row or a button, native hands
 * Maestro one label made of every child text, so those are matched by a
 * regular expression instead.
 */
const WHOLE_TEXTS = [
  en.index.title,
  en.locales.en,
  en.common.backToList,
  en.common.retry,
  cotijubaListTitle,
  transport.title,
  transport.loading,
  transport.next.heading,
  transport.schedules.heading,
  transport.detail.heading,
  routeName(wayBack),
  tides.title,
  tides.loading,
  tides.high,
  tides.low,
  tides.provenance
    .replace("{{source}}", tideSeries.source)
    .replace("{{station}}", tideSeries.stationId),
  services.title,
  services.loading,
  callable.content.en.name,
];

/** The texts the flow matches as regular expressions, each with a ".*". */
const REGEX_TEXTS = [
  // The place row, as smoke.yaml matches it.
  `${firstPlaceEn.name}.*`,
  `${summaryPrefix}.*`,
  // The next boat: its day label, never a time.
  `(${transport.day.today}|${transport.day.tomorrow}) · .*`,
  `.*(${SYNTHETIC_ROUTES.map(routeName).join("|")}).*`,
  transport.provenance
    .replace("{{source}}", SYNTHETIC_SOURCE)
    .replace("{{date}}", ".*"),
  // Both timetables.
  `.*${timetableOf(crossingSchedule)}.*`,
  `.*${timetableOf(wayBackSchedule)}.*`,
  tides.curveHeading.replace("{{date}}", ".*"),
  // The call button's label, with or without the name native appends.
  `${services.call}.*`,
];

/** `command[name]` read as the options object of a command. */
function optionsOf(command: Command, name: string): Record<string, unknown> {
  const value = command[name];
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : {};
}

const SELECTOR_FIELDS = [
  "tapOn",
  "assertVisible",
  "visible",
  "notVisible",
  "element",
];

/** Every text selector of a command list, those nested in `commands` too. */
function textSelectors(commands: Command[]): string[] {
  return commands.flatMap((command) =>
    Object.entries(command).flatMap(([field, value]) => {
      if (field === "text" && typeof value === "string") return [value];
      if (SELECTOR_FIELDS.includes(field) && typeof value === "string") {
        return [value];
      }
      if (Array.isArray(value)) return textSelectors(value as Command[]);
      if (typeof value === "object" && value !== null) {
        return textSelectors([value as Command]);
      }
      return [];
    }),
  );
}

/** Every id selector of a command list, those nested in `commands` too. */
function idSelectors(commands: Command[]): string[] {
  return commands.flatMap((command) =>
    Object.entries(command).flatMap(([field, value]) => {
      if (field === "id" && typeof value === "string") return [value];
      if (Array.isArray(value)) return idSelectors(value as Command[]);
      if (typeof value === "object" && value !== null) {
        return idSelectors([value as Command]);
      }
      return [];
    }),
  );
}

/** What a command list taps, in order: `id:<id>` or `text:<text>`. */
function taps(commands: Command[]): string[] {
  return commands.flatMap((command) => {
    const tapOn = optionsOf(command, "tapOn");
    const nested = Array.isArray(command.commands)
      ? taps(command.commands as Command[])
      : [];
    if (typeof command.tapOn === "string") {
      return [`text:${command.tapOn}`, ...nested];
    }
    if (typeof tapOn.id === "string") return [`id:${tapOn.id}`, ...nested];
    if (typeof tapOn.text === "string") {
      return [`text:${tapOn.text}`, ...nested];
    }
    return nested;
  });
}

/** Index of the first command that passes, or -1. */
function firstWhere(passes: (command: Command) => boolean): number {
  return cotijubaCommands.findIndex(passes);
}

/** Index of the command that waits for this id to be visible, or -1. */
function waitsFor(id: string): number {
  return firstWhere(
    (command) =>
      optionsOf(optionsOf(command, "extendedWaitUntil"), "visible").id === id,
  );
}

/** Index of the command that taps this id, or -1. */
function tapsOn(id: string): number {
  return firstWhere((command) => optionsOf(command, "tapOn").id === id);
}

/** Index of the command that takes this screenshot, or -1. */
function screenshot(name: string): number {
  return firstWhere((command) => command.takeScreenshot === name);
}

/** Index of the command that scrolls to this text, or -1. */
function scrollsTo(text: string): number {
  return firstWhere(
    (command) =>
      optionsOf(optionsOf(command, "scrollUntilVisible"), "element").text ===
      text,
  );
}

const allCommands = [
  ...cotijubaCommands,
  ...Object.values(cotijubaSubflows).flatMap((flow) => flow.commands),
];

describe(".maestro/cotijuba.yaml", () => {
  it("is a config document and a command list in the main flow and each subflow", () => {
    expect(cotijubaDocuments).toHaveLength(2);
    expect(Array.isArray(cotijubaCommands)).toBe(true);
    expect(cotijubaCommands.length).toBeGreaterThan(0);
    expect(Object.keys(cotijubaSubflows).sort()).toEqual(
      [...SUBFLOW_PATHS].sort(),
    );
    for (const flow of allFlowFiles) {
      expect(flow.documents, flow.path).toHaveLength(2);
      expect(Array.isArray(flow.commands), flow.path).toBe(true);
      expect(flow.commands.length, flow.path).toBeGreaterThan(0);
      expect(flow.config?.appId, flow.path).toBe("la.guia.app.preview");
    }
  });

  it("runs only flow files that exist, resolved from the file that calls them", () => {
    const stringRunFlows = (value: unknown): string[] => {
      if (Array.isArray(value)) return value.flatMap(stringRunFlows);
      if (typeof value === "object" && value !== null) {
        return Object.entries(value as Record<string, unknown>).flatMap(
          ([key, child]) => {
            if (key === "runFlow" && typeof child === "string") return [child];
            return typeof child === "object" && child !== null
              ? stringRunFlows(child)
              : [];
          },
        );
      }
      return [];
    };
    const calls = allFlowFiles.flatMap((flow) =>
      stringRunFlows(flow.documents).map((called) => ({
        from: flow.path,
        called,
        resolved: join(root, ".maestro", dirname(flow.path), called),
      })),
    );

    expect(calls.length).toBeGreaterThan(0);
    for (const call of calls) {
      expect(existsSync(call.resolved), `${call.from} -> ${call.called}`).toBe(
        true,
      );
    }
  });

  it("targets the preview app id", () => {
    // Split on purpose: appId is la.guia.app plus the preview suffix.
    expect(cotijubaConfig?.appId).toBe("la.guia.app." + "preview");
  });

  it("launches without clearing state or force-stopping", () => {
    // The same rule as the smoke flow: run-flows.sh clears the app state
    // before each iteration and waits for the process to exit.
    expect(cotijubaCommands[0]).toEqual({
      launchApp: { clearState: false, stopApp: false },
    });
  });

  it("waits for the language picker, picks English and opens the Cotijuba list", () => {
    expect(cotijubaCommands.slice(1, 7)).toEqual([
      { extendedWaitUntil: { visible: en.index.title, timeout: 60000 } },
      { takeScreenshot: "01-app-opens" },
      { tapOn: en.locales.en },
      { extendedWaitUntil: { visible: cotijubaListTitle, timeout: 30000 } },
      { assertVisible: { id: "places-list" } },
      { takeScreenshot: "02-places" },
    ]);
  });

  it("opens the first fixture place and comes back with the list's own link", () => {
    expect(cotijubaCommands.slice(7, 12)).toEqual([
      { tapOn: `${firstPlaceEn.name}.*` },
      {
        extendedWaitUntil: { visible: `${summaryPrefix}.*`, timeout: 30000 },
      },
      { takeScreenshot: "03-place-detail" },
      { tapOn: en.common.backToList },
      {
        extendedWaitUntil: {
          visible: { id: "places-list" },
          timeout: 30000,
        },
      },
    ]);
  });

  it("matches every text as a whole string or as a regular expression", () => {
    // A closed set: nothing the catalogs and the seed do not explain, and
    // nothing derived here that the flow no longer uses.
    expect([...new Set(textSelectors(allCommands))].sort()).toEqual(
      [...new Set([...WHOLE_TEXTS, ...REGEX_TEXTS])].sort(),
    );
  });

  it("writes every regular expression the way Maestro reads one", () => {
    // Maestro matches a text as a regular expression only when it holds
    // ".*"; without it the parentheses and the bar in the flow are literal.
    const regexes = [...new Set(textSelectors(allCommands))]
      .filter((text) => text.includes(".*"))
      .sort();
    expect(regexes).toEqual([...new Set(REGEX_TEXTS)].sort());
    expect(regexes.length).toBeGreaterThan(0);
    for (const text of WHOLE_TEXTS) {
      expect(text, text).not.toContain(".*");
    }
  });

  it("names only ids the app renders", () => {
    // Each id, with the file that renders it and the text it is written as.
    const sources: Record<string, readonly [file: string, written: string]> = {
      "places-list": [
        "apps/app/src/app/[locale]/places/index.tsx",
        'testID="places-list"',
      ],
      "transport-host": [
        "apps/app/src/widget-hosts/transport.tsx",
        'testID="transport-host"',
      ],
      "transport-back": [
        "apps/app/src/widget-hosts/transport.tsx",
        'testID="transport-back"',
      ],
      "tides-host": [
        "apps/app/src/widget-hosts/tides.tsx",
        'testID="tides-host"',
      ],
      "tide-bar": [
        "packages/widgets/tides/src/tides-panel.tsx",
        'testID="tide-bar"',
      ],
      "local-services-host": [
        "apps/app/src/widget-hosts/local-services.tsx",
        'testID="local-services-host"',
      ],
      "local-services-directory": [
        "packages/widgets/local-services/src/screen.tsx",
        'testID="local-services-directory"',
      ],
    };
    const ids = idSelectors(allCommands);

    for (const [id, [file, written]] of Object.entries(sources)) {
      expect(ids, id).toContain(id);
      expect(
        readFileSync(join(root, file), "utf8"),
        `${id} in ${file}`,
      ).toContain(written);
    }
    // The call button's id carries the service's slug.
    expect(
      readFileSync(
        join(
          root,
          "packages",
          "widgets",
          "local-services",
          "src",
          "screen.tsx",
        ),
        "utf8",
      ),
    ).toContain("testID={`local-service-call-${service.slug}`}");
    expect(ids).toContain(callButton);

    // The widget links are the one id this worktree cannot vouch for: the
    // places list gets them in a sibling change.
    expect([...new Set(ids)].sort()).toEqual(
      [...Object.keys(sources), ...WIDGETS.map(widgetLink), callButton].sort(),
    );
  });

  it("enters every widget through a link on the places list", () => {
    const entries = WIDGETS.map((id) => tapsOn(widgetLink(id)));
    for (const entry of entries) expect(entry).toBeGreaterThan(-1);
    for (const [earlier, later] of entries.slice(1).entries()) {
      expect(later).toBeGreaterThan(entries[earlier] ?? -1);
    }
    // The first link follows the way back from the place detail; every
    // other one follows a return from the widget before it.
    expect(cotijubaCommands[(entries[0] ?? 0) - 1]).toEqual({
      extendedWaitUntil: { visible: { id: "places-list" }, timeout: 30000 },
    });
    for (const entry of entries.slice(1)) {
      expect(cotijubaCommands[entry - 1]).toEqual({ runFlow: BACK_FLOW });
    }
  });

  it("matches the next boat by its day, route and source, never by a time", () => {
    // From the transport link to the first scroll: the top of the screen.
    const segment = cotijubaCommands.slice(
      tapsOn(widgetLink("transport")),
      scrollsTo(transport.schedules.heading),
    );
    const texts = textSelectors(segment);
    expect(texts).toContain(
      `(${transport.day.today}|${transport.day.tomorrow}) · .*`,
    );
    expect(texts).toContain(
      `.*(${SYNTHETIC_ROUTES.map(routeName).join("|")}).*`,
    );
    expect(texts).toContain(
      transport.provenance
        .replace("{{source}}", SYNTHETIC_SOURCE)
        .replace("{{date}}", ".*"),
    );
    // Whatever the hour, the next boat is today's or tomorrow's: no clock
    // time and no seeded departure may be written there.
    for (const text of texts) {
      expect(text, text).not.toMatch(/\d{2}:\d{2}/);
    }
  });

  it("shows both timetables and opens the way back's week", () => {
    const crossingAt = scrollsTo(`.*${timetableOf(crossingSchedule)}.*`);
    const wayBackAt = scrollsTo(`.*${timetableOf(wayBackSchedule)}.*`);
    const shot = screenshot("05-timetables");
    const opens = firstWhere(
      (command) =>
        optionsOf(command, "tapOn").text ===
        `.*${timetableOf(wayBackSchedule)}.*`,
    );

    expect(scrollsTo(transport.schedules.heading)).toBeGreaterThan(-1);
    expect(crossingAt).toBeGreaterThan(scrollsTo(transport.schedules.heading));
    expect(wayBackAt).toBeGreaterThan(crossingAt);
    expect(shot).toBeGreaterThan(wayBackAt);
    expect(opens).toBeGreaterThan(shot);
    expect(cotijubaCommands[opens + 1]).toEqual({
      extendedWaitUntil: {
        visible: { id: "transport-back" },
        timeout: 30000,
      },
    });
    // The route that opens is the way back, and its week is on screen.
    expect(
      textSelectors(cotijubaCommands.slice(opens, screenshot("06-route-week"))),
    ).toEqual(
      expect.arrayContaining([routeName(wayBack), transport.detail.heading]),
    );
  });

  it("waits for every read to settle and retries it at most three times", () => {
    // A read screen starts where the flow waits for something only that
    // screen shows; the transport list returns the same way after a route.
    const screenStarts: [string, string][] = [
      ["transport-host", transport.loading],
      ["transport-back", transport.loading],
      [transport.title, transport.loading],
      ["tides-host", tides.loading],
      ["local-services-host", services.loading],
    ];
    const screens: Command[][] = [];
    for (const command of cotijubaCommands) {
      const visible = optionsOf(command, "extendedWaitUntil").visible;
      const id = optionsOf({ visible }, "visible").id;
      const start = screenStarts.find(
        ([marker]) => visible === marker || id === marker,
      );
      if (start !== undefined) screens.push([]);
      screens.at(-1)?.push(command);
    }
    expect(screens).toHaveLength(screenStarts.length);

    for (const [index, screen] of screens.entries()) {
      const loading = screenStarts[index]?.[1];
      // Loading is awaited first: the settle wait must not pass before the
      // read has begun.
      expect(screen[1], `screen ${index}`).toEqual({
        extendedWaitUntil: { notVisible: loading, timeout: 20000 },
      });
      const retries = screen.filter(
        (command) =>
          typeof command.runFlow === "string" &&
          RETRY_FLOWS.includes(command.runFlow),
      );
      expect(retries.length, `screen ${index}`).toBeGreaterThanOrEqual(1);
      expect(retries.length, `screen ${index}`).toBeLessThanOrEqual(3);
      // Each screen calls the retry flow that waits for its own loader.
      for (const retry of retries) {
        expect(LOADING_OF[String(retry.runFlow)]).toBe(loading);
      }
    }
  });

  it("taps the one retry label, and only where a read failed", () => {
    // Every error state shows the same label, whatever catalog names it.
    expect([tides.retry, services.retry]).toEqual([
      en.common.retry,
      en.common.retry,
    ]);
    const retryTaps = taps(allCommands).filter(
      (tap) => tap === `text:${en.common.retry}`,
    );
    expect(retryTaps).toHaveLength(RETRY_FLOWS.length);
    // The main flow never taps it by itself: only a retry flow does, and
    // only when the button is there (`optional`), then it waits again.
    expect(taps(cotijubaCommands)).not.toContain(`text:${en.common.retry}`);
    for (const name of RETRY_FLOWS) {
      expect(cotijubaSubflows[name]?.commands, name).toEqual([
        { tapOn: { text: en.common.retry, optional: true } },
        {
          extendedWaitUntil: {
            notVisible: LOADING_OF[name],
            timeout: 20000,
          },
        },
      ]);
    }
  });

  it("waits out the app's read deadline before it gives up", () => {
    // A slow read becomes "Try again" only when the app's deadline passes.
    // A settle wait shorter than that would fail a read still in time.
    const deadline = Math.max(API_READ_DEADLINE_MS, TIDE_DEADLINE_MS);
    const waits = allCommands.flatMap((command) => {
      const wait = optionsOf(command, "extendedWaitUntil");
      return typeof wait.notVisible === "string" ? [wait] : [];
    });
    expect(waits.length).toBeGreaterThan(0);
    for (const wait of waits) {
      expect(wait.timeout, wait.notVisible).toBeGreaterThanOrEqual(deadline);
    }
  });

  it("leaves a boat route with transport-back, never the system back", () => {
    const opens = waitsFor("transport-back");
    const leaves = tapsOn("transport-back");
    expect(opens).toBeGreaterThan(-1);
    expect(leaves).toBeGreaterThan(opens);
    // Back on the transport list, not out of it.
    expect(cotijubaCommands[leaves + 1]).toEqual({
      extendedWaitUntil: { visible: transport.title, timeout: 30000 },
    });
    // The system back lives in one named flow, and that flow is never run
    // while a route is open. Catch the plain string form Maestro reads as a
    // command too.
    const isBackOrSwipe = (command: unknown): boolean =>
      command === "back" ||
      command === "swipe" ||
      (typeof command === "object" &&
        command !== null &&
        ("back" in command || "swipe" in command));
    expect(cotijubaCommands.some(isBackOrSwipe)).toBe(false);
    const returns = cotijubaCommands.flatMap((command, index) =>
      command.runFlow === BACK_FLOW ? [index] : [],
    );
    expect(returns).toHaveLength(WIDGETS.length - 1);
    for (const at of returns) {
      expect(at).toBeGreaterThan(leaves);
    }
  });

  it("leaves the widget screens the way each system offers, and lands on the list", () => {
    // The widget screens hide the stack header and have no back control of
    // their own: Android has the back button, iOS the edge swipe.
    expect(cotijubaSubflows[BACK_FLOW]?.commands).toEqual([
      {
        runFlow: {
          when: { platform: "Android" },
          commands: ["back"],
        },
      },
      {
        runFlow: {
          when: { platform: "iOS" },
          commands: [
            {
              swipe: {
                start: "2%, 50%",
                end: "90%, 50%",
                duration: 500,
              },
            },
          ],
        },
      },
      {
        extendedWaitUntil: {
          visible: { id: "places-list" },
          timeout: 10000,
        },
      },
    ]);
  });

  it("asserts the call button and never taps it", () => {
    // It opens the phone app.
    const tapped = taps(allCommands);
    expect(tapped).not.toContain(`id:${callButton}`);
    for (const tap of tapped) {
      expect(tap, tap).not.toMatch(new RegExp(`^text:${services.call}`));
    }
    expect(
      allCommands.some(
        (command) => optionsOf(command, "assertVisible").id === callButton,
      ),
    ).toBe(true);
    // It scrolls into view first: the directory lists by slug, so it is
    // not always the first card.
    expect(
      firstWhere(
        (command) =>
          optionsOf(optionsOf(command, "scrollUntilVisible"), "element").id ===
          callButton,
      ),
    ).toBeGreaterThan(-1);
  });

  it("takes a screenshot at every checkpoint, in order", () => {
    expect(
      cotijubaCommands.flatMap((command) =>
        typeof command.takeScreenshot === "string"
          ? [command.takeScreenshot]
          : [],
      ),
    ).toEqual([
      "01-app-opens",
      "02-places",
      "03-place-detail",
      "04-next-boat",
      "05-timetables",
      "06-route-week",
      "07-way-back",
      "08-tides",
      "09-local-services",
    ]);
  });

  it("checks the tides and the directory before their screenshots", () => {
    const tideShot = screenshot("08-tides");
    const serviceShot = screenshot("09-local-services");
    expect(
      textSelectors(cotijubaCommands.slice(waitsFor("tides-host"), tideShot)),
    ).toEqual(
      expect.arrayContaining([
        tides.title,
        tides.curveHeading.replace("{{date}}", ".*"),
        tides.high,
        tides.low,
      ]),
    );
    expect(
      idSelectors(cotijubaCommands.slice(waitsFor("tides-host"), tideShot)),
    ).toContain("tide-bar");
    expect(
      textSelectors(
        cotijubaCommands.slice(waitsFor("local-services-host"), serviceShot),
      ),
    ).toEqual(
      expect.arrayContaining([services.title, callable.content.en.name]),
    );
  });
});
