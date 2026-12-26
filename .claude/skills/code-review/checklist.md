# Code review checklist

The team conventions used by the `code-review` skill. They apply to every skill under `dev-skills`, and where a child skill's instructions conflict with this file, this file wins.

- **How to maintain it**: grow "§4 Team conventions" and "§5 Common findings" by adding findings from real reviews.
- **Severity levels**:
  - High: must not be merged (leads directly to outages, vulnerabilities or data corruption)
  - Medium: fix as a rule (clear harm to maintainability or performance)
  - Low: optional (preference or minor improvement)

---

## 1. Readability, maintainability and correctness
- [ ] Each function, class or component has a single responsibility
- [ ] Functions are about 50 lines or fewer, with nesting of 4 levels or fewer. Early returns or extracting functions were considered for anything longer
- [ ] Names convey intent (no vague names such as `data` / `tmp` / `flag` / `info`)
- [ ] Booleans start with `is` / `has` / `can` or similar, with no double negatives (`!isNotX`)
- [ ] Magic numbers and magic strings are constants
- [ ] Comments explain "why" and agree with the code
- [ ] No dead code, debugging output (`console.log` / `debugger`) or commented-out code is left behind
- [ ] Exceptions aren't swallowed (empty `catch`, `.catch(() => {})`). Rethrown errors keep the original with `{ cause }`
- [ ] Every Promise is awaited, or the reason it isn't is explicit (`void` or a comment)
- [ ] Objects and arrays received as arguments aren't mutated (`sort` / `reverse` / `splice` / assignment)
- [ ] Defaults don't use `||` where it would wrongly replace `0` or `''` (use `??`)
- [ ] Changes to public APIs (signatures, return values, errors, `exports`) explain their impact on callers

## 2. Security (details in `security-check`)
- [ ] External input (requests, files, environment variables, external API responses) is schema-validated before use
- [ ] Values embedded in SQL, shell commands or HTML go through placeholders, argument arrays or escaping
- [ ] Authorization is checked (passing another user's ID doesn't fetch or update their data)
- [ ] Secrets aren't in the code, logs, error messages or the client bundle
- [ ] Assignments keyed by external input and deep merges can't cause prototype pollution
- [ ] New dependencies were checked for maintenance status, known vulnerabilities and install scripts
- [ ] Error responses don't return stack traces or internal details

## 3. Performance (details in `perf-review` / `sql-optimize`)
- [ ] No database or API calls inside loops (N+1). Batch fetching is used where needed
- [ ] Independent async work isn't awaited one after another. Parallel work has a concurrency limit
- [ ] Arrays aren't searched linearly over and over (index with Map / Set)
- [ ] No synchronous I/O or heavy computation inside request handling (don't block the event loop)
- [ ] List queries have pagination or a limit
- [ ] External calls have a timeout (`AbortSignal.timeout`) and a retry policy
- [ ] Event listeners, timers and subscriptions are released

## 4. Team conventions
> Add findings raised repeatedly in reviews here. Give each a one-line reason (conventions without reasons wither).

| # | Convention | Reason | Added |
|---|---|---|---|
| T-01 | e.g. Store dates in UTC as ISO 8601 and convert time zones only for display | e.g. Prevents inconsistencies between server and browser | YYYY-MM-DD |
| T-02 | e.g. Inject external API clients as arguments | e.g. Makes them testable without module mocks | YYYY-MM-DD |

## 5. Common findings
> Record findings that came up often in past reviews. `code-review` flags code matching these patterns first.

### P-01 Example: swallowed exceptions
- **How to spot it**: an empty `catch`, a `catch` that only does `return null`, `.catch(() => {})`
- **Problem**: the cause of failures can no longer be traced
- **Fix**: handle only the errors you expect and rethrow the rest. When rewrapping, use `new Error(message, { cause: error })`

### P-02 Example: missing boundary tests
- **How to spot it**: the tests for a condition `if (x > N)` don't include both N and N+1
- **Problem**: off-by-one errors slip through
- **Fix**: list the boundary values with `edge-case-finder` and combine them with `it.each`

### P-03: Exclusion patterns that are too broad
- **How to spot it**: a broad glob such as `**/*config*` in coverage `exclude`, ESLint `ignores` or tsconfig `exclude`; a `/* eslint-disable */` without rule names covering a whole file
- **Problem**: files you didn't mean to exclude escape the checks, and coverage and lint results look better than reality
- **Fix**: spell out paths and rule names. After adding or changing one, check which files are actually excluded

### P-04: Duplicated input normalization
- **How to spot it**: the same "`trim().toLowerCase()` the string and compare it to an allowlist" logic in several places
- **Problem**: the accepted spellings and error messages drift apart from place to place
- **Fix**: put the conversion and validation in one function (or a schema `transform`) and apply it once, at the boundary

## 6. Tests (details in `test-gen` / `edge-case-finder`)
- [ ] The changed behavior has tests (happy path, boundary values, error cases)
- [ ] Tests don't depend on the outside world (time, randomness, network, a real database), or pin it down
- [ ] Async assertions are `await`ed or `return`ed (a test that doesn't wait can pass even when it fails)
- [ ] Test names say what they check
- [ ] Expected values aren't just the implementation's current behavior (including careless snapshot updates)

## 7. Change management (details in `commit-msg` / `pr-description` / `changelog-writer`)
- [ ] Each PR has a single purpose (no refactoring mixed with new features)
- [ ] Commit messages follow Conventional Commits
- [ ] Breaking changes are marked with `!` / `BREAKING CHANGE:` and treated as SemVer MAJOR
- [ ] Dependency changes include the lockfile in the same commit, with no unrelated updates mixed in
- [ ] Changes to configuration, environment variables and dependencies are reflected in the README and `.env.example`

---

## Revision history
This file is versioned as part of the `code-review` skill (new conventions are MINOR, wording fixes are PATCH).

| Date | code-review version | Changes |
|---|---|---|
| 2026-12-18 | 1.0.0 | Initial release (items and finding patterns rewritten for JS/TS) |
