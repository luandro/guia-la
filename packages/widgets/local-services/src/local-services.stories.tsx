import en from "../locales/en.json";
import { SYNTHETIC_SERVICES } from "./fixture";
import { LocalServicesScreen } from "./screen";

const strings = en.widgets["local-services"];
const t = (key: string) =>
  strings[key.split(".").at(-1) as keyof typeof strings] ?? key;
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
// A published email and no phone: the card shows the address, not "no contact".
export const EmailOnly = {
  render: () => (
    <LocalServicesScreen
      state="ready"
      services={[
        {
          ...SYNTHETIC_SERVICES[0]!,
          id: "fx-svc-email",
          slug: "moto-taxi-so-email",
          name: {
            ...SYNTHETIC_SERVICES[0]!.name,
            value: "Moto-táxi só por e-mail (fictício)",
          },
          contact: { phone: null, email: "ponto@example.invalid" },
        },
      ]}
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
