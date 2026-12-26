---
name: code-review
description: Reviews JavaScript / TypeScript code consistently for readability, correctness, security and performance. Use for "review this" or "/code-review".
metadata:
  version: "1.0.0"
---

# code-review

## Overview
Makes reviews consistent, so that findings come out at the same level of detail whoever reviews. A helper script detects what can be judged mechanically; Claude handles design decisions and context-dependent findings.

## When to use
- Requests to review a PR, a diff or specific files
- `/code-review [path]`

## Steps
1. Read [checklist.md](checklist.md) in the same folder. Give top priority to "§4 Team conventions" and "§5 Common findings".
2. Settle the target (the path argument, or else the changed files from `git diff --name-only`).
3. Get the mechanical findings from the helper script.
   ```bash
   node .claude/skills/code-review/scripts/review.mjs <file ...>
   ```
4. Starting from those findings, check the following along §1–§3 of `checklist.md`.
   - Readability: separation of responsibilities, intent in names, comments that drifted from the code
   - Correctness: missing await, lost `this`, mutation, handling of null / undefined
   - Security: input validation, missing authorization, handling of secrets
   - Performance: complexity, number of I/O calls, unnecessary re-renders
5. Report in order of severity, following "Output format". Every finding needs evidence (line numbers) and a suggested fix, plus the matching checklist item number (for example `P-02`) if there is one.
6. If you raise the same finding twice or more, suggest adding it to §4 or §5 of `checklist.md` (this is how the skill grows).

## Detection rules
| ID | Severity | What |
|---|---|---|
| CR001 | Medium | Functions over 50 lines (excluding test files) |
| CR002 | Low | Nesting deeper than 4 levels |
| CR003 | High | Hard-coded secrets |
| CR004 | Low | Nested loops (including `map` / `forEach` and similar) |
| CR005 | Medium | Empty `catch` (unless a comment gives the reason) |
| CR006 | Low | `==` / `!=` (except `== null`) |
| CR007 | Low | `var` |
| CR008 | Medium | `forEach(async ...)` |
| CR009 | Medium | Leftover `debugger` |

The rules are listed as data in the `RULES` array of `review.mjs`. Add an entry `{ id, category, severity, check(src) }` to add a rule. In projects where ESLint enables the same rule, ESLint's result takes precedence.

## Output format
```markdown
## Review: <target>
### Summary
High: n / Medium: n / Low: n
### Findings
| Severity | Aspect | Location | Finding | Suggested fix | Checklist |
### Good points
- (one to three)
```

## Constraints and notes
- Detection is heuristic, using a lightweight scanner, and includes false positives and misses. Don't treat the results as conclusions.
- Exit codes: 1 if there are High findings (intended for CI), 2 for invalid arguments.

## Versioning (SemVer)
- MAJOR: incompatible changes to the output format, CLI arguments or exit codes
- MINOR: new rules or team conventions
- PATCH: false-positive fixes and wording changes

| Version | Date | Changes |
|---|---|---|
| 1.0.0 | 2026-12-18 | Initial release (port of code-review 1.2.0 from claude-agents-python to JS/TS) |
