/** Stand-in: ignores the environment until the next commit. */
export function testTimeoutFrom(
  _env: Record<string, string | undefined>,
  base: number,
): number {
  return base;
}
