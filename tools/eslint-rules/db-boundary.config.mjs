// db-boundary/no-raw-db wiring, shared by eslint.config.js and the standalone
// `pnpm lint:db-boundary` (eslint.db-boundary.config.mjs). Parsers come from
// the including config.
import plugin from "./db-boundary.mjs";

export default [
  {
    files: ["**/*.{js,jsx,mjs,cjs,ts,tsx}"],
    plugins: { "db-boundary": plugin },
    rules: { "db-boundary/no-raw-db": "error" },
  },
  // The stand-in D1 and its tests legitimately build on drizzle and D1 types.
  {
    files: ["packages/testing/**"],
    rules: { "db-boundary/no-raw-db": "off" },
  },
];
