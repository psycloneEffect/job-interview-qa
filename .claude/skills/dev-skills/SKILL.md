---
name: dev-skills
description: The parent (hub) of the 20 JavaScript / TypeScript development skills. Picks the right skill for a request and runs skills in order for workflows such as review and release. Use for "which skill should I use?", "run all the checks before I open a PR", "prepare a release" or "/dev-skills".
metadata:
  version: "1.0.0"
---

# dev-skills

## Overview
The parent of the 20 skills under `.claude/skills/`. It has three roles and leaves the actual work to the child skills.

1. **Routing**: pick the child skill that fits the request
2. **Workflows**: run several skills together in a fixed order
3. **Governance**: one place for the common rules (`code-review/checklist.md`) and versioning (SemVer)

## When to use
- Requests where it isn't clear which skill to use
- Requests that span several skills, such as "run everything before the PR" or "prepare a release"
- Listing the skills and their versions (`/dev-skills list`)

## Skill catalog
| Category | Skill | Purpose | Main input |
|---|---|---|---|
| Code review | `code-review` | Consistent review of readability, correctness, security and performance | Path / diff |
| | `security-check` | Find risks from the OWASP Top 10 perspective | Path |
| | `perf-review` | Point out N+1 queries, sequential awaits, linear searches and synchronous I/O | Path |
| | `naming-review` | Check that naming conventions are consistent | Path |
| Testing | `test-gen` | Generate Vitest / Jest / node:test skeletons | File |
| | `e2e-scenario` | Gherkin / Playwright scenarios from a story | Story |
| | `edge-case-finder` | List boundary values and error cases | File, function |
| Documentation | `doc-gen` | Generate JSDoc / TSDoc | Path |
| | `readme-update` | Update the README to match the diff | Base branch |
| | `changelog-writer` | CHANGELOG and a suggested next version | Tag range |
| | `api-doc` | Generate a draft OpenAPI spec | Path |
| Refactoring | `refactor` | Remove duplication, split functions, reorganize responsibilities | Path |
| | `type-strengthen` | Stricter TypeScript types, type checking for JavaScript | Path / tsconfig |
| | `sql-optimize` | Improve slow queries, design indexes | .sql / JS, TS |
| Deployment and operations | `deploy-checklist` | Checklist before a production deployment | Repository |
| | `rollback-guide` | Rollback runbook | Version to roll back to |
| | `env-check` | Detect missing, differing and exposed environment variables | .env files |
| Communication and management | `commit-msg` | Conventional Commits messages | Staged diff |
| | `pr-description` | Description that follows the PR template | Base branch |
| | `task-breakdown` | Break down tasks and turn them into issues | Requirements |

Check each skill's version with the following command (versions are left out of this table so they aren't maintained in two places).
```bash
node .claude/skills/dev-skills/scripts/skill-registry.mjs list
```

## Routing rules
1. If the user names a skill (`/xxx`), use it. This skill stays out of the way.
2. If the request has a single purpose, pick the one child skill whose "Purpose" in the catalog is closest and follow the steps in its SKILL.md.
3. If the request has several purposes, or matches the name or intent of a workflow below, run the workflow.
4. If no child skill fits, don't force one; handle the request as usual. If it would make a good new skill, mention that briefly at the end.

Announce the chosen skill in one line before running it (e.g. "Checking this with `security-check`").

## Workflows
Run each step by following the child skill's SKILL.md. **If a step produces a High finding or a validation error, don't move on: report it and ask the user how to proceed.**

### A. Pre-PR check ("run all the checks before I open a PR")
1. The project's lint, type check and tests (`scripts` in `package.json`)
2. `code-review` (applies `checklist.md`)
3. `security-check` (conditional: the changes touch external input, authentication, SQL or dependencies)
4. `perf-review` (conditional: the changes touch loops, database access or rendering)
5. `test-gen` / `edge-case-finder` (conditional: no tests were added)
6. `readme-update` / `doc-gen` (conditional: public interfaces, settings or dependencies changed)
7. `commit-msg` → `pr-description`

### B. Release preparation ("prepare a release")
1. `changelog-writer` (settle the suggested next version; the user makes the final decision)
2. `env-check`
3. `deploy-checklist` (reflects the `env-check` results)
4. `rollback-guide` (version to roll back to = the current production version)

### C. Starting a new feature ("I want to build this feature")
1. `task-breakdown`
2. `e2e-scenario` (turns acceptance criteria into scenarios)
3. `api-doc` (conditional: an API is added or changed)

### D. Quality improvement ("I want to reduce technical debt")
1. `refactor` (first check whether characterization tests exist)
2. `type-strengthen`
3. `sql-optimize` (conditional: there are slow queries)
4. `naming-review`

If you skip a conditional step, give the reason in one line in the final report.

## Common rules (apply to every child skill)
- `code-review/checklist.md` is the source of truth for team conventions. If a child skill contradicts it, checklist.md wins.
- Helper script results are heuristic. Don't take them as conclusions; Claude reads the code to confirm them.
- Don't write to anything external (commits, creating PRs or issues, deployments, `npm publish`, production database operations). Present the command or text and let the user run it.
- Never put secrets (`.env` values, tokens) in the conversation or in reports.

## Final report for a workflow
```markdown
## <workflow name> results
| Step | Skill | Result | Action needed |
|---|---|---|---|
| 2 | code-review | High 0 / Medium 2 | 2 |
### Findings that need action (by severity)
### Skipped steps and why
### Next actions
```

## How the helper scripts are organized
- The code lives only in `scripts/*.mjs` and isn't pasted into SKILL.md (two copies would drift apart). You don't need to read it just to run it.
- Shared code is in `_shared/`. `cli.mjs` handles argument parsing, file collection, git and table output; `js-source.mjs` is a lightweight JS/TS scanner. If you copy a single skill, copy `_shared/` with it.
- The scripts run on the built-in features of Node.js 22 or later. Don't add dependencies.
- Every script accepts `--help` and `--version`.

## Versioning (SemVer)
**Each skill is versioned independently.** Always keep a skill's `metadata.version`, its version history table and `VERSION` in its helper scripts the same.

| Change | Part to raise |
|---|---|
| Incompatible changes to the output format, CLI arguments, exit codes or input format | MAJOR |
| Backward-compatible additions of rules or features | MINOR |
| False-positive fixes, wording fixes, clearer documentation | PATCH |

For this skill (dev-skills) itself:
- MAJOR: incompatible changes to workflow steps or stop conditions, removing or renaming child skills
- MINOR: new child skills or workflows
- PATCH: fixes to wording or catalog descriptions

When you change a skill, add a row to its version history table and make sure the following check passes.
```bash
node .claude/skills/dev-skills/scripts/skill-registry.mjs audit
```

| Version | Date | Changes |
|---|---|---|
| 1.0.0 | 2026-12-18 | Initial release (port of dev-skills 1.0.0 from claude-agents-python, with shared code split out into `_shared/`) |
