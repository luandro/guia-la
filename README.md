# guia.la

Offline-first destination guides for places big platforms forget — starting
with Cotijuba island (Belém, Brazil) — as one codebase shipping an Expo
React Native app and a statically exported web build. Read the platform
spec, non-goals and vocabulary in [SPEC.md](SPEC.md).

## Prerequisites

- **Node 24** (exact range in `.nvmrc` / `package.json` engines)
- **pnpm 12.10.1** (`corepack enable` picks it up from `packageManager`)
- **pre-commit** (runs the checks + trufflehog on commit)
- **trufflehog** and **jq** (used by the pre-commit hooks)

If pnpm cannot be fetched through Corepack (for example `EAI_AGAIN` reaching
registry.npmjs.org on some cloud machines, either during `corepack enable` or
the first time a `pnpm` command runs) while `npm` itself can reach the
registry, install the pinned version into its own prefix instead:

```bash
npm install --prefix "$HOME/.local/pnpm" -g pnpm@12.10.1
export PATH="$HOME/.local/pnpm/bin:$PATH"   # ahead of any Corepack shim
command -v pnpm                             # must be $HOME/.local/pnpm/bin/pnpm
pnpm -v                                     # must print the packageManager version
```

The dedicated prefix keeps it clear of an existing Corepack `pnpm` shim (in
`$HOME/.local/bin` or Node's own `bin`), so npm does not stop on a file that
already exists, and it does not replace Node, npm or other global tools. If
`command -v pnpm` still names a shim, fix the PATH order rather than deleting
the shim.

## Clean-clone reproduction

```bash
git clone git@github.com:luandro/guia-la.git
cd guia-la
pnpm install --frozen-lockfile
pre-commit install          # once per clone
./scripts/check.sh          # docs + workspace gates; ends "check: OK"
                            # ("docs only" on that line = workspace skipped)
pnpm s1                     # static web export + raw-HTML SEO assertions
pnpm dev                    # Expo dev server (flagship variant)
```

`pnpm check` (run by `./scripts/check.sh` when dependencies are installed)
is format + lint + typecheck + i18n key completeness + unit tests.

On a slow or busy machine, set `VITEST_TEST_TIMEOUT_MS` (a whole number of
milliseconds from 1 to 600000) to raise Vitest's test and hook timeouts above
their defaults; it can only raise a limit, never lower it, and changes no
assertion. CI does not set it, so CI keeps the default timeouts.

Accessibility gate (phase 03, task 8): `pnpm a11y` runs axe (wcag2a/2aa/
21a/21aa) over the built Storybook in the installed Chromium and fails on
any serious/critical violation or any story that fails to render. It is
**not** part of `pnpm check` — it needs a browser and a built Storybook —
so run it by hand after `pnpm storybook:build`, and before merging a PR
that changes a primitive's accessibility:

```bash
pnpm storybook:build
pnpm a11y
```

All CI checks locally (issue #147): `pnpm check:ci` runs every step of
`.github/workflows/ci.yml` that can run on your machine and ends with a
PASS/FAIL/SKIPPED summary; skipped steps name the missing prerequisite
(Chromium, Docker, dependencies). `pnpm check:ci --list` shows the steps and
the CI-only checks (native builds, credential-dependent deploys).

## Local Android build

With an emulator running (e.g. `Medium_Phone_API_35` via avdmanager) —
see [docs/features/phase-02-skeleton/native-boot.md](docs/features/phase-02-skeleton/native-boot.md)
for the recorded evidence:

```bash
cd apps/app
APP_ENV=development APP_VARIANT=cotijuba-web npx expo run:android --variant release
```

`APP_ENV` and `APP_VARIANT` are required (the config guard throws without
them). If both `ANDROID_SDK_ROOT` and `ANDROID_HOME` are set, they must
point at the same SDK — Gradle aborts with "Several environment variables
… contain different paths to the SDK" otherwise.

## Repository map

| Path | What lives there |
| --- | --- |
| `apps/` | `app` — the Expo Router application (web + native) |
| `packages/` | `core` (domain + content resolution), `fixtures` (synthetic destination data), `ui`, `widget-sdk` |
| `tools/` | `i18n-check` — locale catalog completeness gate (D-14) |
| `scripts/` | `check.sh`, `s1-assert.sh` + `s1-cluster-check.mjs` (raw-HTML assertions) |
| `docs/` | feature docs (`docs/features/<slug>/`), security, evidence, roadmap |
| `planning/` | decisions register and phase task sources (rendered to `docs/roadmap.md`) |

Phases and status: [docs/roadmap.md](docs/roadmap.md) · Working rules for
agents and humans: [AGENTS.md](AGENTS.md).
