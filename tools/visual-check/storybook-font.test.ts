import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (path: string) => {
  const file = resolve(repoRoot, path);
  return existsSync(file) ? readFileSync(file, "utf8") : "";
};
const fontFace = (source: string) =>
  source
    .match(/@font-face\s*\{[^}]*\}/)?.[0]
    .replace(/\s+/g, "")
    .replace(";}", "}");

// Without the site's font, every story is drawn, and its baseline approved, in
// whatever font the machine has.
describe("the font of the stories", () => {
  it("is declared as on the site", () => {
    const site = fontFace(read("apps/app/src/app/+html.tsx"));

    expect(site).toContain("font-family:Manrope");
    expect(fontFace(read("apps/storybook/.storybook/preview-head.html"))).toBe(
      site,
    );
  });

  it("is served from the site's own font files", async () => {
    const { default: config } =
      await import("../../apps/storybook/.storybook/main");

    expect(config.staticDirs).toContainEqual({
      from: "../../app/public/fonts",
      to: "/fonts",
    });
  });
});
