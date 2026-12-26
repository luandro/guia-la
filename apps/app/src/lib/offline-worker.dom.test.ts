// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";

/**
 * Failure class served: a visitor reads one page with signal, and later finds
 * the boat times missing because that screen was never opened.
 */
const read = vi.hoisted(() => ({
  hasApi: vi.fn(() => true),
  readBoatSchedules: vi.fn(async () => []),
  readTides: vi.fn(async () => ({})),
  listLocalServices: vi.fn(async (_locale: string) => []),
}));
vi.mock("@/data/api", () => read);

let worker: EventTarget & { controller: object | null };
const postMessage = vi.fn();

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  worker = Object.assign(new EventTarget(), {
    register: vi.fn(async () => ({})),
    ready: Promise.resolve({ active: { postMessage } }),
    controller: null as object | null,
  });
  Object.defineProperty(navigator, "serviceWorker", {
    value: worker,
    configurable: true,
  });
});
afterEach(() => {
  Reflect.deleteProperty(navigator, "serviceWorker");
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 5));
const keep = async (locale: "en" | "pt-BR") => {
  const { keepPagesOffline } = await import("./offline-worker");
  keepPagesOffline(locale);
  await settle();
};
const takeOver = async () => {
  worker.controller = {};
  worker.dispatchEvent(new Event("controllerchange"));
  await settle();
};

it("asks for the boats, tides and services once the worker can keep them", async () => {
  await keep("pt-BR");
  expect(postMessage).toHaveBeenCalledWith({
    type: "save-pages",
    locale: "pt-BR",
  });
  expect(read.readBoatSchedules).not.toHaveBeenCalled();
  await takeOver();
  expect(read.readBoatSchedules).toHaveBeenCalledTimes(1);
  expect(read.readTides).toHaveBeenCalledTimes(1);
  expect(read.listLocalServices).toHaveBeenCalledWith("pt-BR");
});

it("asks once for each language, however many screens are opened", async () => {
  worker.controller = {};
  await keep("en");
  await keep("en");
  expect(read.listLocalServices).toHaveBeenCalledTimes(1);
});

it("asks for nothing in a build without the API, and survives a failure", async () => {
  worker.controller = {};
  read.hasApi.mockReturnValueOnce(false);
  await keep("en");
  expect(read.readTides).not.toHaveBeenCalled();
  read.readTides.mockRejectedValueOnce(new Error("busy"));
  await keep("pt-BR");
  expect(read.listLocalServices).toHaveBeenCalledWith("pt-BR");
});

it("keeps the photos the first page showed before the worker was there", async () => {
  const fetched = vi.fn(
    async (_url: string, _init?: RequestInit) => new Response(),
  );
  vi.stubGlobal("fetch", fetched);
  document.body.innerHTML =
    '<img src="/photos/praia.jpg"><img src="/photos/below.jpg" loading="lazy"><img src="/assets/logo.png">';
  // The browser has not loaded the lazy one yet: nobody has seen it.
  for (const image of document.querySelectorAll("img:not([loading])")) {
    Object.defineProperty(image, "naturalWidth", { value: 1600 });
  }
  await keep("en");
  expect(fetched).not.toHaveBeenCalled();
  await takeOver();
  expect(fetched.mock.calls.map(([url]) => new URL(url).pathname)).toEqual([
    "/photos/praia.jpg",
  ]);
  // One that was on its way arrives later, and is kept too, once.
  const below = document.querySelector('[src="/photos/below.jpg"]')!;
  below.dispatchEvent(new Event("load"));
  below.dispatchEvent(new Event("load"));
  expect(fetched.mock.calls.map(([url]) => new URL(url).pathname)).toEqual([
    "/photos/praia.jpg",
    "/photos/below.jpg",
  ]);
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

it("asks again on a later screen when the signal failed the first time", async () => {
  worker.controller = {};
  read.readBoatSchedules.mockRejectedValueOnce(new Error("no signal"));
  await keep("en");
  await keep("en");
  expect(read.readBoatSchedules).toHaveBeenCalledTimes(2);
  await keep("en");
  expect(read.readBoatSchedules).toHaveBeenCalledTimes(2);
});
