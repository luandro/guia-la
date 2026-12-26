import en from "../locales/en.json";
import { catalogT } from "./catalog-t";
import {
  routeDetail,
  routeDetailExpired,
  scheduleList,
  scheduleListEmpty,
  scheduleListExpired,
} from "./samples";
import { RouteDetail, ScheduleList } from "./schedules";

const t = catalogT(en);
export default {
  title: "Widgets/Transport/Timetables",
  component: ScheduleList,
};
export const List = {
  render: () => <ScheduleList data={scheduleList} t={t} locale="en" />,
};
export const ListEmpty = {
  render: () => <ScheduleList data={scheduleListEmpty} t={t} locale="en" />,
};
export const ListExpired = {
  render: () => <ScheduleList data={scheduleListExpired} t={t} locale="en" />,
};
export const Route = {
  render: () => <RouteDetail data={routeDetail} t={t} locale="en" />,
};
export const RouteExpired = {
  render: () => <RouteDetail data={routeDetailExpired} t={t} locale="en" />,
};
