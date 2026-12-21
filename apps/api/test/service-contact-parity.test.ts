import { serviceContactSchema } from "@guia-la/contracts";
import { visibleContactValid } from "@guia-la/db";
import { describe, expect, it } from "vitest";

// 08-5c (Codex review on #172): the editor writes refuse a visible contact
// the public contract would reject. packages/db cannot depend on
// packages/contracts, so this keeps the two rules equal on one table.

const PHONES = [
  "(00) 0000-0001",
  "+55 91 90000-0001",
  "+55 (91) 90000-0001",
  "91.9000.0001",
  "123",
  "call me",
  "+",
  "--123456",
  "12  3456",
  "1234567890123456",
  "(91) 90000-0001)",
  "+55 91 90000-0001 ",
  "0".repeat(33),
];
const EMAILS = [
  "a@example.invalid",
  "ana.silva@example.org",
  "not-an-email",
  "a@b",
  " a@example.org",
];

describe("the visible-contact rule matches the public contract", () => {
  it("agrees on every sample phone and email", () => {
    for (const phone of PHONES) {
      const contract = serviceContactSchema.safeParse({
        phone,
        email: null,
      }).success;
      const db = visibleContactValid({
        contactConsent: true,
        publishContact: true,
        contactPhone: phone,
        contactEmail: null,
      });
      expect(db, phone).toBe(contract);
    }
    for (const email of EMAILS) {
      const contract = serviceContactSchema.safeParse({
        phone: null,
        email,
      }).success;
      const db = visibleContactValid({
        contactConsent: true,
        publishContact: true,
        contactPhone: null,
        contactEmail: email,
      });
      expect(db, email).toBe(contract);
    }
  });

  it("does not judge a contact nobody sees", () => {
    expect(
      visibleContactValid({
        contactConsent: true,
        publishContact: false,
        contactPhone: "call me",
        contactEmail: "nope",
      }),
    ).toBe(true);
  });
});
