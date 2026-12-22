// Editor local service routes under /v1/admin (08-5c): every service of the
// path's destination, and the writes on one, on the pattern of the place
// routes (07-6a, 07-6b). Every route needs a role for that destination; a
// write is JSON only and never cross-site; a state change is the creator's or
// an admin's. The editor sees the stored contact and the consent flags; the
// public routes still show a contact only when consented and published.
import { isBlank } from "@guia-la/core";
import type { Locale } from "@guia-la/core";
import {
  OPERATIONS,
  adminServiceCreateBody,
  adminServiceDataSchema,
  adminServiceUpdateBody,
} from "@guia-la/contracts";
import type {
  AdminServiceCreateInput,
  AdminServiceData,
  AdminServiceUpdateInput,
} from "@guia-la/contracts";
import type {
  Repository,
  ServiceCreateInput,
  ServicePatch,
  ServiceWriteFailure,
  ServiceWriteResult,
} from "@guia-la/db";
import type { Context } from "hono";
import { Hono } from "hono";
import { routePath } from "hono/route";

import type { ApiEnv } from "../../../app";
import { readJsonBody } from "../../../body";
import { principalOf } from "../../../context";
import { fail, ok } from "../../../envelope";
import type { MetaOptions } from "../../../envelope";
import { hasDefaultEntry } from "../../../locale";
import { requireRole } from "../../../middleware/auth";
import { cache } from "../../../middleware/cache";
import { parseQuery } from "../../../query";
import { cursorOf, idOfCursor } from "./places";
import { actorOf, jsonWrite, metaOf, scopeFor } from "./shared";

type ServiceRow = NonNullable<
  Awaited<ReturnType<Repository["localServices"]["stored"]>>
>;

/** A stored service as the wire contract has it, or null (logged without values) when it cannot be served. */
function presentService(row: ServiceRow): AdminServiceData | null {
  try {
    const parsed = adminServiceDataSchema.safeParse({
      id: row.id,
      slug: row.slug,
      place_id: row.placeId,
      content: row.content,
      contact_phone: row.contactPhone,
      contact_email: row.contactEmail,
      contact_consent: row.contactConsent,
      publish_contact: row.publishContact,
      source: row.source,
      source_url: row.sourceUrl,
      checked_at: row.checkedAt.toISOString(),
      license: row.license,
      status: row.status,
      version: row.version,
    });
    if (parsed.success) return parsed.data;
  } catch {
    // A value the contract cannot even read: dropped like a failing one.
  }
  console.error("response row dropped", {
    category: "contract_violation",
    kind: "admin_service",
  });
  return null;
}

function refusedService(
  c: Context<ApiEnv>,
  reason: ServiceWriteFailure,
): Response {
  switch (reason) {
    case "not_found":
      return fail(c, 404, "not_found");
    case "not_owner":
      return fail(c, 403, "forbidden");
    case "invalid_source_url":
      return fail(c, 400, "bad_request");
    case "stale":
    case "slug_taken":
    case "wrong_status":
      return fail(c, 409, "conflict");
    case "unknown_place":
    case "ineligible":
    case "consent_required":
    case "invalid_contact":
      return fail(c, 422, "unprocessable");
  }
}

function answerService(
  c: Context<ApiEnv>,
  result: ServiceWriteResult,
  meta: MetaOptions,
): Response {
  if (!result.ok) return refusedService(c, result.reason);
  const service = presentService(result.row);
  if (service === null) {
    throw new Error("a committed write cannot be presented");
  }
  return ok(c, service, meta);
}

function toInput(body: AdminServiceCreateInput): ServiceCreateInput {
  return {
    slug: body.slug,
    placeId: body.place_id,
    content: body.content,
    contactPhone: body.contact_phone,
    contactEmail: body.contact_email,
    contactConsent: body.contact_consent,
    publishContact: body.publish_contact,
    source: body.source,
    sourceUrl: body.source_url,
    checkedAt: new Date(body.checked_at),
    license: body.license,
  };
}

