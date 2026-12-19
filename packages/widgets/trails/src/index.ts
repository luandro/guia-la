import { defineWidget, WidgetManifest } from "@guia-la/widget-sdk";

export { TrailsScreen } from "./screen";
export const __GUIA_WIDGET_TRAILS__ = true;
export const manifest = defineWidget({
  id: "trails",
  version: "0.0.0",
  capabilities: [],
  nativeDeps: [],
  configSchema: WidgetManifest.pick({}),
  routes: [{ pattern: "/widgets/trails", titleKey: "widgets.trails.title" }],
  cards: [],
  stringKeys: [
    "widgets.trails.loading",
    "widgets.trails.empty",
    "widgets.trails.error",
    "widgets.trails.offline",
    "widgets.trails.title",
  ],
  stories: ["src/trails.stories.tsx"],
});
