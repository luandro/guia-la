/**
 * `@guia-la/testing` root entry: runner-agnostic helpers only.
 *
 * Failure class served: a test that imports a helper by package name and
 * unknowingly drags in Vitest's fake-timer state or the React DOM/UI render
 * stack. The root therefore re-exports only the helpers that need neither:
 *
 * - `@guia-la/testing/network` — simulated fetch failures.
 * - `@guia-la/testing/fixtures` — validated fixture access.
 * - `@guia-la/testing/belem` — America/Belem clock arithmetic.
 *
 * Import the focused subpaths for the rest: `@guia-la/testing/clock` needs
 * Vitest (`vi.useFakeTimers`), and `@guia-la/testing/render` needs React DOM
 * plus `@guia-la/ui` (`ThemeProvider`). `@guia-la/testing` declares `vitest`,
 * `react`, `react-dom`, `react-native` and `react-native-web` as optional
 * peers, so a consumer installs only what the subpath it imports requires.
 */

export {
  BELEM_MAX_YEAR,
  BELEM_MIN_YEAR,
  BELEM_TIME_ZONE,
  belemDateKey,
  belemInstant,
  belemParts,
} from "./belem";
export { loadFixture, type FixtureKind } from "./fixtures";
export {
  installNetworkFail,
  networkFail,
  type FetchLike,
  type NetworkFailMode,
  type NetworkFailOptions,
} from "./network";
