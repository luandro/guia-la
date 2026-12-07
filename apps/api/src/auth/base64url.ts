// RED (07-5): fail-closed stub. Every segment is refused until the codec is
// built; the tests in test/auth/base64url.test.ts are its specification.
export function encodeBase64Url(bytes: Uint8Array): string {
  void bytes;
  return "";
}

export function decodeBase64Url(segment: string): Uint8Array | null {
  void segment;
  return null;
}
