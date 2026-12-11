// db-boundary/no-raw-db (spec 07, requirement 2): outside packages/db nothing
// may reach D1 or Drizzle except through the repository. The Worker entry
// (apps/api/src/index.ts) is the one place that hands env to
// createRepositoryContext; apps receive the context ({ repo }), never env.
//
// DELIBERATELY OVER-STRICT. A name- and shape-matching rule cannot be perfect,
// so the policy is structural: in apps/** the identifier `env`, any `.env`
// member and any Env/Bindings type are rejected everywhere except the one
// allowlisted entry file, and there only as the direct argument of a
// createRepositoryContext that scope analysis proves is imported from
// "@guia-la/db". Paths are resolved against the importing file and anchored at
// packages/db. A false positive is cheaper than a missed route to the binding.
// Inside packages/db the rule does not apply.
//
// One more exception (07-5): in the entry file, `env` may also be the single
// direct argument of readAccessConfig, and only when that name is imported
// from ./auth/access-config (the specifier resolved from the importing file).
// It reads the two Cloudflare Access bindings; nothing else may look at them.
//
// And one more (07-14): in the entry file, a fixed read of the plan bindings,
// env.CF_PLAN or env.RATE_LIMITER, is allowed. The Worker entry reads them
// once per invocation and hands the plan and the binding's value to
// createApp; no other binding joins the list, a write to either member is
// still rejected, and a computed key or an alias of env is still rejected.
import { readFileSync } from "node:fs";
import path from "node:path";

const ENTRY = "apps/api/src/index.ts";
const FACTORY = "createRepositoryContext";
const ACCESS_READER = "readAccessConfig";
const ACCESS_READER_FILE = "apps/api/src/auth/access-config";
// The only env members the entry may read directly, outside the two factories.
const ENTRY_BINDINGS = new Set(["CF_PLAN", "RATE_LIMITER"]);
const HANDLERS = new Set(["fetch", "scheduled", "queue", "email", "tail"]);
const SENSITIVE = new Set([
  "c",
  "ctx",
  "context",
  "bindings",
  "env",
  "globalThis",
  "self",
  "window",
]);
const REFLECT_READS = new Set([
  "get",
  "has",
  "getOwnPropertyDescriptor",
  "set",
]);
const BINDING_KEYS = new Set(["env", "var", "DB"]);
const ENV_TYPES = new Set(["Env", "Bindings"]);
const D1_TYPES = new Set([
  "D1Database",
  "D1DatabaseSession",
  "D1PreparedStatement",
  "D1Result",
  "D1ExecResult",
]);
const TEST_FILE = /\.(test|spec|test-helper)\.[cm]?[jt]sx?$/;
const TEST_TARGET = /\.(test|spec|test-helper)(\.[cm]?[jt]sx?)?$/;

