import { Card, Heading, Text, useTheme } from "@guia-la/ui";

import type { Translate } from "./tides-panel";

/**
 * Weather in v1 (08-4b): no approved weather source and no weather ingestion
 * exist (Phase 07 ingests tides only; provider worksheet in
 * docs/spikes/08-upstream-providers.md), so the card only says that weather
 * is unavailable and why. It takes no data and can never show a value.
 */
export function WeatherCard({ t }: { t: Translate }) {
  const { tokens } = useTheme();
  return (
    <Card style={{ gap: tokens.spacing.xs }}>
      <Heading level={2} size={3}>
        {t("widgets.tides.weather.title")}
      </Heading>
      <Text variant="body">{t("widgets.tides.weather.unavailable")}</Text>
      <Text variant="bodySmall" style={{ color: tokens.colors.textMuted }}>
        {t("widgets.tides.weather.noSource")}
      </Text>
    </Card>
  );
}
