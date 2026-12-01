import { describe, expect, it } from "vitest";

import { listRowPressableLabel } from "./listRowLabel";

describe("listRowPressableLabel", () => {
  it("lets the children compose the name by default", () => {
    expect(listRowPressableLabel({})).toBeUndefined();
  });

  it("does not build a row label from slot labels", () => {
    expect(
      listRowPressableLabel({
        title: "Praia do Farol",
        description: "Lighthouse beach",
        trailingAccessibilityLabel: "Verified",
        belowAccessibilityLabel: "Translated",
      }),
    ).toBeUndefined();
  });

  it("preserves a caller-provided label, including an empty label", () => {
    expect(
      listRowPressableLabel({ accessibilityLabel: "Open Praia do Farol" }),
    ).toBe("Open Praia do Farol");
    expect(listRowPressableLabel({ accessibilityLabel: "" })).toBe("");
  });
});
