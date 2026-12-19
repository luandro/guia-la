import { defineWidget, WidgetManifest } from "@guia-la/widget-sdk";

export { PlacesScreen } from "./screen";
export const __GUIA_WIDGET_PLACES__ = true;
export const manifest = defineWidget({
  id: "places",
  version: "0.0.0",
  capabilities: [],
  nativeDeps: [],
  configSchema: WidgetManifest.pick({}),
  routes: [{ pattern: "/widgets/places", titleKey: "widgets.places.title" }],
  cards: [],
  stringKeys: [
    "widgets.places.loading",
    "widgets.places.empty",
    "widgets.places.error",
    "widgets.places.offline",
    "widgets.places.title",
  ],
  stories: ["src/places.stories.tsx"],
});
