---
name: pr-description
description: Writes a PR description from the commit history and changed files, following the repository's PR template. Use for "write the PR description" or "/pr-description".
metadata:
  version: "1.0.0"
---

# pr-description

## Overview
Reads the PR template (`.github/pull_request_template.md`, etc.) and writes a description that fills in each heading, such as "Summary", "Changes", "Tests" and "Related issues". The script fills in what can be collected mechanically (commit list, changed files, issue numbers); Claude reads the diff and writes the intent, review focus and impact.

## When to use
- Before creating a PR
- `/pr-description [--base main]`

## Steps
1. Get a draft that follows the template from the helper script (five default headings if there is no template).
   ```bash
   node .claude/skills/pr-description/scripts/pr-description.mjs --base main
   ```
2. Read `git diff <base>...HEAD` and fill in the `TODO` parts.
   - Summary: why this change is needed (why rather than what)
   - Review focus: parts that need particular attention, decisions you were unsure about
   - Impact and risks: added dependencies and why, bundle size, supported browsers / Node.js versions, whether there are UI changes that need screenshots
3. Tick only the template checkboxes you have confirmed. Never tick unconfirmed items on your own.
4. Show the finished text. Run `gh pr create` or similar only after the user confirms.

## Output format
- Markdown with exactly the heading structure of the PR template
- A suggested PR title at the top (Conventional Commits format, 72 characters or fewer)

## Constraints and notes
- Headings are recognized by keyword (Japanese and English). For other headings the template text is kept, or `TODO` is written if there is none.
- Issue numbers are extracted from the branch name and commit subjects (`#123` / `PROJ-123`). Check them, because false matches are possible.

## Versioning (SemVer)
- MAJOR: incompatible changes to the default template or output structure
- MINOR: support for more headings (`FILLERS` in `pr-description.mjs`)
- PATCH: fixes to extraction or matching

| Version | Date | Changes |
|---|---|---|
| 1.0.0 | 2026-12-18 | Initial release (port of pr-description 1.0.0 from claude-agents-python) |
