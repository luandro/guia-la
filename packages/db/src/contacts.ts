// Contact-consent guard (07-6b). A business contact is personal data: it may
// leave the data layer only when the person consented AND an editor chose to
// publish it. Both flags are stored on local_services; this is the one place
// that decides what may be shown, so no serving path has to remember the rule.

/** What may be shown of a service's contact. */
export interface BusinessContact {
  phone: string | null;
  email: string | null;
}

/** The contact columns and flags of a local_services row. */
export interface ContactedRow {
  contactPhone: string | null;
  contactEmail: string | null;
  contactConsent: boolean;
  publishContact: boolean;
  contactStatus: "draft" | "published";
}

/**
 * The contact an editor may publish: nothing unless the person consented,
 * the editor chose to publish it, and the service itself is published.
 * `publish_contact` without consent is refused by the table's CHECK too
 * (local_services_contact_consent); this guard is the serving-side half.
 */
export function publicContact(row: ContactedRow): BusinessContact {
  if (
    row.contactStatus !== "published" ||
    !row.contactConsent ||
    !row.publishContact
  ) {
    return { phone: null, email: null };
  }
  return { phone: row.contactPhone, email: row.contactEmail };
}
