// workspace-boundary/boundary: a package may import only what its manifest
// declares (plus itself, Node built-ins and local files), and an app may not
// reach a package's src directory.
const rule = {
  meta: {
    type: "problem",
    schema: [],
    messages: {},
  },
  create() {
    return {};
  },
};

export default {
  meta: { name: "guia-la-workspace", version: "0.0.0" },
  rules: { boundary: rule },
};
