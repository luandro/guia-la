import { EmptyState, ErrorState, OfflineBanner, Skeleton } from "@guia-la/ui";

import { TidesPanel, type Translate } from "./tides-panel";
import { useTides, type TideLoader } from "./use-tides";

export type TidesScreenProps = {
  /**
   * The app's i18next `t`. It is typed by its one-argument form, which the
   * generated route stub's TFunction satisfies; interpolation values reach it
   * as its options object at runtime (see `Translate`).
   */
  t: (key: string) => string;
  /**
   * Phase 06 compose placeholder: the generated route stub renders a fixed
   * state until the route is wired to a loader. Ignored when `load` is set.
   */
  state?: "loading" | "empty" | "error" | "offline";
  /** Reads the destination's tide answer through the API client. */
  load?: TideLoader;
  /** Number and date formatting locale; the strings come from `t`. */
  locale?: string;
  deadlineMs?: number;
};

export function TidesScreen({
  t,
  state = "empty",
  load,
  locale,
  deadlineMs,
}: TidesScreenProps) {
  if (load !== undefined) {
    return (
      <LoadedTides
        t={t as Translate}
        load={load}
        locale={locale}
        deadlineMs={deadlineMs}
      />
    );
  }
  const message = t(`widgets.tides.${state}`);
  switch (state) {
    case "loading":
      return <Skeleton label={message} />;
    case "empty":
      return <EmptyState title={message} headingLevel={1} />;
    case "error":
      return <ErrorState title={message} headingLevel={1} />;
    case "offline":
      return <OfflineBanner message={message} />;
  }
}

function LoadedTides({
  t,
  load,
  locale,
  deadlineMs,
}: {
  t: Translate;
  load: TideLoader;
  locale?: string;
  deadlineMs?: number;
}) {
  const { view, retry } = useTides(load, deadlineMs);
  return <TidesPanel view={view} t={t} locale={locale} onRetry={retry} />;
}
