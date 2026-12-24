import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { Buffer } from "node:buffer";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

import {
  capabilityMapping,
  validateDestination,
  validateNativeDeps,
  WidgetManifest,
} from "../../packages/widget-sdk/src/index.ts";
import { flattenEntries, REQUIRED_LOCALES } from "../i18n-check/i18n-check.mjs";

const repo = resolve(import.meta.dirname, "../..");
const app = "apps/app";
const appRoutes = `${app}/src/app`;
const routesDir = `${appRoutes}/[locale]/(widgets)/widgets`;
const generated = `${app}/src/generated`;
const hostsDir = `${app}/src/widget-hosts`;
const catalogsDir = `${app}/src/i18n/locales`;
const configFile = `${app}/app.config.generated.js`;
const sortedUnique = (items) => [...new Set(items)].sort();
const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));

function sortedObject(value) {
  if (Array.isArray(value)) return value.map(sortedObject);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, sortedObject(value[key])]),
  );
}

function json(value) {
  return JSON.stringify(sortedObject(value), null, 2) + "\n";
}

function filesUnder(root, directory) {
  const path = join(root, directory);
  if (!existsSync(path)) return [];
  return readdirSync(path, { recursive: true, withFileTypes: true })
    .filter((entry) => !entry.isDirectory())
    .map((entry) => relative(root, join(entry.parentPath, entry.name)))
    .sort();
}

function existingOutputs(root) {
  return [
    ...filesUnder(root, generated),
    ...filesUnder(root, routesDir),
    ...(existsSync(join(root, configFile)) ? [configFile] : []),
  ];
}

function routeMatches(pattern, candidate) {
  const expected = pattern.slice(1).split("/");
  const actual = candidate.slice(1).split("/");
  return (
    expected.every((segment, index) => {
      if (segment.startsWith("[..."))
        return index === expected.length - 1 && index < actual.length;
      if (segment.startsWith("[") && segment.endsWith("]"))
        return index < actual.length;
      return segment === actual[index];
    }) &&
    (expected.at(-1).startsWith("[...") || expected.length === actual.length)
  );
}

function routeFile(pattern, id, handwrittenRoutes) {
  const collision = handwrittenRoutes.find(({ pattern: route }) =>
    routeMatches(route, pattern),
  );
  if (collision) {
    throw new Error(
      `Widget ${id} route ${pattern} collides with ${collision.file}`,
    );
  }

  const [, namespace, widget, ...segments] = pattern.split("/");
  if (
    namespace !== "widgets" ||
    widget !== id ||
    !pattern.startsWith("/") ||
    ![widget, ...segments].every((segment) =>
      /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(segment),
    ) ||
    segments.at(-1) === "index"
  ) {
    throw new Error(
      `Widget ${id} has invalid route ${pattern}; expected /widgets/${id}`,
    );
  }
  const suffix = segments.length ? segments.join("/") : "index";
  return `${routesDir}/${id}/${suffix}.tsx`;
}

function mergeCatalogs(widgets, appCatalogs) {
  const appKeys = appCatalogs.map(({ file, messages }) => ({
    file,
    keys: [...flattenEntries(messages).keys()],
  }));
  const merged = Object.fromEntries(
    REQUIRED_LOCALES.map((locale) => [
      locale,
      { widgets: Object.create(null) },
    ]),
  );

  for (const { manifest, catalogs } of widgets) {
    const { id } = manifest;
    const prefix = `widgets.${id}.`;
    const entries = REQUIRED_LOCALES.map((locale) => [
      locale,
      flattenEntries(catalogs[locale]),
    ]);
    const keys = sortedUnique([
      ...manifest.stringKeys,
      ...manifest.routes.map(({ titleKey }) => titleKey),
      ...manifest.cards.map(({ titleKey }) => titleKey),
      ...entries.flatMap(([, messages]) => [...messages.keys()]),
    ]);
    for (const key of keys) {
      if (
        !key.startsWith(prefix) ||
        key
          .slice(prefix.length)
          .split(".")
          .some((part) => !part)
      ) {
        throw new Error(`Widget ${id} has invalid translation key ${key}`);
      }
      const collision = appKeys.find(({ keys: existing }) =>
        existing.some(
          (name) =>
            name === key ||
            key.startsWith(name + ".") ||
            name.startsWith(key + "."),
        ),
      );
      if (collision) {
        throw new Error(
          `Widget ${id} key ${key} collides with ${collision.file}`,
        );
      }
    }
    for (const [locale, messages] of entries) {
      const widgetCatalog = Object.create(null);
      merged[locale].widgets[id] = widgetCatalog;
      for (const key of keys) {
        const value = messages.get(key);
        if (typeof value !== "string" || !value.trim()) {
          throw new Error(
            `Widget ${id} is missing translation for ${key} in ${locale}`,
          );
        }
        const path = key.slice(prefix.length).split(".");
        let target = widgetCatalog;
        for (const segment of path.slice(0, -1)) {
          target[segment] ??= Object.create(null);
          if (typeof target[segment] === "string") {
            throw new Error(
              `Widget ${id} has conflicting key ${key} in ${locale}`,
            );
          }
          target = target[segment];
        }
        target[path.at(-1)] = value;
      }
    }
  }
  return merged;
}

