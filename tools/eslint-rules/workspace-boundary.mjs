// workspace-boundary/boundary: a package may import only what its own
// manifest declares (plus itself, Node built-ins and local files), and an app
// may not reach a package's src directory. Paths are judged from where the
// importer sits in the workspace, so every report names both ends of the edge.
// Specifiers are folded statically: string literals, substitution-free
// templates, constant `+` concatenations, and template substitutions that fold
// themselves. A dynamic tail is judged by its conclusive static prefix (a
// workspace package `/src` path, or a traversal into `node_modules`); a wholly
// unknown or inconclusive specifier is left unchecked (allowed): the rule
// judges only what the source text proves, and runtime values are outside a
// static analysis.
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { isBuiltin } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const TEST_FILE = /\.(?:test|spec)\.[cm]?[jt]sx?$/;
const ROOT_TEST_TOOLS = new Set(["vitest", "happy-dom"]);
const PACKAGE_SRC = /^packages\/[^/]+\/src(?:\/|$)/;
const PACKAGE_DIR = /^packages\/([^/]+)(?:\/|$)/;
const WORKSPACE_SRC = /^@guia-la\/[^/]+\/src(?:\/|$)/;
const NODE_MODULES = /(?:^|\/)node_modules(?:\/|$)/;
const DECLARATION_FIELDS = [
  "dependencies",
  "peerDependencies",
  "optionalDependencies",
  "devDependencies",
];

const posix = (p) => p.split(path.sep).join("/");

/** A local file: URL as a filesystem path; anything else is unchanged. */
function filePath(spec) {
  // URL schemes are case-insensitive: FILE:, FiLe: and file: mean the same.
  if (!/^file:/i.test(spec)) return spec;
  try {
    return fileURLToPath(spec);
  } catch {
    return spec;
  }
}

/**
 * A specifier ready for filesystem resolution. File URLs go straight through
 * `fileURLToPath`, which resolves the URL pathname (dropping query and
 * fragment) and decodes it once, so its result is never decoded again. Other
 * local path text has its query and fragment cut off before a single
 * percent-decoding (Node's ESM resolver decodes the pathname, so `%2e%2e` is
 * `..`), and relative text also gets its separators normalized because
 * TypeScript's bundler resolver accepts either one. Package names and aliases
 * are left alone.
 */
function resolvablePath(spec) {
  const text = spec.trim();
  if (/^file:/i.test(text)) return filePath(text);
  const target = filePath(text);
  if (!path.isAbsolute(target) && !target.startsWith(".")) return target;
  // Resolve the pathname only: traversal text inside a query or fragment is
  // not part of the filesystem path.
  const cuts = [target.indexOf("?"), target.indexOf("#")].filter(
    (index) => index >= 0,
  );
  const pathname =
    cuts.length > 0 ? target.slice(0, Math.min(...cuts)) : target;
  let decoded = pathname;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    // Not valid percent-encoding: keep the pathname as written.
  }
  return decoded.startsWith(".") ? decoded.replaceAll("\\", "/") : decoded;
}

/**
 * The real path of a target: symlinks in its longest existing ancestor are
 * resolved and the remaining segments appended, so a nonexistent file (an
 * extensionless TS specifier, say) still lands where it would be created.
 * Falls back to the lexical path when resolution fails.
 */
function canonical(abs) {
  const rest = [];
  let dir = abs;
  while (!existsSync(dir)) {
    const parent = path.dirname(dir);
    if (parent === dir) return abs;
    rest.unshift(path.basename(dir));
    dir = parent;
  }
  try {
    return path.join(realpathSync(dir), ...rest);
  } catch {
    return abs;
  }
}

/** Whether an absolute path names a directory (a missing one is not). */
function isDirectory(abs) {
  try {
    return statSync(abs).isDirectory();
  } catch {
    return false;
  }
}

/**
 * The workspace root above a path: the nearest directory with a
 * pnpm-workspace.yaml. Directory shape is no evidence of a root, so a nested
 * empty packages/ + apps/ pair cannot shadow the real one. Null when no
 * pnpm-workspace.yaml exists above the path.
 */
function workspaceRoot(start) {
  for (let dir = start; ; dir = path.dirname(dir)) {
    if (existsSync(path.join(dir, "pnpm-workspace.yaml"))) return dir;
    if (path.dirname(dir) === dir) return null;
  }
}

