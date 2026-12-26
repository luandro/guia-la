// Pure OpenAPI 3.1 builder (07-4d): no I/O, no clock, no network. The output
// is a function of OPERATIONS and the zod contracts, so the committed
// openapi.json is drift-proof. Component schemas are the existing contract
// schemas registered under ids; `:name` path params become `{name}`.
import { z } from "zod";

import packageJson from "../package.json";
import {
  adminPlaceContentSchema,
  adminPlaceCreateBodySchema,
  adminPlaceDataSchema,
  adminPlaceListResponseSchema,
  adminPlaceResponseSchema,
  adminPlaceUpdateBodySchema,
} from "./admin-place";
import { adminPlaceVersionBodySchema } from "./admin-publish";
import {
  adminCostDataSchema,
  adminCostResponseSchema,
  adminCostRowSchema,
  adminCostTotalsSchema,
} from "./admin-cost";
import {
  adminMediaAltSchema,
  adminMediaCreateBodySchema,
  adminMediaDataSchema,
  adminMediaResponseSchema,
} from "./admin-media";
import {
  adminServiceCreateBodySchema,
  adminServiceDataSchema,
  adminServiceListResponseSchema,
  adminServiceResponseSchema,
  adminServiceUpdateBodySchema,
} from "./admin-service";
import {
  boatRouteDataSchema,
  boatRouteRefSchema,
  boatRouteResponseSchema,
  routeDaySchema,
  routeDepartureSchema,
  boatScheduleListDataSchema,
  boatScheduleListResponseSchema,
  boatScheduleSchema,
  scheduleExceptionSchema,
} from "./boat-schedules";
import {
  boatDataSchema,
  boatNextResponseSchema,
  boatProvenanceDataSchema,
  boatProvenanceResponseSchema,
  boatResponseSchema,
  departureProvenanceSchema,
  departureSchema,
} from "./boats";
import {
  destinationDataSchema,
  destinationResponseSchema,
} from "./destination";
import {
  buildInfoSchema,
  buildResponseSchema,
  errorEnvelopeSchema,
  metaSchema,
} from "./envelope";
import {
  localizedValueSchema,
  placeDataSchema,
  placeListResponseSchema,
  placeResponseSchema,
} from "./place";
import {
  localServiceDataSchema,
  localServiceListResponseSchema,
  localServiceResponseSchema,
  serviceContactSchema,
} from "./local-service";
import { OPERATIONS } from "./operations";
import type { Operation } from "./operations";
import { tideTableSchema } from "./tide-tables";
import { tideDataSchema, tidePointSchema, tideResponseSchema } from "./tides";
import { whoamiDataSchema, whoamiResponseSchema } from "./whoami";

export interface OpenApiDocument {
  openapi: "3.1.0";
  info: { title: string; version: string };
  paths: Record<string, Record<string, unknown>>;
  components: {
    schemas: Record<string, unknown>;
    securitySchemes: Record<string, unknown>;
  };
}

