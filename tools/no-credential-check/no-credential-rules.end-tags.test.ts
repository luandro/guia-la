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

// Blanking follows the HTML tokenizer: what a browser shows stays checked, and
// what it never shows stays blanked.
const shown = "<p>Sign in</p>";

describe("comments", () => {
  it.each(["<!-->", "<!--->"])("closes %s at once", (comment) => {
    expect(rules(`${comment}${shown}<!-- b -->`)).toEqual(["login-prompt"]);
  });

  it("runs an unterminated comment to the end of the file", () => {
    expect(rules(`<p>ok</p><!-- ${shown}`)).toEqual([]);
  });

  it.each(["<!x <!-->", "<?x <!-->", "</ <!-->"])(
    "opens no comment inside the bogus comment %s",
    (bogus) => {
      expect(rules(`${bogus}${shown}<!-- b -->`)).toEqual(["login-prompt"]);
    },
  );
});

describe("markup inside tags and text-only elements", () => {
  it.each([
    '<div title="<!--">',
    "<div data-x='<script>'>",
    '<div data-x = "<style>">',
    '</div data-x="<!--">',
  ])("opens nothing from a quoted value in %s", (tag) => {
    const html = `${tag}${shown}<!-- b --><script></script><style></style>`;
    expect(rules(html)).toEqual(["login-prompt"]);
  });

  it.each(["textarea", "title"])("opens no comment inside <%s>", (name) => {
    const html = `<${name}><!--</${name}>${shown}<!-- b -->`;
    expect(rules(html)).toEqual(["login-prompt"]);
  });
});

describe("script and style boundaries", () => {
  it.each(["script-x", "style-x", "script\xa0", "style\x0b"])(
    "does not treat <%j> as raw text",
    (name) => {
      const html = `<${name}>${shown}<script></script><style></style>`;
      expect(rules(html)).toEqual(["login-prompt"]);
    },
  );

  it.each(["\xa0", "\x0b"])(
    "does not end a script at </script followed by %j",
    (space) => {
      const html = `<script>x</script${space}>'Sign in'</script>`;
      expect(rules(html)).toEqual([]);
    },
  );

  it("consumes the end tag quote-aware", () => {
    expect(rules('<script></SCRIPT data-x=">Sign in">')).toEqual([]);
  });

  it("starts raw text after the quote-aware start tag", () => {
    expect(rules(`<script data-x="</script>">'Sign in'</script>`)).toEqual([]);
  });

  it.each(["script", "style"])(
    "runs an unterminated <%s> to the end of the file",
    (name) => {
      expect(rules(`<${name}>${shown}`)).toEqual([]);
    },
  );

  it("keeps line numbers across blanked spans", () => {
    const html = `<!--\n\n-->\n<script>\n</script\n>\n${shown}`;
    expect(findCredentialPrompts(html).map((f) => f.line)).toEqual([7]);
  });
});

describe("hostile input stays fast", () => {
  it.each([
    ["repeated script pairs", "<script></script ".repeat(20000)],
    // Small on purpose: a cubic matcher still finishes, only far too late.
    [
      "unclosed script starts and ends",
      "<script".repeat(1500) + "</script ".repeat(1500),
    ],
    ["unclosed script start tags", "<script ".repeat(20000)],
    ["unclosed comment starts", "<!--".repeat(50000)],
    ["unclosed end tags", "</a ".repeat(50000)],
    ["unclosed declarations", "<!x ".repeat(50000)],
    ["unclosed processing instructions", "<?x ".repeat(50000)],
  ])(
    "finishes well under 2 s: %s",
    (_name, html) => {
      const started = performance.now();
      findCredentialPrompts(html);
      expect(performance.now() - started).toBeLessThan(2000);
    },
    120_000,
  );
});

