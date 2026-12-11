import { describe, expect, it } from "vitest";

import { readAccessConfig } from "../../src/auth/access-config";
import { AUDIENCE, BINDINGS, CERTS_URL, ISSUER } from "./keys.test-helper";

const read = (bindings: unknown) => readAccessConfig(bindings as never);

describe("readAccessConfig", () => {
  it("reads both bindings, frozen, and derives the certs URL", () => {
    const config = read(BINDINGS);
    expect(config).toEqual({
      issuer: ISSUER,
      audience: AUDIENCE,
      certsUrl: CERTS_URL,
    });
    expect(Object.isFrozen(config)).toBe(true);
  });

  it("accepts an audience at both bounds and a one-label team", () => {
    for (const audience of ["a".repeat(16), "Z9".repeat(64)]) {
      expect(read({ ...BINDINGS, ACCESS_AUD: audience })?.audience).toBe(
        audience,
      );
    }
    expect(
      read({
        ...BINDINGS,
        ACCESS_TEAM_DOMAIN: "https://t.cloudflareaccess.com",
      })?.issuer,
    ).toBe("https://t.cloudflareaccess.com");
    expect(
      read({
        ...BINDINGS,
        ACCESS_TEAM_DOMAIN: "https://team-42-with-hyphens.cloudflareaccess.com",
      })?.issuer,
    ).toBe("https://team-42-with-hyphens.cloudflareaccess.com");
  });

  it.each([
    ["no bindings", {}],
    ["undefined", undefined],
    ["null", null],
    ["a non-object", "ACCESS_AUD"],
    ["a missing audience", { ACCESS_TEAM_DOMAIN: ISSUER }],
    ["a missing team domain", { ACCESS_AUD: AUDIENCE }],
    [
      "a non-string team domain",
      { ACCESS_TEAM_DOMAIN: 42, ACCESS_AUD: AUDIENCE },
    ],
    ["a non-string audience", { ACCESS_TEAM_DOMAIN: ISSUER, ACCESS_AUD: 42 }],
    [
      "a team name instead of the origin",
      { ACCESS_TEAM_DOMAIN: "guia-la-tests", ACCESS_AUD: AUDIENCE },
    ],
    [
      "a trailing slash",
      { ACCESS_TEAM_DOMAIN: ISSUER + "/", ACCESS_AUD: AUDIENCE },
    ],
    [
      "plain http",
      {
        ACCESS_TEAM_DOMAIN: "http://guia-la-tests.cloudflareaccess.com",
        ACCESS_AUD: AUDIENCE,
      },
    ],
    [
      "a path",
      {
        ACCESS_TEAM_DOMAIN: ISSUER + "/cdn-cgi/access/certs",
        ACCESS_AUD: AUDIENCE,
      },
    ],
    ["a port", { ACCESS_TEAM_DOMAIN: ISSUER + ":443", ACCESS_AUD: AUDIENCE }],
    [
      "an uppercase host",
      {
        ACCESS_TEAM_DOMAIN: "https://GuiA-La-Tests.cloudflareaccess.com",
        ACCESS_AUD: AUDIENCE,
      },
    ],
    [
      "a dot in the team name",
      {
        ACCESS_TEAM_DOMAIN: "https://a.b.cloudflareaccess.com",
        ACCESS_AUD: AUDIENCE,
      },
    ],
    [
      "an empty team name",
      {
        ACCESS_TEAM_DOMAIN: "https://.cloudflareaccess.com",
        ACCESS_AUD: AUDIENCE,
      },
    ],
    [
      "an underscore in the team name",
      {
        ACCESS_TEAM_DOMAIN: "https://guia_la.cloudflareaccess.com",
        ACCESS_AUD: AUDIENCE,
      },
    ],
    [
      "user info",
      {
        ACCESS_TEAM_DOMAIN: "https://x@guia-la-tests.cloudflareaccess.com",
        ACCESS_AUD: AUDIENCE,
      },
    ],
    ["a query", { ACCESS_TEAM_DOMAIN: ISSUER + "?a=b", ACCESS_AUD: AUDIENCE }],
    [
      "another domain",
      {
        ACCESS_TEAM_DOMAIN: "https://guia-la-tests.example.com",
        ACCESS_AUD: AUDIENCE,
      },
    ],
    [
      "a suffix attack",
      {
        ACCESS_TEAM_DOMAIN:
          "https://guia-la-tests.cloudflareaccess.com.evil.example",
        ACCESS_AUD: AUDIENCE,
      },
    ],
    [
      "a missing dot before the domain",
      {
        ACCESS_TEAM_DOMAIN: "https://guia-la-testscloudflareaccess.com",
        ACCESS_AUD: AUDIENCE,
      },
    ],
    [
      "surrounding whitespace",
      { ACCESS_TEAM_DOMAIN: " " + ISSUER, ACCESS_AUD: AUDIENCE },
    ],
    ["an empty audience", { ACCESS_TEAM_DOMAIN: ISSUER, ACCESS_AUD: "" }],
    [
      "a 15-character audience",
      { ACCESS_TEAM_DOMAIN: ISSUER, ACCESS_AUD: "a".repeat(15) },
    ],
    [
      "a 129-character audience",
      { ACCESS_TEAM_DOMAIN: ISSUER, ACCESS_AUD: "a".repeat(129) },
    ],
    [
      "an audience with a hyphen",
      { ACCESS_TEAM_DOMAIN: ISSUER, ACCESS_AUD: "a".repeat(20) + "-b" },
    ],
    [
      "an audience with an underscore",
      { ACCESS_TEAM_DOMAIN: ISSUER, ACCESS_AUD: "a".repeat(20) + "_b" },
    ],
    [
      "an audience with padding",
      { ACCESS_TEAM_DOMAIN: ISSUER, ACCESS_AUD: "a".repeat(20) + "=" },
    ],
    [
      "an audience with whitespace",
      { ACCESS_TEAM_DOMAIN: ISSUER, ACCESS_AUD: "a".repeat(20) + " " },
    ],
  ])("fails closed for %s", (_name, bindings) => {
    expect(read(bindings)).toBeNull();
  });

  it("reads nothing but the two Access bindings", () => {
    const seen: string[] = [];
    const probe = new Proxy(
      { ACCESS_TEAM_DOMAIN: ISSUER, ACCESS_AUD: AUDIENCE },
      {
        get(target, key) {
          seen.push(String(key));
          return Reflect.get(target, key);
        },
      },
    );
    expect(read(probe)).not.toBeNull();
    expect([...new Set(seen)].sort()).toEqual([
      "ACCESS_AUD",
      "ACCESS_TEAM_DOMAIN",
    ]);
  });
});
