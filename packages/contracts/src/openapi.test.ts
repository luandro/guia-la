// Generated-surface guard (07-4d): the OpenAPI document is a pure function of
// the contracts and OPERATIONS; the committed file must match it exactly.
import { existsSync } from "node:fs";

import { UI_LOCALES } from "@guia-la/core";
import { z } from "zod";
import { describe, expect, it } from "vitest";

import packageJson from "../package.json";
import { ERROR_CODES } from "./envelope";
import { buildOpenApi, parametersOf, stableJson } from "./openapi";
import { OPERATIONS } from "./operations";
import type { Operation as RegistryOperation } from "./operations";

interface ErrorCodeSchema {
  properties?: { code?: { enum?: string[] } };
}
interface Parameter {
  name: string;
  in: "path" | "query";
  required: boolean;
  schema: Record<string, unknown>;
}
interface Operation {
  operationId: string;
  parameters?: Parameter[];
  security?: unknown;
  /** 07-6a: a write's JSON body. */
  requestBody?: {
    required?: boolean;
    content?: Record<string, { schema?: { $ref?: string } }>;
  };
  /** 07-6a: by status code. */
  responses?: Record<string, unknown>;
}
interface Document {
  openapi: string;
  info: { version: string };
  paths: Record<string, Record<string, Operation>>;
  components: {
    schemas: Record<string, { properties?: { error?: ErrorCodeSchema } }>;
    securitySchemes?: Record<string, unknown>;
  };
}

const parse = () => JSON.parse(stableJson(buildOpenApi())) as Document;

it("documents nonempty reviewed_fields with unique field arrays", () => {
  const schemas = parse().components.schemas as Record<
    string,
    {
      properties?: Record<
        string,
        {
          minProperties?: number;
          additionalProperties?: { uniqueItems?: boolean };
        }
      >;
    }
  >;
  const reviewed = schemas.AdminPlaceUpdateBody?.properties?.reviewed_fields;
  expect.soft(reviewed?.minProperties).toBe(1);
  expect.soft(reviewed?.additionalProperties?.uniqueItems).toBe(true);
});

/** The parameters of one operation, by path template and method. */
function parameters(doc: Document, path: string): Parameter[] {
  return doc.paths[path]?.get?.parameters ?? [];
}

/** A documented parameter, with the zod field it was rendered from. */
interface Documented {
  operationId: string;
  parameter: Parameter;
  field: z.ZodType;
}

/** Every parameter of every operation; one with no schema behind it fails. */
function documented(): Documented[] {
  const registry = OPERATIONS as Record<string, RegistryOperation>;
  const out: Documented[] = [];
  for (const item of Object.values(parse().paths)) {
    for (const operation of Object.values(item)) {
      const schemas = {
        path: registry[operation.operationId]?.params,
        query: registry[operation.operationId]?.query,
      };
      for (const parameter of operation.parameters ?? []) {
        const field = schemas[parameter.in]?.shape[parameter.name];
        expect(
          field,
          `${operation.operationId} ${parameter.in} ${parameter.name}`,
        ).toBeDefined();
        out.push({
          operationId: operation.operationId,
          parameter,
          field: field!,
        });
      }
    }
  }
  return out;
}

/**
 * Every query parameter that carries a pattern must accept a value exactly
 * when its zod field does. What is valid is never written here: the schema is
 * the only source, the document is only compared with it.
 */
function expectAgreement(values: string[], set: string): void {
  let checked = 0;
  for (const { operationId, parameter, field } of documented()) {
    const pattern = parameter.schema.pattern;
    if (parameter.in !== "query" || typeof pattern !== "string") continue;
    for (const value of values) {
      const accepted = field.safeParse(value).success;
      expect(
        new RegExp(pattern).test(value),
        `${operationId} ?${parameter.name}=${JSON.stringify(value)} (${set}): the schema ${accepted ? "accepts" : "rejects"} it`,
      ).toBe(accepted);
    }
    checked++;
  }
  expect(checked, "query parameters carrying a pattern").toBeGreaterThan(0);
}

