// A catalog-backed translate for stories and tests: nested keys and
// i18next's {{name}} interpolation, nothing else. The app uses i18next.
import type { Translate } from "./format";

export function catalogT(catalog: unknown): Translate {
  return (key, options = {}) => {
    const value = key
      .split(".")
      .reduce<unknown>(
        (node, part) =>
          node && typeof node === "object"
            ? (node as Record<string, unknown>)[part]
            : undefined,
        catalog,
      );
    if (typeof value !== "string") return key;
    return value.replace(/\{\{(\w+)\}\}/g, (_m, name: string) =>
      String(options[name]),
    );
  };
}
