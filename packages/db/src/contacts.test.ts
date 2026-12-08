// 07-6b: a business contact is shown only with the person's consent AND the
// editor's decision to publish it; the repository is the last place before a
// response, so it is where the guard is applied.
import { createTestD1 } from "@guia-la/testing/d1";
import { beforeEach, describe, expect, it } from "vitest";

import { abIds, seedAB } from "./ab-fixture.test-helper";
import { publicContact } from "./contacts";
import { applyMigrations } from "./migrate";
import { forDestination } from "./repository";
import type { Repository } from "./repository";

const CONTACT = {
  contactPhone: "+55 91 90000-0000",
  contactEmail: "boatman@example.org",
  contactStatus: "published" as const,
};

describe("publicContact", () => {
  it("shows the contact when the person consented and the editor publishes it", () => {
    expect(
      publicContact({
        ...CONTACT,
        contactConsent: true,
        publishContact: true,
      }),
    ).toEqual({ phone: CONTACT.contactPhone, email: CONTACT.contactEmail });
  });

  it("hides it when the editor does not publish it", () => {
    expect(
      publicContact({
        ...CONTACT,
        contactConsent: true,
        publishContact: false,
      }),
    ).toEqual({ phone: null, email: null });
  });

  it("hides it when the person did not consent", () => {
    expect(
      publicContact({
        ...CONTACT,
        contactConsent: false,
        publishContact: true,
      }),
    ).toEqual({ phone: null, email: null });
  });

  it("hides it when the service is still a draft, even with both flags", () => {
    expect(
      publicContact({
        ...CONTACT,
        contactStatus: "draft",
        contactConsent: true,
        publishContact: true,
      }),
    ).toEqual({ phone: null, email: null });
  });
});

describe("the repository applies the guard", () => {
  let d1: ReturnType<typeof createTestD1>;
  let repo: Repository;

  beforeEach(async () => {
    d1 = createTestD1();
    await applyMigrations(d1);
    const ab = await seedAB(d1);
    repo = forDestination(d1, ab.a);
    // The fixture's service row has no contact; give it one, with both flags.
    await d1
      .prepare(
        "UPDATE local_services SET contact_phone = ?, contact_email = ?, contact_consent = 1, publish_contact = 1 WHERE id = ?",
      )
      .bind(CONTACT.contactPhone, CONTACT.contactEmail, abIds("a").service)
      .run();
  });

  it("serves the contact of a consented, published row", async () => {
    expect(await repo.localServices.bySlug("boatman")).toMatchObject({
      contactPhone: CONTACT.contactPhone,
      contactEmail: CONTACT.contactEmail,
    });
  });

  it("hides it on every read once publish_contact is off, the row keeps it", async () => {
    await d1
      .prepare("UPDATE local_services SET publish_contact = 0 WHERE id = ?")
      .bind(abIds("a").service)
      .run();
    for (const row of [
      await repo.localServices.bySlug("boatman"),
      await repo.localServices.byId(abIds("a").service),
      ...(await repo.localServices.list()),
    ]) {
      expect(row).toMatchObject({ contactPhone: null, contactEmail: null });
    }
    const stored = await d1
      .prepare("SELECT contact_phone FROM local_services WHERE id = ?")
      .bind(abIds("a").service)
      .first();
    expect(stored).toEqual({ contact_phone: CONTACT.contactPhone });
  });

  it("hides it on every read once the service is a draft, the row keeps it", async () => {
    await d1
      .prepare("UPDATE local_services SET status = 'draft' WHERE id = ?")
      .bind(abIds("a").service)
      .run();
    for (const row of [
      await repo.localServices.bySlug("boatman"),
      await repo.localServices.byId(abIds("a").service),
      ...(await repo.localServices.list()),
    ]) {
      expect(row).toMatchObject({ contactPhone: null, contactEmail: null });
    }
    const stored = await d1
      .prepare("SELECT contact_phone FROM local_services WHERE id = ?")
      .bind(abIds("a").service)
      .first();
    expect(stored).toEqual({ contact_phone: CONTACT.contactPhone });
  });

  it("the table refuses publish_contact without consent (local_services_contact_consent)", async () => {
    await expect(
      d1
        .prepare(
          "UPDATE local_services SET contact_consent = 0, publish_contact = 1 WHERE id = ?",
        )
        .bind(abIds("a").service)
        .run(),
    ).rejects.toThrow(/local_services_contact_consent/);
  });
});
