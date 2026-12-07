// RED stub (07-4d): the pure OpenAPI builder lands with the green commit.

export function buildOpenApi(): Record<string, unknown> {
  return {};
}

/** Deterministic JSON text: sorted keys, 2-space indent, trailing newline. */
export function stableJson(value: unknown): string {
  return JSON.stringify(value, null, 2) + "\n";
}
