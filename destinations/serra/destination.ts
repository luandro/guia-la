import { defineDestination } from "../../packages/widget-sdk/src/index.js";

export default defineDestination({
  id: "serra",
  locales: ["pt-BR", "en", "es", "fr", "nl", "de"],
  widgets: ["places", "trails", "guides"],
});
