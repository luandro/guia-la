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
 * `restrictToDestination` keeps the root page's destination-picker behaviour:
 * the picker narrows the flagship union to the chosen destination; other
 * profiles already hold only their destination's widgets.
 */
export function useVisibleWidgets(
  destination: DestinationKey,
  restrictToDestination: boolean,
) {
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

  const destinationWidgets = restrictToDestination
    ? selectDestinationWidgets(destination, registry)
    : registry;
  return loadedFlags?.destination === destination
    ? applyWidgetFlags(destinationWidgets, loadedFlags.flags)
    : destinationWidgets;
}

/** The route's own catalog key, as the root page picks its link label. */
export function widgetTitleKey(
  id: string,
  widget: {
    manifest: { routes: readonly { titleKey?: string }[] };
  },
): string {
  return widget.manifest.routes[0]?.titleKey ?? `widgets.${id}.title`;
}
