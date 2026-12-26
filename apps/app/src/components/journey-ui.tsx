import { View } from "react-native";
import { useTranslation } from "react-i18next";

import type { Locale } from "@guia-la/core";
import {
  Chip,
  EmptyState,
  ErrorState,
  OfflineBanner,
  Skeleton,
  useTheme,
  type HeadingLevel,
} from "@guia-la/ui";

import { stateHeadingLevel } from "@/lib/state-heading-level";

/**
 * Shared journey UI pieces (task 02-9). Phase 03, task 6: these are thin
 * wrappers over the @guia-la/ui state primitives — loading is a Skeleton
 * group, empty/error/offline are the named states from packages/ui, and
 * the content markers are Chips. All user-facing strings come from the
 * catalogs (D-14); these components must render under LocaleProvider.
 */

/**
 * Loading state. `label` names what is loading for assistive technology; a
 * screen that is not the places list passes its own.
 */
export function LoadingView({ label }: { label?: string }) {
  const { t } = useTranslation();
  const { tokens } = useTheme();
  return (
    // One announcement for the whole group: the skeletons themselves stay
    // out of the accessibility tree (see Skeleton's label prop). The
    // container is explicitly accessible — on iOS a plain View is not an
    // accessibility element, so without it VoiceOver may skip the label
    // and never announce the loading state (PR #19 review).
    <View
      accessible
      accessibilityLabel={label ?? t("places.loading")}
      accessibilityRole="progressbar"
      style={{ gap: tokens.spacing.sm, padding: tokens.spacing.lg }}
    >
      <Skeleton width="55%" />
      <Skeleton />
      <Skeleton width="82%" />
    </View>
  );
}

export function EmptyView() {
  const { t } = useTranslation();
  // The empty state is the page's only heading (list/detail error/empty
  // branches render nothing else at level 1), so it carries level 1 to
  // keep exactly one h1 per page (PR #19 deferred finding 03-78b). The
  // level is semantics only — the title keeps its compact size (PR #20).
  return (
    <EmptyState
      title={t("places.empty")}
      description={t("places.emptyDetail")}
      headingLevel={stateHeadingLevel("empty")}
    />
  );
}

/** What failed: `kind` picks the copy; `message` is for the logs, never shown. */
export type ViewError = { kind: string; message?: string };

/**
 * Error state with retry. `error.kind` picks the copy: "timeout" names the
 * wait, any other kind shows the detail (`description`, or the places list's
 * own). `retry` is left out when trying again cannot change the outcome, so
 * no control is shown that would only look live. The title is the page's h1
 * (see stateHeadingLevel); a state under a page's own h1 passes level 2.
 */
export function ErrorView({
  error,
  retry,
  description,
  headingLevel = stateHeadingLevel("error"),
}: {
  error: ViewError;
  retry?: () => void;
  description?: string;
  headingLevel?: HeadingLevel;
}) {
  const { t } = useTranslation();
  return (
    <ErrorState
      title={t("places.errorTitle")}
      description={
        error.kind === "timeout"
          ? t("places.timeout")
          : (description ?? t("places.errorDetail"))
      }
      retryLabel={retry === undefined ? undefined : t("common.retry")}
      onRetry={retry}
      headingLevel={headingLevel}
    />
  );
}

export function OfflineHint({ visible }: { visible: boolean }) {
  const { t } = useTranslation();
  return <OfflineBanner message={t("common.offlineHint")} visible={visible} />;
}

/** Visible marker when content fell back to the destination's original. */
export function ShowingOriginalBadge({ locale }: { locale: Locale }) {
  const { t } = useTranslation();
  return <Chip label={t("common.showingOriginal", { locale })} />;
}

/** Visible marker for machine-translated content (until human-reviewed). */
export function MachineTranslatedBadge() {
  const { t } = useTranslation();
  return <Chip label={t("common.machineTranslated")} tone="warning" />;
}
