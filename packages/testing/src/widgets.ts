import { readFileSync } from "node:fs";
import { join } from "node:path";

import * as guides from "../../widgets/guides/src/index";
import * as localServices from "../../widgets/local-services/src/index";
import * as places from "../../widgets/places/src/index";
import * as tides from "../../widgets/tides/src/index";
import * as trails from "../../widgets/trails/src/index";
import * as transport from "../../widgets/transport/src/index";

/**
 * The registry the flagship profile composes, with the real widget packages.
 *
 * The generated registry holds whatever profile was composed last, so a test
 * that indexes it passes or fails with the developer's last `pnpm compose`.
 * A test that needs a real widget, or every destination's widgets together,
 * reads this one instead. Relative imports, so this package takes no
 * dependency on the widgets, which depend on it for their own tests.
 */
export const flagshipRegistry = {
  guides,
  "local-services": localServices,
  places,
  tides,
  trails,
  transport,
} as const;

/**
 * Give the app's catalogs every widget's strings, as a flagship composition
 * does. Without it a widget the last profile left out renders raw keys. Call
 * it before the first `createT`: a translator keeps the catalogs it was
 * created with.
 */
export function addWidgetCopy(
  catalogs: Readonly<Record<string, { widgets: Record<string, unknown> }>>,
): void {
  for (const [locale, catalog] of Object.entries(catalogs)) {
    for (const id of Object.keys(flagshipRegistry)) {
      const file = join(
        import.meta.dirname,
        `../../widgets/${id}/locales/${locale}.json`,
      );
      const { widgets } = JSON.parse(readFileSync(file, "utf8")) as {
        widgets: Record<string, unknown>;
      };
      Object.assign(catalog.widgets, widgets);
    }
  }
}
