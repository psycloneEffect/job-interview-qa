---
name: commit-msg
description: Generates a commit message that follows Conventional Commits from the staged changes. Use for "write a commit message" or "/commit-msg".
metadata:
  version: "1.0.0"
---

# commit-msg

## Overview
Infers the commit type (feat / fix / docs / test / ci / build, etc.) and scope from the files in `git diff --cached` and builds a message template that follows the convention. Claude reads the diff itself and writes the "what and why". The message goes through a convention check before it is shown.

## When to use
- Right before committing
- `/commit-msg`

## Steps
1. If nothing is staged, say so and stop (don't run `git add` on your own).
2. Get the inferred type, scope and template from the helper script.
   ```bash
   node .claude/skills/commit-msg/scripts/commit-msg.mjs
   ```
3. Read `git diff --cached` and write:
   - Subject: what was done, in the imperative present tense (72 characters or fewer, no trailing period)
   - Body: why the change was made and why alternatives were rejected (only when needed)
   - For breaking changes, `!` and a `BREAKING CHANGE:` footer
4. If the changes serve more than one purpose, suggest splitting the commit. If only `package.json` or only the lockfile is staged, check whether the other one was forgotten.
5. Run the convention check, then show the message. **The user runs the commit.**
   ```bash
   node .claude/skills/commit-msg/scripts/commit-msg.mjs --validate "feat(auth): add SSO login"
   ```

## Output format
```text
feat(auth): add SSO login via OIDC

Add OIDC alongside the existing password authentication to integrate with the company IdP.
```
- Write in the language of the repository's existing commits (`git log -20 --oneline`).

## Constraints and notes
- The type is inferred from file paths only. Telling `fix` from `refactor` requires reading the diff.
- In a monorepo, the scope is the name in `packages/<name>` / `apps/<name>`.
- If the repository has a commitlint or similar config (`commitlint.config.*`), its rules take precedence.

## Versioning (SemVer)
- MAJOR: incompatible changes to the allowed types or header convention
- MINOR: new inference rules (`TYPE_RULES` in `commit-msg.mjs`)
- PATCH: fixes to inference or validation

| Version | Date | Changes |
|---|---|---|
| 1.0.0 | 2026-12-18 | Initial release (port of commit-msg 1.0.0 from claude-agents-python to JS/TS file layouts) |
