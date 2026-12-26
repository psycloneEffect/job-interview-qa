---
name: test-gen
description: Generates unit tests (Vitest / Jest / node:test) for JavaScript / TypeScript functions and classes. Use for "write tests", "generate unit tests" or "/test-gen".
metadata:
  version: "1.0.0"
---

# test-gen

## Overview
Analyzes the exported functions and classes of a module and generates a test skeleton mechanically (imports, describe blocks, case tables, placeholders for exception tests). Claude reads the spec and fills in expected values and mock design.

## When to use
- Writing tests for new functions or classes, adding tests to untested legacy code
- `/test-gen <file> [--framework vitest|jest|node]`

## Steps
1. Check the project's test framework and where tests live (`package.json`, `vitest.config.*`, whether existing tests sit next to `src/` files or under `tests/`).
2. Generate a skeleton with the helper script. The framework is detected from `package.json`. If the test goes under `tests/`, set the import path with `--import-path`.
   ```bash
   node .claude/skills/test-gen/scripts/test-gen.mjs src/cart.js
   node .claude/skills/test-gen/scripts/test-gen.mjs src/cart.js --import-path '../src/cart.js'
   ```
3. Implement each test. At a minimum:
   - At least one happy-path case / boundary values (use with `edge-case-finder`) / error cases (exceptions, rejections)
   - Replace external I/O (database, HTTP, time, randomness) with fakes passed as arguments, `vi.useFakeTimers()`, MSW and so on
   - Test UI components with Testing Library, checking behavior users can see (roles, displayed text)
4. Run the tests. When one fails, ask the user whether the implementation or the test disagrees with the spec. Don't rewrite expected values to match the implementation.

## Output format
- A test file that can be saved as `<module>.test.js` (`.test.ts` for TypeScript)
- Followed by, in Markdown, a "Cases covered" list and "Cases deliberately left out, and why"

## Constraints and notes
- `TODO('...')` in the skeleton throws when called. **A test you forgot to fill in can never pass.**
- If the module exports anything, only exports are covered; otherwise every top-level function and class is.
- React components also get function skeletons. Rewrite them in the Testing Library style.
- `import` statements are emitted even for CommonJS files. Change them to `require` if you use Jest with CommonJS.
- Don't use the implementation's current behavior as the expected value (that locks bugs in as spec).

## Versioning (SemVer)
- MAJOR: incompatible changes to the generated file structure or test naming
- MINOR: new frameworks (add one entry to `FRAMEWORKS` in `test-gen.mjs`)
- PATCH: fixes to generated code

| Version | Date | Changes |
|---|---|---|
| 1.0.0 | 2026-12-18 | Initial release (port of test-gen 1.0.0 from claude-agents-python to Vitest / Jest / node:test) |
