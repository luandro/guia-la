import { defineWidget, WidgetManifest } from "@guia-la/widget-sdk";

export { GuidesScreen } from "./screen";
export const __GUIA_WIDGET_GUIDES__ = true;
export const manifest = defineWidget({
  id: "guides",
  version: "0.0.0",
  capabilities: [],
  nativeDeps: [],
  configSchema: WidgetManifest.pick({}),
  routes: [{ pattern: "/widgets/guides", titleKey: "widgets.guides.title" }],
  cards: [],
  stringKeys: [
    "widgets.guides.loading",
    "widgets.guides.empty",
    "widgets.guides.error",
    "widgets.guides.offline",
    "widgets.guides.title",
  ],
  stories: ["src/guides.stories.tsx"],
});