/** Existing named contract schemas, registered as components under these ids. */
const COMPONENTS: { id: string; schema: z.ZodType }[] = [
  { id: "BuildInfo", schema: buildInfoSchema },
  { id: "BuildResponse", schema: buildResponseSchema },
  { id: "Meta", schema: metaSchema },
  { id: "ErrorEnvelope", schema: errorEnvelopeSchema },
  { id: "DestinationData", schema: destinationDataSchema },
  { id: "DestinationResponse", schema: destinationResponseSchema },
  { id: "LocalizedValue", schema: localizedValueSchema },
  { id: "PlaceData", schema: placeDataSchema },
  { id: "PlaceResponse", schema: placeResponseSchema },
  { id: "PlaceListResponse", schema: placeListResponseSchema },
  { id: "Departure", schema: departureSchema },
  { id: "BoatData", schema: boatDataSchema },
  { id: "BoatResponse", schema: boatResponseSchema },
  // 08-3a: the ?provenance=1 shape, and the union the route can answer.
  { id: "DepartureProvenance", schema: departureProvenanceSchema },
  { id: "BoatProvenanceData", schema: boatProvenanceDataSchema },
  { id: "BoatProvenanceResponse", schema: boatProvenanceResponseSchema },
  { id: "BoatNextResponse", schema: boatNextResponseSchema },
  // 08-3a: the schedule list.
  { id: "ScheduleException", schema: scheduleExceptionSchema },
  { id: "BoatSchedule", schema: boatScheduleSchema },
  { id: "BoatRouteRef", schema: boatRouteRefSchema },
  { id: "BoatScheduleListData", schema: boatScheduleListDataSchema },
  { id: "BoatScheduleListResponse", schema: boatScheduleListResponseSchema },
  // 08-3a: the route detail.
  { id: "RouteDeparture", schema: routeDepartureSchema },
  { id: "RouteDay", schema: routeDaySchema },
  { id: "BoatRouteData", schema: boatRouteDataSchema },
  { id: "BoatRouteResponse", schema: boatRouteResponseSchema },
  { id: "TidePoint", schema: tidePointSchema },
  { id: "TideTable", schema: tideTableSchema },
  { id: "TideData", schema: tideDataSchema },
  { id: "TideResponse", schema: tideResponseSchema },
  // 08-5: the local services directory.
  { id: "ServiceContact", schema: serviceContactSchema },
  { id: "LocalServiceData", schema: localServiceDataSchema },
  { id: "LocalServiceResponse", schema: localServiceResponseSchema },
  { id: "LocalServiceListResponse", schema: localServiceListResponseSchema },
  { id: "WhoamiData", schema: whoamiDataSchema },
  { id: "WhoamiResponse", schema: whoamiResponseSchema },
  // 07-6a. The locale map is shared by both write bodies and the response,
  // so it is a component of its own.
  { id: "AdminPlaceContent", schema: adminPlaceContentSchema },
  { id: "AdminPlaceData", schema: adminPlaceDataSchema },
  { id: "AdminPlaceResponse", schema: adminPlaceResponseSchema },
  { id: "AdminPlaceListResponse", schema: adminPlaceListResponseSchema },
  { id: "AdminPlaceCreateBody", schema: adminPlaceCreateBodySchema },
  { id: "AdminPlaceUpdateBody", schema: adminPlaceUpdateBodySchema },
  // 07-6b: the publish body and the media registration.
  { id: "AdminPlaceVersionBody", schema: adminPlaceVersionBodySchema },
  { id: "AdminMediaAlt", schema: adminMediaAltSchema },
  { id: "AdminMediaCreateBody", schema: adminMediaCreateBodySchema },
  { id: "AdminMediaData", schema: adminMediaDataSchema },
  { id: "AdminMediaResponse", schema: adminMediaResponseSchema },
  // 07-12: the per-destination cost report.
  { id: "AdminCostRow", schema: adminCostRowSchema },
  { id: "AdminCostTotals", schema: adminCostTotalsSchema },
  { id: "AdminCostData", schema: adminCostDataSchema },
  { id: "AdminCostResponse", schema: adminCostResponseSchema },
  // 08-5c: the editor routes of local services.
  { id: "AdminServiceData", schema: adminServiceDataSchema },
  { id: "AdminServiceResponse", schema: adminServiceResponseSchema },
  { id: "AdminServiceListResponse", schema: adminServiceListResponseSchema },
  { id: "AdminServiceCreateBody", schema: adminServiceCreateBodySchema },
  { id: "AdminServiceUpdateBody", schema: adminServiceUpdateBodySchema },
];

/**
 * How a caller authenticates (07-5): the Cloudflare Access JWT in the header
 * the Worker reads. Named per operation, never at the document root, so the
 * public reads stay open.
 */
const SECURITY_SCHEMES = {
  cfAccess: { type: "apiKey", in: "header", name: "Cf-Access-Jwt-Assertion" },
} as const;

const STATUS_DESCRIPTION: Record<number, string> = {
  400: "bad_request",
  401: "unauthorized",
  403: "forbidden",
  404: "not_found",
  405: "method_not_allowed",
  409: "conflict",
  422: "unprocessable",
  429: "rate_limited",
  500: "internal_error",
};

const ERROR_SCHEMA_REF = "#/components/schemas/ErrorEnvelope";

function toOpenApiPath(path: string): string {
  return path.replace(/:([A-Za-z0-9_]+)/g, "{$1}");
}

/** The path template and the params schema must name the same parameters. */
function assertPathParams(path: string, params: z.ZodObject | undefined): void {
  const inPath = [
    ...new Set([...path.matchAll(/\{([^}]+)\}/g)].map((match) => match[1]!)),
  ].sort();
  const declared = params === undefined ? [] : Object.keys(params.shape).sort();
  if (inPath.join(",") !== declared.join(",")) {
    throw new Error(
      `path params [${inPath}] do not match schema [${declared}] for ${path}`,
    );
  }
}

/**
 * A parameter is text on the wire, so a bounded query value is a string
 * schema. `minimum` and `maximum` on a string are keywords JSON Schema
 * ignores: a validator would accept ?limit=0. The range belongs to the
 * pattern, which is the contract's own wire regex; the numbers stay as prose.
 */
function wireHonest(schema: Record<string, unknown>): Record<string, unknown> {
  if (schema.type !== "string") return schema;
  const { minimum, maximum, ...rest } = schema;
  if (minimum === undefined && maximum === undefined) return schema;
  const range =
    minimum !== undefined && maximum !== undefined
      ? `${minimum} to ${maximum}`
      : minimum !== undefined
        ? `${minimum} or more`
        : `up to ${maximum}`;
  return {
    ...rest,
    description: [`Integer ${range}.`, rest.description]
      .filter((part): part is string => typeof part === "string" && part !== "")
      .join(" "),
  };
}

/**
 * OpenAPI parameters for one params/query object, in schema declaration
 * order. Exported for its own test: the builder below has no other way in.
 */
