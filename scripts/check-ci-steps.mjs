// The local mirror of .github/workflows/ci.yml (issue #147). Each step names
// the CI job and step names it reproduces; scripts/check-ci.test.ts fails when
// ci.yml gains a step or job that is neither mirrored here nor listed below as
// CI-only, so the local command cannot silently fall behind CI.
//
// Commands run from the repository root. `scratch` is a fresh directory per
// run, outside the checkout, standing in for $RUNNER_TEMP.

const WIDGET_PROFILES = [
  {
    profile: "cotijuba-web",
    smokeName: "Run cotijuba-web excluded-route browser smoke",
    smoke: (dir) =>
      `PLAYWRIGHT_WIDGET_EXPORT_ROOT="${dir}/export" PLAYWRIGHT_WIDGET_PROFILE=cotijuba-web PLAYWRIGHT_NOT_FOUND_FALLBACK=1 pnpm e2e widget-excluded-route.spec.ts`,
  },
  {
    profile: "serra-web",
    smokeName: "Run serra-web excluded-route browser smoke",
    smoke: (dir) =>
      `PLAYWRIGHT_WIDGET_EXPORT_ROOT="${dir}/export" PLAYWRIGHT_WIDGET_PROFILE=serra-web PLAYWRIGHT_NOT_FOUND_FALLBACK=1 pnpm e2e widget-excluded-route.spec.ts`,
  },
  {
    profile: "flagship",
    smokeName: "Run flagship destination switcher smoke",
    smoke: (dir) =>
      `PLAYWRIGHT_FLAGSHIP_EXPORT_ROOT="${dir}/export" pnpm e2e destination-switcher.spec.ts`,
  },
];

/**
 * @typedef {{ id: string, title: string, needs: string[], after?: string,
 *   ci: Record<string, string[]>, commands: (scratch: string) => string[] }} Step
 * needs: "deps" (node_modules), "chromium" (Playwright's Chromium),
 * "a11yChromium" (that, or PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH for the a11y tools),
 * "docker" (a running Docker daemon), "network" (registry or Expo API).
 * after: a step that must have passed first; otherwise this one is skipped.
 */

/** @type {Step[]} */
export const STEPS = [
  {
    id: "docs",
    title:
      "Docs checks (./scripts/check.sh, docs half) and committed planning HTML",
    needs: [],
    ci: { docs: ["Run the check command", "Generated HTML is committed"] },
    // CI's docs job runs check.sh with no node_modules, so only its docs
    // half runs there; CHECK_DOCS_ONLY=1 gives the same split locally.
    commands: () => [
      "CHECK_DOCS_ONLY=1 ./scripts/check.sh",
      "git diff --exit-code -- planning/phases planning/index.html",
    ],
  },
  {
    id: "workspace",
    title: "Hook tests and workspace checks (pnpm check)",
    needs: ["deps"],
    ci: {
      workspace: [
        "Hook regression tests (pnpm present, so the format-hook case runs)",
        "Workspace checks (format, lint, typecheck, test)",
      ],
    },
    commands: () => ["bash scripts/hooks/test-hooks.sh", "pnpm check"],
  },
  {
    id: "s1",
    title: "S1 static export, OG/hreflang assertions and bundle scan",
    needs: ["deps"],
    ci: {
      workspace: [
        "S1 static export, OG/hreflang assertions and bundle secret scan",
      ],
    },
    commands: () => ["pnpm s1 && pnpm bundle:scan"],
  },
  {
    id: "credentials",
    title: "No credential prompt on the exported pages",
    needs: ["deps"],
    after: "s1",
    ci: { workspace: ["No credential prompt on the exported pages"] },
    commands: () => ["pnpm credentials:check"],
  },
  ...WIDGET_PROFILES.flatMap(({ profile, smokeName, smoke }) => {
    const dir = (scratch) => `${scratch}/widgets-${profile}`;
    return [
      {
        id: `widgets-${profile}`,
        title: `Widget compose, export and exclusion (${profile})`,
        needs: ["deps"],
        ci: {
          workspace: [
            `Compose ${profile} widgets`,
            `Check ${profile} composed output`,
            `Export ${profile} with source maps to scratch`,
            `Assert ${profile} widget exclusion`,
          ],
        },
        commands: (scratch) => [
          `pnpm compose --profile ${profile}`,
          `pnpm compose --check --profile ${profile}`,
          `mkdir -p "${dir(scratch)}/tmp" && TMPDIR="${dir(scratch)}/tmp" APP_VARIANT=${profile} APP_ENV=development pnpm --dir apps/app exec expo export -p web -s external --output-dir "${dir(scratch)}/export" > "${dir(scratch)}/export.log" 2>&1 || { tail -n 40 "${dir(scratch)}/export.log"; exit 1; }`,
          `node tools/assert-exclusion.mjs --profile ${profile} --dist "${dir(scratch)}/export" --report "${dir(scratch)}/exclusion.md"`,
        ],
      },
      {
        id: `widgets-${profile}-browser`,
        title: `Widget browser smoke (${profile})`,
        needs: ["deps", "chromium"],
        after: `widgets-${profile}`,
        ci: { workspace: [smokeName] },
        commands: (scratch) => [smoke(dir(scratch))],
      },
    ];
  }),
  {
    id: "parity",
    title: "D1 parity on workerd",
    needs: ["deps"],
    ci: { workspace: ["D1 parity on workerd"] },
    commands: () => ["pnpm test:parity"],
  },
  {
    id: "workerd",
    title: "Worker HTTP smoke on workerd",
    needs: ["deps"],
    ci: { workspace: ["Worker HTTP smoke on workerd"] },
    commands: () => ["pnpm test:workerd"],
  },
  {
    id: "deps",
    title: "Expo dependency pin check",
    needs: ["deps", "network"],
    ci: { workspace: ["Expo dependency pin check"] },
    commands: () => ["pnpm deps:check"],
  },
  {
    id: "audit",
    title: "Dependency audit (prod, high and above)",
    needs: ["deps", "network"],
    ci: { workspace: ["Dependency audit (prod, high and above)"] },
    commands: () => ["pnpm audit --prod --audit-level high"],
  },
  {
    id: "a11y-storybook",
    title: "Storybook build and a11y gate",
    needs: ["deps", "a11yChromium"],
    ci: {
      a11y: [
        "Build Storybook (pnpm a11y needs apps/storybook/dist)",
        "Storybook a11y gate",
      ],
    },
    commands: () => ["pnpm storybook:build", "pnpm a11y"],
  },
  {
    id: "a11y-app",
    title: "App places a11y gate",
    needs: ["deps", "a11yChromium"],
    ci: {
      a11y: [
        "Compose default widgets",
        "Export web (pnpm a11y:app needs apps/app/dist)",
        "App places a11y gate",
      ],
    },
    commands: () => [
      "pnpm compose --profile cotijuba-web",
      "pnpm export:web",
      "pnpm a11y:app",
    ],
  },
  {
    id: "e2e",
    title: "E2E journeys (Playwright)",
    needs: ["deps", "chromium"],
    ci: {
      e2e: [
        "Compose default widgets",
        "Export web (the E2E serves apps/app/dist)",
        "E2E journeys",
      ],
    },
    commands: () => [
      "pnpm compose --profile cotijuba-web",
      "pnpm export:web",
      "pnpm e2e",
    ],
  },
  {
    id: "test-report",
    title: "Vitest results page (fails when Vitest fails)",
    needs: ["deps"],
    ci: { e2e: ["Vitest results page"] },
    // CI runs this even when E2E failed, and its exit status is Vitest's.
    commands: () => [
      `node tools/flaky-quarantine/quarantine.mjs --json test-report/quarantine.json || [ "$?" -eq 1 ]`,
      "node tools/test-report/test-report.mjs --run --quarantine test-report/quarantine.json",
    ],
  },
  {
    id: "visual",
    title: "Visual baselines, compare only (never updates them)",
    needs: ["docker"],
    ci: { visual: ["Compare screenshots with committed baselines"] },
    commands: () => ["bash scripts/visual.sh"],
  },
];

