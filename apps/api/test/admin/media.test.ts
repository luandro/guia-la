// 07-6b: media registration under /v1/admin. It is metadata only (no upload
// until 07-7), it stays a draft, it is audited with the write, and a place id
// of another destination is refused by the route and by the composite key.
import { describe, expect, it } from "vitest";

import { EDITORS, world } from "../seed.test-helper";
import {
  errorCode as code,
  seedAdminPlaces,
  UUID,
  UUID_RE,
} from "./places.test-helper";
import { adminMedia, mediaBody, writeCounts } from "./writes.test-helper";

describe("POST .../places/:placeId/media", () => {
  it("registers metadata as a draft with an audit row, and no upload surface", async () => {
    const w = await world();
    await seedAdminPlaces(w);
    const before = await writeCounts(w);
    const res = await adminMedia(w, "cotijuba", UUID.a.draft, EDITORS.a);
    const text = await res.text();
    expect(res.status, text).toBe(201);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    const { data } = JSON.parse(text);
    expect(data).toMatchObject({
      place_id: UUID.a.draft,
      storage_key: "media/praia.jpg",
      attribution: "A photographer",
      license: "CC-BY-4.0",
      status: "draft",
    });
    expect(data.id).toMatch(UUID_RE);
    // The response is the metadata: nothing to upload to.
    expect(Object.keys(data).sort()).toEqual(
      [
        "alt",
        "attribution",
        "checked_at",
        "id",
        "license",
        "place_id",
        "rights_note",
        "source",
        "source_url",
        "status",
        "storage_key",
      ].sort(),
    );
    expect(await writeCounts(w)).toEqual({
      ...before,
      mediaA: before.mediaA + 1,
      auditA: before.auditA + 1,
    });
    const audit = (
      await w.stand.prepare("SELECT * FROM content_audit ORDER BY id").all()
    ).results as Record<string, unknown>[];
    expect(audit).toMatchObject([
      {
        destination_id: "d-a",
        editor: "redacted",
        actor_role: "editor",
        entity_type: "media",
        entity_id: data.id,
        action: "create",
        after_summary: '{"status":"draft"}',
      },
    ]);
  });

  it("is 422 without a license or without attribution, and writes nothing", async () => {
    const w = await world();
    await seedAdminPlaces(w);
    const before = await writeCounts(w);
    for (const [name, data] of [
      ["no license", mediaBody({ license: undefined })],
      ["no attribution", mediaBody({ attribution: undefined })],
      ["a blank license", mediaBody({ license: "  " })],
    ] as const) {
      const res = await adminMedia(
        w,
        "cotijuba",
        UUID.a.draft,
        EDITORS.a,
        data,
      );
      expect(res.status, name).toBe(422);
      expect(await code(res), name).toBe("unprocessable");
    }
    expect(await writeCounts(w)).toEqual(before);
  });

  it("refuses another destination's place id, by route and by the composite key", async () => {
    const w = await world();
    await seedAdminPlaces(w);
    const before = await writeCounts(w);
    const res = await adminMedia(w, "cotijuba", UUID.b.draft, EDITORS.a);
    expect(res.status).toBe(404);
    expect(await code(res)).toBe("not_found");
    expect(await writeCounts(w)).toEqual(before);
    // The database refuses it even when the route is out of the way.
    await expect(
      w.stand
        .prepare(
          "INSERT INTO media (id, destination_id, place_id, storage_key, attribution, rights_note, alt, source, source_url, checked_at, license) VALUES ('mx', 'd-a', ?, 'k', 'a', 'n', '{}', 's', 'https://u.invalid', 1, 'CC0')",
        )
        .bind(UUID.b.draft)
        .run(),
    ).rejects.toThrow(/FOREIGN KEY/i);
  });

  it("a missing place is 404 and a place id that is not a UUID is 400", async () => {
    const w = await world();
    await seedAdminPlaces(w);
    expect(
      (await adminMedia(w, "cotijuba", UUID.missing, EDITORS.a)).status,
    ).toBe(404);
    expect(
      (await adminMedia(w, "cotijuba", "pa-draft", EDITORS.a)).status,
    ).toBe(400);
  });

  it("refuses a bad body: an unknown key, an unknown alt locale, an empty storage key", async () => {
    const w = await world();
    await seedAdminPlaces(w);
    const before = await writeCounts(w);
    for (const [name, data] of [
      ["place in the body", mediaBody({ place_id: UUID.a.draft })],
      [
        "an unknown alt locale",
        mediaBody({ alt: { xx: { text: "x", machineTranslated: false } } }),
      ],
      ["an empty storage key", mediaBody({ storage_key: "" })],
      ["an http source", mediaBody({ source_url: "http://example.invalid/x" })],
    ] as const) {
      const res = await adminMedia(
        w,
        "cotijuba",
        UUID.a.draft,
        EDITORS.a,
        data,
      );
      expect(res.status, name).toBe(400);
      expect(await code(res), name).toBe("bad_request");
    }
    expect(await writeCounts(w)).toEqual(before);
  });

  it("guards: anonymous 401, the other destination's editor 403, cross-site 403", async () => {
    const w = await world();
    await seedAdminPlaces(w);
    expect(
      (await adminMedia(w, "cotijuba", UUID.a.draft, undefined)).status,
    ).toBe(401);
    expect(
      (await adminMedia(w, "cotijuba", UUID.a.draft, EDITORS.b)).status,
    ).toBe(403);
    expect(
      (
        await adminMedia(w, "cotijuba", UUID.a.draft, EDITORS.a, mediaBody(), {
          headers: { "sec-fetch-site": "cross-site" },
        })
      ).status,
    ).toBe(403);
  });
});
