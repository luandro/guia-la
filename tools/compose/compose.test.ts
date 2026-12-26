import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempDisposableSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { runInNewContext } from "node:vm";

import { aroundEach, beforeEach, describe, expect, it, vi } from "vitest";

import { compose } from "./compose.mjs";
import golden from "./golden/fixture.json";
import profiles from "./golden/profiles.json";

const repo = resolve(import.meta.dirname, "../..");
const generated = "apps/app/src/generated";
const routes = "apps/app/src/app/[locale]/(widgets)/widgets";
const config = "apps/app/app.config.generated.js";
const registry = `${generated}/registry.ts`;
const profileFile = (profile: string) =>
  `${generated}/manifest.${profile}.json`;
const catalogFile = (locale: string) => `${generated}/locales/${locale}.json`;
const locales = ["en", "pt-BR", "es", "fr", "nl", "de"];
const destinationFile = "destinations/serra/destination.ts";
const fixtureFile = "packages/fixtures/serra/destination.json";
const handwrittenRoute = "apps/app/src/app/[locale]/places/index.tsx";
const appCatalogFile = "apps/app/src/i18n/locales/fr.json";

function widget(id: string, label: string) {
  const packageName = `@guia-la/widgets-${id}`;
  return {
    packageName: packageName as string | undefined,
    packageFile: `packages/widgets/${id}/package.json`,
    dependencies: {} as Record<string, string>,
    manifest: {
      id,
      version: "1.0.0",
      capabilities: [] as string[],
      nativeDeps: [] as string[],
      routes: [{ pattern: `/widgets/${id}`, titleKey: `widgets.${id}.title` }],
      stringKeys: [`widgets.${id}.title`],
      cards: [],
      stories: [],
    },
    catalogs: Object.fromEntries(
      locales.map((locale) => [
        locale,
        { widgets: { [id]: { title: `${label} (${locale})` } } },
      ]),
    ),
  };
}

function fixtureInputs() {
  const places = widget("places", "Place");
  places.manifest.capabilities.push("location");
  places.manifest.nativeDeps.push("expo-location");
  places.dependencies["expo-location"] = "1.0.0";
  places.manifest.routes.push({
    pattern: "/widgets/places/details",
    titleKey: "widgets.places.title",
  });
  return {
    profile: "serra-web",
    destinations: [
      {
        file: destinationFile,
        manifest: {
          id: "serra",
          locales: [...locales],
          widgets: ["places", "trails"],
        },
        fixture: { file: fixtureFile, id: "serra", locales: [...locales] },
      },
    ],
    widgets: { places, trails: widget("trails", "Trail") },
    handwrittenRoutes: [{ pattern: "/places", file: handwrittenRoute }],
    appCatalogs: [{ locale: "fr", file: appCatalogFile, messages: {} }],
  };
}

function filesUnder(directory: string): string[] {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) =>
      resolve(entry.parentPath, entry.name).slice(directory.length + 1),
    )
    .sort();
}

function staticWidgetImports(source: string): string[] {
  return [
    ...source.matchAll(
      /^import\s+(?!type\b)[^;]*?\sfrom\s+["'](@guia-la\/widgets-[^"']+)["']/gm,
    ),
  ]
    .map((match) => match[1])
    .sort();
}

const childEnv = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")),
);

let outputRoot: string;
beforeEach(() => {
  const directory = mkdtempSync(join(tmpdir(), "guia-compose-"));
  outputRoot = directory;
  return () => rmSync(directory, { recursive: true, force: true });
});

function read(file: string, root = outputRoot) {
  const path = join(root, file);
  expect(existsSync(path), `expected compose to emit ${file}`).toBe(true);
  return readFileSync(path, "utf8");
}

function snapshot(root = outputRoot) {
  return Object.fromEntries(
    filesUnder(root).map((file) => [
      file,
      readFileSync(join(root, file)).toString("base64"),
    ]),
  );
}

function cli(...args: string[]) {
  const result = spawnSync(
    process.execPath,
    [
      "--import",
      "./tools/d1-parity/ts-resolve.mjs",
      "tools/compose/compose.mjs",
      "--output-root",
      outputRoot,
      ...args,
    ],
    { cwd: repo, encoding: "utf8", env: { ...childEnv, TMPDIR: tmpdir() } },
  );
  if (result.error) throw result.error;
  return result;
}