/** Parsed manifests by absolute path: the repo's files do not change mid-run. */
const manifests = new Map();
function manifest(file) {
  if (!manifests.has(file)) {
    let json = null;
    try {
      json = JSON.parse(readFileSync(file, "utf8"));
    } catch {
      // No manifest here (or an unreadable one): callers treat it as empty.
    }
    manifests.set(file, json);
  }
  return manifests.get(file);
}

/** The first string target of an `exports` value, in condition priority order. */
function exportTarget(value) {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    for (const item of value) {
      const target = exportTarget(item);
      if (target) return target;
    }
    return null;
  }
  if (value && typeof value === "object") {
    for (const key of ["default", "types", "import", "require", "node"]) {
      const target = exportTarget(value[key]);
      if (target) return target;
    }
    for (const item of Object.values(value)) {
      const target = exportTarget(item);
      if (target) return target;
    }
  }
  return null;
}

/**
 * Absolute entry files a package directory resolves to when imported: its
 * root `exports`, its `main`, or an existing `src/index.*`.
 */
function entryFiles(absDir) {
  const files = [];
  const json = manifest(path.join(absDir, "package.json"));
  if (json) {
    let exported = null;
    if (typeof json.exports === "string") {
      exported = json.exports;
    } else if (json.exports && typeof json.exports === "object") {
      exported = exportTarget(json.exports["."] ?? json.exports);
    }
    if (exported) files.push(path.resolve(absDir, exported));
    if (typeof json.main === "string") {
      files.push(path.resolve(absDir, json.main));
    }
  }
  if (files.length === 0) {
    for (const ext of ["ts", "tsx", "js", "jsx", "mjs", "cjs"]) {
      const candidate = path.join(absDir, "src", `index.${ext}`);
      if (existsSync(candidate)) files.push(candidate);
    }
  }
  return files;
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

/**
 * Whether a regex match on a possibly incomplete specifier is conclusive. A
 * complete specifier is judged as before. An incomplete prefix only counts
 * when the match already ends on a segment boundary, or the prefix itself
 * stopped on one, so the dynamic tail starts a new segment instead of
 * extending the last one (`src` + `-tools` is not `src/`).
 */
function boundaryMatch(target, pattern, prefix, complete) {
  const match = pattern.exec(target);
  if (!match) return false;
  if (complete) return true;
  return match[0].endsWith("/") || prefix.endsWith("/");
}

/**
 * The static text of a specifier, folded as far as it is known: `complete`
 * says whether the text is the whole specifier or only a prefix of it.
 */
function staticSpecifier(node) {
  if (!node) return null;
  if (node.type === "Literal") {
    return typeof node.value === "string"
      ? { text: node.value, complete: true }
      : null;
  }
  if (node.type === "TemplateLiteral") {
    let text = "";
    for (let i = 0; i < node.quasis.length; i += 1) {
      text += node.quasis[i].value.cooked ?? "";
      if (i < node.expressions.length) {
        const part = staticSpecifier(node.expressions[i]);
        if (part === null) return { text, complete: false };
        text += part.text;
        if (!part.complete) return { text, complete: false };
      }
    }
    return { text, complete: true };
  }
  if (node.type === "BinaryExpression" && node.operator === "+") {
    const left = staticSpecifier(node.left);
    if (left === null) return null;
    if (!left.complete) return left;
    const right = staticSpecifier(node.right);
    if (right === null) return { text: left.text, complete: false };
    return { text: left.text + right.text, complete: right.complete };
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
      nodeModules:
        "{{importer}} imports {{target}} through node_modules; import the package by name instead",
      appAlias:
        "{{importer}} imports {{target}} through an app path alias that leaves the app directory; use a package name or an in-app path",
    },
  },
  create(context) {
    // ESLint may run from any directory: classify the importer against the
    // workspace root, not the invocation cwd.
    const abs = path.isAbsolute(context.filename)
      ? context.filename
      : path.resolve(context.cwd ?? process.cwd(), context.filename);
    const cwd =
      workspaceRoot(path.dirname(abs)) ?? context.cwd ?? process.cwd();
    const rel = posix(path.relative(cwd, abs));
    const inPackages = rel.startsWith("packages/");
    const inApps = rel.startsWith("apps/");
    if (!inPackages && !inApps) return {};

    const packageDir = inPackages
      ? (/^packages\/([^/]+)\//.exec(rel)?.[1] ?? "")
      : "";
    // Only the owning workspace's manifest counts: a missing or unreadable one
    // declares nothing rather than inheriting the root's dependencies.
    const manifestFile = inPackages
      ? path.join(cwd, "packages", packageDir, "package.json")
      : null;
    const own = manifestFile ? manifest(manifestFile) : null;
    const manifestRel = manifestFile
      ? posix(path.relative(cwd, manifestFile))
      : "";
    const declared = declaredNames(own);
    const rootDeclared = inPackages
      ? declaredNames(manifest(path.join(cwd, "package.json")))
      : new Set();
    const isTest = TEST_FILE.test(rel);

    const appSrc = path.join(cwd, "apps/app/src");
    const appAssets = path.join(cwd, "apps/app/assets");

    /** A specifier resolved against a base directory, from the repo root. */
    const fromRoot = (base, spec) =>
      posix(path.relative(cwd, path.resolve(base, spec)));
    /** The same, with symlinks in the target resolved first. */
    const fromRootCanonical = (base, spec) =>
      posix(path.relative(cwd, canonical(path.resolve(base, spec))));

    const importerDir = path.dirname(abs);
    const resolved = (spec) => fromRoot(importerDir, spec);
    const resolvedCanonical = (spec) => fromRootCanonical(importerDir, spec);
    // `@/*` is the app path alias: Metro's tsconfig-paths resolver honours
    // apps/app/tsconfig.json, which maps the more specific `@/assets/*` to
    // apps/app/assets and `@/*` to apps/app/src; Vitest's `@` alias maps every
    // `@/` import to apps/app/src. packages/testing/tsconfig.json maps it to
    // apps/app/src only.
    const aliasTarget = (spec) => {
      if (inApps && spec.startsWith("@/assets/")) {
        return path.resolve(appAssets, spec.slice("@/assets/".length));
      }
      return path.resolve(appSrc, spec.slice(2));
    };
    const alias = (spec) => posix(path.relative(cwd, aliasTarget(spec)));
    const aliasCanonical = (spec) =>
      posix(path.relative(cwd, canonical(aliasTarget(spec))));
    const isLocal = (spec) => {
      const target = filePath(spec);
      return path.isAbsolute(target) || target.startsWith(".");
    };

    /** The package directory a repo-relative target enters, if any. */
    const packageEntry = (target) => PACKAGE_DIR.exec(target)?.[1];
    const hitsOtherPackage = (target, spec, complete) =>
      boundaryMatch(target, PACKAGE_DIR, spec, complete) &&
      packageEntry(target) !== packageDir;
    const entersNodeModules = (target, spec, complete) =>
      boundaryMatch(target, NODE_MODULES, spec, complete);

    const checkPackage = (node, spec, complete) => {
      const local = resolvablePath(spec);
      if (isLocal(spec)) {
        const targets = [resolved(local), resolvedCanonical(local)];
        if (
          targets.some((target) => entersNodeModules(target, local, complete))
        ) {
          context.report({
            node,
            messageId: "nodeModules",
            data: { importer: rel, target: spec },
          });
          return;
        }
        if (
          targets.some((target) => hitsOtherPackage(target, local, complete))
        ) {
          context.report({
            node,
            messageId: "sibling",
            data: { importer: rel, target: spec },
          });
        }
        return;
      }
      if (spec.startsWith("@/") && isTest) {
        // Regression tests may reach app source through the alias, but never
        // another package's directory or a third-party install directly.
        const targets = [alias(spec), aliasCanonical(spec)];
        if (
          targets.some((target) => entersNodeModules(target, local, complete))
        ) {
          context.report({
            node,
            messageId: "nodeModules",
            data: { importer: rel, target: spec },
          });
          return;
        }
        if (
          targets.some((target) => hitsOtherPackage(target, local, complete))
        ) {
          context.report({
            node,
            messageId: "sibling",
            data: { importer: rel, target: spec },
          });
        }
        return;
      }
      if (spec.startsWith("node:") || isBuiltin(spec)) return;
      // A workspace package's src directory is private even by name, whether
      // the package is declared, self or undeclared: only its root is public.
      // An incomplete prefix needs a confirmed segment boundary first.
      if (boundaryMatch(spec, WORKSPACE_SRC, local, complete)) {
        context.report({
          node,
          messageId: "sibling",
          data: { importer: rel, target: spec },
        });
        return;
      }
      // A partial specifier is judged only by its conclusive prefix: a bare
      // package prefix could still become anything, so do not call it
      // undeclared (a `/src` prefix was already rejected above).
      if (!complete) return;
      const root = packageRoot(spec);
      if (root === own?.name) return;
      if (declared.has(root)) return;
      // The root declares test tooling (vitest, happy-dom) for its whole
      // workspace: test/spec files may borrow it, production code may not, and
      // no other root dependency is inherited. A package with no readable
      // manifest of its own gets nothing from the root.
      if (
        own &&
        ROOT_TEST_TOOLS.has(root) &&
        isTest &&
        rootDeclared.has(root)
      ) {
        return;
      }
      context.report({
        node,
        messageId: "undeclared",
        data: { importer: rel, target: spec, manifest: manifestRel },
      });
    };

    const checkApp = (node, spec, complete) => {
      const absTargets = [];
      const isAlias = spec.startsWith("@/");
      // Backslash relative specifiers resolve like slash ones, so segment
      // boundaries are judged on the normalized text, not the raw specifier.
      const matchSpec = isLocal(spec) ? resolvablePath(spec) : spec;
      if (isLocal(spec)) {
        absTargets.push(path.resolve(importerDir, resolvablePath(spec)));
      } else if (isAlias) {
        // Metro and Vitest resolve `@/` differently: judge both mappings, and
        // an alias is safe only when each one stays inside the app.
        for (const target of [
          aliasTarget(spec),
          path.resolve(appSrc, spec.slice(2)),
        ]) {
          if (!absTargets.includes(target)) absTargets.push(target);
        }
      }
      const targets = absTargets.flatMap((target) => [
        posix(path.relative(cwd, target)),
        posix(path.relative(cwd, canonical(target))),
      ]);
      // A directory import resolves through its package entry, so judge the
      // entry too: packages/ui alone looks harmless but loads packages/ui/src.
      // An incomplete prefix names no directory yet: resolve no entries.
      const entries = complete
        ? absTargets
            .filter((target) => isDirectory(target))
            .flatMap((target) => entryFiles(target))
            .flatMap((entry) => [
              posix(path.relative(cwd, entry)),
              posix(path.relative(cwd, canonical(entry))),
            ])
        : [];
      if (
        targets.some((target) => entersNodeModules(target, matchSpec, complete))
      ) {
        context.report({
          node,
          messageId: "nodeModules",
          data: { importer: rel, target: spec },
        });
        return;
      }
      const judged = [...targets, ...entries];
      if (
        boundaryMatch(spec, WORKSPACE_SRC, matchSpec, complete) ||
        judged.some((target) =>
          boundaryMatch(target, PACKAGE_SRC, matchSpec, complete),
        )
      ) {
        context.report({
          node,
          messageId: "appSource",
          data: { importer: rel, target: spec },
        });
        return;
      }
      // Segment-boundary reasoning: an incomplete prefix may stop on an
      // unfinished segment or an ancestor of apps/app, and the dynamic tail
      // can still complete inside the app. A prefix ending in "/" has finished
      // its last segment, so only the repo root and "apps" stay open there.
      // A target that is not a prefix of apps/app is a conclusive escape.
      const inApp = (target) =>
        target === "apps/app" ||
        target.startsWith("apps/app/") ||
        (!complete &&
          "apps/app".startsWith(target) &&
          (!spec.endsWith("/") || target === "" || target === "apps"));
      if (isAlias && judged.some((target) => !inApp(target))) {
        context.report({
          node,
          messageId: "appAlias",
          data: { importer: rel, target: spec },
        });
      }
    };

    /** One reader for every module reference: judge its static specifier. */
    const check = (node, specifier) => {
      const folded = staticSpecifier(specifier);
      if (folded === null) return;
      const { text, complete } = folded;
      // Node trims a specifier before resolving it, so classify the trimmed
      // text (a leading space must not hide a file URL).
      const spec = text.trim();
      if (spec === "" && !complete) return;
      if (inPackages) checkPackage(node, spec, complete);
      else checkApp(node, spec, complete);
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
