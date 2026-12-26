/**
 * The map on platforms without an adapter yet. Metro picks map.web.tsx on
 * the web; iOS and Android get this one until spike S6 has run on a phone
 * (08-1c). It draws nothing and says so once, so the screen shows its notice
 * and its list of places, which link to the phone's own maps app.
 */
import { useEffect, useRef } from "react";

import type { MapViewProps } from "./contract";

export function MapView({ onMapUnavailable }: MapViewProps): null {
  const report = useRef(onMapUnavailable);
  useEffect(() => {
    report.current?.();
  }, []);
  return null;
}
