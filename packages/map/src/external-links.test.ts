import { describe, expect, it } from "vitest";

import { externalMapLinks } from "./external-links";

describe("externalMapLinks", () => {
  it("builds geo, Google and Apple links with an encoded label", () => {
    const links = externalMapLinks({
      position: { lat: -1.236, lng: -48.558 },
      label: "Praia do Farol & Bar",
    });
    expect(links).toEqual({
      geo: "geo:-1.236,-48.558?q=-1.236%2C-48.558(Praia%20do%20Farol%20%26%20Bar)",
      google:
        "https://www.google.com/maps/search/?api=1&query=-1.236%2C-48.558",
      apple:
        "https://maps.apple.com/?ll=-1.236%2C-48.558&q=Praia%20do%20Farol%20%26%20Bar",
    });
  });

  it("encodes the parentheses of a label in the geo and apple links", () => {
    const links = externalMapLinks({
      position: { lat: -1.2, lng: -48.5 },
      label: "Praia Funda (norte)",
    });
    expect(links.geo).toBe(
      "geo:-1.2,-48.5?q=-1.2%2C-48.5(Praia%20Funda%20%28norte%29)",
    );
    expect(links.apple).toBe(
      "https://maps.apple.com/?ll=-1.2%2C-48.5&q=Praia%20Funda%20%28norte%29",
    );
  });

  it("omits the label when none is given", () => {
    const links = externalMapLinks({ position: { lat: 0, lng: 0 } });
    expect(links.geo).toBe("geo:0,0?q=0%2C0");
    expect(links.apple).toBe("https://maps.apple.com/?ll=0%2C0");
  });

  it("rejects an invalid coordinate instead of building a link", () => {
    expect(() => externalMapLinks({ position: { lat: 120, lng: 0 } })).toThrow(
      /latitude|lat/i,
    );
  });
});
