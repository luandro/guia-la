import { describe, expect, it } from "vitest";

import { listRowPressableLabel } from "./listRowLabel";

describe("listRowPressableLabel", () => {
  const row = {
    title: "Praia do Farol",
    description: "Lighthouse beach",
    trailingAccessibilityLabel: "Verified",
  };

  it.each(["web", "ios", "android"])("lets a caller label win on %s", (os) => {
    expect(
      listRowPressableLabel({ ...row, os, accessibilityLabel: "Open" }),
    ).toBe("Open");
  });

  it("treats an empty caller label as unset", () => {
    expect(
      listRowPressableLabel({ ...row, os: "web", accessibilityLabel: "" }),
    ).toBeUndefined();
    expect(
      listRowPressableLabel({ ...row, os: "ios", accessibilityLabel: "" }),
    ).toBe("Praia do Farol Lighthouse beach Verified");
  });

  it("never builds a web label", () => {
    expect(listRowPressableLabel({ ...row, os: "web" })).toBeUndefined();
  });

  it.each(["ios", "android"])(
    "builds a native label on %s only for a trailing label",
    (os) => {
      expect(listRowPressableLabel({ ...row, os })).toBe(
        "Praia do Farol Lighthouse beach Verified",
      );
      expect(
        listRowPressableLabel({
          ...row,
          os,
          trailingAccessibilityLabel: undefined,
        }),
      ).toBeUndefined();
      expect(
        listRowPressableLabel({ ...row, os, trailingAccessibilityLabel: "" }),
      ).toBeUndefined();
      expect(
        listRowPressableLabel({
          title: row.title,
          os,
          trailingAccessibilityLabel: "Verified",
        }),
      ).toBe("Praia do Farol Verified");
    },
  );
});
