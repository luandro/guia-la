import { describe, expect, it } from "vitest";

import { telHref } from "./tel";

describe("telHref", () => {
  it.each([
    ["+55 91 90000-0001", "tel:+5591900000001"],
    ["(91) 90000-0001", "tel:91900000001"],
    ["91.9000.0001", "tel:9190000001"],
  ])("dials %s as %s", (phone, href) => {
    expect(telHref(phone)).toBe(href);
  });

  it.each([null, undefined, "", "call me", "tel:+5591900000001", "12345"])(
    "offers no link for %j",
    (phone) => {
      expect(telHref(phone)).toBeNull();
    },
  );
});
