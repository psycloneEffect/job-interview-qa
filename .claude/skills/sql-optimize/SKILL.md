---
name: sql-optimize
description: Suggests improvements for slow queries and reviews index design, including SQL embedded in JS/TS. Use for "make this SQL faster", "check the indexes" or "/sql-optimize".
metadata:
  version: "1.0.0"
---

# sql-optimize

## Overview
Detects patterns that prevent index use (leading-wildcard LIKE, functions applied to columns, and so on) in SQL files, slow-query logs and SQL strings in JS/TS, and suggests candidate indexes from the WHERE / ORDER BY columns. The final call is made with the execution plan (`EXPLAIN` / `EXPLAIN ANALYZE`).

## When to use
- Improving slow queries, reviewing index design for new tables and queries
- `/sql-optimize <path to .sql / log / JS or TS> [--dialect postgres|mysql]`

## Steps
1. Get the target queries and, if possible, the following from the user: the DDL (existing indexes), table row counts and `EXPLAIN ANALYZE` output.
2. Get anti-patterns and candidate indexes from the helper script.
   ```bash
   node .claude/skills/sql-optimize/scripts/sql-optimize.mjs queries.sql
   node .claude/skills/sql-optimize/scripts/sql-optimize.mjs src/repositories --dialect mysql
   ```
3. SQL built by an ORM doesn't appear in the source. Log the actual SQL first, then pass it in.
   - Prisma: `new PrismaClient({ log: ['query'] })`
   - Drizzle: `drizzle(client, { logger: true })`, or `.toSQL()` for a single query
   - TypeORM: `logging: ['query']` / Knex: `.toSQL()` or `debug: true`
4. Read the execution plan and find the bottleneck (Seq Scan / filesort / misestimated row counts).
5. For each suggestion, show "the rewritten SQL", "the DDL for added or changed indexes, and how to declare them in the ORM schema" and "the trade-offs for write performance and storage".
6. For index creation on a production database, state the locking impact (`CREATE INDEX CONCURRENTLY` in PostgreSQL, whether Online DDL is possible in MySQL) and leave running it to the user.

## Building candidate indexes
Follow the general rule for composite indexes: "equality columns → range column (at most one) → ORDER BY columns".

## Output format
```markdown
## SQL optimization report
### Query #n
- Problem (quoting the relevant part of the execution plan)
- Rewritten SQL
- Index DDL / ORM schema definition
- Trade-offs (writes, storage, locks)
- How to verify (comparing EXPLAIN ANALYZE)
```

## Constraints and notes
- Suggestions made without an execution plan are only hypotheses. Always include an `EXPLAIN ANALYZE` comparison in the verification steps.
- Check for overlap with existing indexes (ones covered by a leftmost-prefix match) once you have the DDL.
- The analysis is a lightweight regex-based one, so extraction is incomplete for queries with CTEs, nested subqueries or window functions.
- `CREATE INDEX CONCURRENTLY` can't run inside a transaction. Migration tools that wrap migrations in transactions need configuring.

## Versioning (SemVer)
- MAJOR: incompatible changes to the output format or CLI
- MINOR: new rules or dialects
- PATCH: fixes to extraction logic

| Version | Date | Changes |
|---|---|---|
| 1.0.0 | 2026-12-18 | Initial release (port of sql-optimize 1.0.0 from claude-agents-python, with support for extracting SQL from JS/TS) |
