import { defineDestination } from "../../packages/widget-sdk/src/index.js";

export default defineDestination({
  id: "cotijuba",
  locales: ["pt-BR", "en", "es", "fr", "nl", "de"],
  widgets: ["places", "transport", "tides", "local-services"],
});
