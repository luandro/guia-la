import { describe, expect, it } from "vitest";

import { listRowPressableLabel } from "./listRowLabel";

describe("listRowPressableLabel", () => {
  it.each(["web", "ios", "android"])("lets a caller label win on %s", (os) => {
    const row = {
      os,
      title: "Beach",
      trailingAccessibilityLabel: "Verified",
      accessibilityLabel: "Open",
    };
    expect(listRowPressableLabel(row)).toBe("Open");
  });

  it.each(["web", "ios", "android"])(
    "treats an empty caller label as unset on %s",
    (os) => {
      const row = {
        os,
        title: "Beach",
        trailingAccessibilityLabel: "Verified",
        accessibilityLabel: "",
      };
      expect(listRowPressableLabel(row)).toBeUndefined();
    },
  );

  it.each(["web", "ios", "android"])(
    "does not build a row name from slot labels on %s",
    (os) => {
      const row = {
        os,
        title: "Beach",
        accessibilityLabel: undefined,
        description: "Coast",
        trailingAccessibilityLabel: "Verified",
      };
      expect(listRowPressableLabel(row)).toBeUndefined();
    },
  );
});
