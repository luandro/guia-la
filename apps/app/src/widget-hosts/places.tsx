import type { ComponentType } from "react";
import { useRouter } from "expo-router";

import { resolveContent, type Locale } from "@guia-la/core";

import { BackToPlaces } from "@/components/back-to-places";
import {
  EmptyView,
  ErrorView,
  LoadingView,
  OfflineHint,
} from "@/components/journey-ui";
import { Screen } from "@/components/screen";
import { getAppConfig } from "@/config/runtime";
import { MAP_AREAS, type MapArea } from "@/data/map-area";
import { useDestination } from "@/hooks/use-destination";
import { LocaleProvider } from "@/i18n/provider";

type Translate = (
  key: string,
  options?: Record<string, string | number>,
) => string;

/** The places widget as this host uses it (see local-services.tsx). */
export interface PlacesWidget {
  PlacesMap: ComponentType<
    MapArea & {
      places: readonly {
        slug: string;
        name: string;
        category?: string;
        location: { lat: number; lng: number };
      }[];
      t: Translate;
      onOpenPlace: (slug: string) => void;
    }
  >;
}

export interface PlacesHostProps {
  locale: Locale;
  t: Translate;
  widget: PlacesWidget;
}

/**
 * The map screen: every place of the places list as a pin. It reads the same
 * bundled dataset as the list, so it needs no request of its own and the two
 * can never disagree.
 */
export default function PlacesHost(props: PlacesHostProps) {
  return (
    <LocaleProvider locale={props.locale}>
      <Screen testID="places-host">
        <BackToPlaces locale={props.locale} t={props.t} />
        <HostBody {...props} />
      </Screen>
    </LocaleProvider>
  );
}

function HostBody({ locale, t, widget }: PlacesHostProps) {
  const router = useRouter();
  const { state, retry } = useDestination();
  if (state.status === "loading") return <LoadingView />;
  if (state.status === "empty") return <EmptyView />;
  if (state.status === "error" && state.error) {
    return <ErrorView error={state.error} retry={retry} />;
  }
  if (!state.data) return null;
  const { destination, categories, places } = state.data;
  return (
    <>
      <OfflineHint visible={state.offline} />
      <widget.PlacesMap
        {...MAP_AREAS[getAppConfig().destinationId]}
        t={t}
        places={places.map((place) => ({
          slug: place.slug,
          name: resolveContent(place, locale, destination.defaultLocale).name,
          category: categories.find(({ id }) => id === place.category)?.label[
            locale
          ],
          location: place.location,
        }))}
        onOpenPlace={(slug) => router.push(`/${locale}/places/${slug}`)}
      />
    </>
  );
}
