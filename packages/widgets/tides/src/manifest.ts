import { defineWidget, WidgetManifest } from "@guia-la/widget-sdk";

export const manifest = defineWidget({
  id: "tides",
  version: "0.0.0",
  capabilities: [],
  nativeDeps: [],
  configSchema: WidgetManifest.pick({}),
  routes: [{ pattern: "/widgets/tides", titleKey: "widgets.tides.title" }],
  cards: [],
  stringKeys: [
    "widgets.tides.loading",
    "widgets.tides.empty",
    "widgets.tides.error",
    "widgets.tides.offline",
    "widgets.tides.title",
  ],
  stories: ["src/tides.stories.tsx"],
});
