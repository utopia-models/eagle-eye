// OpenAPI 3.1 for the Eagle Eye product API (served at GET /api/v2/openapi.json, a plain page at GET /api/v2/docs).
// Hand-written next to the routes it describes; test/openapi_s8.test.ts fails when a documented path is not a real route and checks the document's shape.
// Product words only: Leads, Accounts, People, Deals, Tasks. The key's workspace decides every row; nothing here names another tenant.
type Obj = Record<string, any>;

const err = { description: "Error", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } };
const ok = (schema: Obj) => ({ description: "OK", content: { "application/json": { schema } } });
const idParam = { name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } };
const sec = [{ bearerAuth: [] }];
const listParams = [
  { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 200, default: 50 } },
  { name: "starting_after", in: "query", description: "Cursor from the previous page's pageInfo.endCursor.", schema: { type: "string" } },
  { name: "filter", in: "query", description: "field[op]:value, comma separated. Ops: eq neq gt gte lt lte like ilike in is startsWith.", schema: { type: "string" } },
  { name: "order_by", in: "query", description: "field[AscNullsFirst|DescNullsLast], comma separated.", schema: { type: "string" } },
];

/** One REST object (Twenty's shape): list, create (upsert=true updates by the natural key), read, patch, delete (soft), all scoped to the key's workspace. */
function crud(name: string, tag: string, noun: string, plural: string, removable = true): Obj {
  const base = `/rest/${name}`;
  const body = { required: true, content: { "application/json": { schema: { type: "object", additionalProperties: true, description: `${noun} fields, camelCase.` } } } };
  const one = ok({ type: "object", additionalProperties: true });
  return {
    [base]: {
      get: { tags: [tag], operationId: `list${plural}`, summary: `List ${plural.toLowerCase()}`, security: sec, parameters: listParams, responses: { 200: ok({ type: "object", properties: { data: { type: "object" }, pageInfo: { $ref: "#/components/schemas/PageInfo" }, totalCount: { type: "integer" } } }), 401: err, 403: err } },
      post: { tags: [tag], operationId: `create${noun}`, summary: `Create a ${noun.toLowerCase()}`, security: sec, parameters: [{ name: "upsert", in: "query", schema: { type: "boolean" } }, { name: "Idempotency-Key", in: "header", schema: { type: "string" } }], requestBody: body, responses: { 200: one, 201: one, 400: err, 401: err, 403: err } },
    },
    [`${base}/{id}`]: {
      get: { tags: [tag], operationId: `get${noun}`, summary: `Read a ${noun.toLowerCase()}`, security: sec, parameters: [idParam], responses: { 200: one, 401: err, 403: err, 404: err } },
      patch: { tags: [tag], operationId: `update${noun}`, summary: `Change a ${noun.toLowerCase()}`, security: sec, parameters: [idParam], requestBody: body, responses: { 200: one, 400: err, 401: err, 403: err, 404: err } },
      ...(removable ? { delete: { tags: [tag], operationId: `delete${noun}`, summary: `Delete a ${noun.toLowerCase()} (it can be restored)`, security: sec, parameters: [idParam], responses: { 200: one, 401: err, 403: err, 404: err } } } : {}),
    },
  };
}

