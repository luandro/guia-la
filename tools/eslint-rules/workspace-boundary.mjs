// workspace-boundary/boundary: a package may import only what its own
// manifest declares (plus itself, Node built-ins and local files), and an app
// may not reach a package's src directory. Paths are judged from where the
// importer sits in the workspace, so every report names both ends of the edge.
// Specifiers are folded statically: string literals (also inside a TypeScript
// type wrapper), substitution-free templates, constant `+` concatenations, and
// template substitutions that fold themselves. A dynamic tail is judged by its
// conclusive static prefix (a workspace package `/src` path, or a traversal
// into `node_modules`); a wholly unknown or inconclusive specifier is left
// unchecked (allowed): the rule judges only what the source text proves, and
// runtime values are outside a static analysis.
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { isBuiltin } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const TEST_FILE = /\.(?:test|spec)\.[cm]?[jt]sx?$/;
// The one place a package may import app code: the regression suite that
// reproduces a bug fixed in the app (packages/testing/regressions).
const REGRESSION_IMPORTER = /^packages\/testing\/regressions\//;
const ROOT_TEST_TOOLS = new Set(["vitest", "happy-dom"]);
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

/**
 * The single place a specifier is normalized before classification. `target`
 * is the trimmed original text, kept for diagnostics; `spec` is the
 * normalized text used to resolve and match paths.
 *
 * Backslashes become `/`, local path text is percent-decoded once, and query
 * or fragment text is dropped (it is not part of the filesystem path). A
 * file: URL is parsed by fileURLToPath, which takes the URL pathname and
 * decodes it once. A bare package specifier keeps its package name text exact
 * (it is matched against manifests) and normalizes only its subpath.
 */
function normalizeSpecifier(input) {
  const target = input.trim();
  if (/^file:/i.test(target)) {
    try {
      return { target, spec: fileURLToPath(target) };
    } catch {
      return { target, spec: target };
    }
  }
  if (target.startsWith("@/") || target.startsWith("@\\")) {
    // Alias identity stays `@/` (and so `@/assets/`): only the suffix is path.
    return { target, spec: `@/${normalizePathText(target.slice(2))}` };
  }
  if (target.startsWith(".") || path.isAbsolute(target)) {
    return { target, spec: normalizePathText(target) };
  }
  // Bare specifier: the package root is manifest-matching text and stays
  // exact; only the subpath is path text. A "." or empty segment followed by
  // a separator spells the same file as none: `pkg/./src` and `pkg//src` are
  // `pkg/src`.
  const parts = target.split(/[\\/]/);
  const rootLength = target.startsWith("@") ? 2 : 1;
  const rest = parts.slice(rootLength).join("/");
  if (!rest) return { target, spec: target };
  const root = parts.slice(0, rootLength).join("/");
  // The last segment stays as written: for an incomplete specifier a trailing
  // "/" is the confirmed segment boundary its judgement depends on.
  const segments = normalizePathText(rest).split("/");
  const last = segments.length - 1;
  const subpath = segments
    .filter(
      (segment, index) => index === last || (segment !== "" && segment !== "."),
    )
    .join("/");
  return { target, spec: subpath ? `${root}/${subpath}` : root };
}

/** Pathname text: no query/fragment, decoded once, `/` separators. */
function normalizePathText(text) {
  const cuts = [text.indexOf("?"), text.indexOf("#")].filter(
    (index) => index >= 0,
  );
  const pathname = cuts.length > 0 ? text.slice(0, Math.min(...cuts)) : text;
  let decoded = pathname;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    // Not valid percent-encoding: keep the pathname as written.
  }
  return decoded.replaceAll("\\", "/");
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

/**
 * The nearest package.json at or above a directory, without leaving the
 * workspace root: a nested workspace package (packages/widgets/guides) owns its
 * own manifest, and a directory with none falls back to the root's.
 */
