// The guards of the /v1/admin place writes (07-6a): a cross-site request is
// refused, a write is JSON only and bounded, and authentication and the role
// come before any of that. A refused write changes no row.
import { describe, expect, it } from "vitest";

import { fingerprint, TOKEN, UNAUTHORIZED } from "../auth/route.test-helper";
import { EDITORS, world } from "../seed.test-helper";
import {
  adminPatch,
  adminPost,
  auditRows,
  counts,
  errorCode,
  placeBody,
  seedAdminPlaces,
  UUID,
} from "./places.test-helper";

const LIST = "/v1/admin/destinations/cotijuba/places";
const DETAIL = `${LIST}/${UUID.a.draft}`;
const CROSS_SITE = { "sec-fetch-site": "cross-site" };
const CAP = 32 * 1024;

describe("the write guards", () => {
  it("a cross-site request is 403 and writes nothing", async () => {
    const w = await world();
    await seedAdminPlaces(w);
    const before = await counts(w);
    for (const send of [
      () =>
        adminPost(w, "cotijuba", EDITORS.a, placeBody(), {
          headers: CROSS_SITE,
        }),
      () =>
        adminPatch(
          w,
          "cotijuba",
          UUID.a.draft,
          EDITORS.a,
          { version: 1, lat: 1 },
          {
            headers: CROSS_SITE,
          },
        ),
    ]) {
      const res = await send();
      expect(res.status).toBe(403);
      expect(await errorCode(res)).toBe("forbidden");
      expect(res.headers.get("cache-control")).toBe("no-store");
    }
    expect(await counts(w)).toEqual(before);
    expect(await auditRows(w)).toHaveLength(0);
    // Same-origin, same-site and a user navigation are not cross-site.
    for (const value of ["same-origin", "same-site", "none"]) {
      const res = await adminPost(
        w,
        "cotijuba",
        EDITORS.a,
        placeBody({ slug: `site-${value}` }),
        {
          headers: { "sec-fetch-site": value },
        },
      );
      expect(res.status, value).toBe(201);
    }
    // A caller that sends no Sec-Fetch-Site at all (not a browser) is taken.
    expect(
      (
        await adminPost(
          w,
          "cotijuba",
          EDITORS.a,
          placeBody({ slug: "site-absent" }),
        )
      ).status,
    ).toBe(201);
  });

  it("a request that is not JSON is 400 and writes nothing", async () => {
    const w = await world();
    await seedAdminPlaces(w);
    const before = await counts(w);
    const valid = JSON.stringify(placeBody());
    const refused: [string, Record<string, string>, unknown][] = [
      ["plain text carrying JSON", { "content-type": "text/plain" }, valid],
      [
        "a form post",
        { "content-type": "application/x-www-form-urlencoded" },
        "slug=praia-nova",
      ],
      ["text/json", { "content-type": "text/json" }, valid],
      ["a JSON profile", { "content-type": "application/ld+json" }, valid],
      ["JSON that is not an object", {}, []],
      ["broken JSON", {}, "{"],
      ["an empty body", {}, ""],
    ];
    for (const [name, headers, data] of refused) {
      const post = await adminPost(w, "cotijuba", EDITORS.a, data, { headers });
      expect(post.status, name).toBe(400);
      expect(await errorCode(post), name).toBe("bad_request");
    }
    const patch = await adminPatch(
      w,
      "cotijuba",
      UUID.a.draft,
      EDITORS.a,
      valid,
      {
        headers: { "content-type": "text/plain" },
      },
    );
    expect(patch.status).toBe(400);
    // No Content-Type at all.
    const bare = await w.get(LIST, {
      method: "POST",
      body: valid,
      headers: { [TOKEN]: await w.token(EDITORS.a) },
    });
    expect(bare.status).toBe(400);
    // Parameters on the type are fine.
    const typed = await adminPost(w, "cotijuba", EDITORS.a, placeBody(), {
      headers: { "content-type": "application/json; charset=utf-8" },
    });
    expect(typed.status).toBe(201);
    expect(await auditRows(w)).toHaveLength(1);
    expect(await counts(w)).toEqual({
      ...before,
      placesA: before.placesA + 1,
      auditA: before.auditA + 1,
    });
  });

  it("a body over 32 KiB is 400 and writes nothing; one of exactly 32 KiB is taken", async () => {
    const w = await world();
    const base = JSON.stringify(placeBody()).length;
    // `license` absorbs the difference; the body is ASCII, so characters are bytes.
    const ofSize = (size: number) =>
      placeBody({ license: "x".repeat(size - base + "CC-BY-4.0".length) });
    expect(JSON.stringify(ofSize(CAP)).length).toBe(CAP);
    expect(JSON.stringify(ofSize(CAP + 1)).length).toBe(CAP + 1);
    const atCap = await adminPost(w, "cotijuba", EDITORS.a, ofSize(CAP));
    expect(atCap.status).toBe(201);
    const over = await adminPost(w, "cotijuba", EDITORS.a, ofSize(CAP + 1));
    expect(over.status).toBe(400);
    expect(await errorCode(over)).toBe("bad_request");
    expect(await auditRows(w)).toHaveLength(1);
  });

  it("authentication and the role come before the body is looked at", async () => {
    const w = await world();
    await seedAdminPlaces(w);
    const before = await counts(w);
    const hostile = {
      "sec-fetch-site": "cross-site",
      "content-type": "text/plain",
    };
    // No token: 401, whatever the body, the type or the site.
    for (const send of [
      () => adminPost(w, "cotijuba", undefined, "slug=x", { headers: hostile }),
      () =>
        adminPatch(w, "cotijuba", UUID.a.draft, undefined, "slug=x", {
          headers: hostile,
        }),
      () => adminPost(w, "cotijuba", undefined, placeBody()),
    ]) {
      const res = await send();
      expect(res.status).toBe(401);
      expect((await fingerprint(res)).body).toBe(UNAUTHORIZED);
    }
    // A verified token without a role for the destination: 403, even for a
    // cross-site body that is not JSON.
    for (const email of [EDITORS.b, EDITORS.stranger]) {
      const post = await adminPost(w, "cotijuba", email, "not json", {
        headers: hostile,
      });
      expect(post.status, email).toBe(403);
      const patch = await adminPatch(
        w,
        "cotijuba",
        UUID.a.draft,
        email,
        "not json",
        {
          headers: hostile,
        },
      );
      expect(patch.status, email).toBe(403);
    }
    expect(await counts(w)).toEqual(before);
    expect(await auditRows(w)).toHaveLength(0);
  });

  it("the token in a cookie only is 401 on every place route and method", async () => {
    const w = await world();
    await seedAdminPlaces(w);
    const cookie = "CF_Authorization=" + (await w.token(EDITORS.a));
    const json = { cookie, "content-type": "application/json" };
    const sends: [string, RequestInit][] = [
      [LIST, {}],
      [DETAIL, {}],
      [
        LIST,
        { method: "POST", body: JSON.stringify(placeBody()), headers: json },
      ],
      [
        DETAIL,
        {
          method: "PATCH",
          body: JSON.stringify({ version: 1, lat: 1 }),
          headers: json,
        },
      ],
    ];
    for (const [path, init] of sends) {
      const res = await w.get(path, {
        ...init,
        headers: { ...init.headers, cookie },
      });
      expect(res.status, `${init.method ?? "GET"} ${path}`).toBe(401);
      expect((await fingerprint(res)).body).toBe(UNAUTHORIZED);
    }
    expect(await auditRows(w)).toHaveLength(0);
  });

  it("other methods on the collection are 405 with Allow, after the token check", async () => {
    const w = await world();
    for (const method of ["PUT", "DELETE"]) {
      const res = await w.get(LIST, {
        method: method as "GET",
        headers: { [TOKEN]: await w.token(EDITORS.a) },
      });
      expect(res.status, method).toBe(405);
      expect(res.headers.get("allow"), method).toBe("GET, HEAD, POST");
    }
    const posted = await w.get(DETAIL, {
      method: "POST",
      headers: { [TOKEN]: await w.token(EDITORS.a) },
    });
    expect(posted.status).toBe(405);
    expect(posted.headers.get("allow")).toBe("GET, HEAD, PATCH");
    // Without a token every method is the same 401.
    for (const [path, method] of [
      [LIST, "PUT"],
      [DETAIL, "POST"],
    ] as const) {
      expect((await w.get(path, { method: method as "GET" })).status).toBe(401);
    }
  });
});
