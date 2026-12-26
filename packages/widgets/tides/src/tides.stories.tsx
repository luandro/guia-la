import en from "../locales/en.json";
import {
  afterSeriesEnd,
  availableDay,
  lastSeriesDay,
  networkFailure,
  noSeries,
  providerFailed,
  seriesInvalid,
  tableDay,
} from "./fixtures";
import { TidesScreen } from "./screen";
import { TidesPanel } from "./tides-panel";
import { toTidesView, type TidesView } from "./view";
import { WeatherCard } from "./weather-card";

/** Resolves a widgets.tides.* key from the English catalog with {{name}} values. */
const t = (key: string, params?: Record<string, string>) => {
  const value = key
    .split(".")
    .reduce<unknown>(
      (node, part) =>
        node && typeof node === "object"
          ? (node as Record<string, unknown>)[part]
          : undefined,
      en,
    );
  if (typeof value !== "string") return key;
  return value.replace(/\{\{(\w+)\}\}/g, (_match, name: string) =>
    String(params?.[name] ?? ""),
  );
};

const panel = (view: TidesView) => ({
  render: () => (
    <TidesPanel view={view} t={t} locale="en-US" onRetry={() => undefined} />
  ),
});

export default { title: "Widgets/Tides", component: TidesPanel };

/** The compose route stub's placeholder until the route gets a loader. */
export const Empty = {
  render: () => <TidesScreen state="empty" t={t} />,
};
export const Loading = panel({ kind: "loading" });
export const Curve = panel(
  toTidesView(availableDay, new Date("2027-01-14T15:00:00Z")),
);
/** A published table: its highs and lows, where they hold, and its credit. */
export const Table = panel(
  toTidesView(tableDay, new Date("2027-01-14T15:00:00Z")),
);
/** A cached answer held past local midnight: no curve, the end instant named. */
export const ExpiredAfterMidnight = panel(
  toTidesView(availableDay, new Date("2027-01-15T03:00:01Z")),
);
/** The series ends mid-month: its last day, read after the series end. */
export const SeriesEndedMidMonth = panel(
  toTidesView(lastSeriesDay, new Date("2027-01-16T03:00:00Z")),
);
export const Stale = panel(
  toTidesView(afterSeriesEnd, new Date("2027-01-16T12:00:05Z")),
);
export const ProviderFailed = panel(
  toTidesView(providerFailed, new Date("2027-01-16T12:00:05Z")),
);
export const NoSeries = panel(
  toTidesView(noSeries, new Date("2027-01-16T12:00:05Z")),
);
export const SeriesInvalid = panel(
  toTidesView(seriesInvalid, new Date("2027-01-16T12:00:05Z")),
);
export const ErrorWithRetry = panel(
  toTidesView(networkFailure, new Date("2027-01-14T15:00:00Z")),
);
/** Weather has no approved source in v1: the card says so and carries no value. */
export const WeatherUnavailable = {
  render: () => <WeatherCard t={t} />,
};
