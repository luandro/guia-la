import { z } from "zod";

const widgetId = z.enum([
  "places",
  "transport",
  "tides",
  "local-services",
  "trails",
  "guides",
]);
const capability = z.enum(["location", "maps", "offlineMaps"]);

export const WidgetManifest = z.object({
  id: widgetId,
  version: z.string(),
  capabilities: z.array(capability),
  nativeDeps: z.array(z.string()),
  configSchema: z.custom<z.ZodType>((value) => value instanceof z.ZodType),
  routes: z.array(z.object({ pattern: z.string(), titleKey: z.string() })),
  cards: z.array(z.object({ titleKey: z.string(), route: z.string() })),
  stringKeys: z.array(z.string()),
  stories: z.array(z.string()),
  analyticsEvents: z.array(z.string()).max(0).optional(),
});
export type WidgetManifest = z.infer<typeof WidgetManifest>;

export const capabilityMapping: Record<
  z.infer<typeof capability>,
  { permissions: string[]; plugins: string[] }
> = {
  location: {
    permissions: [
      "android.permission.ACCESS_COARSE_LOCATION",
      "android.permission.ACCESS_FINE_LOCATION",
    ],
    plugins: ["expo-location"],
  },
  maps: { permissions: [], plugins: [] },
  offlineMaps: { permissions: [], plugins: [] },
};

export function defineWidget<const T extends WidgetManifest>(manifest: T): T {
  WidgetManifest.parse(manifest);
  return manifest;
}

export function validateNativeDeps(
  manifest: WidgetManifest,
  dependencies: Record<string, string>,
): void {
  for (const dependency of manifest.nativeDeps) {
    if (!Object.hasOwn(dependencies, dependency)) {
      throw new Error(
        `Widget ${manifest.id} is missing dependency ${dependency}`,
      );
    }
  }
}
