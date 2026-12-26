import type { LocalServiceData } from "@guia-la/contracts";
import {
  Button,
  Card,
  Chip,
  EmptyState,
  ErrorState,
  Heading,
  OfflineBanner,
  Skeleton,
  Text,
  useTheme,
} from "@guia-la/ui";
import { useRef, useState } from "react";
import { Linking, ScrollView, View } from "react-native";

import { telHref } from "./tel";

export type LocalServicesState =
  "loading" | "empty" | "error" | "offline" | "ready";

export type LocalServicesScreenProps = {
  state: LocalServicesState;
  t: (key: string) => string;
  /** The directory, for state "ready". */
  services?: readonly LocalServiceData[];
  /** Shown as a retry button on the error card; omitted means no button. */
  onRetry?: () => void;
  /**
   * Opens a `tel:` link; defaults to React Native's Linking. User-initiated
   * only. A throw or a rejected promise means the device could not start the
   * call, and the card then shows the number to dial by hand.
   */
  onCall?: (href: string) => unknown;
  /** Locale for the checked-at date; defaults to pt-BR, the content locale. */
  locale?: string;
};

const key = (name: string) => `widgets.local-services.${name}`;

/** The checked-at day, read in UTC so a device clock never shifts it. */
function checkedDay(iso: string, locale: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat(locale, {
      dateStyle: "medium",
      timeZone: "UTC",
    }).format(date);
  } catch {
    return iso.slice(0, 10);
  }
}

function ServiceCard({
  service,
  t,
  onCall,
  locale,
}: {
  service: LocalServiceData;
  t: (key: string) => string;
  onCall: (href: string) => unknown;
  locale: string;
}) {
  const { tokens } = useTheme();
  // The link whose latest call failed: the message shows only while the card
  // still offers that same link, and only the latest press may set it.
  const [failedHref, setFailedHref] = useState<string | null>(null);
  const attempt = useRef(0);
  const phone = service.contact?.phone ?? null;
  const email = service.contact?.email ?? null;
  const href = telHref(phone);
  const callFailed = href !== null && failedHref === href;
  const call = (target: string) => {
    const mine = ++attempt.current;
    const fail = () => {
      if (attempt.current === mine) setFailedHref(target);
    };
    setFailedHref(null);
    let result: unknown;
    try {
      result = onCall(target);
    } catch {
      fail();
      return;
    }
    void Promise.resolve(result).catch(fail);
  };
  const machine =
    service.name.machineTranslated || service.summary.machineTranslated;
  const original = service.name.fallback || service.summary.fallback;
  const provenance = `${t(key("source"))}: ${service.source} · ${t(
    key("checked"),
  )} ${checkedDay(service.checked_at, locale)}`;
  return (
    <Card
      testID={`local-service-${service.slug}`}
      style={{ padding: tokens.spacing.md, gap: tokens.spacing.sm }}
    >
      <Heading level={2} size={3}>
        {service.name.value}
      </Heading>
      <Text>{service.summary.value}</Text>
      {machine || original ? (
        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            gap: tokens.spacing.xs,
          }}
        >
          {machine ? <Chip label={t(key("machineTranslated"))} /> : null}
          {original ? <Chip label={t(key("showingOriginal"))} /> : null}
        </View>
      ) : null}
      <Text variant="caption">{provenance}</Text>
      {href ? (
        <Button
          label={t(key("call"))}
          accessibilityLabel={`${t(key("call"))}: ${service.name.value}`}
          onPress={() => call(href)}
          testID={`local-service-call-${service.slug}`}
        />
      ) : null}
      {callFailed ? (
        <Text variant="caption" accessibilityRole="alert">
          {`${t(key("callFailed"))} ${phone}`}
        </Text>
      ) : null}
      {!href && email ? (
        <Text variant="caption" selectable>
          {`${t(key("email"))}: ${email}`}
        </Text>
      ) : null}
      {!href && !email ? (
        <Text variant="caption">{t(key("noContact"))}</Text>
      ) : null}
    </Card>
  );
}

const openTel = (href: string): Promise<unknown> => Linking.openURL(href);

/**
 * The local services directory (08-5): editorial entries only, no login and
 * no sign-up anywhere (D-13b). Every state is explicit: loading is a
 * skeleton, a failed read is an error card with retry, an empty directory
 * says so with an editor hint, and offline is a banner, never a block.
 * A service shows a call button only when the API served a dialable,
 * consented and published phone; nothing about the call is tracked.
 */
export function LocalServicesScreen({
  state,
  t,
  services = [],
  onRetry,
  onCall = openTel,
  locale = "pt-BR",
}: LocalServicesScreenProps) {
  const { tokens } = useTheme();
  switch (state) {
    case "loading":
      return <Skeleton label={t(key("loading"))} />;
    case "empty":
      return (
        <EmptyState
          title={t(key("empty"))}
          description={t(key("emptyHint"))}
          headingLevel={1}
        />
      );
    case "error":
      return (
        <ErrorState
          title={t(key("error"))}
          retryLabel={onRetry ? t(key("retry")) : undefined}
          onRetry={onRetry}
          headingLevel={1}
        />
      );
    case "offline":
      return <OfflineBanner message={t(key("offline"))} />;
    case "ready":
      if (services.length === 0) {
        return (
          <EmptyState
            title={t(key("empty"))}
            description={t(key("emptyHint"))}
            headingLevel={1}
          />
        );
      }
      return (
        // A long directory scrolls on native; a plain View would clip it.
        <ScrollView
          testID="local-services-directory"
          contentContainerStyle={{
            gap: tokens.spacing.md,
            padding: tokens.spacing.md,
          }}
        >
          <Heading level={1}>{t(key("title"))}</Heading>
          {services.map((service) => (
            <ServiceCard
              key={service.id}
              service={service}
              t={t}
              onCall={onCall}
              locale={locale}
            />
          ))}
        </ScrollView>
      );
  }
}
