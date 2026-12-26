// @vitest-environment happy-dom
import { renderWithTheme } from "@guia-la/testing/render";
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { SaveOffline } from "./save-offline-button";

const offline = vi.hoisted(() => ({
  canSaveOffline: vi.fn(() => true),
  readSavedCopy: vi.fn(async (): Promise<{ at: string } | null> => null),
  saveForOffline: vi.fn(),
}));
vi.mock("./save-offline", () => offline);

let screen: ReturnType<typeof renderWithTheme>;
beforeEach(() => vi.resetAllMocks());
afterEach(() => screen.unmount());

async function open() {
  await act(async () => {
    screen = renderWithTheme(
      <SaveOffline
        locale="en"
        bounds={{ west: 0, south: 0, east: 1, north: 1 }}
        t={(key, options) =>
          [key.split(".").at(-1), ...Object.values(options ?? {})].join(" ")
        }
      />,
    );
  });
}
const text = () => screen.container.textContent;
const press = () =>
  act(async () =>
    screen.container.querySelector<HTMLElement>('[role="button"]')!.click(),
  );

it("shows nothing where a copy cannot be kept", async () => {
  offline.canSaveOffline.mockReturnValue(false);
  await open();
  expect(text()).toBe("");
});

it("downloads only when pressed, and shows how far it is", async () => {
  offline.canSaveOffline.mockReturnValue(true);
  offline.readSavedCopy.mockResolvedValue(null);
  let finish: (copy: { at: string }) => void = () => {};
  offline.saveForOffline.mockImplementation(
    ({ onProgress }: { onProgress: (done: number) => void }) => {
      onProgress(0.426);
      return new Promise((resolve) => (finish = resolve));
    },
  );
  await open();
  expect(text()).toBe("savesaveHint");
  expect(offline.saveForOffline).not.toHaveBeenCalled();
  await press();
  expect(text()).toContain("saving 42");
  await act(async () => finish({ at: "2026-12-25T15:00:00.000Z" }));
  expect(text()).toBe("saveAgainsaved December 25, 2026");
});

it("remembers an earlier save", async () => {
  offline.canSaveOffline.mockReturnValue(true);
  offline.readSavedCopy.mockResolvedValue({ at: "2026-12-20T15:00:00.000Z" });
  await open();
  expect(text()).toBe("saveAgainsaved December 20, 2026");
});

it("says so when the save stops, and offers it again", async () => {
  offline.canSaveOffline.mockReturnValue(true);
  offline.readSavedCopy.mockResolvedValue(null);
  offline.saveForOffline.mockRejectedValue(new Error("no signal"));
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  await open();
  await press();
  expect(text()).toBe("savesaveError");
  expect(warn).toHaveBeenCalled();
});
