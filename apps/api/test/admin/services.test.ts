// 08-5c: the editor service routes end to end. An editor records a service
// and the person's consent, the public directory shows the contact only once
// consent, the editor's choice and publication all hold, and a withdrawal
// takes the number off the public route in the same write.
import {
  adminServiceListResponseSchema,
  adminServiceResponseSchema,
  localServiceResponseSchema,
} from "@guia-la/contracts";
import { seedRows } from "@guia-la/db/test-support";
import { beforeEach, describe, expect, it } from "vitest";

import { TOKEN } from "../auth/route.test-helper";
import { EDITORS, IDS, SERVICE, world } from "../seed.test-helper";
import type { World } from "../seed.test-helper";
import { serviceBody } from "./services.test-helper";

let w: World;
beforeEach(async () => {
  w = await world();
});

const BASE = "/v1/admin/destinations/cotijuba/services";

async function send(
  path: string,
  method: string,
  email: string,
  body?: unknown,
): Promise<Response> {
  return w.get(path, {
    method,
    headers: {
      [TOKEN]: await w.token(email),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function created(over: Record<string, unknown> = {}) {
  const res = await send(BASE, "POST", EDITORS.a, serviceBody("a", over));
  const text = await res.text();
  expect(res.status, text).toBe(201);
  return adminServiceResponseSchema.parse(JSON.parse(text)).data;
}

const publicOf = async (slug: string) =>
  w.get(`/v1/destinations/cotijuba/services/${slug}`);

describe("editor service routes (08-5c)", () => {
  it("records a service and the consent decision, and shows the contact publicly only once published", async () => {
    const service = await created({
      contact_phone: "(00) 0000-0042",
      contact_consent: true,
      publish_contact: true,
    });
    expect(service).toMatchObject({
      status: "draft",
      version: 1,
      contact_phone: "(00) 0000-0042",
      contact_consent: true,
      publish_contact: true,
    });
    // A draft is not on the public directory at all.
    expect((await publicOf("novo-servico")).status).toBe(404);
    const published = await send(
      `${BASE}/${service.id}/publish`,
      "POST",
      EDITORS.a,
      { version: 1 },
    );
    expect(published.status, await published.clone().text()).toBe(200);
    const visible = localServiceResponseSchema.parse(
      await (await publicOf("novo-servico")).json(),
    );
    expect(visible.data.contact).toEqual({
      phone: "(00) 0000-0042",
      email: null,
    });
  });

  it("takes the number off the public route when consent is withdrawn, and keeps it for the editor", async () => {
    const service = await created({
      contact_phone: "(00) 0000-0042",
      contact_consent: true,
      publish_contact: true,
    });
    await send(`${BASE}/${service.id}/publish`, "POST", EDITORS.a, {
      version: 1,
    });
    const withdrawn = await send(`${BASE}/${service.id}`, "PATCH", EDITORS.a, {
      version: 2,
      contact_consent: false,
    });
    const body = adminServiceResponseSchema.parse(await withdrawn.json());
    expect(body.data).toMatchObject({
      contact_consent: false,
      publish_contact: false,
      contact_phone: "(00) 0000-0042",
      version: 3,
    });
    const visible = localServiceResponseSchema.parse(
      await (await publicOf("novo-servico")).json(),
    );
    expect(visible.data.contact).toBeNull();
    // Publishing the contact again without consent is refused.
    const refused = await send(`${BASE}/${service.id}`, "PATCH", EDITORS.a, {
      version: 3,
      publish_contact: true,
    });
    expect(refused.status).toBe(422);
  });

  it("reaches a service stored under a text id, so its contact can still be withdrawn", async () => {
    // Codex review on #173: the column is text and the Cotijuba fixture uses
    // ids like fx-svc-001; the editor routes must not refuse them.
    await seedRows(w.stand, w.a, "localServices", [
      {
        id: "fx-svc-001",
        createdBy: "role-a-editor",
        slug: "texto",
        placeId: IDS.a.place,
        content: {
          en: { name: "SEED-A texto", summary: "s", machineTranslated: false },
        },
        contactPhone: "(00) 0000-0001",
        contactEmail: null,
        contactConsent: true,
        publishContact: true,
        source: "seed-A",
        sourceUrl: "https://example.invalid/A",
        checkedAt: new Date("2026-11-01T00:00:00.000Z"),
        license: "CC-BY-4.0",
        status: "published",
      },
    ]);
    const detail = await send(`${BASE}/fx-svc-001`, "GET", EDITORS.a);
    const text = await detail.text();
    expect(detail.status, text).toBe(200);
    const withdrawn = await send(`${BASE}/fx-svc-001`, "PATCH", EDITORS.a, {
      version: 1,
      contact_consent: false,
    });
    expect(withdrawn.status, await withdrawn.clone().text()).toBe(200);
    expect(
      adminServiceResponseSchema.parse(await withdrawn.json()).data,
    ).toMatchObject({ contact_consent: false, publish_contact: false });
    // A path segment that is no id at all is still refused.
    expect((await send(`${BASE}/bad%20id`, "GET", EDITORS.a)).status).toBe(400);
  });

  it("keeps the case of a stored text id, and never edits its lowercase twin", async () => {
    // Codex review on #173: text ids are case-sensitive; only a UUID is
    // compared without case.
    const row = (id: string, slug: string) => ({
      id,
      createdBy: "role-a-editor",
      slug,
      placeId: IDS.a.place,
      content: {
        en: { name: "SEED-A " + slug, summary: "s", machineTranslated: false },
      },
      contactPhone: null,
      contactEmail: null,
      contactConsent: false,
      publishContact: false,
      source: "seed-A",
      sourceUrl: "https://example.invalid/A",
      checkedAt: new Date("2026-11-01T00:00:00.000Z"),
      license: "CC-BY-4.0",
      status: "draft" as const,
    });
    await seedRows(w.stand, w.a, "localServices", [
      row("FX-svc-002", "maiusculo"),
      row("fx-svc-002", "minusculo"),
    ]);
    const upper = await send(`${BASE}/FX-svc-002`, "GET", EDITORS.a);
    expect(upper.status, await upper.clone().text()).toBe(200);
    expect(adminServiceResponseSchema.parse(await upper.json()).data.slug).toBe(
      "maiusculo",
    );
    const patched = await send(`${BASE}/FX-svc-002`, "PATCH", EDITORS.a, {
      version: 1,
      license: "CC0-1.0",
    });
    expect(patched.status, await patched.clone().text()).toBe(200);
    const published = await send(
      `${BASE}/FX-svc-002/publish`,
      "POST",
      EDITORS.a,
      {
        version: 2,
      },
    );
    expect(published.status, await published.clone().text()).toBe(200);
    const twin = adminServiceResponseSchema.parse(
      await (await send(`${BASE}/fx-svc-002`, "GET", EDITORS.a)).json(),
    ).data;
    expect(twin).toMatchObject({
      license: "CC-BY-4.0",
      version: 1,
      status: "draft",
    });
    // A UUID still matches in any case.
    expect(
      (await send(`${BASE}/${SERVICE.a.toUpperCase()}`, "GET", EDITORS.a))
        .status,
    ).toBe(200);
  });

  it("refuses to publish a contact the public directory would reject, as 422", async () => {
    await seedRows(w.stand, w.a, "localServices", [
      {
        id: "fx-svc-legado",
        createdBy: "role-a-editor",
        slug: "legado",
        placeId: IDS.a.place,
        content: {
          en: { name: "SEED-A legado", summary: "s", machineTranslated: false },
        },
        contactPhone: "call me",
        contactEmail: null,
        contactConsent: true,
        publishContact: true,
        source: "seed-A",
        sourceUrl: "https://example.invalid/A",
        checkedAt: new Date("2026-11-01T00:00:00.000Z"),
        license: "CC-BY-4.0",
        status: "draft",
      },
    ]);
    const res = await send(`${BASE}/fx-svc-legado/publish`, "POST", EDITORS.a, {
      version: 1,
    });
    expect(res.status, await res.clone().text()).toBe(422);
  });

  it("audits every write with the editor's grant id and changed column names only", async () => {
    const service = await created({
      contact_phone: "(00) 0000-0042",
    });
    await send(`${BASE}/${service.id}`, "PATCH", EDITORS.a, {
      version: 1,
      contact_consent: true,
    });
    const rows = (
      await w.stand
        .prepare(
          "SELECT editor, action, entity_type, after_summary FROM content_audit WHERE entity_id = ? ORDER BY id",
        )
        .bind(service.id)
        .all()
    ).results as Record<string, string>[];
    expect(rows.map((r) => [r.action, r.editor, r.entity_type])).toEqual([
      ["create", "role-a-editor", "local_service"],
      ["update", "role-a-editor", "local_service"],
    ]);
    expect(JSON.parse(rows[1]!.after_summary!)).toEqual({
      version: 2,
      changed: ["contact_consent"],
    });
    expect(JSON.stringify(rows)).not.toContain("0000-0042");
  });

  it("lets only the creator or an admin change the state, and keeps each destination apart", async () => {
    // The world's Cotijuba service was created by editor A.
    const asAdmin = await send(
      `${BASE}/${SERVICE.a}/unpublish`,
      "POST",
      EDITORS.adminA,
      { version: 1 },
    );
    expect(asAdmin.status).toBe(200);
    const other = await send(
      `/v1/admin/destinations/serra/services/${SERVICE.a}`,
      "GET",
      EDITORS.b,
    );
    expect(other.status).toBe(404);
  });

  it("lists every service, drafts included, a page at a time", async () => {
    await created({ slug: "s-1" });
    await created({ slug: "s-2" });
    const first = adminServiceListResponseSchema.parse(
      await (await send(`${BASE}?limit=2`, "GET", EDITORS.a)).json(),
    );
    expect(first.data).toHaveLength(2);
    expect(first.next_cursor).not.toBeNull();
    const next = adminServiceListResponseSchema.parse(
      await (
        await send(
          `${BASE}?limit=2&cursor=${first.next_cursor!}`,
          "GET",
          EDITORS.a,
        )
      ).json(),
    );
    expect(next.next_cursor).toBeNull();
    const all = [...first.data, ...next.data];
    expect(all.map((s) => s.slug).sort()).toEqual(["mototaxi", "s-1", "s-2"]);
    expect(all.some((s) => s.status === "draft")).toBe(true);
  });
});