function nearestManifest(root, start) {
  for (let dir = start; ; dir = path.dirname(dir)) {
    const candidate = path.join(dir, "package.json");
    if (existsSync(candidate)) return candidate;
    if (dir === root || path.dirname(dir) === dir) {
      return path.join(root, "package.json");
    }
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

/** Expressions that wrap one expression with a TypeScript type. */
const TYPE_WRAPPERS = new Set([
  "TSAsExpression",
  "TSSatisfiesExpression",
  "TSNonNullExpression",
  "TSTypeAssertion",
]);

/**
 * The static text of a specifier, folded as far as it is known: `complete`
 * says whether the text is the whole specifier or only a prefix of it.
 */
function staticSpecifier(node) {
  if (!node) return null;
  // A TypeScript wrapper adds a type, not a runtime value: the literal
  // inside one is the same literal.
  if (TYPE_WRAPPERS.has(node.type)) return staticSpecifier(node.expression);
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
      appReach:
        "{{importer}} imports {{target}}, which lives in an application; an app is a workspace top, so a package may not depend on it",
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

    // Only the owning workspace's manifest counts: a missing or unreadable one
    // declares nothing rather than inheriting the root's dependencies, so a
    // nearest manifest that is the root's counts as missing.
    const nearest = inPackages ? nearestManifest(cwd, path.dirname(abs)) : null;
    const manifestFile =
      nearest && nearest !== path.join(cwd, "package.json") ? nearest : null;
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
    // The suffix is joined, never resolved: both resolvers prefix the alias,
    // so `@//../x` is `<alias>/../x`, not an absolute path from `/`.
    const aliasTarget = (spec) => {
      if (inApps && spec.startsWith("@/assets/")) {
        return path.join(appAssets, spec.slice("@/assets/".length));
      }
      return path.join(appSrc, spec.slice(2));
    };
    const alias = (spec) => posix(path.relative(cwd, aliasTarget(spec)));
    const aliasCanonical = (spec) =>
      posix(path.relative(cwd, canonical(aliasTarget(spec))));
    const isLocal = (spec) => path.isAbsolute(spec) || spec.startsWith(".");

    // A workspace package is identified by its directory under packages/,
    // which may be nested (packages/widgets/guides): the nearest manifest at
    // or above a path says which one owns it. The importer's own is "" when it
    // has no manifest of its own. An existing directory is searched from
    // itself, anything else from its parent: `..` from packages/core/src
    // names packages/core, whose own manifest says so.
    const owningPackage = (absPath) => {
      const manifestPath = nearestManifest(
        cwd,
        isDirectory(absPath) ? absPath : path.dirname(absPath),
      );
      const dir = path.dirname(manifestPath);
      const prefix = path.join(cwd, "packages");
      if (dir !== prefix && !dir.startsWith(prefix + path.sep)) return "";
      return posix(path.relative(prefix, dir));
    };
    const ownPackageDir = manifestFile ? owningPackage(abs) : "";
    // A src directory is one directly under a package root, and packages nest
    // (packages/widgets/guides): walk up from the target to the nearest
    // manifest instead of assuming one level below packages/. A target with no
    // manifest above it belongs to no package, so it is not a package src.
    const isPackageSrc = (target) => {
      const absTarget = path.join(cwd, target);
      const dir = path.dirname(absTarget);
      const manifestPath = nearestManifest(cwd, dir);
      const packageDir = path.dirname(manifestPath);
      const prefix = path.join(cwd, "packages");
      if (packageDir === prefix || !packageDir.startsWith(prefix + path.sep)) {
        return false;
      }
      return path.relative(packageDir, absTarget).split(path.sep)[0] === "src";
    };
    const hitsOtherPackage = (target, spec, complete) =>
      boundaryMatch(target, PACKAGE_DIR, spec, complete) &&
      owningPackage(path.join(cwd, target)) !== ownPackageDir;
    const entersNodeModules = (target, spec, complete) =>
      boundaryMatch(target, NODE_MODULES, spec, complete);
    // apps/<name> and everything under it, on a whole-segment boundary; an
    // incomplete prefix stays open only while it can still become one.
    const reachesApp = (target, complete) =>
      boundaryMatch(target, /^apps\/[^/]+(?:\/|$)/, target, complete);

    const checkPackage = (node, spec, target, complete) => {
      if (isLocal(spec)) {
        const targets = [resolved(spec), resolvedCanonical(spec)];
        if (
          targets.some((resolvedTarget) =>
            entersNodeModules(resolvedTarget, spec, complete),
          )
        ) {
          context.report({
            node,
            messageId: "nodeModules",
            data: { importer: rel, target },
          });
          return;
        }
        // An app is a top of the workspace, not a library a package may
        // reach: only the regression suite borrows app code (see the app
        // regression import test). Judged on the resolved path, so a symlink
        // or traversal is caught the same as a literal one.
        // A test may compare against app code (a pin that two copies of a
        // schema agree); production code may not, and only the regression
        // suite borrows it outright.
        if (
          !isTest &&
          !REGRESSION_IMPORTER.test(rel) &&
          targets.some((resolvedTarget) => reachesApp(resolvedTarget, complete))
        ) {
          context.report({
            node,
            messageId: "appReach",
            data: { importer: rel, target },
          });
          return;
        }
        if (
          targets.some((resolvedTarget) =>
            hitsOtherPackage(resolvedTarget, spec, complete),
          )
        ) {
          context.report({
            node,
            messageId: "sibling",
            data: { importer: rel, target },
          });
        }
        return;
      }
      // Only the testing package maps `@/` to app source (its tsconfig), so
      // only its tests get the alias; another package's test file importing
      // `@/...` is judged like production code.
      // The testing package's tsconfig is the only one mapping `@/`.
      const aliasedTest = isTest && ownPackageDir === "testing";
      if (spec.startsWith("@/") && aliasedTest) {
        // Regression tests may reach app source through the alias, but never
        // another package's directory or a third-party install directly.
        const targets = [alias(spec), aliasCanonical(spec)];
        if (
          targets.some((resolvedTarget) =>
            entersNodeModules(resolvedTarget, spec, complete),
          )
        ) {
          context.report({
            node,
            messageId: "nodeModules",
            data: { importer: rel, target },
          });
          return;
        }
        if (
          targets.some((resolvedTarget) =>
            hitsOtherPackage(resolvedTarget, spec, complete),
          )
        ) {
          context.report({
            node,
            messageId: "sibling",
            data: { importer: rel, target },
          });
        }
        return;
      }
      if (spec.startsWith("node:") || isBuiltin(spec)) return;
      // A workspace package's src directory is private even by name, whether
      // the package is declared, self or undeclared: only its root is public.
      // An incomplete prefix needs a confirmed segment boundary first.
      if (boundaryMatch(spec, WORKSPACE_SRC, spec, complete)) {
        context.report({
          node,
          messageId: "sibling",
          data: { importer: rel, target },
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
        data: { importer: rel, target, manifest: manifestRel },
      });
    };

    const checkApp = (node, spec, target, complete) => {
      const absTargets = [];
      const isAlias = spec.startsWith("@/");
      if (isLocal(spec)) {
        absTargets.push(path.resolve(importerDir, spec));
      } else if (isAlias) {
        // Metro and Vitest resolve `@/` differently: judge both mappings, and
        // an alias is safe only when each one stays inside the app.
        for (const aliasPath of [
          aliasTarget(spec),
          path.join(appSrc, spec.slice(2)),
        ]) {
          if (!absTargets.includes(aliasPath)) absTargets.push(aliasPath);
        }
      }
      const targets = absTargets.flatMap((targetPath) => [
        posix(path.relative(cwd, targetPath)),
        posix(path.relative(cwd, canonical(targetPath))),
      ]);
      // A directory import resolves through its package entry, so judge the
      // entry too: packages/ui alone looks harmless but loads packages/ui/src.
      // An incomplete prefix names no directory yet: resolve no entries.
      const entries = complete
        ? absTargets
            .filter((targetPath) => isDirectory(targetPath))
            .flatMap((targetPath) => entryFiles(targetPath))
            .flatMap((entry) => [
              posix(path.relative(cwd, entry)),
              posix(path.relative(cwd, canonical(entry))),
            ])
        : [];
      if (
        targets.some((resolvedTarget) =>
          entersNodeModules(resolvedTarget, spec, complete),
        )
      ) {
        context.report({
          node,
          messageId: "nodeModules",
          data: { importer: rel, target },
        });
        return;
      }
      const judged = [...targets, ...entries];
      if (
        boundaryMatch(spec, WORKSPACE_SRC, spec, complete) ||
        judged.some((resolvedTarget) => isPackageSrc(resolvedTarget))
      ) {
        context.report({
          node,
          messageId: "appSource",
          data: { importer: rel, target },
        });
        return;
      }
      // Segment-boundary reasoning: an incomplete prefix may stop on an
      // unfinished segment or an ancestor of apps/app, and the dynamic tail
      // can still complete inside the app. A prefix ending in "/" has finished
      // its last segment, so only the repo root and "apps" stay open there.
      // A target that is not a prefix of apps/app is a conclusive escape.
      const inApp = (resolvedTarget) =>
        resolvedTarget === "apps/app" ||
        resolvedTarget.startsWith("apps/app/") ||
        (!complete &&
          "apps/app".startsWith(resolvedTarget) &&
          (!spec.endsWith("/") ||
            resolvedTarget === "" ||
            resolvedTarget === "apps"));
      if (isAlias && judged.some((resolvedTarget) => !inApp(resolvedTarget))) {
        context.report({
          node,
          messageId: "appAlias",
          data: { importer: rel, target },
        });
        return;
      }
      // One app may not import another: each is its own workspace top. The
      // checks above stay scoped to apps/app. Only a real app directory counts
      // (a traversal may spell a path under apps/ that is not an app), and the
      // target's own app is always allowed.
      const ownApp = /^apps\/[^/]+/.exec(rel)?.[0] ?? "";
      const foreignApp = judged.find((resolvedTarget) => {
        if (
          !boundaryMatch(
            resolvedTarget,
            /^apps\/[^/]+(?:\/|$)/,
            resolvedTarget,
            complete,
          )
        ) {
          return false;
        }
        const app = /^apps\/[^/]+/.exec(resolvedTarget)?.[0] ?? "";
        if (app === ownApp) return false;
        return isDirectory(path.join(cwd, app));
      });
      if (foreignApp) {
        context.report({
          node,
          messageId: "appReach",
          data: { importer: rel, target: foreignApp },
        });
      }
    };

    /** One reader for every module reference: judge its static specifier. */
    const check = (node, specifier) => {
      const folded = staticSpecifier(specifier);
      if (folded === null) return;
      const { text, complete } = folded;
      // Node trims and normalizes a specifier before resolving it; the target
      // keeps the trimmed original spelling for diagnostics.
      const { spec, target } = normalizeSpecifier(text);
      if (spec === "" && !complete) return;
      if (inPackages) checkPackage(node, spec, target, complete);
      else checkApp(node, spec, target, complete);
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
