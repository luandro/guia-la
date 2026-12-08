// Deterministic renderer for operations.gen.ts (07-4d). The input is the
// OpenAPI document as buildOpenApi() returns it in memory; the output depends
// only on operation ids, methods, path templates, parameter names and whether
// an operation takes a body (07-6a). No filesystem or clock here, and the
// committed openapi.json is never read.

interface OpenApiParameter {
  name: string;
  in: string;
}

interface OpenApiOperation {
  operationId?: string;
  parameters?: OpenApiParameter[];
  /** Present on a write only: the request body it documents. */
  requestBody?: unknown;
}

interface RenderedOperation {
  id: string;
  method: string;
  path: string;
  params: string[];
  query: string[];
  body: boolean;
}

const HEADER =
  "// GENERATED from the OpenAPI document of @guia-la/contracts (packages/contracts/openapi.json) by pnpm api:generate. Do not edit.";

export function renderOperations(openapiJson: unknown): string {
  const document = openapiJson as {
    paths?: Record<string, Record<string, OpenApiOperation>>;
  };
  if (document.paths === undefined) {
    throw new Error("OpenAPI document has no paths");
  }

  const rendered: RenderedOperation[] = [];
  for (const [path, item] of Object.entries(document.paths)) {
    for (const [method, operation] of Object.entries(item)) {
      if (typeof operation.operationId !== "string") continue;
      const params: string[] = [];
      const query: string[] = [];
      for (const parameter of operation.parameters ?? []) {
        if (parameter.in === "path") params.push(parameter.name);
        else if (parameter.in === "query") query.push(parameter.name);
      }
      rendered.push({
        id: operation.operationId,
        method: method.toUpperCase(),
        path,
        params,
        query,
        body: operation.requestBody !== undefined,
      });
    }
  }
  rendered.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const lines: string[] = [
    HEADER,
    "",
    "/** Runtime operation metadata: HTTP method, OpenAPI path template, parameter names, whether a body is sent. */",
    "export const operations = {",
  ];
  for (const operation of rendered) {
    lines.push(`  ${operation.id}: {`);
    lines.push(`    method: ${JSON.stringify(operation.method)},`);
    lines.push(`    path: ${JSON.stringify(operation.path)},`);
    lines.push(
      `    params: [${operation.params.map((name) => JSON.stringify(name)).join(", ")}],`,
    );
    lines.push(
      `    query: [${operation.query.map((name) => JSON.stringify(name)).join(", ")}],`,
    );
    lines.push(`    body: ${operation.body},`);
    lines.push("  },");
  }
  lines.push(
    "} as const;",
    "",
    "export type OperationId = keyof typeof operations;",
    "",
  );
  return lines.join("\n");
}
