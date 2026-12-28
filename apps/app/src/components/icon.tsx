import { KIND_ICON_PATHS } from "@guia-la/core";

import { Picture } from "@/components/picture";

/** Our own line icons, on a 24 by 24 grid. */
const PATHS = {
  today:
    '<circle cx="12" cy="10" r="4"/><path d="M12 2v1.5M4.5 10H3M21 10h-1.5M6.500 4.500l1 1M17.500 4.500l-1 1M3 17c2 0 2 1.500 4.500 1.500S10 17 12 17s2.500 1.500 4.500 1.500S19 17 21 17"/>',
  places:
    '<path d="M12 21s-7-6-7-11.500a7 7 0 0 1 14 0C19 15 12 21 12 21z"/><circle cx="12" cy="9.500" r="2.500"/>',
  boats:
    '<path d="M3 14h18c-.5 3-2 5-4 6H6.500C4.500 19 3.500 17 3 14zM6 14V9h9l3 5M8 9V5h5v4"/>',
  mototaxi:
    '<circle cx="5.500" cy="16.500" r="3"/><circle cx="18.500" cy="16.500" r="3"/><path d="M8.500 16.500h5l3-6.500M5.500 16.500l3-5h6.500M14 7h3l1.500 6.500"/>',
  back: '<path d="M20 12H5M11 6l-6 6 6 6"/>',
  go: '<path d="M4 12h15M13 6l6 6-6 6"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3.500 6h.100M3.500 12h.100M3.500 18h.100"/>',
  map: '<path d="M3 6l6-2.500 6 2.500 6-2.500v14.500l-6 2.500-6-2.500-6 2.500zM9 3.500v14.500M15 6v14.500"/>',
  search:
    '<circle cx="10.500" cy="10.500" r="6.500"/><path d="M15.500 15.500L21 21"/>',
  hours: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5.500l3.500 2"/>',
  price:
    '<path d="M12 3l9 9-9 9-9-9zM12 8.500l3.500 3.500-3.500 3.500L8.500 12z"/>',
  call: '<path d="M5 3h4l2 5-2.500 1.500a12 12 0 0 0 6 6L16 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 5a2 2 0 0 1 2-2z"/>',
  chat: '<path d="M3.500 20.500l1.300-4.300a8.500 8.500 0 1 1 3.200 3.100zM9 9.500c0 3 2.500 5.500 5.500 5.500"/>',
  favorite:
    '<path d="M12 20.500s-7.500-4.700-7.500-10.200a4.300 4.300 0 0 1 7.500-2.900 4.300 4.300 0 0 1 7.500 2.900c0 5.500-7.500 10.200-7.500 10.200z"/>',
  // The kinds of place, by their ids.
  ...KIND_ICON_PATHS,
} as const;
export type IconName = keyof typeof PATHS;

/** An icon in one color of the theme. The text beside it says what it means. */
export function Icon({
  name,
  color,
  size = 24,
  filled = false,
}: {
  name: IconName;
  color: string;
  size?: number;
  filled?: boolean;
}) {
  const fill = filled ? color : "none";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="${fill}" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${PATHS[name]}</svg>`;
  return (
    <Picture
      source={{ uri: `data:image/svg+xml;base64,${btoa(svg)}` }}
      style={{ width: size, height: size }}
      alt=""
      eager
    />
  );
}
