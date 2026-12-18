// workspace-boundary/boundary: a package may import only what its own
// manifest declares (plus itself, Node built-ins and local files), and an app
// may not reach a package's src directory. Paths are judged from where the
// importer sits in the workspace, so every report names both ends of the edge.
import { readFileSync } from "node:fs";
import { isBuiltin } from "node:module";
import path from "node:path";

const TEST_FILE = /\.(?:test|spec)\.[cm]?[jt]sx?$/;
const ROOT_TEST_TOOLS = new Set(["vitest", "happy-dom"]);
const PACKAGE_SRC = /^packages\/[^/]+\/src(?:\/|$)/;
const APP_SOURCE = /^@guia-la\/[^/]+\/src(?:\/|$)/;
const DECLARATION_FIELDS = [
  "dependencies",
  "peerDependencies",
  "optionalDependencies",
  "devDependencies",
];

const posix = (p) => p.split(path.sep).join("/");

/** Parsed manifests by absolute path: the repo's files do not change mid-run. */
const manifests = new Map();
function manifest(file) {
  if (!manifests.has(file)) {
    let json = null;
    try {
      json = JSON.parse(readFileSync(file, "utf8"));
    } catch {
      // No manifest here (or an unreadable one): keep walking up.
    }
    manifests.set(file, json);
  }
  return manifests.get(file);
}

/** The nearest package.json above an importer, and its parsed contents. */
function owningManifest(abs) {
  for (let dir = path.dirname(abs); ; dir = path.dirname(dir)) {
    const file = path.join(dir, "package.json");
    const json = manifest(file);
    if (json) return { file, json };
    if (path.dirname(dir) === dir) return null;
  }
}

/** Every dependency name a manifest declares, in any of the four fields. */
function declaredNames(json) {
  const names = new Set();
  for (const field of DECLARATION_FIELDS) {
    for (const name of Object.keys(json?.[field] ?? {})) names.add(name);
  }
  return names;
}

/** The bare package root of a specifier: @scope/name or name. */
function packageRoot(spec) {
  const parts = spec.split("/");
  return spec.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
}

/** The text of a plain specifier, or null for a computed one. */
function plainSpecifier(node) {
  if (!node) return null;
  if (node.type === "Literal" && typeof node.value === "string") {
    return node.value;
  }
  if (node.type === "TemplateLiteral" && node.expressions.length === 0) {
    return node.quasis.map((q) => q.value.cooked ?? "").join("");
  }
  return null;
}

const rule = {
  meta: {
    type: "problem",
    schema: [],
    messages: {
      undeclared:
        "{{importer}} imports {{target}}, which is not declared in {{manifest}}",
      sibling:
        "{{importer}} imports {{target}}, which reaches into another package's source; use its package entry point",
      appSource:
        "{{importer}} imports {{target}} from a package src directory; use the package's public entry point",
    },
  },
  create(context) {
    const cwd = context.cwd ?? process.cwd();
    const abs = path.resolve(cwd, context.filename);
    const rel = posix(path.relative(cwd, abs));
    const inPackages = rel.startsWith("packages/");
    const inApps = rel.startsWith("apps/");
    if (!inPackages && !inApps) return {};

    const own = inPackages ? owningManifest(abs) : null;
    const manifestRel = own ? posix(path.relative(cwd, own.file)) : "";
    const declared = declaredNames(own?.json);
    const packageDir = /^packages\/([^/]+)\//.exec(rel)?.[1] ?? "";
    const rootDeclared = inPackages
      ? declaredNames(manifest(path.join(cwd, "package.json")))
      : new Set();
    const isTest = TEST_FILE.test(rel);

    /** The importer-relative resolution of a local specifier, from the repo root. */
    const resolved = (spec) =>
      posix(path.relative(cwd, path.resolve(path.dirname(abs), spec)));
    const isLocal = (spec) => spec.startsWith(".") || path.isAbsolute(spec);

    const checkPackage = (node, spec) => {
      if (isLocal(spec)) {
        const target = resolved(spec);
        const match = /^packages\/([^/]+)(?:\/|$)/.exec(target);
        if (match && match[1] !== packageDir) {
          context.report({
            node,
            messageId: "sibling",
            data: { importer: rel, target: spec },
          });
        }
        return;
      }
      // `@/*` is the app path alias, mapped in packages/testing/tsconfig.json
      // for regression tests; only test/spec files may use it.
      if (isTest && spec.startsWith("@/")) return;
      if (spec.startsWith("node:") || isBuiltin(spec)) return;
      const root = packageRoot(spec);
      if (root === own?.json.name) return;
      if (declared.has(root)) return;
      // The root declares test tooling (vitest, happy-dom) for its whole
      // workspace: test/spec files may borrow it, production code may not, and
      // no other root dependency is inherited.
      if (ROOT_TEST_TOOLS.has(root) && isTest && rootDeclared.has(root)) return;
      context.report({
        node,
        messageId: "undeclared",
        data: { importer: rel, target: spec, manifest: manifestRel },
      });
    };

    const checkApp = (node, spec) => {
      if (
        APP_SOURCE.test(spec) ||
        (isLocal(spec) && PACKAGE_SRC.test(resolved(spec)))
      ) {
        context.report({
          node,
          messageId: "appSource",
          data: { importer: rel, target: spec },
        });
      }
    };

    /** One reader for every module reference: judge its plain specifier. */
    const check = (node, specifier) => {
      const spec = plainSpecifier(specifier);
      if (spec === null) return;
      if (inPackages) checkPackage(node, spec);
      else checkApp(node, spec);
    };

    return {
      ImportDeclaration: (n) => check(n, n.source),
      ExportNamedDeclaration: (n) => {
        if (n.source) check(n, n.source);
      },
      ExportAllDeclaration: (n) => check(n, n.source),
      // import x = require("..."): TSExternalModuleReference is the one node
      // that carries the specifier; visiting the declaration too would double-report.
      TSExternalModuleReference: (n) => check(n, n.expression),
      ImportExpression: (n) => check(n, n.source),
      CallExpression: (n) => {
        if (n.callee.type === "Identifier" && n.callee.name === "require") {
          check(n, n.arguments[0]);
        }
      },
      TSImportType: (n) =>
        check(n, n.source ?? n.argument?.literal ?? n.argument),
    };
  },
};

export default {
  meta: { name: "guia-la-workspace", version: "0.0.0" },
  rules: { boundary: rule },
};