/**
 * Widgets with a host (spec mvp-cotijuba 1): a file named after the widget
 * id directly under apps/app/src/widget-hosts. Nothing else there counts.
 */
export function scanWidgetHosts(root = repo) {
  const directory = join(root, hostsDir);
  if (!existsSync(directory)) return [];
  const ids = WidgetManifest.shape.id.options;
  return readdirSync(directory, { withFileTypes: true })
    .filter((entry) => {
      if (!entry.isFile() || !entry.name.endsWith(".tsx")) return false;
      return ids.includes(entry.name.slice(0, -".tsx".length));
    })
    .map((entry) => entry.name.slice(0, -".tsx".length))
    .sort();
}

function generate(inputs) {
  const { profile, destinations, widgets, handwrittenRoutes, appCatalogs } =
    inputs;
  // Absent for callers that predate hosts: no widget has one.
  const hosts = inputs.hosts ?? [];
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(profile)) {
    throw new Error(`Invalid compose profile ${profile}`);
  }

  const ids = sortedUnique(
    destinations.flatMap(({ manifest }) => manifest.widgets),
  );
  const manifests = Object.fromEntries(
    Object.entries(widgets).map(([id, widget]) => [id, widget.manifest]),
  );
  for (const { file, manifest, fixture } of destinations) {
    validateDestination(manifest, manifests, {
      destinationFile: file,
      fixtureFile: fixture.file,
      fixture,
    });
    for (const id of manifest.widgets) {
      const schema = manifests[id]?.configSchema;
      if (!schema) continue;
      const result = schema.safeParse(manifest.widgetConfig?.[id] ?? {});
      if (!result.success) {
        const fields = result.error.issues.map(
          ({ path }) => path.join(".") || "(root)",
        );
        throw new Error(
          `${file} has invalid config for widget ${id}: ${fields.join(", ")}`,
        );
      }
    }
  }

  const selected = ids.map((id) => {
    const widget = widgets[id];
    const packageName = `@guia-la/widgets-${id}`;
    if (widget.packageName !== packageName) {
      throw new Error(
        `Widget ${id} requires package ${packageName} at ${widget.packageFile}`,
      );
    }
    if (widget.manifest?.id !== id) {
      throw new Error(
        `Widget ${id} has an invalid manifest in ${widget.packageFile}`,
      );
    }
    validateNativeDeps(widget.manifest, widget.dependencies);
    return widget;
  });

  const files = new Map();
  const routes = new Set();
  const imports = [];
  const registry = [];
  for (const [index, { manifest, packageName }] of selected.entries()) {
    const { id } = manifest;
    const screen =
      id
        .split("-")
        .map((part) => part[0].toUpperCase() + part.slice(1))
        .join("") + "Screen";
    imports.push(`import * as widget${index} from "${packageName}";`);
    registry.push(`  "${id}": widget${index},`);
    // A widget with a host renders the host's default export in place of
    // the placeholder screen, with the route's locale and translator. The
    // generated route is the only file that imports a host, and it is also
    // the only place beside the registry that may import a widget package
    // (ESLint boundary, types included). So the route takes the widget as a
    // namespace and hands it to the host as a value: the host states the
    // shape it needs, and the type-check of this route proves the widget
    // fits it.
    const hosted = hosts.includes(id);
    for (const { pattern } of manifest.routes) {
      if (routes.has(pattern))
        throw new Error(`Widget ${id} has duplicate route ${pattern}`);
      routes.add(pattern);
      files.set(
        routeFile(pattern, id, handwrittenRoutes),
        [
          'import { useLocalSearchParams } from "expo-router";',
          hosted
            ? [
                `import * as widget from "${packageName}";`,
                `import Host from "@/widget-hosts/${id}";`,
              ].join("\n")
            : `import { ${screen} } from "${packageName}";`,
          'import { NotFoundView } from "@/components/not-found-view";',
          'import { createT, isLocale } from "@/i18n";',
          "",
          "export default function WidgetRoute() {",
          "  const { locale } = useLocalSearchParams<{ locale: string }>();",
          "  if (!isLocale(locale)) return <NotFoundView />;",
          "  const t = createT(locale);",
          hosted
            ? "  return <Host locale={locale} t={t} widget={widget} />;"
            : `  return <${screen} state="empty" t={t} />;`,
          "}",
          "",
          "// The [locale] segment is dynamic; without static params a static",
          "// export emits only a literal [locale] template page instead of",
          "// one page per locale (D-14).",
          "export function generateStaticParams(): { locale: string }[] {",
          `  return ${JSON.stringify(REQUIRED_LOCALES)}.map((locale) => ({ locale }));`,
          "}",
          "",
        ].join("\n"),
      );
    }
  }

  const capabilities = sortedUnique(
    selected.flatMap(({ manifest }) => manifest.capabilities),
  );
  const nativeDeps = sortedUnique(
    selected.flatMap(({ manifest }) => manifest.nativeDeps),
  );
  const config = {
    permissions: sortedUnique(
      capabilities.flatMap(
        (capability) => capabilityMapping[capability].permissions,
      ),
    ),
    plugins: sortedUnique(
      capabilities.flatMap(
        (capability) => capabilityMapping[capability].plugins,
      ),
    ),
  };
  const catalogs = mergeCatalogs(selected, appCatalogs);
  const inputChecksum = createHash("sha256")
    .update(
      json({
        profile,
        destinations: destinations.map(({ manifest, fixture }) => ({
          manifest,
          fixture,
        })),
        widgets: selected.map(
          ({ manifest, packageName, manifestSource, dependencies }) => {
            // The authored source covers the runtime Zod schema, which contains functions.
            const metadata = { ...manifest };
            delete metadata.configSchema;
            return { metadata, packageName, manifestSource, dependencies };
          },
        ),
        widgetIds: Object.keys(widgets).sort(),
        catalogs,
      }),
    )
    .digest("hex");

  files.set(
    `${generated}/registry.ts`,
    [
      `// Input checksum: ${inputChecksum}`,
      ...imports,
      "",
      "export const registry = {",
      ...registry,
      "} as const;",
      "",
    ].join("\n"),
  );
  files.set(
    `${generated}/manifest.${profile}.json`,
    json({
      profile,
      destinations: sortedUnique(
        destinations.map(({ manifest }) => manifest.id),
      ),
      includedWidgets: selected.map(({ manifest: { id, version } }) => ({
        id,
        version,
      })),
      excludedWidgets: Object.keys(widgets)
        .filter((id) => !ids.includes(id))
        .sort(),
      capabilities,
      nativeDeps,
      routes: [...routes].sort(),
      inputChecksum,
    }),
  );
  for (const [locale, catalog] of Object.entries(catalogs)) {
    files.set(`${generated}/locales/${locale}.json`, json(catalog));
  }
  files.set(configFile, "module.exports = " + json(config).trimEnd() + ";\n");
  return files;
}

