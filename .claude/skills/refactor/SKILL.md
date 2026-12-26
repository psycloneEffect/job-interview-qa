---
name: refactor
description: Proposes JavaScript / TypeScript refactorings such as removing duplication, splitting functions and reorganizing responsibilities. Use for "refactor this", "clean this up" or "/refactor".
metadata:
  version: "1.0.0"
---

# refactor

## Overview
Detects code smells (duplicated code, long functions, long parameter lists, large classes) and proposes improvements using the matching techniques from Martin Fowler's refactoring catalog. Preserving outward behavior comes first; changes that tests can't protect stay as proposals.

## When to use
- Preparing code before adding a feature, or after a review called it "hard to read"
- `/refactor <path>`

## Steps
1. Check whether the target has tests. If not, first propose characterization tests (tests that pin down current behavior) with `test-gen`.
2. Detect smells with the helper script.
   ```bash
   node .claude/skills/refactor/scripts/refactor-scan.mjs <path ...>
   ```
3. Prioritize (code that changes often or has many bugs comes first).
4. One proposal = one technique = one commit. Show Before / After code.
5. Apply it after the user approves, and run the tests. Don't apply several techniques at once.

## Rewrites that easily change behavior in JavaScript
- `function` → arrow function: changes `this` / `arguments` / hoisting / whether `new` works
- Extracting a method: it loses `this` when passed as a callback
- Sequential `await` → `Promise.all`: changes execution order, and other work keeps running when one fails
- `||` → `??`: changes how `0` / `''` / `false` are handled
- CommonJS → ESM: strict mode, `__dirname`, load order, impact on code that `require`s it
- `for` → `forEach`: `break` / `return` / `await` stop working
- Extracting a React hook: keep the call order and the dependency arrays

## Detection thresholds
Functions over 40 lines, 4 parameters (a destructured object counts as one), 20 methods, 15 fields. Change them in `LIMITS` in `refactor-scan.mjs`. Duplicates are compared ignoring differences in variable names and literals, so copy-paste with renamed variables is detected too.

## Output format
```markdown
## Refactoring proposals
### 1. <technique>: <target>
- Smell / reason
- Before / After (code)
- Tests that protect the behavior
- Risks
```

## Constraints and notes
- The thresholds are guidelines. Match your team conventions or ESLint's `max-lines-per-function` / `max-params` if you have them.
- Changing the signature of a public API is a breaking change. Always state the impact on callers.

## Versioning (SemVer)
- MAJOR: incompatible changes to the output format or default thresholds
- MINOR: new detections or catalog entries
- PATCH: fixes to detection logic

| Version | Date | Changes |
|---|---|---|
| 1.0.0 | 2026-12-18 | Initial release (port of refactor 1.0.0 from claude-agents-python, with the parameter limit lowered from 5 to 4) |