/** CI steps in mirrored jobs that are setup or reporting, not gates. */
export const NOT_GATES = {
  "Changed paths":
    "CI-only path filter; the local command runs every gate it can.",
  "Install dependencies":
    "prerequisite: run `pnpm install --frozen-lockfile` once; the command checks for node_modules.",
  "Resolve the Playwright version":
    "CI cache key for Chromium; not needed locally.",
  "Install Chromium":
    "prerequisite: run `pnpm exec playwright install --with-deps chromium` once; the command never installs it.",
  "Link the report in the job summary": "GitHub job summary, not a gate.",
};

/** ci.yml jobs that only run on GitHub, with why. */
export const CI_ONLY_JOBS = {
  secrets:
    "trufflehog over the pushed range; pre-commit runs trufflehog locally.",
  codeql: "GitHub code scanning; needs the CodeQL action.",
  gitleaks:
    "PR-range secret scan with a pinned, checksum-verified gitleaks binary.",
  "dependency-review": "GitHub dependency review action on pull requests.",
  gate: "the Fast gate only aggregates the other jobs' results.",
};

/** Other workflows: native builds and anything that needs credentials. */
export const CI_ONLY_WORKFLOWS = {
  "native-builds.yml": "native EAS builds; needs Expo credentials.",
  "native-e2e-ios-verify-temp.yml": "throwaway twin, never merged.",
  "native-e2e-ios.yml":
    "iOS simulator smoke; builds the app with xcodebuild and needs the macOS simulator, runs by hand only.",
  "native-e2e-verify-temp.yml": "throwaway twin, never merged.",
  "native-e2e.yml":
    "Android emulator smoke; builds an APK and needs a KVM emulator, runs weekly or by hand.",
  "web-preview.yml": "PR preview deploy; needs Cloudflare credentials.",
  "review.yml": "PR review automation on GitHub.",
  "scheduled.yml":
    "daily D1 parity and Expo pin check (mirrored here as parity and deps) and the backup drill (`pnpm backup:drill:demo`).",
  "budget-alert.yml": "spend alerts; needs provider credentials.",
  "codeql.yml": "GitHub code scanning.",
};
