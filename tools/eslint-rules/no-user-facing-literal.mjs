// i18n/no-user-facing-literal (D-14): user-facing copy must come from the
// i18n layer, never from a literal in JSX.
//
// Flags
//   - JSX text containing a letter, and string literals with a letter reached
//     from a JSX child expression: {"Hi"}, {`Hi ${n}`}, {c ? "Yes" : "No"},
//     {x || "Fallback"}, {c && "Hi"}, {"Hi " + name}, {"Hi" as const};
//   - the same expression forms as the value of a user-facing attribute
//     (USER_FACING_ATTRIBUTES: the HTML/ARIA attributes and the string props
//     of the @guia-la/ui components), and the `text` of accessibilityValue;
//   - navigator option keys (NAVIGATOR_OPTION_KEYS) with a literal, inside an
//     `options` / `screenOptions` JSX attribute (concise or block-body
//     callback), or a `setOptions({...})` call; plain data objects with an
//     `options` key are not flagged.
//
// Allowed
//   - text without a letter (numbers, punctuation, symbols);
//   - calls and variables such as t("key"), name, and the condition side of
//     `c && ...`;
//   - non-user-facing attributes (testID, role, style, key, ...);
//   - test files and stories: excluded by file pattern in eslint.config.js,
//     not by this rule;
//   - an explicit, reasoned escape on the line above (brand names, proper
//     nouns, dev-only surfaces):
//       // eslint-disable-next-line i18n/no-user-facing-literal -- <reason>
//     In JSX children use {/* eslint-disable-next-line ... -- <reason> */};
//     reports point at the first visible character of the text.
//
// Out of scope (documented in docs/quality/security-gates.md): spread props
// ({...{ title: "Close" }}), copy outside JSX (constants, hooks, Alert.alert,
// document.title) and .ts files.

export const USER_FACING_ATTRIBUTES = new Set([
  // HTML / ARIA / React Native accessibility.
  "accessibilityLabel",
  "accessibilityHint",
  "aria-label",
  "aria-description",
  "aria-roledescription",
  "aria-valuetext",
  "aria-placeholder",
  "title",
  "placeholder",
  "alt",
  "label",
  // String props of the @guia-la/ui components.
  "description",
  "actionLabel",
  "retryLabel",
  "message",
  "hint",
  "error",
  "trailingAccessibilityLabel",
]);

export const NAVIGATOR_OPTION_KEYS = new Set([
  "title",
  "headerTitle",
  "headerBackTitle",
  "tabBarLabel",
  "drawerLabel",
]);

const OPTIONS_NAMES = new Set(["options", "screenOptions"]);
const LETTER = /\p{L}/u;

/** Static string literal nodes whose text can reach the screen. */
function literalNodes(node, out = []) {
  if (!node) return out;
  switch (node.type) {
    case "Literal":
      if (typeof node.value === "string") out.push({ node, text: node.value });
      break;
    case "TemplateLiteral":
      out.push({
        node,
        text: node.quasis.map((q) => q.value.cooked ?? "").join(""),
      });
      for (const e of node.expressions) literalNodes(e, out);
      break;
    case "ConditionalExpression":
      literalNodes(node.consequent, out);
      literalNodes(node.alternate, out);
      break;
    case "LogicalExpression":
      // `c && "x"`: the left side is a condition, not copy.
      if (node.operator !== "&&") literalNodes(node.left, out);
      literalNodes(node.right, out);
      break;
    case "BinaryExpression":
      if (node.operator === "+") {
        literalNodes(node.left, out);
        literalNodes(node.right, out);
      }
      break;
    case "CallExpression":
      // String("Hi"): the literal passes straight through.
      if (node.callee.type === "Identifier" && node.callee.name === "String") {
        literalNodes(node.arguments[0], out);
      }
      break;
    case "ArrayExpression":
      for (const e of node.elements) literalNodes(e, out);
      break;
    case "TSAsExpression":
    case "TSSatisfiesExpression":
    case "TSNonNullExpression":
    case "TSTypeAssertion":
      literalNodes(node.expression, out);
      break;
  }
  return out;
}

function keyName(prop) {
  if (prop.computed) return null;
  if (prop.key.type === "Identifier") return prop.key.name;
  if (prop.key.type === "Literal") return String(prop.key.value);
  return null;
}

