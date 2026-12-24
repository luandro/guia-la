import type { WidgetFlags } from "../data/flag-fixture";

export function applyWidgetFlags<Widget>(
  registry: Readonly<Record<string, Widget>>,
  flags: WidgetFlags,
  order: readonly string[] = [],
): Readonly<Record<string, Widget>> {
  for (const id of new Set([...Object.keys(flags), ...order])) {
    if (!Object.hasOwn(registry, id)) {
      console.warn("Ignoring flag or order for unregistered widget:", id);
    }
  }

  const ids = new Set([...order, ...Object.keys(registry)]);
  return Object.fromEntries(
    [...ids]
      .filter(
        (id) =>
          Object.hasOwn(registry, id) &&
          !(Object.hasOwn(flags, id) && flags[id] === false),
      )
      .map((id) => [id, registry[id] as Widget]),
  );
}
