/**
 * Text that carries nothing: empty, or only whitespace, characters Unicode says
 * to show as nothing (Default_Ignorable_Code_Point, such as zero-width space
 * U+200B, soft hyphen U+00AD and variation selectors) and U+2800, the Braille
 * pattern with no dots, which is in neither set. `trim()` leaves the ignorable
 * ones and U+2800 in place, and the whitespace U+0085 too. The category Cf
 * would be too wide: it also holds signs that do show, such as U+06DD, Arabic
 * end of ayah. SQLite's own trim() strips spaces only, so a column CHECK is
 * the weaker backstop, never this rule's replacement.
 *
 * A pattern so that a schema can carry the same rule into OpenAPI. It needs the
 * u flag, which JSON Schema asks of a validator too.
 */
export const BLANK_TEXT =
  /^[\p{White_Space}\p{Default_Ignorable_Code_Point}\u2800]*$/u;

export function isBlank(value: string): boolean {
  return BLANK_TEXT.test(value);
}
