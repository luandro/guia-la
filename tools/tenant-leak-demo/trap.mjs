// The demo's verdict (07-12): a trap fires only when a FAIL record names the
// exact case. The verbose reporter also prints a passing case's name (with a
// check mark), so a bare substring match would accept an unrelated failure.

/**
 * True when `output` holds a failure record for exactly `trap`. A record is a
 * line starting with FAIL; the case title is its last " > " segment.
 */
export function trapFired(output, trap) {
  return String(output)
    .split("\n")
    .some((line) => {
      const text = line.trim();
      if (!text.startsWith("FAIL")) return false;
      const title = text.split(" > ").at(-1) ?? "";
      return title === trap;
    });
}