export function parametersOf(
  schema: z.ZodObject | undefined,
  location: "path" | "query",
) {
  if (schema === undefined) return [];
  return Object.entries(schema.shape).map(([name, field]) => ({
    name,
    in: location,
    // Path params are always required. Query params follow the zod schema:
    // transforms keep their input (string) shape, hence io "input".
    required: location === "path" ? true : !field.isOptional(),
    schema: wireHonest(
      z.toJSONSchema(field, {
        target: "draft-2020-12",
        io: "input",
        unrepresentable: "throw",
      }) as Record<string, unknown>,
    ),
  }));
}

export function buildOpenApi(): OpenApiDocument {
  const registry = z.registry<{ id?: string }>();
  const idBySchema = new Map<z.ZodType, string>();
  for (const { id, schema } of COMPONENTS) {
    if (idBySchema.has(schema)) {
      throw new Error(`duplicate component schema for ${id}`);
    }
    registry.add(schema, { id });
    idBySchema.set(schema, id);
  }

  const converted = z.toJSONSchema(registry, {
    target: "draft-2020-12",
    io: "output",
    unrepresentable: "throw",
    uri: (id) => `#/components/schemas/${id}`,
  });
  if ("__shared" in converted.schemas) {
    throw new Error(
      "unregistered shared schema: register every reused contract schema",
    );
  }
  const schemas: Record<string, unknown> = { ...converted.schemas };

  // Zod refinements are not emitted by its JSON Schema converter.
  const content = schemas.AdminPlaceContent as {
    additionalProperties: { oneOf?: unknown[] };
  };
  content.additionalProperties.oneOf = [
    { not: { required: ["machineTranslatedFields"] } },
    {
      required: ["machineTranslatedFields"],
      properties: {
        machineTranslated: { const: false },
        machineTranslatedFields: {
          properties: { name: { const: false }, summary: { const: false } },
        },
      },
    },
    {
      required: ["machineTranslatedFields"],
      properties: {
        machineTranslated: { const: true },
        machineTranslatedFields: {
          anyOf: [
            { properties: { name: { const: true } } },
            { properties: { summary: { const: true } } },
          ],
        },
      },
    },
  ];
  const update = schemas.AdminPlaceUpdateBody as {
    properties: {
      reviewed_fields: {
        minProperties?: number;
        additionalProperties: { uniqueItems?: boolean };
      };
    };
  };
  update.properties.reviewed_fields.minProperties = 1;
  update.properties.reviewed_fields.additionalProperties.uniqueItems = true;

  const paths: Record<string, Record<string, unknown>> = {};
  // Widened to Operation: `security` exists on the protected entries only.
  const operations: Record<string, Operation> = OPERATIONS;
  for (const [operationId, operation] of Object.entries(operations)) {
    const path = toOpenApiPath(operation.path);
    assertPathParams(path, operation.params);
    const responseId = idBySchema.get(operation.response);
    if (responseId === undefined) {
      throw new Error(
        `response schema for ${operationId} is not a registered component`,
      );
    }
    // A write's body is a component too, so the document shows its schema once.
    const bodyId = operation.body && idBySchema.get(operation.body);
    if (operation.body !== undefined && bodyId === undefined) {
      throw new Error(
        `body schema for ${operationId} is not a registered component`,
      );
    }
    const parameters = [
      ...parametersOf(operation.params, "path"),
      ...parametersOf(operation.query, "query"),
    ];
    const successStatus = operation.successStatus ?? 200;
    const responses: Record<string, unknown> = {
      [successStatus]: {
        description: successStatus === 201 ? "Created" : "Success",
        content: {
          "application/json": {
            schema: { $ref: `#/components/schemas/${responseId}` },
          },
        },
      },
    };
    for (const status of operation.errors) {
      responses[String(status)] = {
        description: STATUS_DESCRIPTION[status] ?? "Error",
        content: {
          "application/json": {
            schema: { $ref: ERROR_SCHEMA_REF },
          },
        },
      };
    }
    const item = paths[path] ?? {};
    item[operation.method.toLowerCase()] = {
      operationId,
      ...(parameters.length > 0 ? { parameters } : {}),
      ...(bodyId === undefined
        ? {}
        : {
            requestBody: {
              required: true,
              content: {
                "application/json": {
                  schema: { $ref: `#/components/schemas/${bodyId}` },
                },
              },
            },
          }),
      ...(operation.security === undefined
        ? {}
        : { security: [{ [operation.security]: [] }] }),
      responses,
    };
    paths[path] = item;
  }

  return {
    openapi: "3.1.0",
    info: { title: "guia.la API", version: packageJson.version },
    paths,
    components: { schemas, securitySchemes: SECURITY_SCHEMES },
  };
}

/**
 * Deterministic JSON text: object keys sorted recursively, array order kept,
 * two-space indent and a trailing newline. `$schema` is not part of an OpenAPI
 * document; `$id` smells like `#/components/schemas/<id>` and draft 2020-12
 * forbids a non-empty fragment there. Neither is a timestamp in the output.
 */
export function stableJson(value: unknown): string {
  return JSON.stringify(sortKeys(value), null, 2) + "\n";
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([key]) => key !== "$schema" && key !== "$id")
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, item]) => [key, sortKeys(item)]),
    );
  }
  return value;
}
