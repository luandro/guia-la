// i18n/no-user-facing-literal (D-14): user-facing copy must come from the
// i18n layer, never from a literal in JSX.
//
// Flags
//   - JSX text containing a letter, and a braced string or template literal
//     with a letter used as a JSX child ({"Hi"}, {`Hi ${n}`});
//   - a string literal, braced string literal or template literal with a
//     letter as the value of a user-facing attribute (USER_FACING_ATTRIBUTES).
//
// Allowed
//   - text without a letter (numbers, punctuation, symbols, whitespace);
//   - values that are expressions (t("key"), variables, template literals
//     whose static parts have no letters);
//   - non-user-facing attributes (testID, role, style, key, ...);
//   - test files and stories: they are excluded by file pattern in
//     eslint.config.js, not by this rule;
//   - an explicit, reasoned escape on the line above (brand names, proper
//     nouns, dev-only surfaces):
//       // eslint-disable-next-line i18n/no-user-facing-literal -- <reason>
//     In JSX children use {/* eslint-disable-next-line ... -- reason */}.

export const USER_FACING_ATTRIBUTES = new Set([
  "accessibilityLabel",
  "accessibilityHint",
  "accessibilityValue",
  "aria-label",
  "aria-description",
  "aria-roledescription",
  "aria-valuetext",
  "aria-placeholder",
  "title",
  "placeholder",
  "alt",
  "label",
  "helperText",
  "errorMessage",
]);

const LETTER = /\p{L}/u;

/** Static text of a string or template literal, or null for anything else. */
function staticText(node) {
  if (!node) return null;
  if (node.type === "Literal" && typeof node.value === "string") {
    return node.value;
  }
  if (node.type === "TemplateLiteral") {
    return node.quasis.map((q) => q.value.cooked ?? "").join("");
  }
  return null;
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
    },
  },
  create(context) {
    return {
      JSXText(node) {
        const literal = node.value.trim().replace(/\s+/g, " ");
        if (LETTER.test(literal)) {
          context.report({ node, messageId: "jsxText", data: { literal } });
        }
      },
      JSXExpressionContainer(node) {
        if (node.parent.type === "JSXAttribute") return;
        const text = staticText(node.expression);
        if (text !== null && LETTER.test(text)) {
          context.report({
            node,
            messageId: "jsxText",
            data: { literal: text.trim() },
          });
        }
      },
      JSXAttribute(node) {
        if (node.name.type !== "JSXIdentifier") return;
        const attribute = node.name.name;
        if (!USER_FACING_ATTRIBUTES.has(attribute) || !node.value) return;
        const value =
          node.value.type === "JSXExpressionContainer"
            ? node.value.expression
            : node.value;
        const text = staticText(value);
        if (text !== null && LETTER.test(text)) {
          context.report({
            node,
            messageId: "jsxAttribute",
            data: { literal: text.trim(), attribute },
          });
        }
      },
    };
  },
};

export default rule;
