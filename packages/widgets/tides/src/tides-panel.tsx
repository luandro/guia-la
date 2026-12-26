import {
  Card,
  ErrorState,
  Heading,
  MIN_HIT_TARGET,
  Skeleton,
  Text,
  useTheme,
} from "@guia-la/ui";
import {
  Linking,
  Platform,
  Pressable,
  type TextStyle,
  View,
} from "react-native";

import {
  formatDay,
  formatHeight,
  formatInstant,
  formatLocalDate,
  formatTableHeight,
  type TidesView,
} from "./view";
import { WeatherCard } from "./weather-card";

export type Translate = (
  key: string,
  params?: Record<string, string>,
) => string;

const BAR_MIN = 8;
const BAR_RANGE = 72;
/**
 * At most this many bars are drawn, so the fixed 2 px gaps leave room for the
 * bars in a 320 px wide screen's card. A denser day is drawn every n-th
 * sample; the highs and lows still come from every sample.
 */
const MAX_BARS = 48;

function chartPoints<T>(points: readonly T[]): T[] {
  const step = Math.ceil(points.length / MAX_BARS);
  return points.filter((_, index) => index % step === 0);
}

/**
 * What the tides screen shows for one view: a curve always with its source,
 * station, checked-at and validity; a published table as the list it is, with
 * its credit and where it holds; an unavailable state that names why and never
 * carries a value; an error with retry. Strings arrive translated.
 */
export function TidesPanel({
  view,
  t,
  locale,
  onRetry,
}: {
  view: TidesView;
  t: Translate;
  locale?: string;
  onRetry: () => void;
}) {
  const { tokens } = useTheme();
  return (
    <View style={{ gap: tokens.spacing.md, padding: tokens.spacing.lg }}>
      <Heading level={1}>{t("widgets.tides.title")}</Heading>
      {view.kind === "loading" ? (
        <Skeleton label={t("widgets.tides.loading")} height={96} />
      ) : view.kind === "error" ? (
        <ErrorState
          title={t("widgets.tides.error")}
          retryLabel={t("widgets.tides.retry")}
          onRetry={onRetry}
        />
      ) : view.kind === "unavailable" ? (
        <Card>
          <Heading level={2} size={3}>
            {view.reason === "expired" && view.unavailableAfter !== null
              ? t("widgets.tides.unavailable.expired", {
                  date: formatInstant(
                    view.unavailableAfter,
                    view.timezone,
                    locale,
                  ),
                })
              : t(`widgets.tides.unavailable.${view.reason}`)}
          </Heading>
          {view.lastGoodFetchAt !== null ? (
            <Text
              variant="bodySmall"
              style={{ color: tokens.colors.textMuted }}
            >
              {t("widgets.tides.lastGood", {
                date: formatInstant(
                  view.lastGoodFetchAt,
                  view.timezone,
                  locale,
                ),
              })}
            </Text>
          ) : null}
          <Text variant="bodySmall" style={{ color: tokens.colors.textMuted }}>
            {t("widgets.tides.noFallback")}
          </Text>
        </Card>
      ) : view.kind === "table" ? (
        <Table view={view} t={t} locale={locale} />
      ) : (
        <Curve view={view} t={t} locale={locale} />
      )}
      <WeatherCard t={t} />
    </View>
  );
}

/** A page elsewhere: an anchor on the web, the system's opener in an app. */
function Credit({ label, url }: { label: string; url: string }) {
  const { tokens } = useTheme();
  const target =
    Platform.OS === "web"
      ? {
          href: url,
          hrefAttrs: { rel: "noopener noreferrer", target: "_blank" },
        }
      : { onPress: () => void Linking.openURL(url).catch(() => undefined) };
  return (
    <Pressable
      role="link"
      {...target}
      style={{ justifyContent: "center", minHeight: MIN_HIT_TARGET }}
    >
      <Text variant="bodySmall" style={{ color: tokens.colors.primary }}>
        {label}
      </Text>
    </Pressable>
  );
}

/** Digits of one width, so the times and heights line up. */
const figures: TextStyle = { fontVariant: ["tabular-nums"] };

