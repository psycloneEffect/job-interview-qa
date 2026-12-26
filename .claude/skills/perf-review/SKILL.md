---
name: perf-review
description: A review that points out JavaScript / TypeScript performance problems such as N+1 queries, sequential awaits, repeated linear searches and synchronous I/O. Use for "find out why this is slow" or "/perf-review".
metadata:
  version: "1.0.0"
---

# perf-review

## Overview
Points out typical performance-degradation patterns. It doesn't draw conclusions without measurement; each "suspicion" comes with a "way to measure it".

## When to use
- Investigating slow responses, reviewing features whose data volume will grow
- `/perf-review [path]`

## Steps
1. Detect the patterns with the helper script.
   ```bash
   node .claude/skills/perf-review/scripts/perf-review.mjs <path ...>
   ```
2. For each finding, check:
   - Whether the loop's iteration count grows with the input size (lower the priority if it's a constant)
   - Whether the ORM loads relations eagerly (Prisma's `include`, TypeORM's `relations`, DataLoader, etc.)
   - Whether sequential `await`s depend on each other's order (if they do, don't parallelize)
3. Check what the script doesn't cover.
   - Frontend: unnecessary re-renders, importing huge dependencies, images and fonts, chained fetches in `useEffect`
   - Memory: listeners and timers that are never released, caches without a limit
4. Attach **the expected change in complexity or latency** and **how to verify it** to every suggestion.
   - Server: `node --cpu-prof`, query counts in the query log, `EXPLAIN ANALYZE`
   - Browser: DevTools Performance, React Profiler, Lighthouse, bundle analysis
5. Don't propose large rewrites on a guess. Measure first.

## Detection rules
| ID | What |
|---|---|
| PR001 | Database / HTTP calls inside a loop (N+1) |
| PR002 | Repeated `includes` / `find` / `indexOf` inside a loop |
| PR003 | Copying the accumulator on every step with `{ ...acc }` / `acc.concat()` inside `reduce` |
| PR004 | Sequential `await` inside a `for` loop |
| PR005 | Nested loops |
| PR006 | Synchronous I/O (`readFileSync`, etc.) inside async functions or request handling |
| PR007 | `SELECT *` |

When several rules hit the same line, only the most specific one is reported. Add rules to `RULES` in `perf-review.mjs`.

## Output format
```markdown
## Performance review
| Priority | Location | Problem | Change in complexity / latency | Suggested fix | How to verify |
```

## Constraints and notes
- PR001 guesses from variable names (`db` / `prisma` / `userRepository`, etc.) and method names; PR002 guesses from where variables are declared. Searches in a `Set` or a string can be false positives.
- String concatenation with `+=` isn't covered. Major JavaScript engines optimize it internally, and it's usually not a problem.
- If the real data volume is unknown, set the priority to "needs measurement" and don't draw conclusions.

## Versioning (SemVer)
- MAJOR: incompatible changes to the output format or CLI
- MINOR: new rules, support for more ORMs
- PATCH: false-positive fixes

| Version | Date | Changes |
|---|---|---|
| 1.0.0 | 2026-12-18 | Initial release (port of perf-review 1.0.0 from claude-agents-python, with added rules for async code and the event loop) |
