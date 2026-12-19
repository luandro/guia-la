import {
  mkdirSync,
  mkdtempDisposableSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  afterEach,
  aroundEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import cotijuba from "../profiles/cotijuba-web.js";
import serra from "../profiles/serra-web.js";
import flagship from "../profiles/flagship.js";
import { assertExclusion, expectedWidgets } from "./assert-exclusion.mjs";

const all = [
  "guides",
  "local-services",
  "places",
  "tides",
  "trails",
  "transport",
];
const locales = ["en", "pt-BR", "es", "fr", "nl", "de"];
const sentinel = (id: string) =>
  `__GUIA_WIDGET_${id.toUpperCase().replaceAll("-", "_")}__`;
const selected = ["local-services", "places", "tides", "transport"];
let dist: string;
let fixtureDist: string | undefined;

function put(path: string, contents: string) {
  const file = join(dist, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, contents);
}
function map(ids = selected, sources: string[] = []) {
  return JSON.stringify({
    version: 3,
    sources,
    names: [],
    mappings: "",
    sourcesContent: [ids.map(sentinel).join(" ")],
  });
}
function fixture() {
  put(
    "_expo/static/js/web/main.js",
    "console.log('ok');\n//# sourceMappingURL=main.js.map",
  );
  put("_expo/static/js/web/main.js.map", map());
  for (const locale of locales)
    for (const id of selected)
      put(`${locale}/widgets/${id}.html`, "<html></html>");
}
function run(overrides: Record<string, unknown> = {}) {
  return assertExclusion({
    profile: cotijuba,
    dist,
    composeManifest: {
      profile: "cotijuba-web",
      includedWidgets: selected.map((id) => ({ id, version: "1.0.0" })),
      excludedWidgets: ["guides", "trails"],
    },
    ...overrides,
  });
}
function rejected(
  result: ReturnType<typeof run>,
  file: string,
  widget?: string,
) {
  expect(result.status).toBe(1);
  const findings = result.findings.join("\n");
  expect(findings).toContain("cotijuba-web");
  expect(findings).toContain(file);
  if (widget) expect(findings).toContain(widget);
}

beforeEach(() => {
  fixtureDist = mkdtempSync(join(tmpdir(), "guia-exclusion-"));
  dist = fixtureDist;
  fixture();
});

afterEach(() => {
  if (!fixtureDist) return;
  try {
    if (dist !== fixtureDist) rmSync(dist, { recursive: true, force: true });
  } finally {
    rmSync(fixtureDist, { recursive: true, force: true });
    fixtureDist = undefined;
  }
});

describe("independent profile expectations", () => {
  it.each([
    [
      "cotijuba-web",
      cotijuba,
      ["local-services", "places", "tides", "transport"],
      ["guides", "trails"],
    ],
    [
      "serra-web",
      serra,
      ["guides", "places", "trails"],
      ["local-services", "tides", "transport"],
    ],
    ["flagship", flagship, all, []],
  ])(
    "derives the pinned widget sets for %s from authored destinations",
    (_name, profile, included, excluded) => {
      expect(expectedWidgets(profile)).toEqual({ included, excluded });
    },
  );
});

describe("exclusion assertions", () => {
  it("accepts a complete clean export", () => {
    expect(run().status).toBe(0);
  });
  it("rejects an excluded sentinel in a JS chunk", () => {
    put(
      "_expo/static/js/web/main.js",
      `${sentinel("trails")}\n//# sourceMappingURL=main.js.map`,
    );
    rejected(run(), "main.js", "trails");
  });
  it("rejects an excluded sentinel in a source map", () => {
    put("_expo/static/js/web/main.js.map", map([...selected, "trails"]));
    rejected(run(), "main.js.map", "trails");
  });
  it("rejects an excluded package path in map sources", () => {
    put(
      "_expo/static/js/web/main.js.map",
      map(selected, ["../../packages/widgets/trails/src/index.ts"]),
    );
    rejected(run(), "main.js.map", "trails");
  });
  it("rejects a missing included sentinel", () => {
    put(
      "_expo/static/js/web/main.js.map",
      map(selected.filter((id) => id !== "tides")),
    );
    rejected(run(), "main.js.map", "tides");
  });
  it("rejects HTML under an excluded route for one locale", () => {
    put("fr/widgets/trails/detail.html", "<html></html>");
    rejected(run(), "fr/widgets/trails/detail.html", "trails");
  });
  it("rejects a missing included locale page", () => {
    // Build a second complete tree except for the German tides page.
    dist = mkdtempSync(join(tmpdir(), "guia-exclusion-missing-page-"));
    put("main.js", "//# sourceMappingURL=main.js.map");
    put("main.js.map", map());
    for (const locale of locales)
      for (const id of selected)
        if (!(locale === "de" && id === "tides"))
          put(`${locale}/widgets/${id}.html`, "<html></html>");
    rejected(run(), "de/widgets/tides", "tides");
  });
  it("rejects an empty export with exit 2", () => {
    dist = mkdtempSync(join(tmpdir(), "guia-exclusion-empty-"));
    expect(run().status).toBe(2);
  });
  it("rejects compose output that adds an excluded widget even when the export matches", () => {
    put("_expo/static/js/web/main.js.map", map([...selected, "trails"]));
    for (const locale of locales)
      put(`${locale}/widgets/trails.html`, "<html></html>");
    rejected(
      run({
        composeManifest: {
          profile: "cotijuba-web",
          includedWidgets: [...selected, "trails"].map((id) => ({
            id,
            version: "1.0.0",
          })),
          excludedWidgets: ["guides"],
        },
      }),
      "manifest",
      "trails",
    );
  });
  it("rejects a JS chunk with no checked source map", () => {
    put("_expo/static/js/web/orphan.js", "console.log('orphan')");
    rejected(run(), "orphan.js");
  });
  it("rejects a JS chunk outside the scanned set", () => {
    put("extra/unscanned.js", "//# sourceMappingURL=unscanned.js.map");
    put("extra/unscanned.js.map", map());
    rejected(
      run({ scannedChunks: ["_expo/static/js/web/main.js"] }),
      "extra/unscanned.js",
    );
  });
  it("rejects a partial checked map set", () => {
    put("_expo/static/js/web/second.js", "//# sourceMappingURL=second.js.map");
    put("_expo/static/js/web/second.js.map", map());
    rejected(
      run({ checkedMaps: ["_expo/static/js/web/main.js.map"] }),
      "second.js",
    );
  });
});

describe("exclusion temporary directories", () => {
  function tempEntries() {
    return readdirSync(tmpdir(), { withFileTypes: true })
      .filter(
        (entry) =>
          entry.isDirectory() && entry.name.startsWith("guia-exclusion-"),
      )
      .map((entry) => entry.name)
      .sort();
  }

  aroundEach(async (runTest) => {
    using temp = mkdtempDisposableSync(join(tmpdir(), "guia-test-tmp-"));
    vi.stubEnv("TMPDIR", temp.path);
    try {
      const before = tempEntries();
      await runTest();
      expect(
        tempEntries(),
        "exclusion test lifecycle left temporary directories",
      ).toEqual(before);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("cleans up after accepting a clean export", () => {
    expect(run().status).toBe(0);
  });

  it("cleans up after rejecting an excluded widget", () => {
    put("_expo/static/js/web/main.js.map", map([...selected, "trails"]));
    rejected(run(), "main.js.map", "trails");
  });

  it("cleans up after rejecting an empty export", () => {
    dist = mkdtempSync(join(tmpdir(), "guia-exclusion-empty-"));
    expect(run().status).toBe(2);
  });
});
