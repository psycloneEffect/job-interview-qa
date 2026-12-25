# Project conventions

A web service that generates likely interview questions and answers from a job posting (Cloudflare Workers + Claude API). See `README.md` for the architecture, configuration values and operating procedures.
This file is also loaded into the custom subagents, so apart from "Delegating to subagents", which is for the main session, write only rules that everyone must follow.

## Environment

- Node.js 24 or later, npm 11 or later (`npm ci`)
- ESM (`"type": "module"`)
- `src/` is TypeScript and runs on Cloudflare Workers (`nodejs_compat`). `public/` is plain HTML / JS with no build step and runs in the browser

## Commands

| Purpose                | Command             |
| ---------------------- | ------------------- |
| Lint                   | `npm run lint`      |
| Format                 | `npm run format`    |
| Type check             | `npm run typecheck` |
| Check all of the above | `npm run check`     |
| Verify the build       | `npm run build`     |

- After changing code, get `npm run check` passing before you report. The same checks run before each commit (Husky) and in CI
- **There are no tests yet** (no `test` script and no test framework). When tests are needed, propose what to introduce and stop; don't add it on your own
- ESLint covers only `.ts` and `.mjs`. `public/*.js` is checked only by Prettier, so review it by eye

## Structure

```
src/              Worker (API)
public/           Frontend
public/vendor/    Third-party libraries (copied by npm run vendor) and fonts (placed separately; see the README)
scripts/          Scripts run locally
docs/             Documentation
```

## Delegating to subagents

This section is for the main session only. If you are running as a subagent, ignore it and do the task you were given yourself.

The subagents are defined in `.claude/agents/`. Delegate work that matches the table without waiting to be asked. Handle small jobs yourself, such as a question, a change of a few lines or a typo fix.

| Situation                                                               | Subagent      |
| ----------------------------------------------------------------------- | ------------- |
| Choosing a dependency, or checking a library's API or compatibility     | `librarian`   |
| Implementing a feature whose spec or approach has been decided          | `implementer` |
| Finding and fixing the cause of an error or unexpected behavior         | `debugger`    |
| Reviewing a finished piece of implementation                            | `reviewer`    |
| Updating the README, the CHANGELOG or doc comments once a change is set | `documenter`  |
| Writing tests (only once a test framework is in place)                  | `test-author` |
| Running the tests (only once a `test` script exists)                    | `test-runner` |

- Settle the spec before calling `implementer`. If a decision belongs to the user, ask first
- The usual order for a feature is `implementer` → `reviewer` → `documenter`. Skip the steps that aren't needed
- Subagents don't see the conversation. Include the goal, the relevant files, the decisions already made and what is out of scope in the prompt
- Run subagents in parallel only when their work is independent. Never let two of them edit the same file at once
- Check a subagent's report against the actual diff before relaying it. Decide which `reviewer` findings to act on, and don't widen the scope of the request to fix them

## Coding

- Accept external input as `unknown`, and validate it before use
- Use `import type` for type-only imports, and `type` for type definitions
- Don't silence warnings with `eslint-disable` or `@ts-ignore`
- Leave formatting to Prettier
- Write UI text, comments and documentation in Japanese (`CLAUDE.md` and `.claude/` are in English). Add user-visible changes under `[Unreleased]` in `CHANGELOG.md`, in the existing format

## Prohibited

- Don't run `npm run deploy` or `wrangler deploy`, or change KV or Secrets, unless instructed to. Pushing to `main` also deploys to production automatically
- Don't read, commit or write to output `.dev.vars`, `invite-codes/`, API keys or invite codes
- Don't edit `public/vendor/` or the lockfile by hand
- When you add an entry to `kv_namespaces`, `vars` or `secrets` at the top level of `wrangler.jsonc`, also check whether it needs to be added to `env.business` (it isn't inherited automatically)

## Don't make changes nobody asked for

Don't refactor, reformat or add dependencies beyond the scope of the request. If you think something is needed, propose it in your report.
