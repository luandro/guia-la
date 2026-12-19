import { defineWidget, WidgetManifest } from "@guia-la/widget-sdk";

export { LocalServicesScreen } from "./screen";
export const __GUIA_WIDGET_LOCAL_SERVICES__ = true;
export const manifest = defineWidget({
  id: "local-services",
  version: "0.0.0",
  capabilities: [],
  nativeDeps: [],
  configSchema: WidgetManifest.pick({}),
  routes: [
    {
      pattern: "/widgets/local-services",
      titleKey: "widgets.local-services.title",
    },
  ],
  cards: [],
  stringKeys: [
    "widgets.local-services.loading",
    "widgets.local-services.empty",
    "widgets.local-services.error",
    "widgets.local-services.offline",
    "widgets.local-services.title",
  ],
  stories: ["src/local-services.stories.tsx"],
});