function expectRejected(
  inputs: ReturnType<typeof fixtureInputs>,
  ...details: string[]
) {
  let failure: unknown;
  try {
    compose({ inputs, outputRoot });
  } catch (error) {
    failure = error;
  }
  expect(
    failure,
    `expected compose to reject: ${details.join(", ")}`,
  ).toBeInstanceOf(Error);
  for (const detail of details)
    expect((failure as Error).message).toContain(detail);
  expect(filesUnder(outputRoot)).toEqual([]);
}

describe("compose fixture inputs", () => {
  it("emits Expo route stubs for each declared route pattern", () => {
    compose({ inputs: fixtureInputs(), outputRoot });
    expect(filesUnder(join(outputRoot, routes))).toEqual(
      [...golden.routeFiles].sort(),
    );
    // The stub binds the route locale's translator (D-14): a bare
    // re-export would render without a locale-aware t.
    const stub = read(`${routes}/places/details.tsx`);
    expect(stub).toMatch(
      /import\s*\{\s*PlacesScreen\s*\}\s*from\s*["']@guia-la\/widgets-places["']/,
    );
    expect(stub).toMatch(/useLocalSearchParams/);
    expect(stub).toMatch(/isLocale\(locale\)/);
    expect(stub).toMatch(/createT\(locale\)/);
    expect(stub).toMatch(/<PlacesScreen\b[^>]*\bt=\{t\}/);
    expect(stub).toMatch(/export function generateStaticParams/);
    for (const locale of ["en", "pt-BR", "es", "fr", "nl", "de"])
      expect(stub).toContain(JSON.stringify(locale));
  });

  it("emits the permissions and plugins declared through capabilities", () => {
    compose({ inputs: fixtureInputs(), outputRoot });
    const module = { exports: {} };
    runInNewContext(read(config), { module });
    expect(module.exports).toEqual(golden.config);
  });

  it("merges widget catalogs in all six locales and preserves app catalogs", () => {
    const appCatalog = '{"appTitle":"Hand-written"}\n';
    const path = join(outputRoot, appCatalogFile);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, appCatalog);
    const inputs = fixtureInputs();
    inputs.appCatalogs[0].messages = JSON.parse(appCatalog);

    compose({ inputs, outputRoot });

    expect(readFileSync(path, "utf8")).toBe(appCatalog);
    for (const locale of locales) {
      expect(JSON.parse(read(catalogFile(locale)))).toEqual(
        golden.catalogs[locale as keyof typeof golden.catalogs],
      );
    }
  });

  it("rejects an unknown widget id with its destination file", () => {
    const inputs = fixtureInputs();
    inputs.destinations[0].manifest.widgets.push("unknown-widget");
    expectRejected(inputs, "unknown-widget", destinationFile);
  });

  it("rejects a known widget whose workspace package is missing", () => {
    const inputs = fixtureInputs();
    inputs.widgets.places.packageName = undefined;
    expectRejected(inputs, "@guia-la/widgets-places");
  });

  it("rejects duplicate generated route patterns", () => {
    const inputs = fixtureInputs();
    inputs.widgets.trails.manifest.routes[0].pattern = "/widgets/places";
    expectRejected(inputs, "duplicate", "/widgets/places");
  });

  it("rejects a generated /<locale>/places route that collides with the hand-written route", () => {
    const inputs = fixtureInputs();
    inputs.widgets.places.manifest.routes[0].pattern = "/places";
    expectRejected(inputs, "/places", handwrittenRoute);
  });

  it("rejects an undeclared capability", () => {
    const inputs = fixtureInputs();
    inputs.widgets.places.manifest.capabilities.push("camera");
    expectRejected(inputs, "camera");
  });

  it("rejects a native dependency absent from the widget package", () => {
    const inputs = fixtureInputs();
    inputs.widgets.places.dependencies = {};
    expectRejected(inputs, "places", "expo-location");
  });

  it("rejects a widget key found in an app catalog and names the file", () => {
    const inputs = fixtureInputs();
    inputs.appCatalogs[0].messages = {
      widgets: { places: { title: "Existing" } },
    };
    expectRejected(inputs, "places", "widgets.places.title", appCatalogFile);
  });

  it("rejects a missing translation and names its widget, key and locale", () => {
    const inputs = fixtureInputs();
    inputs.widgets.places.catalogs["pt-BR"] = { widgets: { places: {} } };
    expectRejected(inputs, "places", "widgets.places.title", "pt-BR");
  });

  it.each(["slug", "locale"])(
    "rejects a destination fixture %s mismatch and names both files",
    (field) => {
      const inputs = fixtureInputs();
      const fixture = inputs.destinations[0].fixture;
      if (field === "slug") fixture.id = "wrong-slug";
      else fixture.locales = ["en"];
      expectRejected(inputs, destinationFile, fixtureFile);
    },
  );

  it("stamps the same checksum in the registry and manifest and changes it for an input version change", () => {
    const inputs = fixtureInputs();
    const stamp = () => {
      const manifest = JSON.parse(read(profileFile("serra-web")));
      expect(manifest.inputChecksum).toMatch(/^[a-f0-9]{64}$/);
      expect(read(registry)).toContain(manifest.inputChecksum);
      return manifest.inputChecksum;
    };
    compose({ inputs, outputRoot });
    const before = stamp();

    inputs.widgets.places.manifest.version = "1.0.1";
    compose({ inputs, outputRoot });
    expect(stamp()).not.toBe(before);
  });
});

