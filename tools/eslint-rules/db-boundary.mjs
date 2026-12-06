// db-boundary/no-raw-db (spec 07, requirement 2): outside packages/db nothing
// may reach D1 or Drizzle except through the repository. The Worker entry
// calls createRepositoryContext(env) and apps receive the context, never the
// binding. Inside packages/db the rule does not apply.

const INSIDE_DB = /(^|[\\/])packages[\\/]db[\\/]/;
const TEST_FILE = /\.(test|spec)\.[cm]?[jt]sx?$/;
const D1_TYPES = new Set([
  "D1Database",
  "D1DatabaseSession",
  "D1PreparedStatement",
  "D1Result",
  "D1ExecResult",
]);
const TEST_ONLY = new Set(["test-support", "test-migrate"]);
const ALLOWED_CALLEE = "createRepositoryContext";

/** Why a module specifier is forbidden here, or null. */
function specifierProblem(value, isTest) {
  if (value === "drizzle-orm" || value.startsWith("drizzle-orm/")) {
    return "importing drizzle-orm";
  }
  if (/(^|\/)packages\/db(\/|$)/.test(value)) {
    return "a path into packages/db";
  }
  const sub = /^@guia-la\/db\/(.+)$/.exec(value);
  if (sub) {
    if (!TEST_ONLY.has(sub[1])) return "a packages/db subpath";
    return isTest ? null : "a test-only packages/db subpath in non-test source";
  }
  if (
    value === "@guia-la/testing/d1" ||
    /(^|\/)packages\/testing\/src\/d1(\.|$)/.test(value)
  ) {
    return isTest ? null : "the D1 stand-in in non-test source";
  }
  return null;
}

const isNamed = (node, name) =>
  (node.type === "Identifier" && node.name === name) ||
  (node.type === "Literal" && node.value === name) ||
  (node.type === "TemplateLiteral" &&
    node.expressions.length === 0 &&
    node.quasis[0].value.cooked === name);

/** Does this expression hand the Worker env (or c.env) onward? */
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

const calleeName = (callee) =>
  callee.type === "Identifier"
    ? callee.name
    : callee.type === "MemberExpression" && !callee.computed
      ? callee.property.name
      : "";

const rule = {
  meta: {
    type: "problem",
    // checkEnv: false drops only the "passing env" check, for code whose
    // `env` is a build-time process environment (the Expo app config).
    schema: [
      {
        type: "object",
        properties: { checkEnv: { type: "boolean" } },
        additionalProperties: false,
      },
    ],
    messages: {
      forbidden:
        "{{what}} is not allowed outside packages/db: go through createRepositoryContext(env) and forDestination (spec 07, requirement 2).",
    },
  },
  create(context) {
    const filename = context.filename;
    if (INSIDE_DB.test(filename)) return {};
    const isTest = TEST_FILE.test(filename);
    const checkEnv = context.options[0]?.checkEnv !== false;
    const report = (node, what) =>
      context.report({ node, messageId: "forbidden", data: { what } });
    const source = (node, value) => {
      if (typeof value !== "string") return;
      const problem = specifierProblem(value, isTest);
      if (problem) report(node, problem);
    };
    const literal = (n) =>
      n && n.type === "Literal"
        ? n.value
        : n && n.type === "TemplateLiteral" && n.expressions.length === 0
          ? n.quasis[0].value.cooked
          : undefined;
    const call = (node) => {
      if (calleeName(node.callee) === ALLOWED_CALLEE) return;
      if (checkEnv && node.arguments.some(leaksEnv))
        report(node, "passing env to a function");
    };
    const asDestinationId = (node) => {
      const t = node.typeAnnotation;
      if (
        t?.type === "TSTypeReference" &&
        t.typeName.name === "DestinationId"
      ) {
        report(node, "casting to DestinationId");
      }
    };
    return {
      ImportDeclaration: (n) => source(n, n.source.value),
      ExportAllDeclaration: (n) => source(n, n.source.value),
      ExportNamedDeclaration: (n) => n.source && source(n, n.source.value),
      ImportExpression: (n) => source(n, literal(n.source)),
      TSImportType: (n) =>
        source(n, literal(n.argument?.literal ?? n.argument)),
      TSExternalModuleReference: (n) => source(n, literal(n.expression)),
      CallExpression(n) {
        if (n.callee.type === "Identifier" && n.callee.name === "require") {
          source(n, literal(n.arguments[0]));
        }
        call(n);
      },
      NewExpression: call,
      Identifier(n) {
        if (D1_TYPES.has(n.name)) report(n, "a D1 type (" + n.name + ")");
      },
      MemberExpression(n) {
        if (
          isNamed(n.property, "DB") &&
          (!n.computed || n.property.type !== "Identifier")
        ) {
          report(n, "reading the DB binding");
        }
      },
      ObjectPattern(n) {
        for (const p of n.properties) {
          if (p.type === "Property" && !p.computed && isNamed(p.key, "DB")) {
            report(p, "destructuring the DB binding");
          }
        }
      },
      TSAsExpression: asDestinationId,
      TSTypeAssertion: asDestinationId,
    };
  },
};

export default {
  meta: { name: "guia-la-db-boundary", version: "0.0.0" },
  rules: { "no-raw-db": rule },
};
