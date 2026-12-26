---
name: readme-update
description: Finds the parts of the README that need updating for the current changes (git diff) and updates them. Use for "update the README" or "/readme-update".
metadata:
  version: "1.0.0"
---

# readme-update

## Overview
Analyzes the files changed since the base branch and works out which README sections (installation, configuration, usage, development, and so on) they affect. It also checks that the npm scripts mentioned in the README exist in `package.json`. Claude reads the actual diff and updates the text.

## When to use
- Before opening a PR, or after changing dependencies, environment variables, the public API or npm scripts
- `/readme-update [--base main]`

## Steps
1. Get the update plan (the list of affected sections) from the helper script.
   ```bash
   node .claude/skills/readme-update/scripts/readme-update.mjs --base main
   ```
2. For each impact, read `git diff <base>...HEAD -- <file>` and update the matching README section.
   - If the section doesn't exist, propose adding it (don't restructure the README on your own)
   - For `package.json`, the affected section depends on what changed: dependencies, `engines`, `scripts`, `exports` or `bin`
3. Make command examples, version numbers and environment variable names match the diff exactly.
4. Show the README diff to the user.

## Output format
- The update plan table (the script output above)
- A unified diff of the README
- Impacts you didn't act on, and why

## Constraints and notes
- Only the committed diff (`<base>...HEAD`) is considered. Uncommitted changes are ignored.
- Detection is based on file-name patterns, so new features themselves (a new API, say) aren't detected. Claude judges them from the commits.
- Don't invent descriptions of features the README doesn't cover.

## Versioning (SemVer)
- MAJOR: incompatible changes to CLI arguments or output
- MINOR: new impact rules (`IMPACTS` in `readme-update.mjs`)
- PATCH: fixes to patterns and keywords

| Version | Date | Changes |
|---|---|---|
| 1.0.0 | 2026-12-18 | Initial release (port of readme-update 1.0.0 from claude-agents-python, with a check that npm scripts exist) |