function Table({
  view,
  t,
  locale,
}: {
  view: Extract<TidesView, { kind: "table" }>;
  t: Translate;
  locale?: string;
}) {
  const { tokens } = useTheme();
  const muted = { color: tokens.colors.textMuted };
  const { station, publisher, url, license, license_url } = view.table;
  return (
    <Card style={{ gap: tokens.spacing.sm }}>
      <Heading level={2} size={3}>
        {t("widgets.tides.curveHeading", {
          date: formatLocalDate(view.localDate, locale),
        })}
      </Heading>
      <Text variant="label">
        {t("widgets.tides.tableStation", { station })}
      </Text>
      <View role="list" style={{ gap: tokens.spacing.sm }}>
        {view.tides.map((tide) => (
          <View
            key={tide.localTime}
            role="listitem"
            style={{ flexDirection: "row", gap: tokens.spacing.md }}
          >
            <Text style={figures}>{tide.localTime}</Text>
            <Text style={{ flex: 1 }}>
              {tide.turn === null
                ? ""
                : t(
                    tide.turn === "high"
                      ? "widgets.tides.high"
                      : "widgets.tides.low",
                  )}
            </Text>
            <Text style={figures}>
              {t("widgets.tides.height", {
                height: formatTableHeight(tide.heightM, locale),
              })}
            </Text>
          </View>
        ))}
      </View>
      <Text variant="bodySmall">{t("widgets.tides.tableDiffers")}</Text>
      <Text variant="bodySmall">{t("widgets.tides.notForNavigation")}</Text>
      <Text variant="bodySmall" style={muted}>
        {t("widgets.tides.checked", {
          date: formatDay(view.checkedAt, view.timezone, locale),
        })}
      </Text>
      <Text variant="bodySmall" style={muted}>
        {t("widgets.tides.validUntil", {
          date: formatInstant(view.validUntil, view.timezone, locale),
        })}
      </Text>
      <Credit label={t("widgets.tides.tableSource", { publisher })} url={url} />
      <Credit
        label={t("widgets.tides.tableLicense", { license })}
        url={license_url}
      />
    </Card>
  );
}

function Curve({
  view,
  t,
  locale,
}: {
  view: Extract<TidesView, { kind: "curve" }>;
  t: Translate;
  locale?: string;
}) {
  const { tokens } = useTheme();
  const heights = view.points.map((point) => point.heightM);
  const min = Math.min(...heights);
  const max = Math.max(...heights);
  const span = max - min;
  const muted = { color: tokens.colors.textMuted };
  return (
    <Card style={{ gap: tokens.spacing.sm }}>
      <Heading level={2} size={3}>
        {t("widgets.tides.curveHeading", {
          date: formatLocalDate(view.localDate, locale),
        })}
      </Heading>
      <Text variant="caption" style={{ color: tokens.colors.textMuted }}>
        {t("widgets.tides.chartLabel")}
      </Text>
      <View
        style={{
          alignItems: "flex-end",
          flexDirection: "row",
          gap: 2,
          height: BAR_MIN + BAR_RANGE,
        }}
      >
        {chartPoints(view.points).map((point) => (
          <View
            key={point.localTime}
            testID="tide-bar"
            accessibilityRole="image"
            accessibilityLabel={t("widgets.tides.point", {
              time: point.localTime,
              height: formatHeight(point.heightM, locale),
            })}
            style={{
              backgroundColor: tokens.colors.primary,
              borderRadius: tokens.radius.sm,
              flex: 1,
              height:
                BAR_MIN +
                (span > 0
                  ? ((point.heightM - min) / span) * BAR_RANGE
                  : BAR_RANGE / 2),
            }}
          />
        ))}
      </View>
      {view.extremes.map((extreme) => (
        <View
          key={extreme.localTime}
          style={{ flexDirection: "row", gap: tokens.spacing.sm }}
        >
          <Text variant="label">
            {t(
              extreme.type === "high"
                ? "widgets.tides.high"
                : "widgets.tides.low",
            )}
          </Text>
          <Text variant="body">
            {t("widgets.tides.point", {
              time: extreme.localTime,
              height: formatHeight(extreme.heightM, locale),
            })}
          </Text>
        </View>
      ))}
      <Text variant="bodySmall" style={muted}>
        {t("widgets.tides.provenance", {
          source: view.source,
          station: view.stationId,
        })}
      </Text>
      <Text variant="bodySmall" style={muted}>
        {t("widgets.tides.checked", {
          date: formatInstant(view.checkedAt, view.timezone, locale),
        })}
      </Text>
      <Text variant="bodySmall" style={muted}>
        {t("widgets.tides.validUntil", {
          date: formatInstant(view.validUntil, view.timezone, locale),
        })}
      </Text>
    </Card>
  );
}
