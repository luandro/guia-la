import { servicePhoneSchema } from "@guia-la/contracts";

/**
 * The `tel:` link for a published phone, or null when there is none or it is
 * not dialable. Separators are dropped; only an optional leading + and the
 * digits remain, so the link can carry nothing but a number. The API applies
 * the same rule; this is the client's own check, never a substitute for the
 * server's consent rule.
 */
export function telHref(phone: string | null | undefined): string | null {
  if (phone == null || !servicePhoneSchema.safeParse(phone).success) {
    return null;
  }
  const digits = phone.replace(/[^0-9]/g, "");
  return `tel:${phone.trim().startsWith("+") ? "+" : ""}${digits}`;
}