describe("foreign content", () => {
  it.each([
    "<svg><style/><rect/></svg>",
    "<svg><script/></svg>",
    "<svg><style />",
    "<math><style/><mi>x</mi></math>",
    "<math><script/></math>",
    "<svg><svg></svg><style/></svg>",
  ])("gives a self-closed element no body in %s", (markup) => {
    expect(rules(markup + shown)).toEqual(["login-prompt"]);
  });

  it.each([
    "<style/>",
    "<svg></svg><style/>",
    "<math></math><script/>",
    "<svg/><style/>",
    "<svg><svg></svg></svg><style/>",
    "<svg><foreignObject><style/></foreignObject></svg>",
  ])("opens raw text for a self-closed element in HTML: %s", (markup) => {
    expect(rules(markup + shown)).toEqual([]);
  });

  it.each(["<svg><style a=b/>", "<svg><style>"])(
    "still blanks the body of %s",
    (open) => {
      expect(
        rules(`${open}.x::after{content:'Sign in'}</style></svg>`),
      ).toEqual([]);
    },
  );

  it.each([
    "<svg><style></svg>",
    "<math><script></math>",
    "<svg><style>",
    "<svg><style><!-- </style> -->",
    "<svg><![CDATA[><!--]]></svg>",
    "<svg><iframe/></svg>",
    "<svg><textarea></textarea><style/></svg>",
    "<svg><foreignObject></svg></foreignObject><style/></svg>",
  ])("hides no visible text after %s", (markup) => {
    expect(rules(`${markup}${shown}<!-- b -->`)).toEqual(["login-prompt"]);
  });
});

describe("elements whose content is never rendered", () => {
  it.each(["iframe", "noembed", "noframes"])("blanks <%s> content", (name) => {
    const hidden = `<${name}><script>x='Sign in'</script><p>Sign in</p></${name}>`;
    expect(rules(hidden)).toEqual([]);
    expect(rules(hidden + shown)).toEqual(["login-prompt"]);
  });
});

describe("labels on unrendered elements", () => {
  it.each(["title", "aria-label"])("checks an <iframe> %s", (attr) => {
    const html = `<iframe ${attr}="Sign in" src="/x"></iframe>`;
    expect(rules(html)).toEqual(["login-prompt"]);
  });
});

describe("breakout tags leave foreign content", () => {
  it.each(["<p>a</p>", "<div>", '<font color="red">'])(
    "reads a script after %s as raw text again",
    (tag) => {
      const html = `<svg><path/>${tag}<script>var a="<!--";</script>${shown}`;
      expect(rules(html)).toEqual(["login-prompt"]);
    },
  );
});

describe("MathML annotation-xml with an HTML encoding", () => {
  it.each(["text/html", "application/xhtml+xml"])(
    "reads a script as raw text under encoding %s",
    (encoding) => {
      const html = `<math><annotation-xml encoding="${encoding}"><script>t="<p>Sign in</p>";</script></annotation-xml></math>`;
      expect(rules(html)).toEqual([]);
    },
  );
});

describe("MathML annotation-xml with an encoded encoding value", () => {
  it("decodes character references before comparing", () => {
    const html = `<math><annotation-xml encoding="text&#47;html"><script>t="<p>Sign in</p>";</script></annotation-xml></math>`;
    expect(rules(html)).toEqual([]);
  });
});

describe("a <font> without color, face or size", () => {
  it("stays in svg, so a stylesheet holding it stays blanked", () => {
    const html =
      '<svg><style>.a::after { content: "<font>Sign in</font>"; }</style></svg>';
    expect(rules(html)).toEqual([]);
  });
});

describe("a nested svg inside an svg stylesheet", () => {
  it("ends blanking only at the end tag of the outer svg", () => {
    const html =
      '<svg><style>a{background:url("data:image/svg+xml,<svg></svg>")} [aria-label="Sign in"]{fill:red}</style></svg>' +
      shown;
    expect(rules(html)).toEqual(["login-prompt"]);
  });
});
