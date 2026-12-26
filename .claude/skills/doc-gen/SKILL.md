---
name: doc-gen
description: Generates JSDoc / TSDoc for JavaScript / TypeScript. Use for "write doc comments", "add JSDoc" or "/doc-gen".
metadata:
  version: "1.0.0"
---

# doc-gen

## Overview
Finds public functions, classes and methods without JSDoc and generates skeletons from their signatures. Claude reads the implementation and writes the descriptions (what it does, why it's needed). The script keeps the format consistent; Claude is responsible for accuracy.

## When to use
- Documenting a public API, filling in undocumented functions in bulk
- `/doc-gen <path>`

## Steps
1. Check the project's existing style (whether types are written, whether `@example` is used, the ESLint `jsdoc` plugin settings). The existing style comes first.
2. Get the undocumented items and their skeletons from the helper script. JavaScript gets typed JSDoc; TypeScript gets untyped TSDoc.
   ```bash
   node .claude/skills/doc-gen/scripts/doc-gen.mjs src
   ```
   Add `--all` to include items that aren't exported, or `--style jsdoc|tsdoc` to force a style.
3. Fill in each skeleton's `TODO`.
   - First line: what it does (start with a verb; don't just restate the code)
   - Units and allowed ranges of parameters, meaning of the return value, errors thrown (including rejections), side effects
   - In JavaScript, replace `*` types with concrete types after reading the implementation
4. Insert them into the files and show the diff to the user. Don't overwrite existing comments.

## Output format
- The file diff after insertion (unified diff)
- Followed by "n functions documented / items needing confirmation because the spec is unclear"

## Constraints and notes
- `@throws` only picks up what the function itself throws with `throw new X()`. Claude adds exceptions that propagate from callees.
- Don't write descriptions that contradict the implementation. Leave anything unclear as `TODO(confirm)` instead of guessing.

## Versioning (SemVer)
- MAJOR: changes to the default style; incompatible changes to the output format
- MINOR: new styles
- PATCH: fixes to extraction or formatting

| Version | Date | Changes |
|---|---|---|
| 1.0.0 | 2026-12-18 | Initial release (port of doc-gen 1.0.0 from claude-agents-python, with support for arrow functions, methods and classes) |
