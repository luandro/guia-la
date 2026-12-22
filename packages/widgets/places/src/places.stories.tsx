import en from "../locales/en.json";
import { PlacesScreen } from "./screen";

const strings = en.widgets.places;
export default { title: "Widgets/Places", component: PlacesScreen };
export const Empty = {
  render: () => (
    <PlacesScreen
      state="empty"
      t={(key) => strings[key.split(".").at(-1) as keyof typeof strings] ?? key}
    />
  ),
};
