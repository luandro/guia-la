// The next-departure card (08-3b). It renders GET /boats/next as the server
// computed it: which boats, which local day ("today", "tomorrow") and whether
// the timetable is available. It never derives a day or a time itself.
import type { BoatData, BoatProvenanceData } from "@guia-la/contracts";
import { Card, EmptyState, Heading, Text } from "@guia-la/ui";

import {
  dayLabel,
  formatCheckedAt,
  formatLocalDate,
  k,
  type Translate,
} from "./format";

export interface NextDepartureCardProps {
  /** The /boats/next payload, with or without ?provenance=1. */
  data: BoatData | BoatProvenanceData;
  t: Translate;
  /** The route locale, for date formatting. */
  locale: string;
}

type Departure = (BoatData | BoatProvenanceData)["departures"][number];

function provenanceLine(
  d: Departure,
  t: Translate,
  locale: string,
  timeZone: string,
): string | null {
  if (!("source" in d)) return null;
  return t(k("provenance"), {
    source: d.source,
    date: formatCheckedAt(d.checked_at, locale, timeZone),
  });
}

export function NextDepartureCard({ data, t, locale }: NextDepartureCardProps) {
  const heading = t(k("next.heading"));
  if (!data.data_available) {
    const description =
      data.reason === "schedule_expired" && data.valid_until !== null
        ? t(k("next.expired"), {
            date: formatLocalDate(data.valid_until, locale),
          })
        : t(k("next.invalid"));
    return (
      <EmptyState title={heading} description={description} headingLevel={2} />
    );
  }
  const [first, ...rest] = data.departures;
  if (first === undefined) {
    const description =
      data.next_service_date !== null
        ? t(k("next.nextService"), {
            date: formatLocalDate(data.next_service_date, locale),
          })
        : t(k("next.noneScheduled"));
    const title =
      data.next_service_date !== null ? t(k("next.noneToday")) : heading;
    return (
      <EmptyState title={title} description={description} headingLevel={2} />
    );
  }
  const route = (d: Departure) =>
    t(k("route"), { from: d.route_from, to: d.route_to });
  const source = provenanceLine(first, t, locale, data.timezone);
  return (
    <Card>
      <Heading level={2}>{heading}</Heading>
      {first.day !== "today" ? (
        <Text variant="bodySmall">{t(k("next.noneToday"))}</Text>
      ) : null}
      <Text variant="title">
        {dayLabel(first, t, locale) + " · " + first.local_time}
      </Text>
      <Text>{route(first)}</Text>
      <Text variant="bodySmall">
        {t(k("operator"), { operator: first.operator })}
      </Text>
      {source !== null ? <Text variant="caption">{source}</Text> : null}
      {rest.length > 0 ? (
        <>
          <Heading level={3}>{t(k("next.later"))}</Heading>
          {rest.flatMap((d) => {
            const key = d.departs_at + d.schedule_id;
            const line = provenanceLine(d, t, locale, data.timezone);
            const row = (
              <Text key={key} variant="bodySmall">
                {dayLabel(d, t, locale) +
                  " · " +
                  d.local_time +
                  " · " +
                  route(d)}
              </Text>
            );
            // Each record keeps its own source and checked date (spec 08).
            return line === null
              ? [row]
              : [
                  row,
                  <Text key={key + ":source"} variant="caption">
                    {line}
                  </Text>,
                ];
          })}
        </>
      ) : null}
    </Card>
  );
}
