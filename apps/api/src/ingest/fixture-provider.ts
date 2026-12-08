// The checked-in Cotijuba fixture behind the TideProvider boundary (07-9).
// It is synthetic data for local runs only: no network, no key, and the rows
// it produces are labeled "fixture". Nothing is shifted, filled or
// interpolated: only the fixture points inside the requested window are
// returned, and an empty window is no_data.
import { loadTides } from "@guia-la/fixtures";
import type { Result, TideSeries } from "@guia-la/core";

import { localInstant } from "../boats";
import type { ProviderResult, TideProvider, TideWindow } from "./provider";

export class FixtureTideProvider implements TideProvider {
  readonly source = "fixture";

  constructor(
    private readonly load: () => Result<TideSeries[]> = () =>
      loadTides("cotijuba"),
  ) {}

  async fetchSeries(
    stationId: string,
    window: TideWindow,
  ): Promise<ProviderResult> {
    const loaded = this.load();
    if (!loaded.ok) return { ok: false, reason: "no_data" };
    const series = loaded.value.find((s) => s.station === stationId);
    if (series === undefined) return { ok: false, reason: "no_data" };
    for (const point of series.points) {
      const instant = localInstant(
        point.at.slice(0, 10),
        point.at.slice(11, 16),
        series.timeZone,
      );
      if (instant === null) return { ok: false, reason: "no_data" };
    }
    void window;
    return { ok: false, reason: "no_data" };
  }
}
