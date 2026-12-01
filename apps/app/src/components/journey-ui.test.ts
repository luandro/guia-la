import { createRequire } from "node:module";

import { describe, expect, it, vi } from "vitest";

// Render the real UI primitives through react-native-web; Vitest cannot parse
// react-native's Flow sources in its Node environment.
vi.mock("react-native", async () => {
  const req = createRequire(import.meta.url);
  return req("react-native-web");
});
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const req = createRequire(import.meta.url);
const React = req("react");
const { renderToStaticMarkup } = req("react-dom/server");
const { EmptyView, ErrorView } = await import("./journey-ui");

describe("journey state headings", () => {
  it("renders exactly one h1 for the empty state", () => {
    const html = renderToStaticMarkup(React.createElement(EmptyView));
    expect(html.match(/<h1\b/g) ?? []).toHaveLength(1);
    expect(html).toContain("places.empty");
  });

  it("renders exactly one h1 for the error state", () => {
    const html = renderToStaticMarkup(
      React.createElement(ErrorView, {
        error: { kind: "timeout" },
        retry: () => {},
      }),
    );
    expect(html.match(/<h1\b/g) ?? []).toHaveLength(1);
    expect(html).toContain("places.errorTitle");
  });
});
