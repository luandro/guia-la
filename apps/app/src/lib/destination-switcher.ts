import cotijuba from "../../../../destinations/cotijuba/destination";
import serra from "../../../../destinations/serra/destination";

import { destinationForVariant, type DestinationKey } from "../config/env";

export const DESTINATION_STORAGE_KEY = "guia.la.destination";

type DestinationStorage = Pick<Storage, "getItem" | "setItem">;

const destinations = { cotijuba, serra };

export const browserDestinationStorage: DestinationStorage = {
  getItem: (key) => window.localStorage.getItem(key),
  setItem: (key, value) => window.localStorage.setItem(key, value),
};

function isDestination(value: string | null): value is DestinationKey {
  return value === "cotijuba" || value === "serra";
}

export function selectDestinationWidgets<T>(
  destination: DestinationKey,
  registry: Readonly<Record<string, T>>,
): Readonly<Record<string, T>> {
  const ids = new Set<string>(destinations[destination].widgets);
  return Object.fromEntries(
    Object.entries(registry).filter(([id]) => ids.has(id)),
  );
}

export function destinationTheme(destination: DestinationKey): DestinationKey {
  return destination;
}

export function saveDestination(
  storage: DestinationStorage,
  destination: DestinationKey,
): void {
  try {
    storage.setItem(DESTINATION_STORAGE_KEY, destination);
  } catch {
    // The picker still works when the browser blocks storage.
  }
}

export function initialDestination(
  storage: DestinationStorage,
  search: string,
): DestinationKey {
  const requested = new URLSearchParams(search).get("d");
  if (isDestination(requested)) return requested;

  try {
    const saved = storage.getItem(DESTINATION_STORAGE_KEY);
    if (isDestination(saved)) return saved;
  } catch {
    // Use the flagship default when the browser blocks storage.
  }

  return destinationForVariant("flagship");
}
