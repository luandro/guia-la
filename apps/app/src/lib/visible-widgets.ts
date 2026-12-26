import { useEffect, useState } from "react";

import type { DestinationKey } from "@/config/env";
import { fixtureFlagProvider, type WidgetFlags } from "@/data/flag-fixture";
import { registry } from "@/generated/registry";
import { selectDestinationWidgets } from "@/lib/destination-switcher";
import { applyWidgetFlags } from "@/lib/widget-flags";

/**
 * Visible widgets shared by the locale entry page and the places list (M3b).
 * Both screens read the composed registry and run the same fixture flag
 * provider, so a hidden flag or registry order cannot drift between them.
 *
 * The composed flagship registry holds every destination's widgets together,
 * so the list always narrows it to the destination on screen, on every
 * platform: native builds have no destination picker to correct it later.
 */
export function useVisibleWidgets(destination: DestinationKey) {
  const [loadedFlags, setLoadedFlags] = useState<{
    destination: DestinationKey;
    flags: WidgetFlags;
  }>();

  useEffect(() => {
    let cancelled = false;
    void fixtureFlagProvider.getFlags(destination).then(
      (flags) => {
        if (!cancelled) setLoadedFlags({ destination, flags });
      },
      (error: unknown) => {
        if (!cancelled) console.warn("Could not load widget flags:", error);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [destination]);

  const destinationWidgets = selectDestinationWidgets(destination, registry);
  return loadedFlags?.destination === destination
    ? applyWidgetFlags(destinationWidgets, loadedFlags.flags)
    : destinationWidgets;
}

/**
 * The widgets whose screen has a host (src/widget-hosts), so it reads real
 * data and has a way back. The others' routes are still placeholders.
 * visible-widgets.test.ts fails when this list and that folder disagree.
 */
export const CONNECTED_WIDGETS: readonly string[] = [
  "local-services",
  "places",
  "tides",
  "transport",
];

/** The route's own catalog key, as the root page picks its link label. */
export function widgetTitleKey(
  id: string,
  widget: {
    manifest: { routes: readonly { titleKey?: string }[] };
  },
): string {
  return widget.manifest.routes[0]?.titleKey ?? `widgets.${id}.title`;
}
