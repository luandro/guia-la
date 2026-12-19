import { defineWidget, WidgetManifest } from "@guia-la/widget-sdk";

export { TransportScreen } from "./screen";
export const __GUIA_WIDGET_TRANSPORT__ = true;
export const manifest = defineWidget({
  id: "transport",
  version: "0.0.0",
  capabilities: [],
  nativeDeps: [],
  configSchema: WidgetManifest.pick({}),
  routes: [
    { pattern: "/widgets/transport", titleKey: "widgets.transport.title" },
  ],
  cards: [],
  stringKeys: [
    "widgets.transport.loading",
    "widgets.transport.empty",
    "widgets.transport.error",
    "widgets.transport.offline",
    "widgets.transport.title",
  ],
  stories: ["src/transport.stories.tsx"],
});
