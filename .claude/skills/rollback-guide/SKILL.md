---
name: rollback-guide
description: Generates a rollback procedure (runbook) for incidents. Use for "rollback procedure", "roll back the release" or "/rollback-guide".
metadata:
  version: "1.0.0"
---

# rollback-guide

## Overview
Detects the repository's deployment method and database migration tool and generates a rollback runbook. It puts the decision criteria, the commands to run and the verification steps into one document, so nobody has to hesitate during an incident. **It only generates commands; Claude never runs them.**

## When to use
- Preparing a runbook before a release (recommended), checking the procedure during an incident
- `/rollback-guide [--to <target-version>]`

## Steps
1. Generate the runbook skeleton with the helper script.
   ```bash
   node .claude/skills/rollback-guide/scripts/rollback-guide.mjs --to v1.2.3
   ```
2. Fill in the placeholders (`<namespace>`, `<deployment-url>`, etc.) from the repository's manifests and CI config. Leave anything unknown as it is instead of guessing.
3. Check the command syntax against the help of the CLI version the project uses.
4. If the release includes database migrations, judge from the diff **whether rolling back only the code would leave the old code incompatible with the new schema**, and say so explicitly.
5. If called during an incident, first give a short summary of what bears on the decision "should we roll back, or can we fix it by rolling forward?".

## What it detects (in priority order; the first match is used)
- **Deployment method**: Kubernetes → Cloudflare Workers → Vercel → Netlify → Docker Compose → npm package → Git tag + server
- **Migrations**: Prisma → Drizzle → Knex → TypeORM → Sequelize

To add one, add `{ label, detect, steps }` to `DEPLOYMENTS` / `MIGRATIONS` in `rollback-guide.mjs`.

## Output format
- A Markdown runbook that can be saved as `docs/runbooks/rollback-<version>.md` (decision criteria → database → application → verification)

## Constraints and notes
- The generated commands affect production. **Claude doesn't run them; the user reviews and runs them.**
- Whether to roll back the migration or the application first depends on the changes (usually the application first if columns were only added; think it through if anything was deleted or renamed). Don't decide mechanically.
- Rolling back a frontend doesn't roll back the new version or Service Worker left in browsers and CDNs. Add cache handling to the procedure.
- Platforms used without a config file, such as Vercel, can't be detected. Claude fills in the gaps when several methods are combined.

## Versioning (SemVer)
- MAJOR: incompatible changes to the runbook structure
- MINOR: new deployment methods or migration tools
- PATCH: fixes to commands or wording

| Version | Date | Changes |
|---|---|---|
| 1.0.0 | 2026-12-18 | Initial release (port of rollback-guide 1.0.0 from claude-agents-python to JS/TS deployment targets and ORMs) |
