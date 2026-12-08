// Contract of the first protected route (07-5). Looked up by name, so a
// missing operation fails an assertion here instead of breaking the import.
import { describe, expect, it } from "vitest";

import { OPERATIONS, errorEnvelopeSchema } from "./index";
import type { Operation } from "./operations";

const META = {
  destination: "cotijuba",
  locale: "en",
  fallback: false,
  generated_at: "2026-12-06T12:00:00.000Z",
  source: "api",
  valid_until: null,
  cache: "private-no-store",
} as const;

const PRINCIPAL = {
  email: "editor@example.org",
  role: "editor",
  destination_slug: "cotijuba",
} as const;

/** The registry entry, once it exists; undefined before. */
const whoami = () =>
  (OPERATIONS as Record<string, Operation | undefined>).getAdminWhoami;

describe("GET /v1/admin/destinations/:slug/whoami contract", () => {
  it("is one operation: GET, errors 400, 401, 403 and 500, behind the Access header", () => {
    const op = whoami();
    expect(op, "OPERATIONS.getAdminWhoami").toBeDefined();
    expect(op).toMatchObject({
      method: "GET",
      path: "/v1/admin/destinations/:slug/whoami",
      errors: [400, 401, 403, 500],
    });
    expect((op as { security?: unknown } | undefined)?.security).toBe(
      "cfAccess",
    );
  });

  it("a 404 is not among its errors: an unknown destination is a 403", () => {
    const errors = whoami()?.errors ?? [];
    expect(errors.length).toBeGreaterThan(0);
    expect(errors).not.toContain(404);
  });

  it("the success envelope holds the principal and nothing else", () => {
    const response = whoami()?.response;
    expect(response, "response schema").toBeDefined();
    const good = { data: { ...PRINCIPAL }, meta: { ...META } };
    expect(response!.safeParse(good).success).toBe(true);
    const principal = good.data;
    const bad: unknown[] = [
      { ...good, data: { ...principal, destination_id: "d-a" } },
      { ...good, data: { ...principal, token: "a.b.c" } },
      { ...good, data: { ...principal, role: "owner" } },
      { ...good, data: { ...principal, role: "EDITOR" } },
      { ...good, data: { ...principal, email: "no-at-sign" } },
      { ...good, data: { ...principal, email: "" } },
      { ...good, data: { ...principal, email: 42 } },
      {
        ...good,
        data: { ...principal, email: "a".repeat(243) + "@example.org" },
      },
      { ...good, data: { ...principal, email: undefined } },
      { ...good, data: { ...principal, destination_slug: "Not_A_Slug" } },
      { ...good, data: { ...principal, destination_slug: undefined } },
      { ...good, data: [principal] },
      {
        ...good,
        error: { code: "forbidden", reason: "x", message: "m", requestId: "r" },
      },
    ];
    for (const body of bad) {
      expect(response!.safeParse(body).success, JSON.stringify(body)).toBe(
        false,
      );
    }
    expect(
      Object.keys((response!.parse(good) as { data: object }).data).sort(),
    ).toEqual(["destination_slug", "email", "role"]);
  });

  it("its error is the shared error envelope, with the catalog's codes", () => {
    for (const code of ["unauthorized", "forbidden"]) {
      expect(
        errorEnvelopeSchema.safeParse({
          error: { code, reason: code, message: "m", requestId: "r" },
        }).success,
        code,
      ).toBe(true);
    }
  });

  it("takes the one slug validator and no query key", () => {
    const op = whoami();
    expect(op, "OPERATIONS.getAdminWhoami").toBeDefined();
    expect(op!.params).toBe(OPERATIONS.getDestination.params);
    expect(op!.params?.safeParse({ slug: "cotijuba" }).success).toBe(true);
    expect(op!.params?.safeParse({ slug: "Not_A_Slug" }).success).toBe(false);
    expect(op!.params?.safeParse({ slug: "cotijuba", id: "d-a" }).success).toBe(
      false,
    );
    expect(op!.query?.safeParse({}).success).toBe(true);
    expect(op!.query?.safeParse({ destination: "serra" }).success).toBe(false);
  });
});
