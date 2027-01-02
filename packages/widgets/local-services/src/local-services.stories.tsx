import en from "../locales/en.json";
import { SYNTHETIC_SERVICES } from "./fixture";
import { LocalServicesScreen } from "./screen";

const strings = en.widgets["local-services"];
/** The English text of a key, with i18next's {{name}} values filled in. */
const t = (key: string, values: Record<string, unknown> = {}) =>
  (strings[key.split(".").at(-1) as keyof typeof strings] ?? key).replace(
    /\{\{(\w+)\}\}/g,
    (_match, name: string) => String(values[name]),
  );
const noCall = () => undefined;

export default {
  title: "Widgets/Local Services",
  component: LocalServicesScreen,
};
export const Directory = {
  render: () => (
    <LocalServicesScreen
      state="ready"
      services={SYNTHETIC_SERVICES}
      t={t}
      onCall={noCall}
      locale="en"
    />
  ),
};
export const Loading = {
  render: () => <LocalServicesScreen state="loading" t={t} />,
};
export const Empty = {
  render: () => <LocalServicesScreen state="empty" t={t} />,
};
export const Error = {
  render: () => <LocalServicesScreen state="error" t={t} onRetry={noCall} />,
};
export const Offline = {
  render: () => <LocalServicesScreen state="offline" t={t} />,
};