function writeOutputs(root, files) {
  for (const [file, contents] of files) {
    const path = join(root, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, contents);
  }
}

export function compose({ inputs, outputRoot, check = false }) {
  const files = generate(inputs);
  const existing = existingOutputs(outputRoot);
  if (check) {
    const onDisk = new Set(existing);
    for (const file of sortedUnique([...files.keys(), ...existing])) {
      const expected = files.get(file);
      if (
        expected === undefined ||
        !onDisk.has(file) ||
        !readFileSync(join(outputRoot, file)).equals(Buffer.from(expected))
      ) {
        throw new Error(`Compose output differs: ${file}`);
      }
    }
    return;
  }

  writeOutputs(outputRoot, files);
  for (const file of existing) {
    if (!files.has(file)) unlinkSync(join(outputRoot, file));
  }
}

function scanHandwrittenRoutes() {
  return filesUnder(repo, appRoutes)
    .filter(
      (file) => !file.startsWith(`${routesDir}/`) && /\.[jt]sx?$/.test(file),
    )
    .flatMap((file) => {
      const segments = relative(join(repo, appRoutes), join(repo, file))
        .replace(/\.[jt]sx?$/, "")
        .split("/")
        .filter((segment) => !segment.startsWith("("));
      const page = segments.at(-1);
      if (
        segments[0] !== "[locale]" ||
        page.startsWith("_") ||
        page.startsWith("+")
      )
        return [];
      if (page === "index") segments.pop();
      return [{ file, pattern: "/" + segments.slice(1).join("/") }];
    });
}

