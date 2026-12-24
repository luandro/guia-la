import type { ComponentType } from "react";

import type { Locale } from "@guia-la/core";
import type {
  BoatData,
  BoatProvenanceData,
  BoatRouteData,
  BoatScheduleListData,
} from "@guia-la/contracts";

/** A translate function: the route's createT(locale), or a test stand-in. */
type Translate = (
  key: string,
  options?: Record<string, string | number>,
) => string;

interface SectionProps {
  t: Translate;
  /** The route locale, for date formatting. */
  locale: string;
}

export interface TransportWidget {
  NextDepartureCard: ComponentType<
    SectionProps & { data: BoatData | BoatProvenanceData }
  >;
  ScheduleList: ComponentType<
    SectionProps & {
      data: BoatScheduleListData;
      /** Opens a route's detail; the id is the server's route_id. */
      onOpenRoute?: (routeId: string) => void;
    }
  >;
  RouteDetail: ComponentType<SectionProps & { data: BoatRouteData }>;
}

export interface TransportHostProps extends SectionProps {
  locale: Locale;
  widget: TransportWidget;
}

export default function TransportHost(_props: TransportHostProps) {
  return null;
}
