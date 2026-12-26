---
name: naming-review
description: Checks that JavaScript / TypeScript naming conventions (camelCase / PascalCase / UPPER_SNAKE_CASE) are applied consistently. Use for "check the naming" or "/naming-review".
metadata:
  version: "1.0.0"
---

# naming-review

## Overview
Checks whether the names of functions, variables, classes and types follow the conventions. A script detects convention violations mechanically; Claude judges whether names make sense (vague names such as `data`, `tmp` or `flag`).

## When to use
- When naming feels inconsistent, or when reviewing code from a new team member
- `/naming-review [path]`

## Steps
1. If the project has its own conventions (ESLint's `camelcase` / `@typescript-eslint/naming-convention`, `CLAUDE.md`), read them; they take precedence.
2. Run the helper script.
   ```bash
   node .claude/skills/naming-review/scripts/naming-review.mjs <path ...>
   ```
3. Also check: vague names, inconsistent abbreviations (`usr`/`user`), boolean prefixes (`is`/`has`), event handlers (`onX` for props, `handleX` for implementations), hooks (start with `use`), singular / plural mismatches, and mixed file-naming rules.
4. Present rename suggestions with their impact (number of references). State that renaming a public API is a breaking change.

## Default conventions
| Kind | Convention |
|---|---|
| Functions, methods, `let` / `var` variables | camelCase |
| Components (React and others), constructor functions | camelCase or PascalCase |
| `const` | camelCase or UPPER_SNAKE_CASE (PascalCase is also allowed for classes, schemas, `require` results and the like) |
| Classes; TypeScript `interface` / `type` / `enum` | PascalCase |

To match your team's conventions, change `POLICY` in `naming-review.mjs`. Leading `_`, `$` and `#` are ignored.

## Output format
```markdown
## Naming review
### Convention violations
| Location | Kind | Name | Expected convention | Suggested fix | References |
### Suggestions for clearer names
| Name | Problem | Suggestion |
```

## Constraints and notes
- Parameter names, names received through destructuring, and object keys aren't checked (they are often dictated by external APIs). Use ESLint as well if you need strictness.
- Exit codes: 1 if there are violations, 2 for invalid arguments.

## Versioning (SemVer)
- MAJOR: changes to the default conventions; incompatible changes to the output format
- MINOR: new symbol kinds
- PATCH: fixes to extraction or judgment errors

| Version | Date | Changes |
|---|---|---|
| 1.0.0 | 2026-12-18 | Initial release (port of naming-review 1.0.0 from claude-agents-python, with added conventions for components and types) |
