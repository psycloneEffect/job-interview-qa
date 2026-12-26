---
name: changelog-writer
description: Writes a CHANGELOG from the commit history (Conventional Commits) and suggests the next semantic version. Use for "write the CHANGELOG", "release notes" or "/changelog-writer".
metadata:
  version: "1.0.0"
---

# changelog-writer

## Overview
Parses the commits from the previous tag to HEAD as Conventional Commits and groups them into Keep a Changelog sections (Added / Changed / Fixed / Removed / Security, etc.). It also works out the next version (SemVer) from the commit types. Claude rewrites the entries for users.

## When to use
- Release work, before tagging
- `/changelog-writer [--from v1.2.0] [--to HEAD]`

## Steps
1. Check whether the project uses Changesets / semantic-release / release-please (`.changeset/`, `.releaserc*`, `release-please-config.json`). If it does, follow that tool's workflow and use this skill only to polish the wording.
2. Run the helper script. Without `--from`, it starts from the latest tag, or from `version` in `package.json` if there are no tags.
   ```bash
   node .claude/skills/changelog-writer/scripts/changelog-writer.mjs
   ```
3. Check the "suggested next version" in the output. `BREAKING CHANGE` / `!` means MAJOR (MINOR in 0.x).
4. Rewrite each entry **from the user's point of view** (suggest dropping entries users don't care about, such as internal refactoring). Raising the supported Node.js version, changing `exports` or changing types can be breaking changes.
5. Read commits that don't follow the convention ("Unclassified") and move them into the right sections.
6. Insert the result right under `## [Unreleased]` in the existing `CHANGELOG.md` and show the diff. Don't run `npm version`, create tags or run `npm publish` (the user does that).

## Output format
Following Keep a Changelog:
```markdown
## [1.3.0] - 2026-12-18
### Added
- **auth**: Support SSO login (a1b2c3d)
### Fixed
- ...
```

## Constraints and notes
- Repositories that don't follow Conventional Commits end up with many "Unclassified" entries.
- The next version is a **suggestion**. The user makes the final decision and creates the tag.
- Pre-release numbering (`-rc.1`, etc.) isn't supported. For monorepo tags such as `pkg@1.2.3`, pass `--from` explicitly.

## Versioning (SemVer)
- MAJOR: changing the output format (away from Keep a Changelog) or incompatible CLI changes
- MINOR: new features such as pre-release support
- PATCH: parsing fixes

| Version | Date | Changes |
|---|---|---|
| 1.0.0 | 2026-12-18 | Initial release (port of changelog-writer 1.0.0 from claude-agents-python, able to use the version in package.json as the baseline) |
