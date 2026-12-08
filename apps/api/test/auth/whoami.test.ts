import { createHash } from "node:crypto";

import { errorEnvelopeSchema } from "@guia-la/contracts";
import { createRepositoryContext } from "@guia-la/db";
import { describe, expect, it, vi } from "vitest";

import { createApp } from "../../src/app";
import { principalOf } from "../../src/context";
import { accessAuth, requireRole } from "../../src/middleware/auth";
import { cache } from "../../src/middleware/cache";
import { EDITORS, FIXED_NOW, world } from "../seed.test-helper";
import {
  FORBIDDEN,
  SERRA_WHOAMI,
  TOKEN,
  WHOAMI,
  bearing,
  byCategory,
  fingerprint,
  tokenFor,
} from "./route.test-helper";

const PRINCIPAL_A = {
  email: EDITORS.a,
  role: "editor",
  destination_slug: "cotijuba",
} as const;

type Body = { data: unknown; meta: Record<string, unknown> };
const body = async (res: Response) => (await res.json()) as Body;

describe("GET /v1/admin/destinations/:slug/whoami", () => {
  it("returns the caller's principal, private and never cached", async () => {
    const w = await world();
    const res = await w.get(WHOAMI, {
      headers: await bearing(w.token(EDITORS.a)),
    });
    expect(res.status).toBe(200);
    const parsed = await body(res);
    expect(parsed.data).toEqual(PRINCIPAL_A);
    expect(parsed.meta.cache).toBe("private-no-store");
    expect(parsed.meta.destination).toBe("cotijuba");
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("vary")).toBeNull();
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("answers with the role stored for that destination", async () => {
    const w = await world();
    const admin = await w.get(WHOAMI, {
      headers: await bearing(w.token(EDITORS.adminA)),
    });
    expect((await body(admin)).data).toEqual({
      email: EDITORS.adminA,
      role: "admin",
      destination_slug: "cotijuba",
    });
    const serra = await w.get(SERRA_WHOAMI, {
      headers: await bearing(w.token(EDITORS.b)),
    });
    expect((await body(serra)).data).toEqual({
      email: EDITORS.b,
      role: "editor",
      destination_slug: "serra",
    });
  });

  it("matches the stored email whatever case the token carries", async () => {
    const w = await world();
    const res = await w.get(WHOAMI, {
      headers: await bearing(tokenFor("Editor-A@Example.ORG")),
    });
    expect((await body(res)).data).toEqual(PRINCIPAL_A);
  });

  it("echoes the request id and the injected clock", async () => {
    const w = await world();
    const res = await w.get(WHOAMI, {
      headers: await bearing(w.token(EDITORS.a), {
        "x-request-id": "whoami-1",
      }),
    });
    expect(res.headers.get("x-request-id")).toBe("whoami-1");
    expect(res.status).toBe(200);
    expect((await body(res)).meta.generated_at).toBe(FIXED_NOW.toISOString());
  });

  it("an invalid slug is 400 once the token is verified, 401 without one", async () => {
    const w = await world();
    const path = "/v1/admin/destinations/Not_A_Slug/whoami";
    expect((await w.get(path)).status).toBe(401);
    const res = await w.get(path, {
      headers: await bearing(w.token(EDITORS.a)),
    });
    expect(res.status).toBe(400);
    expect(errorEnvelopeSchema.parse(await res.json()).error.code).toBe(
      "bad_request",
    );
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("an unknown query key is 400, a destination in the query included", async () => {
    const w = await world();
    const paths = [
      `${WHOAMI}?__unknown=1`,
      `${WHOAMI}?destination=serra`,
      `${WHOAMI}?locale=pt-BR`,
    ];
    for (const path of paths) {
      const res = await w.get(path, {
        headers: await bearing(w.token(EDITORS.a)),
      });
      expect(res.status, path).toBe(400);
    }
  });

  it("other methods are refused before the router sees them", async () => {
    const w = await world();
    for (const method of ["POST", "PUT", "DELETE"]) {
      const res = await w.get(WHOAMI, {
        method: method as "GET",
        headers: await bearing(w.token(EDITORS.a)),
      });
      expect(res.status, `${method} with a token`).toBe(405);
      expect(res.headers.get("allow")).toBe("GET, HEAD");
    }
    // Without a token every method is the same 401.
    expect((await w.get(WHOAMI, { method: "POST" })).status).toBe(401);
    // HEAD counts as GET.
    expect((await w.get(WHOAMI, { method: "HEAD" })).status).toBe(401);
    const head = await w.get(WHOAMI, {
      method: "HEAD",
      headers: await bearing(w.token(EDITORS.a)),
    });
    expect(head.status).toBe(200);
    expect(head.headers.get("cache-control")).toBe("private, no-store");
  });
});

describe("a verified email without a grant", () => {
  it.each([
    ["an email with no role anywhere", EDITORS.stranger, "cotijuba"],
    ["a Serra editor on Cotijuba", EDITORS.b, "cotijuba"],
    ["a Cotijuba editor on Serra", EDITORS.a, "serra"],
    ["a Cotijuba admin on Serra", EDITORS.adminA, "serra"],
    ["a destination that does not exist", EDITORS.a, "nowhere"],
    ["a destination named by a foreign id", EDITORS.a, "d-b"],
    ["a destination named by its own id", EDITORS.a, "d-a"],
    ["the empty-name destination", EDITORS.a, "vazio"],
  ])("%s is 403", async (_name, email, slug) => {
    const w = await world();
    const res = await w.get(`/v1/admin/destinations/${slug}/whoami`, {
      headers: await bearing(w.token(email)),
    });
    expect(res.status).toBe(403);
    expect((await fingerprint(res)).body).toBe(FORBIDDEN);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("does not reveal whether the destination exists", async () => {
    const w = await world();
    const prints = new Set<string>();
    for (const [email, slug] of [
      [EDITORS.stranger, "cotijuba"],
      [EDITORS.b, "cotijuba"],
      [EDITORS.a, "nowhere"],
      [EDITORS.a, "vazio"],
    ] as const) {
      const res = await w.get(`/v1/admin/destinations/${slug}/whoami`, {
        headers: await bearing(w.token(email)),
      });
      prints.add((await fingerprint(res)).body);
    }
    expect(prints).toEqual(new Set([FORBIDDEN]));
  });

  it("grants nothing from claims the token itself carries", async () => {
    const w = await world();
    const res = await w.get(WHOAMI, {
      headers: await bearing(
        tokenFor(EDITORS.b, {
          role: "admin",
          roles: ["admin", "editor"],
          destination: "cotijuba",
          groups: ["cotijuba-editors", "admins"],
        }),
      ),
    });
    expect(res.status).toBe(403);
  });

  it("never trusts a destination the client names", async () => {
    const w = await world();
    for (const header of [
      "x-destination",
      "x-destination-slug",
      "x-guia-destination",
      "x-tenant",
      "cf-access-destination",
    ]) {
      const res = await w.get(SERRA_WHOAMI, {
        headers: await bearing(w.token(EDITORS.a), { [header]: "cotijuba" }),
      });
      expect(res.status, header).toBe(403);
    }
    // A destination named in the query, or in the path of a query string, is no grant either.
    for (const path of [
      `${SERRA_WHOAMI}?destination=cotijuba`,
      `${SERRA_WHOAMI}?slug=cotijuba`,
    ]) {
      const res = await w.get(path, {
        headers: await bearing(w.token(EDITORS.a)),
      });
      expect(res.status, path).toBe(403);
    }
    const own = await w.get(WHOAMI, {
      headers: await bearing(w.token(EDITORS.a), { "x-destination": "serra" }),
    });
    expect((await body(own)).data).toEqual(PRINCIPAL_A);
  });

  it("asks the repository for one role, by email and the path's slug", async () => {
    const w = await world();
    const asked: string[] = [];
    const real = createRepositoryContext({ DB: w.stand });
    const app = createApp({
      auth: w.auth,
      // The tokens are minted for FIXED_NOW.
      now: () => FIXED_NOW,
      repo: {
        ...real,
        resolveEditorRole: () => {
          throw new Error("the all-roles lookup must not be used here");
        },
        resolveEditorRoleFor: (email, slug) => {
          asked.push(`${email}|${slug}`);
          return real.resolveEditorRoleFor(email, slug);
        },
      },
    });
    const serra = await app.request(SERRA_WHOAMI, {
      headers: { [TOKEN]: await tokenFor("Editor-B@Example.org") },
    });
    expect(serra.status).toBe(200);
    const cross = await app.request(WHOAMI, {
      headers: { [TOKEN]: await w.token(EDITORS.b) },
    });
    expect(cross.status).toBe(403);
    expect(asked).toEqual([`${EDITORS.b}|serra`, `${EDITORS.b}|cotijuba`]);
  });

  it("logs exactly one auth_forbidden line for a denial, holding no token, email or hash", async () => {
    const w = await world();
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const token = await w.token(EDITORS.b);
    try {
      const res = await w.get(WHOAMI, { headers: { [TOKEN]: token } });
      expect(res.status).toBe(403);
      expect(spy).toHaveBeenCalledTimes(1);
      const [entry] = byCategory(spy.mock.calls, "auth_forbidden");
      expect(entry).toEqual({
        category: "auth_forbidden",
        requestId: res.headers.get("x-request-id"),
        route: "/v1/admin/destinations/:slug/whoami",
        destination: "cotijuba",
      });
      expect(Object.keys(entry!).sort()).toEqual([
        "category",
        "destination",
        "requestId",
        "route",
      ]);
      const logged = JSON.stringify(spy.mock.calls);
      for (const part of token.split(".")) {
        expect(logged, "a token segment in the log").not.toContain(part);
      }
      expect(logged).not.toContain(EDITORS.b);
      expect(logged).not.toContain(EDITORS.b.split("@")[0]);
      expect(logged).not.toContain("@");
      for (const encoding of ["hex", "base64"] as const) {
        const hash = createHash("sha256").update(EDITORS.b).digest(encoding);
        expect(logged, `a ${encoding} email hash`).not.toContain(hash);
      }
    } finally {
      spy.mockRestore();
    }
  });

  it("a failing role lookup is a clean 500, never a 403 or a pass", async () => {
    const w = await world();
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const app = createApp({
        auth: w.auth,
        now: () => FIXED_NOW,
        repo: {
          ...createRepositoryContext({ DB: w.stand }),
          resolveEditorRoleFor: () =>
            Promise.reject(
              new Error("SELECT * FROM editor_roles WHERE email = 'x'"),
            ),
        },
      });
      const res = await app.request(WHOAMI, {
        headers: { [TOKEN]: await w.token(EDITORS.a) },
      });
      expect(res.status).toBe(500);
      const text = await res.text();
      expect(JSON.parse(text).error.code).toBe("internal_error");
      expect(text).not.toMatch(/SELECT|editor_roles/);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(byCategory(spy.mock.calls, "auth_forbidden")).toEqual([]);
    } finally {
      spy.mockRestore();
    }
  });
});

describe("the principal", () => {
  it("is frozen, and reaches a handler only through principalOf", async () => {
    const w = await world();
    w.app.get(
      "/v1/t/:slug/principal",
      cache("private-no-store"),
      accessAuth(w.auth),
      requireRole("editor"),
      (c) => {
        const first = principalOf(c);
        const forged = {
          email: "attacker@example.org",
          destinationSlug: "serra",
          role: "admin",
        } as const;
        // @ts-expect-error the principal is not a request variable; only requireRole sets it
        c.set("principal", forged);
        const after = principalOf(c);
        return c.json({
          same: first === after,
          frozen: Object.isFrozen(first),
          keys: Object.keys(first).sort(),
          value: after,
        });
      },
    );
    const res = await w.get("/v1/t/cotijuba/principal", {
      headers: await bearing(w.token(EDITORS.a)),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      same: true,
      frozen: true,
      keys: ["destinationSlug", "email", "role", "roleId"],
      value: {
        email: EDITORS.a,
        destinationSlug: "cotijuba",
        role: "editor",
        roleId: "role-a-editor",
      },
    });
  });

  it("is missing outside requireRole: principalOf throws into a clean 500", async () => {
    const w = await world();
    w.app.get("/v1/t/unset", (c) => c.json({ principal: principalOf(c) }));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await w.get("/v1/t/unset");
      expect(res.status).toBe(500);
      const text = await res.text();
      expect(JSON.parse(text).error.code).toBe("internal_error");
      expect(text).not.toContain("principal");
      expect(res.headers.get("cache-control")).toBe("no-store");
    } finally {
      spy.mockRestore();
    }
  });

  it("is absent for a request that only passed the token check", async () => {
    // accessAuth authenticates; on its own it grants nothing.
    const w = await world();
    w.app.get("/v1/t/token-only", accessAuth(w.auth), (c) => {
      try {
        principalOf(c);
        return c.json({ set: true });
      } catch {
        // No principal yet: that is what this test expects.
        return c.json({ set: false });
      }
    });
    const res = await w.get("/v1/t/token-only", {
      headers: await bearing(w.token(EDITORS.a)),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ set: false });
  });

  it("requireRole without accessAuth is a bug that fails closed: 500", async () => {
    const w = await world();
    w.app.get("/v1/t/:slug/orphan", requireRole("editor"), (c) => c.text("x"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const withToken = await w.get("/v1/t/cotijuba/orphan", {
        headers: await bearing(w.token(EDITORS.a)),
      });
      expect(withToken.status).toBe(500);
      expect((await w.get("/v1/t/cotijuba/orphan")).status).toBe(500);
      expect(byCategory(spy.mock.calls, "auth_forbidden")).toEqual([]);
    } finally {
      spy.mockRestore();
    }
  });
});
