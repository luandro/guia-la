/**
 * Text that carries nothing: empty, or only whitespace. `trim()` removes
 * every Unicode whitespace character (space, tab, NBSP and the rest), which
 * is the rule the API applies to a value a person typed. SQLite's own trim()
 * strips spaces only, so a column CHECK is the weaker backstop, never this
 * rule's replacement.
 */
export function isBlank(value: string): boolean {
  return value.trim() === "";
}
