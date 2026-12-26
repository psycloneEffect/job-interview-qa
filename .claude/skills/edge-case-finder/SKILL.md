---
name: edge-case-finder
description: Lists boundary values, error cases and exception patterns from the parameters of a JavaScript / TypeScript function. Use for "find the boundary values", "edge cases" or "/edge-case-finder".
metadata:
  version: "1.0.0"
---

# edge-case-finder

## Overview
Works out each parameter's type from type annotations, JSDoc and default values, and mechanically lists typical boundary and invalid values for that type (empty, zero, negative, `NaN`, `undefined`, the safe-integer limit, Unicode, and so on). Claude adds boundaries specific to the function's spec and domain (for example, age is 0–150; stock is non-negative).

## When to use
- Before designing tests, and together with `test-gen` for better coverage
- `/edge-case-finder <file> [function name]`

## Steps
1. Get the type-derived cases from the helper script. Without a function name, every top-level function is covered.
   ```bash
   node .claude/skills/edge-case-finder/scripts/edge-case-finder.mjs src/cart.js addItem
   ```
2. Read the implementation and add these domain-specific cases.
   - Branch boundaries (10 and 11 for `if (x > 10)`)
   - Truthy / falsy mix-ups (0 for `if (count)`, `''` for `value || fallback`)
   - Failures of external dependencies (timeouts, empty responses, HTTP 4xx / 5xx, aborts)
   - State dependence (uninitialized, run twice, run concurrently, completing after unmount)
3. Give each case its "expected behavior". Mark anything the spec doesn't settle as "to confirm"; don't decide it by guessing.
4. If needed, output in `it.each` form (`--format each`).

## Output format
```markdown
## <function name>
| Parameter | Category | Case | Value | Expected behavior |
### Domain-specific cases (added by Claude)
| Case | Basis (code line) | Expected behavior |
```

## Constraints and notes
- A parameter with no type annotation, JSDoc or default value is "type unknown". Infer the type from the implementation.
- Custom types such as an `interface` aren't expanded. Register frequently used types in `PROVIDERS` in `edge-case-finder.mjs`.
- The list is only a set of candidates. Testing every combination is unrealistic, so prioritize the high-risk ones.

## Versioning (SemVer)
- MAJOR: incompatible changes to the output format
- MINOR: new providers (type support)
- PATCH: fixes to case values

| Version | Date | Changes |
|---|---|---|
| 1.0.0 | 2026-12-18 | Initial release (port of edge-case-finder 1.0.0 from claude-agents-python, with support for JSDoc types and literal-type choices) |
