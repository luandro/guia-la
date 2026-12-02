/**
 * @guia-la/testing — shared test helpers only. Fixtures live in
 * `@guia-la/fixtures`; this package adds no data of its own.
 *
 * Non-DOM helpers are safe to import from a Node environment. The root also
 * loads `renderWithTheme`, which imports the real `ThemeProvider` from
 * `@guia-la/ui`; the workspace Vitest config aliases `react-native` to
 * `react-native-web` so that import works in Node and happy-dom alike
 * (Vitest cannot parse react-native's Flow sources).
 */

export {
  BELEM_TIME_ZONE,
  belemDateKey,
  belemInstant,
  belemParts,
} from "./belem";
export { useBelemClock, withBelemClock } from "./time";
export { loadFixture, type FixtureKind } from "./fixtures";
export {
  installNetworkFail,
  networkFail,
  type FetchLike,
  type NetworkFailMode,
  type NetworkFailOptions,
} from "./network";
export {
  renderWithTheme,
  type RenderWithThemeOptions,
  type RenderWithThemeResult,
} from "./render";