/** Every ASCII digit string of 1..maxDigits digits, leading zeros included. */
function digitStrings(maxDigits: number): string[] {
  const out: string[] = [];
  for (let length = 1; length <= maxDigits; length++) {
    for (let value = 0; value < 10 ** length; value++) {
      out.push(String(value).padStart(length, "0"));
    }
  }
  return out;
}

describe("OpenAPI document", () => {
  it("constrains locale translation flags to match the field flags", () => {
    const content = parse().components.schemas.AdminPlaceContent as {
      additionalProperties?: { oneOf?: unknown[] };
    };
    expect(content.additionalProperties?.oneOf).toEqual([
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
    ]);
  });

  it("matches the committed openapi.json", async () => {
    // -u creates the file on a clean generation run.
    if (process.env.API_GENERATE !== "1") {
      expect(
        existsSync(new URL("../openapi.json", import.meta.url)),
        "run pnpm api:generate",
      ).toBe(true);
    }
    await expect(stableJson(buildOpenApi())).toMatchFileSnapshot(
      "../openapi.json",
    );
  });

  it("is OpenAPI 3.1, versioned from the package, and names every operation", () => {
    const doc = parse();
    expect(doc.openapi).toBe("3.1.0");
    expect(doc.info.version).toBe(packageJson.version);
    const ids = Object.values(doc.paths)
      .flatMap((item) => Object.values(item).map((op) => op.operationId))
      .sort();
    expect(ids).toEqual(Object.keys(OPERATIONS).sort());
  });

  it("references the error catalog through one ErrorEnvelope component", () => {
    const doc = parse();
    const code =
      doc.components.schemas.ErrorEnvelope?.properties?.error?.properties?.code
        ?.enum;
    expect(code).toEqual([...ERROR_CODES]);
  });

  it("carries the slug wire pattern", () => {
    const slug = parameters(parse(), "/v1/destinations/{slug}").find(
      (p) => p.in === "path" && p.name === "slug",
    )?.schema.pattern;
    expect(slug, "slug pattern").toBeTypeOf("string");
    const pattern = new RegExp(slug as string);
    for (const good of ["a", "a-b", "a1-b2"]) {
      expect(pattern.test(good), good).toBe(true);
    }
    for (const bad of [".", "..", "", "A", "a_b", "-a", "a--b"]) {
      expect(pattern.test(bad), bad).toBe(false);
    }
  });

  it("gives every query pattern the meaning its schema has", () => {
    expectAgreement(
      [
        "",
        "0",
        "00",
        "01",
        "1",
        "5",
        "05",
        "9",
        "10",
        "19",
        "20",
        "21",
        "99",
        "100",
        "1e1",
        " 1",
        "-1",
        "+1",
        "1.0",
        "abc",
      ],
      "value set",
    );
  });

  // Exhaustive over 11,110 strings: under a loaded full run it exceeds the
  // 5 s default, so it gets its own timeout. The assertion is unchanged.
  it("keeps every query pattern exact over all digit strings of up to four digits", () => {
    expectAgreement(digitStrings(4), "digit strings");
  }, 20_000);

  it("never puts numeric range keywords on a string parameter", () => {
    // JSON Schema ignores them on a string: a validator would accept ?limit=0.
    const keywords = [
      "minimum",
      "maximum",
      "exclusiveMinimum",
      "exclusiveMaximum",
      "multipleOf",
    ];
    let checked = 0;
    for (const { operationId, parameter } of documented()) {
      if (parameter.schema.type !== "string") continue;
      expect(
        Object.keys(parameter.schema).filter((key) => keywords.includes(key)),
        `${operationId} ${parameter.in} ${parameter.name}`,
      ).toEqual([]);
      checked++;
    }
    expect(checked, "string parameters").toBeGreaterThan(0);
  });

  it("states an integer range in prose as the bounds its schema accepts", () => {
    const integers = Array.from({ length: 1001 }, (_unused, n) => n);
    let bounded = 0;
    for (const { operationId, parameter, field } of documented()) {
      const accepted = integers.filter(
        (n) => field.safeParse(String(n)).success,
      );
      // Not a bounded integer: it takes every plain integer or none of them.
      if (accepted.length === 0 || accepted.length === integers.length) {
        continue;
      }
      const description = parameter.schema.description;
      expect(description, `${operationId} ${parameter.name}`).toBeTypeOf(
        "string",
      );
      for (const bound of [accepted[0]!, accepted.at(-1)!]) {
        expect(
          description,
          `${operationId} ${parameter.name} states ${bound}`,
        ).toMatch(new RegExp(`(?<!\\d)${bound}(?!\\d)`));
      }
      bounded++;
    }
    expect(bounded, "bounded integer parameters").toBeGreaterThan(0);
  });

  it("documents the Access token header on the admin operation, and only there", () => {
    const doc = parse();
    expect(doc.components.securitySchemes).toEqual({
      cfAccess: {
        type: "apiKey",
        in: "header",
        name: "Cf-Access-Jwt-Assertion",
      },
    });
    // Never document-wide: that would put every public read behind a token.
    expect(doc).not.toHaveProperty("security");
    expect(doc.paths).toHaveProperty("/v1/admin/destinations/{slug}/whoami");
    for (const [path, item] of Object.entries(doc.paths)) {
      for (const operation of Object.values(item)) {
        const admin = path.startsWith("/v1/admin/");
        expect("security" in operation, `${operation.operationId}`).toBe(admin);
        if (admin) {
          expect(operation.security, path).toEqual([{ cfAccess: [] }]);
        }
      }
    }
  });

  it("moves a string's numeric range keywords into its description", () => {
    const digit = (meta: Record<string, unknown>) =>
      z
        .string()
        .regex(/^[0-9]$/)
        .meta(meta)
        .optional();
    const schema = z.strictObject({
      both: digit({ minimum: 3, maximum: 7, description: "Odd sizes only." }),
      low: digit({ minimum: 3 }),
      high: digit({ maximum: 7 }),
      plain: z.string().optional(),
      count: z.number().meta({ minimum: 0 }).optional(),
    });
    // stableJson is how the document is written: it drops zod's `$schema` key.
    const rendered = JSON.parse(stableJson(parametersOf(schema, "query")));
    expect(rendered).toEqual([
      {
        name: "both",
        in: "query",
        required: false,
        schema: {
          type: "string",
          pattern: "^[0-9]$",
          description: "Integer 3 to 7. Odd sizes only.",
        },
      },
      {
        name: "low",
        in: "query",
        required: false,
        schema: {
          type: "string",
          pattern: "^[0-9]$",
          description: "Integer 3 or more.",
        },
      },
      {
        name: "high",
        in: "query",
        required: false,
        schema: {
          type: "string",
          pattern: "^[0-9]$",
          description: "Integer up to 7.",
        },
      },
      {
        name: "plain",
        in: "query",
        required: false,
        schema: { type: "string" },
      },
      {
        name: "count",
        in: "query",
        required: false,
        schema: { type: "number", minimum: 0 },
      },
    ]);
    expect(parametersOf(undefined, "query")).toEqual([]);
    expect(
      parametersOf(z.strictObject({ slug: z.string() }), "path")[0],
    ).toMatchObject({ name: "slug", in: "path", required: true });
  });

  it("documents a JSON body for a write operation, and only for those", () => {
    const doc = parse();
    const registry = OPERATIONS as Record<string, RegistryOperation>;
    let bodies = 0;
    for (const item of Object.values(doc.paths)) {
      for (const operation of Object.values(item)) {
        const declared = registry[operation.operationId]?.body;
        expect("requestBody" in operation, operation.operationId).toBe(
          declared !== undefined,
        );
        if (declared === undefined) continue;
        bodies++;
        expect(operation.requestBody?.required, operation.operationId).toBe(
          true,
        );
        expect(
          Object.keys(operation.requestBody?.content ?? {}),
          operation.operationId,
        ).toEqual(["application/json"]);
        const ref =
          operation.requestBody?.content?.["application/json"]?.schema?.$ref;
        expect(ref, operation.operationId).toMatch(
          /^#\/components\/schemas\/[A-Za-z]+$/,
        );
        // The component is the registry's own schema.
        expect(
          doc.components.schemas[ref!.split("/").pop()!],
          operation.operationId,
        ).toBeDefined();
      }
    }
    // 07-6b: the two place writes, the publish pair and the media registration.
    // 08-5c: the two service writes and their publish pair.
    expect(bodies, "operations carrying a body").toBe(9);
  });

  it("answers 201 where an operation says so, and 200 everywhere else", () => {
    const doc = parse();
    for (const item of Object.values(doc.paths)) {
      for (const operation of Object.values(item)) {
        const declared = (OPERATIONS as Record<string, RegistryOperation>)[
          operation.operationId
        ]?.successStatus;
        const status = String(declared ?? 200);
        const statuses = Object.keys(operation.responses ?? {});
        expect(statuses, operation.operationId).toContain(status);
        expect(statuses, operation.operationId).not.toContain(
          status === "200" ? "201" : "200",
        );
      }
    }
    const create =
      doc.paths["/v1/admin/destinations/{slug}/places"]?.post?.responses ?? {};
    expect(Object.keys(create).sort()).toEqual([
      "201",
      "400",
      "401",
      "403",
      "409",
      "422",
      "500",
    ]);
  });

  it("keeps the media rights length rule in the generated document", () => {
    type Branch = { maxLength?: number; pattern?: string; type?: string };
    type Rights = { anyOf?: Branch[] };
    const schemas = parse().components.schemas as Record<
      string,
      { properties?: Record<string, Rights> }
    >;
    for (const name of ["attribution", "license"]) {
      const rights = schemas.AdminMediaCreateBody?.properties?.[name];
      expect(rights?.anyOf, name).toBeDefined();
      const max = rights?.anyOf?.find(
        (branch) => branch.maxLength !== undefined,
      )?.maxLength;
      expect(max, name).toBe(500);
      const pattern = rights?.anyOf?.find(
        (branch) => branch.pattern !== undefined,
      )?.pattern;
      expect(pattern, name).toBeTypeOf("string");
      // The wire's own reading of the generated schema: an overlong value
      // carrying text matches no branch (400), a blank one of any length
      // matches the blank branch and reaches the route (422).
      const admitted = (value: string) =>
        value.length <= (max ?? 0) || new RegExp(pattern!, "u").test(value);
      expect(admitted("a".repeat(501)), name).toBe(false);
      expect(admitted(" ".repeat(501)), name).toBe(true);
      expect(admitted("\u200b".repeat(501)), name).toBe(true);
    }
  });

  it("documents the place write bodies as closed objects", () => {
    const schemas = parse().components.schemas;
    type Field = {
      additionalProperties?: boolean;
      propertyNames?: { enum?: string[] };
    };
    type Body = {
      required?: string[];
      additionalProperties?: boolean;
      propertyNames?: { enum?: string[] };
      properties?: Record<string, Field>;
    };
    const create = schemas.AdminPlaceCreateBody as Body | undefined;
    expect(create?.required?.sort()).toEqual([
      "category_id",
      "checked_at",
      "content",
      "lat",
      "license",
      "lng",
      "slug",
      "source",
      "source_url",
    ]);
    expect(create?.additionalProperties).toBe(false);
    // The locale map is its own component, closed and naming only the six locales.
    expect(create?.properties?.content).toEqual({
      $ref: "#/components/schemas/AdminPlaceContent",
    });
    const content = schemas.AdminPlaceContent as Body | undefined;
    // Only the six locales may be keys (propertyNames), and an entry is closed.
    expect(content?.propertyNames?.enum).toEqual([...UI_LOCALES]);
    expect(
      (
        content?.additionalProperties as
          { additionalProperties?: boolean } | undefined
      )?.additionalProperties,
    ).toBe(false);
    const update = schemas.AdminPlaceUpdateBody as Body | undefined;
    expect(update?.required).toEqual(["version"]);
    expect(update?.additionalProperties).toBe(false);
    // Every field a create takes, a patch may send - plus the version it
    // guard and the whole-locale and field-level review options.
    expect(Object.keys(update?.properties ?? {}).sort()).toEqual(
      [
        ...(create?.required ?? []),
        "version",
        "reviewed",
        "reviewed_fields",
      ].sort(),
    );
  });
});
