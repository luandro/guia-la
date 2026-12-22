import { z } from "zod";
import { defineWidget } from "./index.js";

const widget = defineWidget({
  id: "places",
  version: "1.0.0",
  capabilities: ["location"],
  nativeDeps: [],
  configSchema: z.object({}),
  routes: [],
  cards: [],
  stringKeys: [],
  stories: [],
});
const literalId: "places" = widget.id;
void literalId;

// @ts-expect-error the widget ID set is closed
const badId: typeof widget.id = "placess";
void badId;
defineWidget({
  ...widget,
  // @ts-expect-error unknown capabilities are rejected at compile time
  capabilities: ["camera"],
});
