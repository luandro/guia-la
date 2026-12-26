import { readdirSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { CONNECTED_WIDGETS } from "./visible-widgets";

/**
 * Failure class: a widget gets its host and the places list never links it,
 * or a host is removed and the list still links a placeholder with no way
 * back. Compose finds the hosts the same way: <widget id>.tsx in this folder.
 */
describe("CONNECTED_WIDGETS", () => {
  it("names exactly the widgets with a host file", () => {
    const hosts = readdirSync(join(import.meta.dirname, "../widget-hosts"))
      .filter((file) => /^[a-z-]+\.tsx$/.test(file))
      .map((file) => file.slice(0, -".tsx".length));
    expect([...CONNECTED_WIDGETS].sort()).toEqual(hosts.sort());
  });
});
