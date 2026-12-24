/**
 * Text that carries nothing: empty, or only whitespace and characters Unicode
 * says to show as nothing (Default_Ignorable_Code_Point, such as zero-width
 * space U+200B, soft hyphen U+00AD and variation selectors). `trim()` leaves
 * those in place, and the whitespace character U+0085 too. The category Cf
 * would be too wide: it also holds signs that do show, such as U+06DD, Arabic
 * end of ayah. SQLite's own trim() strips spaces only, so a column CHECK is
 * the weaker backstop, never this rule's replacement.
 */
export function isBlank(value: string): boolean {
  return (
    value.replace(/[\p{White_Space}\p{Default_Ignorable_Code_Point}]/gu, "") ===
    ""
  );
}
