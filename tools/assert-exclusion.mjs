import {
  existsSync,
  readFileSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import "./d1-parity/ts-resolve.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sdk = await import("../packages/widget-sdk/src/index.ts");
const ids = [...sdk.WidgetManifest.shape.id.options].sort();
const manifests = Object.fromEntries(
  await Promise.all(
    ids.map(async (id) => [
      id,
      (await import(`../packages/widgets/${id}/src/manifest.ts`)).manifest,
    ]),
  ),
);
const locales = ["en", "pt-BR", "es", "fr", "nl", "de"];
const sorted = (values) => [...new Set(values)].sort();
const same = (a, b) =>
  Array.isArray(a) && JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
const sentinel = (id) =>
  `__GUIA_WIDGET_${id.toUpperCase().replaceAll("-", "_")}__`;

export function expectedWidgets(profile) {
  const included = sorted(
    profile.destinations.flatMap((destination) => destination.widgets),
  );
  return { included, excluded: ids.filter((id) => !included.includes(id)) };
}

export function assertExclusion({
  profile,
  dist,
  composeManifest,
  scannedChunks,
  checkedMaps,
  nativeConfig,
}) {
  const findings = [];
  const name = profile.id;
  const fail = (file, widget, message) =>
    findings.push(`${name}: ${widget ?? "bundle"}: ${file}: ${message}`);
  const expected = expectedWidgets(profile);
  const included = composeManifest?.includedWidgets?.map((item) => item.id);
  for (const [key, actual, wanted] of [
    ["includedWidgets", included, expected.included],
    ["excludedWidgets", composeManifest?.excludedWidgets, expected.excluded],
  ]) {
    if (!same(actual, wanted)) {
      const difference = sorted([...(actual ?? []), ...wanted]).find(
        (id) => (actual ?? []).includes(id) !== wanted.includes(id),
      );
      fail("manifest", difference, `${key} disagrees with authored inputs`);
    }
  }
  if (composeManifest?.profile !== name)
    fail("manifest", null, "profile mismatch");
  if (findings.length) return { status: 1, findings };
  let files;
  try {
    files = readdirSync(dist, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) =>
        relative(
          dist,
          join(entry.parentPath ?? entry.path, entry.name),
        ).replaceAll("\\", "/"),
      )
      .sort();
  } catch {
    return {
      status: 2,
      findings: [`${name}: bundle: ${dist}: export directory unavailable`],
    };
  }
  const chunks = files.filter((file) => file.endsWith(".js"));
  const maps = files.filter((file) => file.endsWith(".map"));
  if (!chunks.length || !maps.length)
    return {
      status: 2,
      findings: [`${name}: bundle: ${dist}: empty chunk or map set`],
    };
  const selectedChunks = scannedChunks ?? chunks;
  const selectedMaps = checkedMaps ?? maps;
  const contents = new Map();
  for (const file of [...chunks, ...maps]) {
    try {
      contents.set(file, readFileSync(join(dist, file), "utf8"));
    } catch {
      fail(file, null, "unreadable file");
    }
  }
  for (const file of chunks) {
    if (!selectedChunks.includes(file)) fail(file, null, "chunk not scanned");
    const text = contents.get(file) ?? "";
    const match = /[#@]\s*sourceMappingURL=([^\s]+)/g;
    const refs = [...text.matchAll(match)];
    const ref = refs.at(-1)?.[1];
    // Expo emits root-absolute refs (`/_expo/static/js/web/x.js.map`) on
    // real exports; those resolve against the export root, not the
    // chunk's directory. Relative refs resolve against the chunk.
    const map =
      ref &&
      relative(
        dist,
        ref.startsWith("/")
          ? resolve(dist, `.${ref}`)
          : resolve(dist, dirname(file), ref),
      ).replaceAll("\\", "/");
    if (!map || !maps.includes(map) || !selectedMaps.includes(map))
      fail(file, null, "chunk has no checked external source map");
  }
  for (const file of maps)
    if (!selectedMaps.includes(file)) fail(file, null, "map not checked");
  for (const file of [...chunks, ...maps]) {
    const text = contents.get(file) ?? "";
    for (const id of expected.excluded) {
      if (
        text.includes(sentinel(id)) ||
        text.includes(`packages/widgets/${id}/`) ||
        text.includes(`@guia-la/widgets-${id}`)
      )
        fail(file, id, "excluded widget in bundle");
    }
  }
  for (const id of expected.included)
    if (!maps.some((file) => (contents.get(file) ?? "").includes(sentinel(id))))
      fail(maps.join(", "), id, "included sentinel missing");
  for (const id of ids)
    for (const route of manifests[id].routes)
      for (const locale of locales) {
        const prefix = `${locale}${route.pattern}`;
        const found = files.filter(
          (file) =>
            file.endsWith(".html") &&
            (file === `${prefix}.html` || file.startsWith(`${prefix}/`)),
        );
        if (expected.included.includes(id) && !found.length)
          fail(prefix, id, "included route missing");
        if (expected.excluded.includes(id))
          for (const file of found) fail(file, id, "excluded route present");
      }
  const capabilities = sorted(
    expected.included.flatMap((id) => manifests[id].capabilities),
  );
  const nativeDeps = sorted(
    expected.included.flatMap((id) => manifests[id].nativeDeps),
  );
  if (
    composeManifest.capabilities !== undefined &&
    !same(composeManifest.capabilities, capabilities)
  )
    fail("manifest", null, "capabilities mismatch");
  if (
    composeManifest.nativeDeps !== undefined &&
    !same(composeManifest.nativeDeps, nativeDeps)
  )
    fail("manifest", null, "native dependencies mismatch");
  if (nativeConfig !== undefined)
    for (const key of ["permissions", "plugins"]) {
      const wanted = sorted(
        capabilities.flatMap(
          (capability) => sdk.capabilityMapping[capability][key],
        ),
      );
      if (!same(nativeConfig[key], wanted))
        fail("app.config.generated.js", null, `${key} mismatch`);
    }
  return { status: findings.length ? 1 : 0, findings };
}

export async function main(argv = process.argv.slice(2)) {
  const options = {};
  for (let i = 0; i < argv.length; i += 2) options[argv[i]] = argv[i + 1];
  const profileId = options["--profile"];
  const dist = options["--dist"];
  const report =
    options["--report"] ??
    resolve(root, `exclusion-${profileId ?? "unknown"}.md`);
  let result;
  try {
    if (!profileId || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(profileId) || !dist)
      throw new Error(
        "usage: --profile <id> --dist <directory> [--report <file>]",
      );
    const profile = (
      await import(pathToFileURL(join(root, `profiles/${profileId}.ts`)))
    ).default;
    const manifestPath = join(
      root,
      `apps/app/src/generated/manifest.${profileId}.json`,
    );
    const composeManifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    const configPath = join(root, "apps/app/app.config.generated.js");
    const nativeConfig = createRequire(import.meta.url)(configPath);
    if (
      !Array.isArray(composeManifest.capabilities) ||
      !Array.isArray(composeManifest.nativeDeps)
    )
      throw new Error("manifest missing native metadata");
    result = assertExclusion({
      profile,
      dist: resolve(dist),
      composeManifest,
      nativeConfig,
    });
  } catch (error) {
    result = {
      status: 2,
      findings: [`${profileId ?? "unknown"}: ${error.message}`],
    };
  }
  const output = `# Exclusion assertions: ${profileId ?? "unknown"}\n\n${result.status === 0 ? "PASS" : "FAIL"}\n\n${result.findings.map((finding) => `- ${finding}`).join("\n")}\n`;
  try {
    writeFileSync(report, output);
  } catch (error) {
    console.error(`report: ${error.message}`);
    return 2;
  }
  console.log(output.trim());
  return result.status;
}
if (
  process.argv[1] &&
  existsSync(process.argv[1]) &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
)
  process.exitCode = await main();
