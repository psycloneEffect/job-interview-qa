---
name: security-check
description: Finds JavaScript / TypeScript security risks from the OWASP Top 10 perspective. Use for "check for vulnerabilities", "security review" or "/security-check".
metadata:
  version: "1.0.0"
---

# security-check

## Overview
Finds risks such as injection, XSS, prototype pollution, broken authentication and misconfiguration along the OWASP Top 10 categories. A script detects dangerous code that patterns can catch; Claude judges authorization design and business-logic flaws from context.

## When to use
- Security checks before a release, and changes to code that handles external input
- `/security-check [path]`

## Steps
1. Run the helper script (covers JS / TS / JSX / TSX / Vue / Svelte / Astro).
   ```bash
   node .claude/skills/security-check/scripts/security-check.mjs <path ...>
   ```
2. For each finding, follow the data flow to judge whether it's actually exploitable (whether the input comes from outside, whether it's already sanitized), and drop false positives.
3. Check the following, which the script can't detect.
   - A01 Access control: authorization checks per endpoint and per Server Action, IDOR
   - A04 Insecure design: rate limiting, privilege-escalation paths, CSRF protection
   - A06 Vulnerable components: `npm audit --omit=dev` results, install scripts of new dependencies, lockfile diffs
   - A09 Logging: recording authentication failures, sensitive data written to logs
4. Report using "Output format". Always include the attack scenario and fixed code.

## Detection rules
The `RULES` array in `security-check.mjs` lists one entry per rule: ID, OWASP category, severity, regex and description. To add a rule, add an entry to the array. Matches that start inside comments or strings are excluded automatically.

| Group | Main targets |
|---|---|
| Injection | SQL built from strings, `eval` / `new Function`, `exec`, NoSQL operators, XSS (`innerHTML` / `dangerouslySetInnerHTML` / `v-html` / `{@html}`) |
| Cryptography and authentication | MD5 / SHA-1, tokens from `Math.random`, hard-coded secrets, disabled TLS verification, `jwt.decode`, tokens in `localStorage` |
| Access control | Path traversal, open redirects |
| Other | Prototype pollution, wildcard CORS, SSRF |

## Output format
```markdown
## Security check results
| Severity | OWASP | Location | Risk | Attack scenario | Suggested fix |
### Items checked outside the script
- Results for A01 / A04 / A06 / A09
```

## Constraints and notes
- OWASP category IDs follow the 2021 Top 10. Numbers and names may differ in the latest edition, so compare against the latest official version before relying on them.
- Code that copies input into another variable before using it (`const { id } = req.params`, then using `id`) isn't detected. Claude follows it.
- This skill assists diagnosis; it doesn't replace penetration testing.
- Exit codes: 1 if there are High findings, 2 for invalid arguments.

## Versioning (SemVer)
- MAJOR: incompatible changes to the output format or exit codes; switching the OWASP edition
- MINOR: new rules
- PATCH: regex false-positive fixes

| Version | Date | Changes |
|---|---|---|
| 1.0.0 | 2026-12-18 | Initial release (port of security-check 1.0.0 from claude-agents-python to JS/TS) |
