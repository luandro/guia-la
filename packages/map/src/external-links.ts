import { type LatLng, latLngSchema } from "./contract";

export interface ExternalMapLinks {
  /** Android intent URI; opens the user's chosen maps app. */
  geo: string;
  google: string;
  apple: string;
}

/**
 * "Open in maps" links for a place: the action every map mode keeps, and the
 * whole map experience in the static fallback (review A4). Building a link is
 * user-initiated only; nothing is sent until the visitor taps it.
 */
export function externalMapLinks(place: {
  position: LatLng;
  label?: string;
}): ExternalMapLinks {
  const { lat, lng } = latLngSchema.parse(place.position);
  const coords = encodeURIComponent(`${lat},${lng}`);
  const label = place.label
    ? encodeURIComponent(place.label)
        .replaceAll("(", "%28")
        .replaceAll(")", "%29")
    : undefined;
  return {
    geo: `geo:${lat},${lng}?q=${coords}${label ? `(${label})` : ""}`,
    google: `https://www.google.com/maps/search/?api=1&query=${coords}`,
    apple: `https://maps.apple.com/?ll=${coords}${label ? `&q=${label}` : ""}`,
  };
}
