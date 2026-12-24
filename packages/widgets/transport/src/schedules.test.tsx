// @vitest-environment happy-dom
// The schedule list and route detail (08-3b) render the server's timetable:
// weekdays, validity, exceptions and each listed day come from the payload,
// never from the device clock (legacy #64).
import { renderWithTheme } from "@guia-la/testing/render";
import { RouteDetail, ScheduleList } from "@guia-la/widgets-transport";
import { afterEach, describe, expect, it, vi } from "vitest";

import en from "../locales/en.json";
import de from "../locales/de.json";
import { catalogT } from "./catalog-t";
import {
  routeDetail,
  routeDetailExpired,
  scheduleList,
  scheduleListEmpty,
  scheduleListExpired,
} from "./samples";

let view: ReturnType<typeof renderWithTheme> | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
});

describe("ScheduleList", () => {
  const show = (
    data: Parameters<typeof ScheduleList>[0]["data"],
    onOpenRoute?: (id: string) => void,
  ) => {
    view = renderWithTheme(
      <ScheduleList
        data={data}
        t={catalogT(en)}
        locale="en"
        onOpenRoute={onOpenRoute}
      />,
    );
    return view.container.textContent ?? "";
  };

  it("lists each route with its schedules, weekdays and times", () => {
    const s = show(scheduleList);
    expect(s).toContain("Timetables");
    expect(s).toContain("Synthetic Pier A → Synthetic Pier B");
    expect(s).toContain("Synthetic Pier B → Synthetic Pier A");
    expect(s).toContain("Mon, Tue, Wed, Thu, Fri · 07:30, 12:30, 17:30");
    expect(s).toContain("Sat, Sun · 08:00");
  });

  it("shows validity, upcoming changes and provenance per schedule", () => {
    const s = show(scheduleList);
    expect(s).toContain("Until Thu, Dec 31");
    expect(s).toContain("Starts Fri, Jan 1");
    expect(s).toContain("Upcoming changes: 2");
    expect(s).toContain(
      "Source: Synthetic River Line timetable · checked Nov 1, 2026",
    );
  });

  it("opens a route by its id", () => {
    const open = vi.fn();
    show(scheduleList, open);
    const row = Array.from(
      view!.container.querySelectorAll('[role="button"]'),
    ).find((el) =>
      (el.textContent ?? "").includes("Synthetic Pier B → Synthetic Pier A"),
    ) as HTMLElement | undefined;
    expect(row).toBeDefined();
    row!.click();
    expect(open).toHaveBeenCalledWith("r-fedcba9876543210");
  });

  it("an empty destination is an honest empty state", () => {
    const s = show(scheduleListEmpty);
    expect(s).toContain("No timetables published yet");
    expect(s).not.toMatch(/\d\d:\d\d/);
  });

  it("an expired timetable says when it ended", () => {
    const s = show(scheduleListExpired);
    expect(s).toContain("This timetable ended on Thu, Dec 31");
    expect(s).not.toMatch(/\d\d:\d\d/);
  });
});

describe("RouteDetail", () => {
  const show = (
    data: Parameters<typeof RouteDetail>[0]["data"],
    catalog: unknown = en,
    locale = "en",
  ) => {
    view = renderWithTheme(
      <RouteDetail data={data} t={catalogT(catalog)} locale={locale} />,
    );
    return view.container.textContent ?? "";
  };

  it("names the route and lists the server's seven days in order", () => {
    const s = show(routeDetail);
    expect(s).toContain("Synthetic Pier A → Synthetic Pier B");
    expect(s).toContain("This week");
    const order = ["Today", "Tomorrow", "Wed, Dec 9", "Sun, Dec 13"].map((x) =>
      s.indexOf(x),
    );
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it("marks today's boats that have left and keeps the next one plain", () => {
    const s = show(routeDetail);
    expect(s).toContain("07:30 · Synthetic River Line · departed");
    expect(s).toContain("12:30 · Synthetic River Line · departed");
    expect(s).toContain("17:30 · Synthetic River Line");
    expect(s).not.toContain("17:30 · Synthetic River Line · departed");
  });

  it("a day with no boats says so, and a changed day is flagged", () => {
    const s = show(routeDetail);
    expect(s).toContain("No service");
    expect(s).toContain("Changed timetable");
  });

  it("shows the schedules behind the week with their provenance", () => {
    const s = show(routeDetail);
    expect(s).toContain("Source: Synthetic River Line timetable");
  });

  it("an expired route keeps its name and says when it ended", () => {
    const s = show(routeDetailExpired);
    expect(s).toContain("Synthetic Pier A → Synthetic Pier B");
    expect(s).toContain("This timetable ended on Thu, Dec 31");
    expect(s).not.toMatch(/\d\d:\d\d/);
  });

  it("speaks the visitor's locale", () => {
    const s = show(routeDetail, de, "de");
    expect(s).toContain("Diese Woche");
    expect(s).toContain("Heute");
    expect(s).toContain("abgefahren");
  });
});
