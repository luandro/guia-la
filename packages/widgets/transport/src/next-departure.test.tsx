// @vitest-environment happy-dom
// The next-departure card (08-3b) renders the server's answer as it is: the
// day label, local time and "no boats today" all come from the payload, never
// from the device clock (legacy #64).
import { renderWithTheme } from "@guia-la/testing/render";
import { NextDepartureCard } from "@guia-la/widgets-transport";
import { afterEach, describe, expect, it } from "vitest";

import en from "../locales/en.json";
import ptBR from "../locales/pt-BR.json";
import type { Translate } from "./format";
import {
  nextExpired,
  nextInvalid,
  nextLaterService,
  nextNone,
  nextToday,
  nextTomorrow,
} from "./samples";

/** A catalog-backed t with i18next's {{name}} interpolation. */
const tFor =
  (catalog: unknown): Translate =>
  (key, options = {}) => {
    const value = key
      .split(".")
      .reduce<unknown>(
        (node, part) =>
          node && typeof node === "object"
            ? (node as Record<string, unknown>)[part]
            : undefined,
        catalog,
      );
    if (typeof value !== "string") throw new Error("missing key " + key);
    return value.replace(/\{\{(\w+)\}\}/g, (_m, name: string) =>
      String(options[name]),
    );
  };

let view: ReturnType<typeof renderWithTheme> | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
});
const text = (
  data: Parameters<typeof NextDepartureCard>[0]["data"],
  catalog: unknown = en,
  locale = "en",
) => {
  view = renderWithTheme(
    <NextDepartureCard data={data} t={tFor(catalog)} locale={locale} />,
  );
  return view.container.textContent ?? "";
};

describe("NextDepartureCard", () => {
  it("names today's next boat with route, operator and provenance", () => {
    const s = text(nextToday);
    expect(s).toContain("Next boat");
    expect(s).toContain("Today");
    expect(s).toContain("14:00");
    expect(s).toContain("Synthetic Pier A → Synthetic Pier B");
    expect(s).toContain("Operated by Synthetic River Line");
    expect(s).toContain(
      "Source: Synthetic River Line timetable · checked Nov 1, 2026",
    );
    expect(s).not.toContain("No more boats today");
  });

  it("lists the following boats with the server's day labels", () => {
    const s = text(nextToday);
    expect(s).toContain("Later");
    expect(s).toContain("Tomorrow");
    expect(s).toContain("07:30");
    expect(s).toContain("Tue, Dec 8");
  });

  it("shows each following boat's own source and checked date", () => {
    const [first, second, third] = nextToday.departures;
    if (!first || !second || !third) throw new Error("sample changed");
    const s = text({
      ...nextToday,
      departures: [
        first,
        {
          ...second,
          source: "Synthetic Ferry Co. timetable",
          checked_at: "2026-11-20T12:00:00.000Z",
        },
        third,
      ],
    });
    expect(s).toContain(
      "Source: Synthetic Ferry Co. timetable · checked Nov 20, 2026",
    );
    // The first and third boats keep their own line.
    expect(
      s.split("Source: Synthetic River Line timetable · checked Nov 1, 2026")
        .length - 1,
    ).toBe(2);
  });

  it("never labels tomorrow's first boat as today's", () => {
    const s = text(nextTomorrow);
    expect(s).toContain("No more boats today");
    expect(s).toContain("Tomorrow");
    expect(s).not.toContain("Today");
  });

  it("with no boat listed, names the next day with service", () => {
    const s = text(nextLaterService);
    expect(s).toContain("No more boats today");
    expect(s).toContain("Next service: Tue, Jan 5");
  });

  it("with nothing scheduled says so, with no time shown", () => {
    const s = text(nextNone);
    expect(s).toContain("No boats scheduled in the coming days");
    expect(s).not.toMatch(/\d\d:\d\d/);
  });

  it("an expired timetable says when it ended and shows no boat", () => {
    const s = text(nextExpired);
    expect(s).toContain("This timetable ended on Thu, Dec 31");
    expect(s).not.toMatch(/\d\d:\d\d/);
  });

  it("an invalid timetable is an honest unavailable state", () => {
    const s = text(nextInvalid);
    expect(s).toContain("The timetable can't be shown right now");
    expect(s).not.toMatch(/\d\d:\d\d/);
  });

  it("without provenance in the payload shows no source line", () => {
    const plain = {
      ...nextToday,
      departures: nextToday.departures.map((d) => {
        const plainDeparture: Record<string, unknown> = { ...d };
        for (const key of ["source", "source_url", "checked_at", "license"]) {
          delete plainDeparture[key];
        }
        return plainDeparture as Omit<
          typeof d,
          "source" | "source_url" | "checked_at" | "license"
        >;
      }),
    };
    const s = text(plain);
    expect(s).toContain("14:00");
    expect(s).not.toContain("Source:");
  });

  it("speaks the visitor's locale", () => {
    const s = text(nextTomorrow, ptBR, "pt-BR");
    expect(s).toContain("Amanhã");
    expect(s).toContain("Não há mais barcos hoje");
  });
});
