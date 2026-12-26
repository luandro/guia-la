import type { BBox } from "@guia-la/map";
import { Button, Text, useTheme } from "@guia-la/ui";
import { useEffect, useState } from "react";
import { View } from "react-native";

import {
  canSaveOffline,
  readSavedCopy,
  saveForOffline,
  type SavedCopy,
} from "./save-offline";

export interface SaveOfflineProps {
  locale: string;
  bounds: BBox;
  t: (key: string, options?: Record<string, string | number>) => string;
}

type State =
  | { status: "idle" | "error" }
  | { status: "saving"; percent: number }
  | { status: "saved"; copy: SavedCopy };

/** The "Save for offline" control. Nothing where a copy cannot be kept. */
export function SaveOffline({ locale, bounds, t }: SaveOfflineProps) {
  const { tokens } = useTheme();
  // Unknown until the page is open: the static export cannot ask a phone.
  const [state, setState] = useState<State>();

  useEffect(() => {
    if (!canSaveOffline()) return;
    let left = false;
    readSavedCopy()
      .catch(() => null)
      .then((copy) => {
        if (left) return;
        setState(copy ? { status: "saved", copy } : { status: "idle" });
      });
    return () => {
      left = true;
    };
  }, []);

  if (!state) return null;

  const save = async () => {
    setState({ status: "saving", percent: 0 });
    try {
      const copy = await saveForOffline({
        locale,
        bounds,
        onProgress: (done) =>
          setState({ status: "saving", percent: Math.floor(done * 100) }),
      });
      setState({ status: "saved", copy });
    } catch (error) {
      console.warn("Save for offline stopped:", error);
      setState({ status: "error" });
    }
  };

  const message =
    state.status === "saved"
      ? t("widgets.places.saved", {
          date: new Intl.DateTimeFormat(locale, { dateStyle: "long" }).format(
            new Date(state.copy.at),
          ),
        })
      : t(
          state.status === "error"
            ? "widgets.places.saveError"
            : "widgets.places.saveHint",
        );

  return (
    <View
      testID="save-offline"
      style={{ gap: tokens.spacing.xs, alignItems: "flex-start" }}
    >
      <Button
        variant="secondary"
        loading={state.status === "saving"}
        label={
          state.status === "saving"
            ? t("widgets.places.saving", { percent: state.percent })
            : t(
                state.status === "saved"
                  ? "widgets.places.saveAgain"
                  : "widgets.places.save",
              )
        }
        onPress={() => void save()}
      />
      <Text
        variant="caption"
        accessibilityLiveRegion="polite"
        style={{ color: tokens.colors.textMuted }}
      >
        {message}
      </Text>
    </View>
  );
}