/**
 * Widget hosts (spec mvp-cotijuba 1): a widget with
 * `apps/app/src/widget-hosts/<id>.tsx` gets a route that renders the host's
 * default export; a widget without one keeps the placeholder screen. The
 * new exports are loaded per test so a missing one fails that test alone.
 */
const hostsDir = "apps/app/src/widget-hosts";

describe("compose widget hosts", () => {
  const hosted = (hosts: string[]) => ({ ...fixtureInputs(), hosts });

  it("finds a host only at apps/app/src/widget-hosts/<widget id>.tsx", async () => {
    const { scanWidgetHosts } = await import("./compose.mjs");
    expect(scanWidgetHosts(outputRoot)).toEqual([]);

    const directory = join(outputRoot, hostsDir);
    mkdirSync(directory, { recursive: true });
    writeFileSync(
      join(directory, "transport.tsx"),
      "export default function Host() {}\n",
    );
    // A test beside the host and a file that is not a widget id are no host.
    writeFileSync(join(directory, "transport.test.tsx"), "");
    writeFileSync(join(directory, "not-a-widget.tsx"), "");
    expect(scanWidgetHosts(outputRoot)).toEqual(["transport"]);
  });

  it("carries the hosts found on disk into the inputs compose receives", async () => {
    const { loadInputs, scanWidgetHosts } = await import("./compose.mjs");
    const inputs = await loadInputs("serra-web");
    expect(inputs.hosts).toEqual(scanWidgetHosts());
  });

  it("renders the host default export with locale, t and the widget when the host file exists", () => {
    compose({ inputs: hosted(["places"]), outputRoot });

    // Every route of the widget renders the same host.
    for (const file of ["places/index.tsx", "places/details.tsx"]) {
      const stub = read(`${routes}/${file}`);
      // Only a generated file may import a widget package, types included.
      // So the route imports the widget as a namespace and hands it to the
      // host as a value; the host file itself imports none of it.
      expect(staticWidgetImports(stub)).toEqual(["@guia-la/widgets-places"]);
      expect(stub).toMatch(
        /^import \* as widget from "@guia-la\/widgets-places";$/m,
      );
      expect(stub).not.toMatch(/import \{[^}]*\} from "@guia-la\/widgets-/);
      expect(stub).toMatch(/^import Host from "@\/widget-hosts\/places";$/m);
      expect(stub).toMatch(
        /return <Host locale=\{locale\} t=\{t\} widget=\{widget\} \/>;/,
      );
      expect(stub).not.toMatch(/state="empty"/);
      // The route keeps its locale guard and one static page per locale (D-14).
      expect(stub).toMatch(/useLocalSearchParams/);
      expect(stub).toMatch(/isLocale\(locale\)/);
      expect(stub).toMatch(/createT\(locale\)/);
      expect(stub).toMatch(/export function generateStaticParams/);
      for (const locale of ["en", "pt-BR", "es", "fr", "nl", "de"])
        expect(stub).toContain(JSON.stringify(locale));
    }
  });

  it("keeps the placeholder screen for a widget that has no host file", () => {
    compose({ inputs: fixtureInputs(), outputRoot });
    const placeholder = read(`${routes}/trails/index.tsx`);

    compose({ inputs: hosted(["places"]), outputRoot });
    // A host for one widget leaves another widget's route byte for byte.
    expect(read(`${routes}/trails/index.tsx`)).toBe(placeholder);
    expect(placeholder).not.toContain("widget-hosts");
    expect(placeholder).toMatch(
      /import\s*\{\s*TrailsScreen\s*\}\s*from\s*["']@guia-la\/widgets-trails["']/,
    );
    expect(placeholder).toMatch(/<TrailsScreen state="empty" t=\{t\} \/>/);
  });

  it("changes only the hosted widget's route files", () => {
    const inputs = fixtureInputs();
    compose({ inputs, outputRoot });
    const without = snapshot();

    compose({ inputs: { ...inputs, hosts: ["places"] }, outputRoot });
    const withHost = snapshot();
    expect(Object.keys(withHost)).toEqual(Object.keys(without));
    const changed = Object.keys(withHost).filter(
      (file) => withHost[file] !== without[file],
    );
    expect(changed).toEqual(
      [`${routes}/places/details.tsx`, `${routes}/places/index.tsx`].sort(),
    );
    // In particular no registry or manifest imports a host.
    expect(withHost[registry]).toBe(without[registry]);
  });

  it("composes the same output whether hosts are absent or an empty list", () => {
    const inputs = fixtureInputs();
    compose({ inputs, outputRoot });
    const absent = snapshot();

    compose({ inputs: { ...inputs, hosts: [] }, outputRoot });
    expect(snapshot()).toEqual(absent);
  });

  it("renders each widget of the real Cotijuba profile through its host when the tree has one, and the placeholder otherwise", () => {
    expect(cli("--profile", "cotijuba-web").status).toBe(0);

    const ids = filesUnder(join(outputRoot, routes)).map(
      (file) => file.split(/[\\/]/)[0],
    );
    expect(ids).toEqual(["local-services", "places", "tides", "transport"]);

    // Which widgets have a host is read from the tree, so a host added
    // later (tides, local services) needs no edit here.
    for (const id of ids) {
      const route = read(`${routes}/${id}/index.tsx`);
      if (existsSync(join(repo, hostsDir, `${id}.tsx`))) {
        // The one widget import is the namespace the host is handed.
        expect(staticWidgetImports(route)).toEqual([`@guia-la/widgets-${id}`]);
        expect(
          [...route.matchAll(/^import .*@guia-la\/widgets-.*$/gm)].map(
            ([line]) => line,
          ),
        ).toEqual([`import * as widget from "@guia-la/widgets-${id}";`]);
        expect(route).toMatch(
          new RegExp(`^import Host from "@/widget-hosts/${id}";$`, "m"),
        );
        expect(route).toMatch(
          /return <Host locale=\{locale\} t=\{t\} widget=\{widget\} \/>;/,
        );
        expect(route).not.toContain("state=");
      } else {
        expect(route).not.toContain("widget-hosts");
        expect(route).toMatch(
          new RegExp(
            `^import \\{ \\w+Screen \\} from "@guia-la/widgets-${id}";$`,
            "m",
          ),
        );
        expect(route).toMatch(/state="empty" t=\{t\}/);
      }
    }

    // This branch's host: the transport widget has one, so its route above
    // was checked as a hosted route.
    expect(existsSync(join(repo, hostsDir, "transport.tsx"))).toBe(true);
  });
});

describe("compose CLI with authored manifests", () => {
  it.each(Object.entries(profiles))(
    "writes the %s registry and profile manifest",
    (profile, expected) => {
      expect(cli("--profile", profile).status).toBe(0);
      const source = read(registry);
      expect(staticWidgetImports(source)).toEqual(expected.imports);
      expect(source).toMatch(/export const \w+\s*=\s*\{[\s\S]*?\}\s*as const/);
      expect(source).not.toMatch(/\b(?:require|import)\s*\(|export\s*\*/);

      const ids = expected.imports.map((name) =>
        name.replace("@guia-la/widgets-", ""),
      );
      const record =
        source.match(/export const \w+\s*=\s*\{([\s\S]*?)\}\s*as const/)?.[1] ??
        "";
      const keys = [
        ...record.matchAll(/(?:^|,)\s*["']?([\w-]+)["']?\s*(?=:|,|$)/g),
      ]
        .map((match) => match[1])
        .sort();
      expect(keys).toEqual(ids);
      const excluded = profiles.flagship.imports
        .map((name) => name.replace("@guia-la/widgets-", ""))
        .filter((id) => !ids.includes(id));
      const manifest = JSON.parse(read(profileFile(profile)));
      expect(manifest).toMatchObject({
        profile,
        destinations: expected.destinations,
        includedWidgets: ids.map((id) => ({ id, version: "0.0.0" })),
        excludedWidgets: excluded,
        // Every profile includes places, whose screen is a map.
        capabilities: ["maps"],
        nativeDeps: [],
        routes: ids.map((id) => `/widgets/${id}`),
      });
    },
  );

  it("replaces Cotijuba imports and route stubs with the Serra selection in the same tree", () => {
    expect(cli("--profile", "cotijuba-web").status).toBe(0);
    expect(filesUnder(join(outputRoot, routes))).toEqual([
      "local-services/index.tsx",
      "places/index.tsx",
      "tides/index.tsx",
      "transport/index.tsx",
    ]);
    expect(cli("--profile", "serra-web").status).toBe(0);
    expect(staticWidgetImports(read(registry))).toEqual(
      profiles["serra-web"].imports,
    );
    expect(filesUnder(join(outputRoot, routes))).toEqual([
      "guides/index.tsx",
      "places/index.tsx",
      "trails/index.tsx",
    ]);
  });

  it("reproduces identical bytes and passes --check without changing output", () => {
    expect(cli("--profile", "serra-web").status).toBe(0);
    read(registry);
    const first = snapshot();
    expect(cli("--profile", "serra-web").status).toBe(0);
    expect(snapshot()).toEqual(first);
    expect(cli("--check").status).toBe(0);
    expect(snapshot()).toEqual(first);
  });

  it("fails --check on a hand edit and names the changed file without rewriting it", () => {
    expect(cli("--profile", "serra-web").status).toBe(0);
    const edited = read(registry) + "\n// drift\n";
    writeFileSync(join(outputRoot, registry), edited);

    const result = cli("--check");
    expect(result.status).not.toBe(0);
    expect(result.stderr + result.stdout).toContain(registry);
    expect(read(registry)).toBe(edited);
  });
});

describe("compose temporary directories", () => {
  function tempEntries() {
    return readdirSync(tmpdir(), { withFileTypes: true })
      .filter(
        (entry) =>
          entry.isDirectory() && entry.name.startsWith("guia-compose-"),
      )
      .map((entry) => entry.name)
      .sort();
  }

  aroundEach(async (runTest) => {
    const temp = mkdtempDisposableSync(join(tmpdir(), "guia-test-tmp-"));
    vi.stubEnv("TMPDIR", temp.path);
    try {
      const before = tempEntries();
      await runTest();
      expect(
        tempEntries(),
        "compose test lifecycle left temporary directories",
      ).toEqual(before);
    } finally {
      vi.unstubAllEnvs();
      temp.remove();
    }
  });

  it("cleans up after composing to an output root", () => {
    const before = tempEntries();
    expect(cli("--profile", "serra-web").status).toBe(0);
    read(registry);
    expect(tempEntries()).toEqual(before);
  });

  it("cleans up after a passing --check", () => {
    expect(cli("--profile", "serra-web").status).toBe(0);
    const before = tempEntries();
    expect(cli("--check").status).toBe(0);
    expect(tempEntries()).toEqual(before);
  });

  it("cleans up after a failing --check", () => {
    expect(cli("--profile", "serra-web").status).toBe(0);
    writeFileSync(join(outputRoot, registry), read(registry) + "\n// drift\n");
    const before = tempEntries();
    const result = cli("--check");
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`Compose output differs: ${registry}`);
    expect(tempEntries()).toEqual(before);
  });

  it("cleans up when compose throws on invalid input", () => {
    const inputs = fixtureInputs();
    inputs.destinations[0].manifest.widgets.push("unknown-widget");
    const before = tempEntries();
    expect(() => compose({ inputs, outputRoot })).toThrow("unknown-widget");
    expect(tempEntries()).toEqual(before);
  });
});