function toPatch(body: AdminServiceUpdateInput): ServicePatch {
  const patch: ServicePatch = {};
  if (body.slug !== undefined) patch.slug = body.slug;
  if (body.place_id !== undefined) patch.placeId = body.place_id;
  if (body.content !== undefined) patch.content = body.content;
  if (body.contact_phone !== undefined) patch.contactPhone = body.contact_phone;
  if (body.contact_email !== undefined) patch.contactEmail = body.contact_email;
  if (body.contact_consent !== undefined) {
    patch.contactConsent = body.contact_consent;
  }
  if (body.publish_contact !== undefined) {
    patch.publishContact = body.publish_contact;
  }
  if (body.source !== undefined) patch.source = body.source;
  if (body.source_url !== undefined) patch.sourceUrl = body.source_url;
  if (body.checked_at !== undefined) {
    patch.checkedAt = new Date(body.checked_at);
  }
  if (body.license !== undefined) patch.license = body.license;
  return patch;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The id as stored: a UUID is matched in any case (new services store it
 * lowercase), any other text id exactly, since local_services.id is
 * case-sensitive text (Codex review on #173).
 */
const storedId = (id: string) => (UUID.test(id) ? id.toLowerCase() : id);

/** A service may be published only with provenance and a reviewed default-locale entry, as a place. */
function publishable(row: ServiceRow, defaultLocale: Locale, now: Date) {
  if (!hasDefaultEntry(row.content, defaultLocale)) return false;
  const entry = row.content[defaultLocale];
  if (entry === undefined) return false;
  return (
    !isBlank(entry.name) &&
    !isBlank(entry.summary) &&
    entry.machineTranslated === false &&
    !isBlank(row.source) &&
    !isBlank(row.license) &&
    row.checkedAt.getTime() <= now.getTime()
  );
}

async function transition(
  action: "publish" | "unpublish",
  c: Context<ApiEnv>,
  slug: string,
  serviceIdParam: string,
): Promise<Response> {
  const operation =
    action === "publish"
      ? OPERATIONS.publishAdminService
      : OPERATIONS.unpublishAdminService;
  const scope = await scopeFor(c, slug);
  const body = await readJsonBody(c);
  if (!body.ok) return fail(c, 400, "bad_request");
  const parsed = operation.body.safeParse(body.value);
  if (!parsed.success) return fail(c, 400, "bad_request");
  const version = parsed.data.version;
  const serviceId = storedId(serviceIdParam);
  const stored = await scope.repo.localServices.stored(serviceId);
  if (stored === null) return fail(c, 404, "not_found");
  const presented = presentService(stored);
  if (action === "unpublish" && presented === null) {
    return fail(c, 404, "not_found");
  }
  const principal = principalOf(c);
  // An editor may change the state of a service they created; an admin any.
  if (principal.role !== "admin" && stored.createdBy !== principal.roleId) {
    console.error("access denied", {
      category: "auth_forbidden",
      requestId: c.get("requestId"),
      route: routePath(c),
      destination: scope.destination.slug,
    });
    return fail(c, 403, "forbidden");
  }
  if (stored.version !== version) return fail(c, 409, "conflict");
  const target = action === "publish" ? "published" : "draft";
  if (stored.status === target) {
    if (presented === null) return fail(c, 404, "not_found");
    return answerService(
      c,
      { ok: true, row: stored, changed: [] },
      metaOf(scope),
    );
  }
  if (
    action === "publish" &&
    !publishable(stored, scope.destination.defaultLocale, c.get("now")())
  ) {
    return fail(c, 422, "unprocessable");
  }
  if (presented === null) return fail(c, 404, "not_found");
  const actor = actorOf(c);
  const result =
    action === "publish"
      ? await scope.repo.localServices.publish(serviceId, version, actor)
      : await scope.repo.localServices.unpublish(serviceId, version, actor);
  if (
    result.ok &&
    result.changed.length === 0 &&
    presentService(result.row) === null
  ) {
    return fail(c, 404, "not_found");
  }
  return answerService(c, result, metaOf(scope));
}

export function adminServiceRoutes() {
  const r = new Hono<ApiEnv>();
  const route = cache("private-no-store");

  r.get(
    "/destinations/:slug/services",
    route,
    requireRole("editor"),
    async (c) => {
      const params = OPERATIONS.listAdminServices.params.safeParse(
        c.req.param(),
      );
      if (!params.success) return fail(c, 400, "bad_request");
      const query = parseQuery(c, OPERATIONS.listAdminServices.query);
      if (query === null || !query.ok) return fail(c, 400, "bad_request");
      const scope = await scopeFor(c, params.data.slug);
      let after: string | undefined;
      if (query.data.cursor !== undefined) {
        const id = idOfCursor(query.data.cursor);
        if (id === null) return fail(c, 400, "bad_request");
        after = id;
      }
      const page = await scope.repo.localServices.all({
        limit: query.data.limit ?? 50,
        after,
      });
      const services: AdminServiceData[] = [];
      for (const row of page.rows) {
        const service = presentService(row);
        if (service !== null) services.push(service);
      }
      const last = page.rows.at(-1);
      return ok(c, services, {
        ...metaOf(scope),
        nextCursor:
          page.more && last !== undefined ? cursorOf(c, last.id) : null,
      });
    },
  );

  r.post(
    "/destinations/:slug/services",
    route,
    requireRole("editor"),
    jsonWrite,
    async (c) => {
      const params = OPERATIONS.createAdminService.params.safeParse(
        c.req.param(),
      );
      if (!params.success) return fail(c, 400, "bad_request");
      const query = parseQuery(c, OPERATIONS.createAdminService.query);
      if (query === null || !query.ok) return fail(c, 400, "bad_request");
      const scope = await scopeFor(c, params.data.slug);
      const body = await readJsonBody(c);
      if (!body.ok) return fail(c, 400, "bad_request");
      const parsed = adminServiceCreateBody(
        scope.destination.defaultLocale,
      ).safeParse(body.value);
      if (!parsed.success) return fail(c, 400, "bad_request");
      const result = await scope.repo.localServices.create(
        toInput(parsed.data),
        actorOf(c),
      );
      return answerService(c, result, { ...metaOf(scope), status: 201 });
    },
  );

  r.get(
    "/destinations/:slug/services/:serviceId",
    route,
    requireRole("editor"),
    async (c) => {
      const params = OPERATIONS.getAdminService.params.safeParse(c.req.param());
      if (!params.success) return fail(c, 400, "bad_request");
      const query = parseQuery(c, OPERATIONS.getAdminService.query);
      if (query === null || !query.ok) return fail(c, 400, "bad_request");
      const scope = await scopeFor(c, params.data.slug);
      const row = await scope.repo.localServices.stored(
        storedId(params.data.serviceId),
      );
      if (row === null) return fail(c, 404, "not_found");
      const service = presentService(row);
      if (service === null) return fail(c, 404, "not_found");
      return ok(c, service, metaOf(scope));
    },
  );

  r.patch(
    "/destinations/:slug/services/:serviceId",
    route,
    requireRole("editor"),
    jsonWrite,
    async (c) => {
      const params = OPERATIONS.updateAdminService.params.safeParse(
        c.req.param(),
      );
      if (!params.success) return fail(c, 400, "bad_request");
      const query = parseQuery(c, OPERATIONS.updateAdminService.query);
      if (query === null || !query.ok) return fail(c, 400, "bad_request");
      const scope = await scopeFor(c, params.data.slug);
      const body = await readJsonBody(c);
      if (!body.ok) return fail(c, 400, "bad_request");
      const parsed = adminServiceUpdateBody(
        scope.destination.defaultLocale,
      ).safeParse(body.value);
      if (!parsed.success) return fail(c, 400, "bad_request");
      const serviceId = storedId(params.data.serviceId);
      const stored = await scope.repo.localServices.stored(serviceId);
      if (stored === null || presentService(stored) === null) {
        return fail(c, 404, "not_found");
      }
      if (stored.version !== parsed.data.version) {
        return fail(c, 409, "conflict");
      }
      const result = await scope.repo.localServices.update(
        serviceId,
        parsed.data.version,
        toPatch(parsed.data),
        actorOf(c),
      );
      return answerService(c, result, metaOf(scope));
    },
  );

  r.post(
    "/destinations/:slug/services/:serviceId/publish",
    route,
    requireRole("editor"),
    jsonWrite,
    async (c) => {
      const params = OPERATIONS.publishAdminService.params.safeParse(
        c.req.param(),
      );
      if (!params.success) return fail(c, 400, "bad_request");
      const query = parseQuery(c, OPERATIONS.publishAdminService.query);
      if (query === null || !query.ok) return fail(c, 400, "bad_request");
      return transition("publish", c, params.data.slug, params.data.serviceId);
    },
  );

  r.post(
    "/destinations/:slug/services/:serviceId/unpublish",
    route,
    requireRole("editor"),
    jsonWrite,
    async (c) => {
      const params = OPERATIONS.unpublishAdminService.params.safeParse(
        c.req.param(),
      );
      if (!params.success) return fail(c, 400, "bad_request");
      const query = parseQuery(c, OPERATIONS.unpublishAdminService.query);
      if (query === null || !query.ok) return fail(c, 400, "bad_request");
      return transition(
        "unpublish",
        c,
        params.data.slug,
        params.data.serviceId,
      );
    },
  );

  return r;
}
