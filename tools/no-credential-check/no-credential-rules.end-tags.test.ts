import { describe, expect, it } from "vitest";

import { findCredentialPrompts } from "./no-credential-rules.mjs";

// A browser closes a script or style at "</script" followed by whitespace, "/"
// or ">", whatever comes before the ">". Missing such an end tag blanks the
// visible page up to the next one and hides a real prompt.
const rules = (html: string) => findCredentialPrompts(html).map((f) => f.rule);

describe("end tags with trailing junk", () => {
  it.each([
    ["script", "</script\t\n bar>"],
    ["script", "</script/>"],
    ["style", "</style bar>"],
  ])("keeps the page visible after a %s closed by %j", (tag, end) => {
    const html = `<${tag}>x${end}<p>Sign in</p><${tag}>y</${tag}>`;
    expect(rules(html)).toEqual(["login-prompt"]);
  });

  it("keeps the page visible after a comment closed by --!>", () => {
    expect(rules("<!-- a --!><p>Sign in</p><!-- b -->")).toEqual([
      "login-prompt",
    ]);
  });

  it("does not treat </scripts> as the end of a script", () => {
    expect(rules("<script>'</scripts>'; 'Sign in'</script>")).toEqual([]);
  });
});
