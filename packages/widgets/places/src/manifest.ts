import { defineWidget, WidgetManifest } from "@guia-la/widget-sdk";

export const manifest = defineWidget({
  id: "places",
  version: "0.0.0",
  capabilities: ["maps"],
  nativeDeps: [],
  configSchema: WidgetManifest.pick({}),
  routes: [{ pattern: "/widgets/places", titleKey: "widgets.places.mapTitle" }],
  cards: [],
  stringKeys: [
    "widgets.places.loading",
    "widgets.places.empty",
    "widgets.places.error",
    "widgets.places.offline",
    "widgets.places.title",
    "widgets.places.mapTitle",
    "widgets.places.mapHint",
    "widgets.places.mapOffline",
    "widgets.places.mapUnavailable",
    "widgets.places.open",
    "widgets.places.directions",
    "widgets.places.mapLabel",
  ],
  stories: ["src/places.stories.tsx"],
});
