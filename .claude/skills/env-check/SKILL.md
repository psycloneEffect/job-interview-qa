---
name: env-check
description: Detects missing environment variables, differences between production and development, keys used in code but never defined, and secrets exposed to the client. Use for "check the environment variables" or "/env-check".
metadata:
  version: "1.1.0"
---

# env-check

## Overview
Compares `.env.example` (the source of truth for definitions), each environment's `.env*` file and the references in the source code (`process.env` / `import.meta.env` / `Bun.env` / `Deno.env`) to detect missing settings, undeclared use and development values that may have ended up in production. It also detects secrets with a prefix that embeds them in the bundle, such as `NEXT_PUBLIC_` or `VITE_`. **It never prints the values themselves.**

On Cloudflare Workers (when `wrangler.jsonc` or `wrangler.json` exists), it also detects `env.KEY` references and treats the `vars`, `secrets.required` and bindings in that config as declared. If there is no `.env.example`, `.dev.vars.example` is the source of truth.

## When to use
- Before deployment (referenced from `deploy-checklist`), PRs that add or remove environment variables
- `/env-check [--env .env.production]`

## Steps
1. Run the helper script. Without `--env`, it finds `.env*` files automatically. It never picks up `.dev.vars`; don't pass it with `--env` unless the user asks.
   ```bash
   node .claude/skills/env-check/scripts/env-check.mjs
   ```
2. Sort the results.
   - Undeclared use: suggest adding the key to the example file (with a comment explaining it), or to the wrangler config on Workers
   - Defined but unused: a candidate for removal (but check whether an external tool reads it)
   - Unsafe production value: report only the key name, never the value
   - Exposed to the client: remove the prefix and read it only on the server. If it has already been published, recommend reissuing the key
3. If variables are managed in Secret Manager, CI variables or a dashboard such as Vercel's, ask the user for the list of keys (without values) and compare against it.

## Output format
```markdown
## Environment variable check
| Check | Key | Location | Suggested action |
(never include values)
```

## Constraints and notes
- Real `.env` files contain secrets. Leave reading them to the script; Claude doesn't open them directly. Never put values in the conversation or in reports.
- `.env.<mode>` is assumed to be layered on top of `.env`, so keys in `.env` count as defined.
- Dynamic key references (`process.env[name]`) can't be followed, and unused keys can't be judged in projects that validate variables in a file such as `env.ts` and pass them on from there.
- On Workers, destructuring (`const { KEY } = env`) isn't followed, and declarations are merged across environments, so a key missing only from `env.<name>` isn't reported. `wrangler.toml` isn't supported.
- Unsafe values are detected heuristically (empty values, `localhost`, `changeme`, enabled DEBUG-type keys, etc.).
- Exit codes: 1 if there are findings other than "Possibly unused", 2 if no example file exists or the wrangler config can't be parsed.

## Versioning (SemVer)
- MAJOR: incompatible changes to the output format or exit codes
- MINOR: new reference patterns or checks
- PATCH: fixes to detection logic

| Version | Date | Changes |
|---|---|---|
| 1.1.0 | 2026-12-25 | Support for Cloudflare Workers (`.dev.vars.example`, wrangler config, `env.KEY`) |
| 1.0.0 | 2026-12-18 | Initial release (port of env-check 1.0.0 from claude-agents-python, with checks for destructuring and client exposure added) |
