// The schedule list and route detail (08-3b). They render GET
// /boats/schedules and GET /boats/routes/:routeId as the server computed
// them: weekdays, validity, upcoming exceptions, the listed days and which of
// today's boats have left. Nothing here decides which day it is.
import type {
  BoatRouteData,
  BoatScheduleListData,
  BoatSchedulePayload,
} from "@guia-la/contracts";
import { Card, Chip, EmptyState, Heading, ListRow, Text } from "@guia-la/ui";

import {
  dayLabel,
  formatCheckedAt,
  formatLocalDate,
  k,
  type Translate,
} from "./format";

interface Shared {
  t: Translate;
  /** The route locale, for date formatting. */
  locale: string;
}

const routeName = (r: { route_from: string; route_to: string }, t: Translate) =>
  t(k("route"), { from: r.route_from, to: r.route_to });

function unavailableText(
  data: {
    reason: "schedule_expired" | "schedule_invalid";
    valid_until: string | null;
  },
  t: Translate,
  locale: string,
): string {
  return data.reason === "schedule_expired" && data.valid_until !== null
    ? t(k("next.expired"), { date: formatLocalDate(data.valid_until, locale) })
    : t(k("next.invalid"));
}

/** One schedule: weekdays and times, validity, changes and provenance. */
function ScheduleSummary({
  schedule,
  timeZone,
  t,
  locale,
}: Shared & { schedule: BoatSchedulePayload; timeZone: string }) {
  const days = schedule.days.map((d) => t(k("weekday." + d))).join(", ");
  const validity =
    schedule.validity === "upcoming"
      ? t(k("schedules.startsOn"), {
          date: formatLocalDate(schedule.valid_from, locale),
        })
      : t(k("schedules.validUntil"), {
          date: formatLocalDate(schedule.valid_until, locale),
        });
  return (
    <>
      <Text variant="bodySmall">
        {days + " · " + schedule.departures.join(", ")}
      </Text>
      <Text variant="caption">
        {[
          validity,
          t(k("operator"), { operator: schedule.operator }),
          ...(schedule.exceptions.length > 0
            ? [
                t(k("schedules.changes"), {
                  count: schedule.exceptions.length,
                }),
              ]
            : []),
        ].join(" · ")}
      </Text>
      <Text variant="caption">
        {t(k("provenance"), {
          source: schedule.source,
          date: formatCheckedAt(schedule.checked_at, locale, timeZone),
        })}
      </Text>
    </>
  );
}

export interface ScheduleListProps extends Shared {
  data: BoatScheduleListData;
  /** Opens a route's detail; the id is the server's route_id. */
  onOpenRoute?: (routeId: string) => void;
}

export function ScheduleList({
  data,
  t,
  locale,
  onOpenRoute,
}: ScheduleListProps) {
  const heading = t(k("schedules.heading"));
  if (!data.data_available) {
    return (
      <EmptyState
        title={heading}
        description={unavailableText(data, t, locale)}
        headingLevel={2}
      />
    );
  }
  if (data.routes.length === 0) {
    return <EmptyState title={t(k("schedules.empty"))} headingLevel={2} />;
  }
  return (
    <Card>
      <Heading level={2}>{heading}</Heading>
      {data.routes.map((route) => (
        <ListRow
          key={route.route_id}
          title={routeName(route, t)}
          onPress={
            onOpenRoute === undefined
              ? undefined
              : () => onOpenRoute(route.route_id)
          }
          below={route.schedules.map((schedule) => (
            <ScheduleSummary
              key={schedule.schedule_id}
              schedule={schedule}
              timeZone={data.timezone}
              t={t}
              locale={locale}
            />
          ))}
        />
      ))}
    </Card>
  );
}

export interface RouteDetailProps extends Shared {
  data: BoatRouteData;
}

export function RouteDetail({ data, t, locale }: RouteDetailProps) {
  if (!data.data_available) {
    const title =
      data.route === null
        ? t(k("schedules.heading"))
        : routeName(data.route, t);
    return (
      <EmptyState
        title={title}
        description={unavailableText(data, t, locale)}
        headingLevel={1}
      />
    );
  }
  return (
    <Card>
      <Heading level={1}>{routeName(data.route, t)}</Heading>
      <Heading level={2}>{t(k("detail.heading"))}</Heading>
      {data.days.map((day) => (
        <Card key={day.local_date} elevationLevel="none">
          <Heading level={3}>{dayLabel(day, t, locale)}</Heading>
          {day.exception ? (
            <Chip label={t(k("detail.changed"))} tone="warning" />
          ) : null}
          {day.departures.length === 0 ? (
            <Text variant="bodySmall">{t(k("detail.noService"))}</Text>
          ) : (
            day.departures.map((d) => (
              <Text
                key={d.departs_at + d.schedule_id}
                variant={d.departed ? "caption" : "body"}
              >
                {[
                  d.local_time,
                  d.operator,
                  ...(d.departed ? [t(k("detail.departed"))] : []),
                ].join(" · ")}
              </Text>
            ))
          )}
        </Card>
      ))}
      <Heading level={2}>{t(k("schedules.heading"))}</Heading>
      {data.schedules.map((schedule) => (
        <ScheduleSummary
          key={schedule.schedule_id}
          schedule={schedule}
          timeZone={data.timezone}
          t={t}
          locale={locale}
        />
      ))}
    </Card>
  );
}