/** Is this object returned from, or passed as, a navigator options value? */
function isOptionsObject(obj) {
  let cur = obj;
  while (
    cur.parent &&
    ["TSAsExpression", "TSSatisfiesExpression"].includes(cur.parent.type)
  ) {
    cur = cur.parent;
  }
  obj = cur;
  let p = obj.parent;
  if (p?.type === "ReturnStatement") {
    // Block-body callback: climb to the enclosing function.
    let fn = p.parent;
    while (
      fn &&
      ![
        "ArrowFunctionExpression",
        "FunctionExpression",
        "FunctionDeclaration",
      ].includes(fn.type)
    ) {
      fn = fn.parent;
    }
    p = fn;
  } else if (p?.type === "ArrowFunctionExpression" && p.body === obj) {
    // Concise-body callback.
  } else if (
    p?.type !== "JSXExpressionContainer" &&
    p?.type !== "CallExpression"
  ) {
    return false;
  }
  if (p && p.type !== "JSXExpressionContainer" && p.type !== "CallExpression") {
    p = p.parent;
  }
  if (!p) return false;
  if (p.type === "JSXExpressionContainer") {
    return (
      p.parent?.type === "JSXAttribute" &&
      p.parent.name.type === "JSXIdentifier" &&
      OPTIONS_NAMES.has(p.parent.name.name)
    );
  }
  if (p.type === "CallExpression") {
    const c = p.callee;
    return (
      (c.type === "Identifier" && c.name === "setOptions") ||
      (c.type === "MemberExpression" &&
        !c.computed &&
        c.property.name === "setOptions")
    );
  }
  return false;
}

const rule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow hardcoded user-facing strings in JSX; use the i18n layer (D-14).",
    },
    schema: [],
    messages: {
      jsxText:
        'Hardcoded user-facing literal "{{literal}}" in JSX text. Use t("...") from the i18n layer (D-14).',
      jsxAttribute:
        'Hardcoded user-facing literal "{{literal}}" in "{{attribute}}". Use t("...") from the i18n layer (D-14).',
      optionKey:
        'Hardcoded user-facing literal "{{literal}}" in navigator option "{{attribute}}". Use t("...") from the i18n layer (D-14).',
    },
  },
  create(context) {
    const sourceCode = context.sourceCode;
    const reportLiterals = (expression, messageId, attribute) => {
      for (const { node, text } of literalNodes(expression)) {
        if (LETTER.test(text)) {
          context.report({
            node,
            messageId,
            data: { literal: text.trim(), attribute: attribute ?? "" },
          });
        }
      }
    };
    return {
      JSXText(node) {
        const raw = sourceCode.getText(node);
        if (!LETTER.test(node.value)) return;
        const lead = raw.length - raw.trimStart().length;
        const end = raw.trimEnd().length;
        const start = node.range[0] + lead;
        context.report({
          loc: {
            start: sourceCode.getLocFromIndex(start),
            end: sourceCode.getLocFromIndex(node.range[0] + end),
          },
          messageId: "jsxText",
          data: {
            literal: node.value.trim().replace(/\s+/g, " "),
            attribute: "",
          },
        });
      },
      JSXExpressionContainer(node) {
        if (node.parent.type === "JSXAttribute") return;
        reportLiterals(node.expression, "jsxText");
      },
      JSXAttribute(node) {
        if (node.name.type !== "JSXIdentifier" || !node.value) return;
        const attribute = node.name.name;
        const value =
          node.value.type === "JSXExpressionContainer"
            ? node.value.expression
            : node.value;
        if (USER_FACING_ATTRIBUTES.has(attribute)) {
          reportLiterals(value, "jsxAttribute", attribute);
        } else if (attribute === "accessibilityValue") {
          let object = value;
          while (
            ["TSAsExpression", "TSSatisfiesExpression"].includes(object.type)
          ) {
            object = object.expression;
          }
          if (object.type !== "ObjectExpression") return;
          for (const prop of object.properties) {
            if (prop.type === "Property" && keyName(prop) === "text") {
              reportLiterals(prop.value, "jsxAttribute", attribute);
            }
          }
        }
      },
      ObjectExpression(node) {
        if (!isOptionsObject(node)) return;
        for (const prop of node.properties) {
          if (prop.type !== "Property") continue;
          const name = keyName(prop);
          if (name && NAVIGATOR_OPTION_KEYS.has(name)) {
            reportLiterals(prop.value, "optionKey", name);
          }
        }
      },
    };
  },
};

export default rule;
