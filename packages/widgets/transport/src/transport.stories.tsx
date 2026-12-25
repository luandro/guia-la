import en from "../locales/en.json";
import { TransportScreen } from "./screen";

const strings = en.widgets.transport;
export default { title: "Widgets/Transport", component: TransportScreen };
export const Empty = {
  render: () => (
    <TransportScreen
      state="empty"
      t={(key) => {
        const value = strings[key.split(".").at(-1) as keyof typeof strings];
        return typeof value === "string" ? value : key;
      }}
    />
  ),
};
