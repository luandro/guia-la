import { defineWidget, WidgetManifest } from "@guia-la/widget-sdk";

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
    "widgets.local-services.emptyHint",
    "widgets.local-services.error",
    "widgets.local-services.retry",
    "widgets.local-services.offline",
    "widgets.local-services.title",
    "widgets.local-services.call",
    "widgets.local-services.source",
    "widgets.local-services.checked",
    "widgets.local-services.noContact",
    "widgets.local-services.email",
    "widgets.local-services.callFailed",
    "widgets.local-services.machineTranslated",
    "widgets.local-services.showingOriginal",
  ],
  stories: ["src/local-services.stories.tsx"],
});
