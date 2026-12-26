---
name: type-strengthen
description: Strengthens TypeScript types (removing any, adding type guards, checking strict settings), and brings type checking to JavaScript with JSDoc + checkJs. Use for "make the types stricter", "get rid of any", "add types to JS" or "/type-strengthen".
metadata:
  version: "1.0.0"
---

# type-strengthen

## Overview
In TypeScript, detects `any`, `as any`, `@ts-ignore`, non-null assertions (`!`) and exported functions without return types. In JavaScript, detects exported functions without JSDoc types and types that aren't checked (`{*}` and the like). It also audits the strict-family options in `tsconfig.json` / `jsconfig.json`. Claude designs the replacement types from the implementation and its call sites.

## When to use
- Raising type safety, preparing to enable `strict` or `checkJs`, preventing runtime errors
- `/type-strengthen [path]`

## Steps
1. Get the weakly typed locations and the config audit from the helper script.
   ```bash
   node .claude/skills/type-strengthen/scripts/type-strengthen.mjs src
   ```
2. Decide how to replace each one.
   - External input (API responses, `JSON.parse`): `unknown` + a type guard, or schema validation (Zod, etc.)
   - Generic functions: generics (`@template` in JavaScript)
   - State branches: discriminated unions + an exhaustiveness check (`never`)
   - Checking while keeping literal types: `satisfies`
3. After the change, run `tsc --noEmit` and confirm there are no new type errors (ask the user if it can't be run in their environment).
4. For projects that haven't adopted these settings, propose a gradual rollout plan rather than enabling everything at once.

## Working in a JavaScript project
Type checking works without migrating to TypeScript.

1. Add `typescript` to devDependencies and start with `{ "compilerOptions": { "allowJs": true, "checkJs": false, "noEmit": true, "strict": true } }`
2. Add `// @ts-check` to the most important files first, and write types in JSDoc
3. Once most files pass, set `checkJs: true` and exclude only the rest with `// @ts-nocheck`

## Output format
```markdown
## Type strengthening report
### tsconfig / jsconfig audit
### Weak types (count per rule)
### Suggested fixes
| Location | Before | After | Impact |
### Gradual rollout plan (if not yet enabled)
```

## Constraints and notes
- Detection uses a lightweight scanner and misses things. For complete coverage, also use lint rules such as `@typescript-eslint/no-explicit-any`.
- Configs referenced through `extends` aren't analyzed.
- `exactOptionalPropertyTypes` has a large impact on existing code. Adopting it last is recommended.

## Versioning (SemVer)
- MAJOR: changes to the recommended settings; incompatible changes to the output format
- MINOR: new rules
- PATCH: false-positive fixes

| Version | Date | Changes |
|---|---|---|
| 1.0.0 | 2026-12-18 | Initial release (port of type-strengthen 1.0.0 from claude-agents-python, with support for JSDoc type checking in JavaScript) |
