---
name: deploy-checklist
description: Presents the checks to make before a production deployment as a checklist that reflects the team's past incidents. Use for "pre-deployment check" or "/deploy-checklist".
metadata:
  version: "1.0.0"
---

# deploy-checklist

## Overview
Generates a pre-deployment checklist. It starts from common checks, adds items automatically based on what the repository contains (dependencies, frontend, database migrations, containers, environment variables, feature flags, npm package), and then reflects **the team's past incidents (`incidents.md`)**. Items drawn from your own team's experience take priority over an exhaustive generic list.

## When to use
- Before a production release, before publishing to npm, preparing for a release decision meeting
- `/deploy-checklist`

## Steps
1. Read `incidents.md` in the skill folder (suggest creating it if it doesn't exist). Format:
   ```markdown
   - [migration] ALTER on a large table caused lock waits → check the row count and lock mode beforehand
   - [env] Startup failed because a production environment variable was missing → check that new keys are registered in production
   ```
   The tag is `general` (always shown) or the name of a repository feature: `dependency` / `frontend` / `migration` / `container` / `env` / `flag` / `npm`. Items for a feature are shown only when that feature is detected.
2. Generate the checklist with the helper script.
   ```bash
   node .claude/skills/deploy-checklist/scripts/deploy-checklist.mjs
   ```
3. Read the current diff (`git diff <base>...HEAD`) and add risks specific to these changes.
4. Present the list so that an owner and a result can be filled in for each item. **Claude itself never deploys or runs npm publish.**
5. If a new incident happens after the deployment, suggest adding it to `incidents.md` (this is how the skill improves).

## Output format
```markdown
# Pre-deployment checklist (<release name>)
## Before deployment
- [ ] Item _(source)_
## During deployment
## After deployment
## Risks specific to this change (added by Claude)
```

## Constraints and notes
- Generic items alone have little value. Maintaining `incidents.md` is strongly recommended.
- In a monorepo, pass the target package's directory to `--repo`.
- A person decides whether the checklist is complete.

## Versioning (SemVer)
- MAJOR: incompatible changes to the `incidents.md` format or the output format
- MINOR: new detected features or items (`FACTS` / `ITEMS` in `deploy-checklist.mjs`)
- PATCH: fixes to item wording or detection patterns

| Version | Date | Changes |
|---|---|---|
| 1.0.0 | 2026-12-18 | Initial release (port of deploy-checklist 1.0.0 from claude-agents-python, with Node.js, frontend and npm items added) |
