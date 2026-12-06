// db-boundary/no-raw-db wiring, shared by eslint.config.js and the standalone
// `pnpm lint:db-boundary` (eslint.db-boundary.config.mjs). Parsers come from
// the including config.
import plugin from "./db-boundary.mjs";

export default [
  {
    // apps and packages only: tools and scripts pass process env around and
    // have no D1.
    files: [
      "apps/**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}",
      "packages/**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}",
    ],
    plugins: { "db-boundary": plugin },
    rules: { "db-boundary/no-raw-db": "error" },
  },
  // The Expo app's `env` is its build-time process environment, not a Worker
  // binding bag. Every other check still applies there.
  {
    files: ["apps/app/**"],
    rules: { "db-boundary/no-raw-db": ["error", { checkEnv: false }] },
  },
  // The stand-in D1 and its tests legitimately build on drizzle and D1 types.
  {
    files: ["packages/testing/**"],
    rules: { "db-boundary/no-raw-db": "off" },
  },
];
