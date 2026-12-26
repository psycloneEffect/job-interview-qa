---
name: e2e-scenario
description: Writes E2E test scenarios (Gherkin / Playwright) from a user story and its acceptance criteria. Use for "write E2E scenarios" or "/e2e-scenario".
metadata:
  version: "1.1.0"
---

# e2e-scenario

## Overview
Generates happy-path and error E2E scenarios from a user story ("As a ..., I want ..., so that ..." or 「〜として、〜したい。なぜなら〜」) and its acceptance criteria. The script handles structure and coverage; Claude fills in the concrete UI actions and test data.

## When to use
- Designing acceptance tests for a new feature, organizing scenarios before implementing them in Playwright / Cypress
- `/e2e-scenario <story file or text>`

## Steps
1. Put the story into text in the following form (ask the user if anything is missing).
   ```text
   As a logged-in user, I want to export my order history as CSV, so that I can use it for expense reports.
   - I can export orders for a chosen date range
   - A message is shown when there is no matching data
   ```
   Japanese stories work too:
   ```text
   ログイン済みユーザーとして、注文履歴を CSV で出力したい。なぜなら経費精算に使うため。
   - 期間を指定して出力できる
   - 該当データがない場合はメッセージを表示する
   ```
2. Get a skeleton from the helper script. Pass `-` to read from standard input.
   ```bash
   node .claude/skills/e2e-scenario/scripts/e2e-scenario.mjs story.txt
   node .claude/skills/e2e-scenario/scripts/e2e-scenario.mjs story.txt --format playwright
   ```
3. Make each step concrete (URL, target elements, test data, expected display).
4. When implementing in Playwright:
   - Find elements by what users can see, with `getByRole` / `getByLabel` and similar. Don't rely on CSS classes or XPath
   - Don't wait with `waitForTimeout`. Use `await expect(...)`, which waits automatically
   - Prepare data per test, and don't depend on test order

## Output format
- `features/<feature>.feature` (Gherkin) or `e2e/<feature>.spec.js` (Playwright)
- Followed by, in Markdown, a "Scenario list (happy path n / error n)" and "Open questions"
- The skeleton is written in the language of the story. Japanese stories get Japanese Gherkin keywords (`# language: ja`)

## Constraints and notes
- Parsing relies on the "As a ..., I want ..." or 「〜として、〜したい」 pattern. Reshape free-form text into it before passing it in.
- Generated steps contain `TODO`. The Playwright skeleton uses `test.fixme`, so it doesn't run until you fill it in and change it to `test`.

## Versioning (SemVer)
- MAJOR: incompatible changes to the input format or output structure
- MINOR: new output formats or story languages (`RENDERERS` / `LANGUAGES` in `e2e-scenario.mjs`)
- PATCH: parsing fixes

| Version | Date | Changes |
|---|---|---|
| 1.1.0 | 2026-12-25 | Write an English skeleton for English stories (it used to mix Japanese and English) |
| 1.0.0 | 2026-12-18 | Initial release (port of e2e-scenario 1.0.0 from claude-agents-python, with added Playwright output) |