export async function loadInputs(profile) {
  const profileFile = `profiles/${profile}.ts`;
  if (
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(profile) ||
    !existsSync(join(repo, profileFile))
  ) {
    throw new Error(`Unknown compose profile ${profile} (${profileFile})`);
  }
  const { default: definition } = await import(
    pathToFileURL(join(repo, profileFile))
  );
  const destinations = definition.destinations.map((manifest) => {
    const file = `packages/fixtures/${manifest.id}/destination.json`;
    return {
      file: `destinations/${manifest.id}/destination.ts`,
      manifest,
      fixture: { ...readJson(join(repo, file)), file },
    };
  });
  const widgets = Object.fromEntries(
    await Promise.all(
      [...WidgetManifest.shape.id.options].sort().map(async (id) => {
        const directory = `packages/widgets/${id}`;
        const packageFile = `${directory}/package.json`;
        const manifestFile = join(repo, directory, "src/manifest.ts");
        const pkg = existsSync(join(repo, packageFile))
          ? readJson(join(repo, packageFile))
          : {};
        const manifestSource = existsSync(manifestFile)
          ? readFileSync(manifestFile, "utf8").replaceAll("\r\n", "\n")
          : undefined;
        const manifest =
          manifestSource === undefined
            ? undefined
            : (await import(pathToFileURL(manifestFile))).manifest;
        const catalogs = Object.fromEntries(
          REQUIRED_LOCALES.map((locale) => {
            const file = join(repo, directory, "locales", `${locale}.json`);
            return [locale, existsSync(file) ? readJson(file) : undefined];
          }),
        );
        return [
          id,
          {
            packageName: pkg.name,
            packageFile,
            dependencies: pkg.dependencies ?? {},
            manifest,
            manifestSource,
            catalogs,
          },
        ];
      }),
    ),
  );
  const appCatalogs = filesUnder(repo, catalogsDir)
    .filter((file) => file.endsWith(".json"))
    .map((file) => ({ file, messages: readJson(join(repo, file)) }));
  return {
    profile,
    destinations,
    widgets,
    appCatalogs,
    handwrittenRoutes: scanHandwrittenRoutes(),
    hosts: scanWidgetHosts(),
  };
}

async function main() {
  const { values } = parseArgs({
    options: {
      profile: { type: "string" },
      check: { type: "boolean" },
      "output-root": { type: "string" },
    },
  });
  const outputRoot = values["output-root"]
    ? resolve(values["output-root"])
    : repo;
  let profile = values.profile;
  if (!profile && values.check) {
    const directory = join(outputRoot, generated);
    const manifests = existsSync(directory) ? readdirSync(directory) : [];
    const names = manifests.flatMap(
      (file) => /^manifest\.([a-z0-9-]+)\.json$/.exec(file)?.slice(1) ?? [],
    );
    if (names.length === 1) [profile] = names;
  }
  const inputs = await loadInputs(profile ?? "flagship");
  compose({ inputs, outputRoot, check: values.check });
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
