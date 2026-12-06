// Stub (red): the rule is implemented in the next commit.
const rule = {
  meta: {
    type: "problem",
    schema: [],
    messages: { forbidden: "{{what}}" },
  },
  create() {
    return {};
  },
};

export default {
  meta: { name: "guia-la-db-boundary", version: "0.0.0" },
  rules: { "no-raw-db": rule },
};