export function openapi(origin = ""): Obj {
  const leadRow = {
    type: "object", required: ["source", "external_id", "company"],
    properties: {
      source: { type: "string", description: "Where the row came from: your CRM, a form, a job board, a CSV name. Part of the idempotency key.", examples: ["hubspot-export"] },
      external_id: { type: "string", description: "The row's id in that source. With source and the key's workspace it is the idempotency key.", examples: ["lead-1042"] },
      company: { type: "string" }, domain: { type: "string", description: "Company website domain, when known." },
      title: { type: "string", description: "What the signal is, one line (a role, an event, a form answer)." }, url: { type: "string", format: "uri" },
      signal_at: { type: "string", format: "date-time", description: "When the signal happened. Omitted: now on first sight, unchanged after." },
      stage: { type: "string", enum: ["new", "qualified", "one_shot", "sent", "replied", "passed"] }, fit: { type: "integer", minimum: 0, maximum: 100 },
      contact_name: { type: "string" }, contact_email: { type: "string", format: "email" }, contact_title: { type: "string" }, notes: { type: "string" },
    },
  };
  const paths: Obj = {
    "/api/v2/openapi.json": { get: { tags: ["Meta"], operationId: "getOpenApi", summary: "This document", responses: { 200: ok({ type: "object" }) } } },
    "/api/v2/me": { get: { tags: ["Meta"], operationId: "getMe", summary: "Who is signed in and which workspaces they can open", responses: { 200: ok({ type: "object", properties: { email: { type: ["string", "null"] }, workspaces: { type: "array", items: { type: "object", properties: { slug: { type: "string" }, name: { type: "string" } } } }, current: { type: ["string", "null"] } } }) } } },
    "/api/v2/leads": { get: { tags: ["Leads"], operationId: "pageLeads", summary: "Leads, newest signal first, one page",
      description: "Reads the workspace of the key, or the open workspace named by ?workspace= (the demo workspace needs no key and is read-only).",
      security: [{}, ...sec], parameters: [{ name: "workspace", in: "query", schema: { type: "string" } }, { name: "limit", in: "query", schema: { type: "integer", default: 10, maximum: 50 } }, { name: "cursor", in: "query", schema: { type: "string" } },
        { name: "q", in: "query", description: "Search the company, the signal and the contact.", schema: { type: "string" } }, { name: "state", in: "query", schema: { type: "string" } }, { name: "posted", in: "query", schema: { type: "string", enum: ["hour", "today", "3d", "week", "all"] } }],
      responses: { 200: ok({ type: "object", properties: { items: { type: "array", items: { type: "object", additionalProperties: true } }, next_cursor: { type: ["string", "null"] }, total: { type: "integer" } } }), 401: err, 403: err } } },
    "/api/v2/leads/{id}": { get: { tags: ["Leads"], operationId: "readLeadDetail", summary: "One Lead with its timeline and activity", security: [{}, ...sec], parameters: [idParam, { name: "workspace", in: "query", schema: { type: "string" } }], responses: { 200: ok({ type: "object", additionalProperties: true }), 401: err, 403: err, 404: err } } },
    "/api/v2/leads/import": { post: { tags: ["Adapter feed"], operationId: "importLeads", summary: "Write Leads from any source (JSON array or CSV)",
      description: "The adapter feed. Rows land in the key's workspace only. Posting the same (source, external_id) again updates that Lead and never adds a second; a row that is identical changes nothing. Up to 1000 rows per call; a bad row is reported and the rest still land.",
      security: sec, requestBody: { required: true, content: {
        "application/json": { schema: { oneOf: [{ type: "array", items: { $ref: "#/components/schemas/LeadImportRow" } }, { type: "object", properties: { leads: { type: "array", items: { $ref: "#/components/schemas/LeadImportRow" } } } }] } },
        "text/csv": { schema: { type: "string", description: "A header row (source,external_id,company,title,url,signal_at,stage,fit,domain,contact_name,contact_email,contact_title,notes), then one Lead per line." } } } },
      responses: { 200: ok({ $ref: "#/components/schemas/ImportResult" }), 400: err, 401: err, 403: err, 413: err, 422: ok({ $ref: "#/components/schemas/ImportResult" }) } } },
    "/api/accounts": { get: { tags: ["Accounts"], operationId: "listAccountBook", summary: "The Accounts book: every account and reply with its next step, last touch and deals", security: [{}, ...sec], parameters: [{ name: "workspace", in: "query", schema: { type: "string" } }], responses: { 200: ok({ type: "object", properties: { rows: { type: "array", items: { type: "object", additionalProperties: true } } } }), 401: err, 403: err } } },
    ...crud("leads", "Leads", "Lead", "Leads"),
    ...crud("accounts", "Accounts", "Account", "Accounts"),
    ...crud("people", "People", "Person", "People"),
    ...crud("companies", "People", "Company", "Companies"),
    ...crud("deals", "Deals", "Deal", "Deals"),
    ...crud("nextSteps", "Tasks", "Task", "Tasks", false),
  };
  return {
    openapi: "3.1.0",
    info: { title: "Eagle Eye API", version: "2.0.0", summary: "Leads and Accounts, one workspace per key.",
      description: "Eagle Eye keeps your Leads and Accounts. Every call is scoped to the workspace of its key; a key cannot read or write another workspace. People, Deals and Tasks hang off Leads and Accounts. Send rows from any source with POST /api/v2/leads/import.",
      license: { name: "Apache-2.0", identifier: "Apache-2.0" } },
    servers: [{ url: origin || "/" }],
    tags: [{ name: "Leads" }, { name: "Accounts" }, { name: "People" }, { name: "Deals" }, { name: "Tasks" }, { name: "Adapter feed" }, { name: "Meta" }],
    security: sec,
    paths,
    components: {
      securitySchemes: { bearerAuth: { type: "http", scheme: "bearer", description: "A workspace key (ee_...). Scopes are <object>:read and <object>:write." } },
      schemas: {
        Error: { type: "object", required: ["statusCode", "error"], properties: { statusCode: { type: "integer" }, error: { type: "string" } } },
        PageInfo: { type: "object", properties: { hasNextPage: { type: "boolean" }, startCursor: { type: ["string", "null"] }, endCursor: { type: ["string", "null"] } } },
        LeadImportRow: leadRow,
        ImportResult: { type: "object", required: ["received", "created", "updated", "unchanged", "failed", "rows"], properties: {
          received: { type: "integer" }, created: { type: "integer" }, updated: { type: "integer" }, unchanged: { type: "integer" }, failed: { type: "integer" },
          rows: { type: "array", items: { type: "object", required: ["index", "status"], properties: { index: { type: "integer" }, status: { type: "string", enum: ["created", "updated", "unchanged", "failed"] }, id: { type: "string", format: "uuid" }, error: { type: "string" } } } } } },
      },
    },
  };
}

/** A plain page: the paths grouped by tag, with a link to the JSON. No script, no external file. */
export function docsPage(): string {
  const spec = openapi(), esc = (s: string) => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
  const rows: Record<string, string[]> = {};
  for (const [p, item] of Object.entries<Obj>(spec.paths)) for (const [m, op] of Object.entries<Obj>(item)) (rows[op.tags?.[0] ?? "Other"] ||= []).push(`<tr><td><code>${m.toUpperCase()}</code></td><td><code>${esc(p)}</code></td><td>${esc(op.summary ?? "")}</td></tr>`);
  const body = Object.entries(rows).map(([t, r]) => `<h2>${esc(t)}</h2><table>${r.join("")}</table>`).join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Eagle Eye API</title>
<style>:root{color-scheme:light dark}body{font:15px/1.5 system-ui,sans-serif;max-width:860px;margin:2rem auto;padding:0 16px}code{font-family:ui-monospace,monospace;font-size:13px}table{border-collapse:collapse;width:100%}td{border-top:1px solid #8884;padding:6px 8px;vertical-align:top}h2{margin-top:2rem}</style></head>
<body><h1>Eagle Eye API</h1><p>Leads and Accounts, one workspace per key. Send <code>Authorization: Bearer &lt;key&gt;</code>. The machine-readable document is <a href="/api/v2/openapi.json">/api/v2/openapi.json</a> (OpenAPI 3.1).</p>${body}</body></html>`;
}