const posix = (p) => p.split(path.sep).join("/");
const dbExports = new Map();
/** Subpaths packages/db lists in package.json exports, other than "." (all test-only). */
function exportedSubpaths(cwd) {
  if (!dbExports.has(cwd)) {
    let subs = new Set();
    try {
      const pkg = JSON.parse(
        readFileSync(path.join(cwd, "packages/db/package.json"), "utf8"),
      );
      subs = new Set(
        Object.keys(pkg.exports ?? {})
          .filter((k) => k !== ".")
          .map((k) => k.replace(/^\.\//, "")),
      );
    } catch {
      // no package.json: nothing is exported, so every subpath is rejected
    }
    dbExports.set(cwd, subs);
  }
  return dbExports.get(cwd);
}

const isStr = (n) => n?.type === "Literal" && typeof n.value === "string";
const isNamed = (node, name) =>
  (node.type === "Identifier" && node.name === name) ||
  (isStr(node) && node.value === name);

/** The literal text a specifier expression is certain to contain. */
function staticText(n) {
  if (!n) return "";
  if (isStr(n)) return n.value;
  if (n.type === "TemplateLiteral") {
    return n.quasis.map((q) => q.value.cooked ?? "").join("");
  }
  if (n.type === "BinaryExpression" && n.operator === "+") {
    return staticText(n.left) + staticText(n.right);
  }
  return "";
}
const isPlainSpecifier = (n) =>
  isStr(n) || (n?.type === "TemplateLiteral" && n.expressions.length === 0);

function findVariable(scope, name) {
  for (let s = scope; s; s = s.upper) {
    const v = s.set.get(name);
    if (v) return v;
  }
  return null;
}

/** Does this expression hand the Worker env (or x.env) onward? */
function leaksEnv(node) {
  if (!node) return false;
  switch (node.type) {
    case "Identifier":
      return node.name === "env";
    case "MemberExpression":
      return !node.computed && node.property.name === "env";
    case "SpreadElement":
      return leaksEnv(node.argument);
    case "ObjectExpression":
      return node.properties.some((p) =>
        p.type === "SpreadElement" ? leaksEnv(p.argument) : leaksEnv(p.value),
      );
    case "ArrayExpression":
      return node.elements.some(leaksEnv);
    case "LogicalExpression":
      return leaksEnv(node.left) || leaksEnv(node.right);
    case "ConditionalExpression":
      return leaksEnv(node.consequent) || leaksEnv(node.alternate);
    case "ChainExpression":
    case "TSAsExpression":
    case "TSNonNullExpression":
    case "TSSatisfiesExpression":
    case "TSTypeAssertion":
      return leaksEnv(node.expression);
    default:
      return false;
  }
}

/** Is this a cast to DestinationId (as, <T>x, or an explicit type argument)? */
function forging(node) {
  for (let p = node.parent; p; p = p.parent) {
    if (p.type === "TSAsExpression" || p.type === "TSTypeAssertion")
      return true;
    if (
      p.type === "TSTypeParameterInstantiation" &&
      (p.parent.type === "CallExpression" || p.parent.type === "NewExpression")
    ) {
      return true;
    }
    if (!p.type.startsWith("TS")) return false;
  }
  return false;
}

const rule = {
  meta: {
    type: "problem",
    // checkEnv: false drops the env policy only, for code whose `env` is a
    // build-time process environment (the Expo app config).
    schema: [
      {
        type: "object",
        properties: { checkEnv: { type: "boolean" } },
        additionalProperties: false,
      },
    ],
    messages: {
      forbidden:
        "{{what}} is not allowed outside packages/db: go through createRepositoryContext(env) in apps/api/src/index.ts and forDestination (spec 07, requirement 2).",
    },
  },
  create(context) {
    const cwd = context.cwd ?? process.cwd();
    const rel = posix(path.relative(cwd, path.resolve(cwd, context.filename)));
    if (rel.startsWith("packages/db/")) return {};
    const isTest = TEST_FILE.test(rel);
    const inApps = rel.startsWith("apps/");
    const isEntry = rel === ENTRY;
    const checkEnv = context.options[0]?.checkEnv !== false;
    const strictEnv = checkEnv && inApps;
    const sourceCode = context.sourceCode;
    const report = (node, what) =>
      context.report({ node, messageId: "forbidden", data: { what } });

    /** The name a specifier was imported under: `{ x }` and `{ x as y }` both give "x". */
    const importedName = (specifier) =>
      specifier.imported.name ?? specifier.imported.value;

    /**
     * Is `node` an identifier bound to a named import, aliased or not, of
     * `name` from `source`? Scope analysis answers, so a local of the same
     * name never passes.
     */
    const importedFrom = (node, name, source) => {
      if (node?.type !== "Identifier") return false;
      const v = findVariable(sourceCode.getScope(node), node.name);
      const def = v?.defs[0];
      return (
        def?.type === "ImportBinding" &&
        def.node.type === "ImportSpecifier" &&
        importedName(def.node) === name &&
        def.parent.source.value === source
      );
    };

    /** The imported createRepositoryContext of @guia-la/db. */
    const isFactory = (callee) => importedFrom(callee, FACTORY, "@guia-la/db");

    /**
     * The imported readAccessConfig of the real module: a named import of that
     * name whose relative specifier resolves to apps/api/src/auth/access-config
     * from this file. Anything else called readAccessConfig is not it.
     */
    const isAccessReader = (callee) => {
      if (callee?.type !== "Identifier") return false;
      const v = findVariable(sourceCode.getScope(callee), callee.name);
      const def = v?.defs[0];
      if (
        def?.type !== "ImportBinding" ||
        def.node.type !== "ImportSpecifier" ||
        importedName(def.node) !== ACCESS_READER
      ) {
        return false;
      }
      const spec = def.parent.source.value;
      return (
        typeof spec === "string" &&
        spec.startsWith(".") &&
        path.posix.normalize(path.posix.join(path.posix.dirname(rel), spec)) ===
          ACCESS_READER_FILE
      );
    };

    /** A module specifier: report what is forbidden for this file. */
    const source = (node, spec, isExport) => {
      let problem = null;
      let seed = false; // db/testing test-only modules: never re-exported
      let testOnly = false;
      if (spec === "drizzle-orm" || spec.startsWith("drizzle-orm/")) {
        problem = "importing drizzle-orm";
      } else if (spec.startsWith("@guia-la/db/")) {
        const sub = spec.slice("@guia-la/db/".length);
        if (exportedSubpaths(cwd).has(sub)) {
          seed = testOnly = true;
          problem = "a test-only packages/db subpath in non-test source";
        } else {
          problem = "a packages/db subpath that its exports do not list";
        }
      } else if (spec === "@guia-la/testing/d1") {
        seed = testOnly = true;
        problem = "the D1 stand-in in non-test source";
      } else {
        const target = spec.startsWith(".")
          ? path.posix.normalize(path.posix.join(path.posix.dirname(rel), spec))
          : spec;
        if (/^packages\/db(\/|$)/.test(target)) {
          problem = "a path into packages/db";
        } else if (/^packages\/testing\/src\/d1(\.|$)/.test(target)) {
          seed = testOnly = true;
          problem = "the D1 stand-in in non-test source";
        } else if (spec.startsWith(".") && TEST_TARGET.test(target)) {
          testOnly = true;
          problem = "test code imported by production code";
        }
      }
      if (!problem) return;
      if (testOnly && !(isExport && seed) && isTest) return;
      report(node, problem);
    };

    /** import(x) and require(x): literal specifiers go through source(). */
    const dynamic = (node, arg) => {
      if (isPlainSpecifier(arg)) return source(node, staticText(arg), false);
      if (staticText(arg).includes("drizzle")) {
        return report(node, "a dynamic import of drizzle");
      }
      if (!isTest) report(node, "a non-literal module specifier");
    };

    const leak = (node) => {
      if (strictEnv || !checkEnv) return;
      if (isFactory(node.callee)) return;
      if (node.arguments.some(leaksEnv))
        report(node, "passing env to a function");
    };

    const handlerOf = (fn) => {
      const holder = fn.parent;
      if (holder?.type !== "Property" && holder?.type !== "MethodDefinition") {
        return false;
      }
      return (
        !holder.computed && HANDLERS.has(holder.key.name ?? holder.key.value)
      );
    };
    const fnNode = (n) =>
      n.type === "FunctionExpression" || n.type === "ArrowFunctionExpression"
        ? n
        : null;
    const keyOf = (holder) =>
      holder.computed
        ? staticText(holder.key)
        : String(holder.key.name ?? holder.key.value);
    const REFERENCE = new Set([
      "Identifier",
      "MemberExpression",
      "CallExpression",
    ]);
    const leaves = (n) => {
      switch (n.type) {
        case "TSAsExpression":
        case "TSNonNullExpression":
        case "TSSatisfiesExpression":
        case "TSTypeAssertion":
        case "ChainExpression":
          return leaves(n.expression);
        case "SequenceExpression":
          return leaves(n.expressions[n.expressions.length - 1]);
        case "ConditionalExpression":
          return [...leaves(n.consequent), ...leaves(n.alternate)];
        case "LogicalExpression":
          return [...leaves(n.left), ...leaves(n.right)];
        default:
          return [n];
      }
    };
    const peel = (n) =>
      n.type === "TSAsExpression" ||
      n.type === "TSNonNullExpression" ||
      n.type === "TSSatisfiesExpression" ||
      n.type === "TSTypeAssertion"
        ? peel(n.expression)
        : n;
    /** The entry's default export: an object of fixed handler keys, nothing else. */
    const checkDefaultExport = (n) => {
      if (!strictEnv || !isEntry) return;
      const obj = peel(n.declaration);
      if (obj.type !== "ObjectExpression") {
        return report(n, "a default export that is not an object of handlers");
      }
      for (const q of obj.properties) {
        if (
          q.type !== "Property" ||
          q.kind !== "init" ||
          q.computed ||
          !HANDLERS.has(keyOf(q))
        ) {
          report(q, "a default export member that is not a fixed handler key");
        }
      }
    };
    const checkNamedDefault = (n) => {
      if (!strictEnv || !isEntry) return;
      const sp = n.specifiers.find(
        (s) => (s.exported.name ?? s.exported.value) === "default",
      );
      if (sp) report(sp, "a default export that is not an object of handlers");
    };
    /** Handlers must be inline: the entry's are checked, any other is rejected. */
    const checkHandler = (holder) => {
      if (!strictEnv) return;
      if (
        holder.type === "Property" &&
        holder.parent.type !== "ObjectExpression"
      ) {
        return;
      }
      const key = keyOf(holder);
      if (!HANDLERS.has(key)) return;
      // A getter or setter hides the handler behind an accessor the runtime
      // reads: only plain members (kind "init" or "method") are judged.
      if (!isTest && holder.kind !== "init" && holder.kind !== "method") {
        return report(holder, "a Worker handler defined as an accessor");
      }
      // A conditional, sequence or type assertion wraps a handler without
      // changing it: judge every value it can yield.
      for (const leaf of leaves(holder.value)) checkLeaf(holder, key, leaf);
    };
    const checkLeaf = (holder, key, leaf) => {
      const fn = fnNode(leaf);
      if (!fn) {
        // A handler referenced by name hides its parameters from this rule.
        if (
          holder.type === "Property" &&
          !isTest &&
          (isEntry ? true : REFERENCE.has(leaf.type)) &&
          (isEntry || key !== "email")
        ) {
          report(holder, "a Worker handler referenced by name");
        }
        return;
      }
      if (!isEntry) {
        if (
          !isTest &&
          (fn.params.length >= 2 ||
            fn.params.some((q) => q.type === "RestElement"))
        ) {
          report(holder, "a Worker handler outside apps/api/src/index.ts");
        }
        return;
      }
      for (const q of fn.params) {
        if (q.type !== "Identifier") {
          report(
            q,
            "a Worker handler parameter that is not a plain identifier",
          );
        }
      }
      const second = fn.params[1];
      if (second && !(second.type === "Identifier" && second.name === "env")) {
        report(second, "a Worker env parameter not named env");
      }
    };

    /** Objects that carry bindings: indexing them with a computed key is rejected. */
    const sensitive = (o) =>
      (o.type === "Identifier" && SENSITIVE.has(o.name)) ||
      (o.type === "MemberExpression" &&
        !o.computed &&
        (o.property.name === "env" || o.property.name === "var"));
    const fixedKey = (k) =>
      isStr(k) ||
      (k.type === "Literal" && typeof k.value === "number") ||
      (k.type === "TemplateLiteral" && k.expressions.length === 0);
    const propKey = (q) =>
      q.computed ? staticText(q.key) : String(q.key.name ?? q.key.value);
    const memberKey = (m) =>
      m.computed ? staticText(m.property) : String(m.property.name ?? "");

    /**
     * Is this expression written to? Assignment (and its compound and
     * destructuring forms), update, delete and a for-in/of head all write;
     * the entry's plan-binding exception allows reads only.
     */
    const writtenTo = (node) => {
      let child = node;
      for (let p = node.parent; p; child = p, p = p.parent) {
        switch (p.type) {
          case "TSAsExpression":
          case "TSNonNullExpression":
          case "TSSatisfiesExpression":
          case "TSTypeAssertion":
          case "ChainExpression":
          case "RestElement":
          case "ObjectPattern":
          case "ArrayPattern":
            continue;
          case "AssignmentExpression":
            return p.left === child;
          case "UpdateExpression":
            return p.argument === child;
          case "UnaryExpression":
            return p.operator === "delete";
          case "ForOfStatement":
          case "ForInStatement":
            return p.left === child;
          case "AssignmentPattern":
            // `left = right`: only the left side is a write target. A
            // destructuring default such as `({ a = env.CF_PLAN } = y)`
            // reads the right side.
            return p.left === child;
          case "MemberExpression":
            // A member chain rooted at the checked expression is still the
            // same target: `env.RATE_LIMITER.limit = x` writes through the
            // allowed member, so keep walking to whatever consumes it.
            if (p.object === child) continue;
            return false;
          case "Property":
            // A property inside a destructuring target is still a write.
            if (p.parent.type === "ObjectPattern") continue;
            return false;
          default:
            return false;
        }
      }
      return false;
    };

    const envIdentifier = (n) => {
      const p = n.parent;
      if (p.type === "MemberExpression" && p.property === n && !p.computed)
        return;
      if (
        [
          "Property",
          "PropertyDefinition",
          "MethodDefinition",
          "TSPropertySignature",
        ].includes(p.type) &&
        p.key === n &&
        !p.computed &&
        !p.shorthand
      ) {
        return;
      }
      if (isEntry) {
        const fn = fnNode(p);
        if (fn && fn.params.includes(n) && handlerOf(fn)) return;
        if (
          p.type === "CallExpression" &&
          p.arguments[0] === n &&
          isFactory(p.callee)
        )
          return;
        // The Access config reader takes env alone: no second argument, and
        // never wrapped, aliased or read through.
        if (
          p.type === "CallExpression" &&
          p.arguments.length === 1 &&
          p.arguments[0] === n &&
          isAccessReader(p.callee)
        )
          return;
        // The plan bindings (07-14): a fixed member read only, never a
        // computed key, an alias of env, or a write to the member.
        if (
          p.type === "MemberExpression" &&
          p.object === n &&
          !p.computed &&
          ENTRY_BINDINGS.has(memberKey(p)) &&
          !writtenTo(p)
        )
          return;
      }
      report(n, "the Worker env");
    };

    return {
      ImportDeclaration: (n) => source(n, n.source.value, false),
      ExportAllDeclaration: (n) => source(n, n.source.value, true),
      ExportNamedDeclaration(n) {
        checkNamedDefault(n);
        if (n.source) source(n, n.source.value, true);
      },
      ExportDefaultDeclaration: checkDefaultExport,
      ImportExpression: (n) => dynamic(n, n.source),
      TSImportType(n) {
        // `source` first: `argument` is deprecated and warns on every read.
        const arg = n.source ?? n.argument?.literal ?? n.argument;
        if (isPlainSpecifier(arg)) source(n, staticText(arg), false);
        const q = n.qualifier;
        const name = q?.type === "TSQualifiedName" ? q.right.name : q?.name;
        if (name === "DestinationId" && forging(n)) {
          report(n, "casting to DestinationId");
        }
      },
      TSExternalModuleReference: (n) => dynamic(n, n.expression),
      CallExpression(n) {
        if (n.callee.type === "Identifier" && n.callee.name === "require") {
          dynamic(n, n.arguments[0]);
        }
        const c = n.callee;
        if (
          c.type === "MemberExpression" &&
          c.object.type === "Identifier" &&
          (c.object.name === "Reflect" || c.object.name === "Object") &&
          n.arguments.some((a) => isStr(a) && a.value === "DB")
        ) {
          report(n, "reflective access to the DB binding");
        }
        if (
          strictEnv &&
          c.type === "MemberExpression" &&
          c.object.type === "Identifier" &&
          c.object.name === "Reflect" &&
          (c.computed && !fixedKey(c.property)
            ? true
            : REFLECT_READS.has(memberKey(c))) &&
          n.arguments[0] &&
          sensitive(n.arguments[0]) &&
          !(
            n.arguments[1] &&
            fixedKey(n.arguments[1]) &&
            !BINDING_KEYS.has(staticText(n.arguments[1]))
          )
        ) {
          report(
            n,
            "a computed Reflect lookup on an object that carries bindings",
          );
        }
        leak(n);
      },
      NewExpression: leak,
      Identifier(n) {
        if (D1_TYPES.has(n.name)) report(n, "a D1 type (" + n.name + ")");
        if (!strictEnv) return;
        if (n.name === "env") envIdentifier(n);
        if (n.name === "arguments") report(n, "the arguments object");
      },
      MemberExpression(n) {
        if (memberKey(n) === "DB") report(n, "reading the DB binding");
        if (!strictEnv) return;
        if (memberKey(n) === "env") report(n, "a .env member");
        else if (n.computed && !fixedKey(n.property) && sensitive(n.object)) {
          report(n, "a computed key on an object that carries bindings");
        }
      },
      ObjectPattern(n) {
        const parent = n.parent;
        const init =
          parent.type === "VariableDeclarator" && parent.id === n
            ? parent.init
            : parent.type === "AssignmentExpression" && parent.left === n
              ? parent.right
              : null;
        for (const q of n.properties) {
          if (q.type !== "Property") continue;
          if (propKey(q) === "DB") report(q, "destructuring the DB binding");
          if (!strictEnv) continue;
          if (propKey(q) === "env") report(q, "destructuring env");
          else if (q.computed && !fixedKey(q.key) && init && sensitive(init)) {
            report(q, "a computed key on an object that carries bindings");
          }
        }
      },
      TSTypeReference(n) {
        const t = n.typeName;
        const name = t.type === "TSQualifiedName" ? t.right.name : t.name;
        if (name === "DestinationId" && forging(n)) {
          report(n, "casting to DestinationId");
        }
        if (strictEnv && !isEntry && ENV_TYPES.has(name)) {
          report(n, "an Env/Bindings type");
        }
      },
      TSPropertySignature(n) {
        if (strictEnv && !n.computed && isNamed(n.key, "Bindings")) {
          report(n, "a Bindings type");
        }
      },
      Property: checkHandler,
      MethodDefinition: checkHandler,
    };
  },
};

export default {
  meta: { name: "guia-la-db-boundary", version: "0.0.0" },
  rules: { "no-raw-db": rule },
};
