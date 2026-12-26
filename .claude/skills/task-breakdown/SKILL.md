---
name: task-breakdown
description: Breaks a large task into subtasks, validates them and turns them into issues (output as Markdown or gh commands). Use for "break down this task", "split this into issues" or "/task-breakdown".
metadata:
  version: "1.0.0"
---

# task-breakdown

## Overview
Breaks a large task (epic) into subtasks sized so that one issue = one PR. Claude does the breakdown itself from the requirements and the codebase. The script takes the result as JSON, validates **task size, acceptance criteria and circular dependencies**, and then outputs it as issues.

## When to use
- Before starting a new feature, estimating, sprint planning
- `/task-breakdown <task description or requirements file>`

## Steps
1. Read the requirements. If anything is unclear (out-of-scope items, non-functional requirements, deadlines), ask the user first.
2. Look through the related code, break the task down along these lines and write `tasks.json`.
   - Leaf tasks take one day (8h) or less and can be reviewed as a unit
   - Each task has at least one **acceptance criterion**
   - Dependencies are listed by ID in `depends_on` (e.g. schema and types → API → UI)
3. Validate with the helper script. If there are errors, redo the breakdown.
   ```bash
   node .claude/skills/task-breakdown/scripts/task-breakdown.mjs tasks.json
   node .claude/skills/task-breakdown/scripts/task-breakdown.mjs tasks.json --format gh
   ```
4. Show the output (Markdown or `gh issue create` commands) to the user. Create issues **only after the user confirms**.

Input JSON format:
```json
{
  "id": "EPIC", "title": "CSV export of order history",
  "children": [
    {"id": "T1", "title": "Add a date range condition to the order history query", "estimate_h": 4,
     "acceptance": ["Orders outside the range are not included"], "labels": ["backend"]},
    {"id": "T2", "title": "CSV export API", "estimate_h": 6, "depends_on": ["T1"],
     "acceptance": ["Content-Type is text/csv", "100,000 rows within 5 seconds"]}
  ]
}
```

## Output format
- `--format markdown`: total estimate, work order, and each subtask (acceptance checklist, dependencies, estimate)
- `--format gh`: a series of `gh issue create` commands (for bash; the user reviews them before running)

## Constraints and notes
- Estimates are Claude's guesses and need adjusting with the team's actual figures.
- Dependencies can only be set between leaf tasks (dependencies between epics aren't supported).
- Exit codes: 1 for validation errors, 2 for invalid JSON.

## Versioning (SemVer)
- MAJOR: incompatible changes to the input JSON schema or output format
- MINOR: new validations or output formats (Jira, etc.)
- PATCH: fixes to validation logic

| Version | Date | Changes |
|---|---|---|
| 1.0.0 | 2026-12-18 | Initial release (port of task-breakdown 1.0.0 from claude-agents-python) |
