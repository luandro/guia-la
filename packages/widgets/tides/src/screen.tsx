import { EmptyState, ErrorState, OfflineBanner, Skeleton } from "@guia-la/ui";

export function TidesScreen({
  state,
  t,
}: {
  state: "loading" | "empty" | "error" | "offline";
  t: (key: string) => string;
}) {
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
