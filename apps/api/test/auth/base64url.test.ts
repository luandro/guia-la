import { describe, expect, it } from "vitest";

import { decodeBase64Url, encodeBase64Url } from "../../src/auth/base64url";

/** Deterministic pseudo-random bytes (xorshift), so a run is repeatable. */
function bytesOf(length: number): Uint8Array {
  const out = new Uint8Array(length);
  let state = 0x9e3779b9;
  for (let i = 0; i < length; i++) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    out[i] = state & 0xff;
  }
  return out;
}

describe("base64url codec", () => {
  it("round-trips every length and matches Node's base64url", () => {
    for (let length = 0; length <= 130; length++) {
      const bytes = bytesOf(length);
      const segment = encodeBase64Url(bytes);
      expect(segment, `len ${length}`).toBe(
        Buffer.from(bytes).toString("base64url"),
      );
      expect([...(decodeBase64Url(segment) ?? [])], `len ${length}`).toEqual([
        ...bytes,
      ]);
    }
  });

  it.each([
    ["AA", [0]],
    ["AAA", [0, 0]],
    ["AQ", [1]],
    ["AQI", [1, 2]],
    ["AQID", [1, 2, 3]],
    ["-A", [248]],
    ["-_8", [251, 255]],
    ["____", [255, 255, 255]],
  ])("decodes %j by hand", (segment, expected) => {
    expect([...(decodeBase64Url(segment) ?? [])]).toEqual(expected);
    expect(encodeBase64Url(Uint8Array.from(expected))).toBe(segment);
  });

  it.each([
    ["an empty segment", ""],
    ["a length of 1 mod 4", "A"],
    ["a length of 5", "AAAAA"],
    ["padding", "AQ=="],
    ["one padding character", "AA="],
    ["a non-zero trailing nibble", "AB"],
    ["another non-zero trailing nibble", "AAB"],
    ["another non-zero trailing nibble", "--"],
    ["six characters with stray bits", "______"],
    ["a space", "AQ A"],
    ["a newline", "AQ\n"],
    ["the standard alphabet's +", "AQ+"],
    ["the standard alphabet's /", "AQ/"],
    ["a dot", "AQ.D"],
    ["a non-ASCII character", "AQé"],
    ["a JWT, not a segment", "a.b.c"],
  ])("rejects %s", (_name, segment) => {
    expect(decodeBase64Url(segment)).toBeNull();
  });

  it("rejects any segment whose last character carries stray bits", () => {
    // One byte is two characters; only every fourth last character is canonical.
    const canonical = encodeBase64Url(Uint8Array.of(200));
    expect(canonical).toBe("yA");
    expect(decodeBase64Url("yA")).toEqual(Uint8Array.of(200));
    for (const last of ["B", "C", "D", "y", "z", "0", "1", "_"]) {
      expect(decodeBase64Url("y" + last), last).toBeNull();
    }
  });
});
