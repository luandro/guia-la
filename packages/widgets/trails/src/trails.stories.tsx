import en from "../locales/en.json";
import { TrailsScreen } from "./screen";

const strings = en.widgets.trails;
export default { title: "Widgets/Trails", component: TrailsScreen };
export const Empty = {
  render: () => (
    <TrailsScreen
      state="empty"
      t={(key) => strings[key.split(".").at(-1) as keyof typeof strings] ?? key}
    />
  ),
};
