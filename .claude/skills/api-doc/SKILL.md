---
name: api-doc
description: Extracts endpoints from route definitions in Express / Fastify / Hono / NestJS / Next.js and others, and generates a draft OpenAPI spec. Use for "write the API spec", "generate OpenAPI" or "/api-doc".
metadata:
  version: "1.0.0"
---

# api-doc

## Overview
Extracts methods, paths and path parameters from route definitions and generates a draft OpenAPI 3.1 spec (JSON). Claude reads the handlers and fills in request / response schemas, descriptions and error responses.

## When to use
- Documenting an existing service that has no API spec, agreeing on the interface with the frontend
- `/api-doc [path] [--title "Service API"]`

## Supported frameworks
| Framework | What is read |
|---|---|
| Express / Koa Router | `router.get('/path', handler)`, `router.route('/path').get(...)`, `app.use('/api', router)` in the same file |
| Fastify | `fastify.get(...)`, `fastify.route({ method, url, handler })` |
| Hono / Elysia | `app.get(...)`, `new Hono().get(...).post(...)` |
| NestJS | `@Controller` + `@Get` and similar |
| Next.js (App Router) | `GET` / `POST` and other exports in `app/**/route.ts` |

## Steps
1. If the framework can generate OpenAPI itself (`@nestjs/swagger`, `@fastify/swagger`, `@hono/zod-openapi`, tsoa, etc.), prefer that and use this skill to fill gaps.
2. Get a draft from the helper script. The number of endpoints found, and router prefixes it couldn't apply, are printed on standard error.
   ```bash
   node .claude/skills/api-doc/scripts/api-doc.mjs src --title "Service API" > openapi.json
   ```
3. If standard error lists "prefixes for routers in other files", add them to the matching paths by hand.
4. For each operation, read the handler and fill in:
   - `requestBody` / `responses` schemas (from Zod, TypeBox, class-validator or type definitions)
   - Whether authentication is required (`security`), and error responses (400/401/403/404/422/500)
5. Save the result and report the open items as a list.

## Output format
- `openapi.json` (OpenAPI 3.1.0)
- In Markdown: "Endpoints", "Items with unsettled schemas" and "Items where authentication requirements are unclear"

## Constraints and notes
- Router variables are recognized by their declaration (`express()` and the like) or by name (`app` / `fastify` / `server` / `...router` / `...routes`). Custom names are missed unless they're declared in the same file.
- Dynamically registered routes, tRPC, GraphQL and the Next.js Pages Router (`pages/api`) aren't covered.
- Path parameters are always typed `string`. Correct them to match the implementation.

## Versioning (SemVer)
- MAJOR: changing the OpenAPI version produced; incompatible CLI changes
- MINOR: support for more frameworks, new features such as resolving prefixes across files
- PATCH: extraction fixes

| Version | Date | Changes |
|---|---|---|
| 1.0.0 | 2026-12-18 | Initial release (port of api-doc 1.0.0 from claude-agents-python to JS/TS frameworks) |
