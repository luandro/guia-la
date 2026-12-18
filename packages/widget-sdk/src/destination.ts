export function defineDestination<
  const T extends { id: string; widgets: string[] },
>(destination: T): T {
  return destination;
}
export function validateDestination(
  destination: { id: string; widgets: string[] },
  widgets: Record<string, unknown>,
): void {
  for (const id of destination.widgets) {
    if (!Object.hasOwn(widgets, id)) {
      throw new Error(
        `Destination ${destination.id} references unknown widget ${id}`,
      );
    }
  }
}
