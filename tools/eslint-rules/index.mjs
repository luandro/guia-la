import noUserFacingLiteral from "./no-user-facing-literal.mjs";

// Local ESLint plugin, registered as `i18n` in eslint.config.js.
export default {
  meta: { name: "guia-la-i18n", version: "0.0.0" },
  rules: { "no-user-facing-literal": noUserFacingLiteral },
};
