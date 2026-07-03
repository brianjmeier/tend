---
name: agent-browser-smoke-test
description: Run targeted agent-browser driven smoke tests after creating a feature, fixing a bug, changing frontend behavior, or when asked for browser QA, screenshots, or manual verification in Codex CLI or OpenCode. Use this skill to verify the changed user flow end to end with a real browser, capture focused evidence, and attach screenshots to a PR when useful.
license: MIT
compatibility: codex, opencode
---

# Agent Browser Smoke Test

Use this after implementation work that affects web UI, routing, forms, auth, visual state, or browser-visible behavior.

## Workflow

1. Load the current agent-browser workflow before running browser commands:
   ```bash
   agent-browser skills get core
   ```
2. Define a small smoke plan from the change:
   - 1 primary changed flow.
   - 1 nearby regression check.
   - 1 failure or edge path when the bug fix was about validation, permissions, empty state, or error handling.
3. Start or reuse the app server and record the exact URL. If the app cannot run locally, state the blocker and use the closest available deployed or preview URL.
4. Drive the browser with agent-browser. Prefer snapshots for structure and interactions; use screenshots when visual output matters or as PR evidence.
5. Verify observable behavior, not implementation details:
   - Page or route loads.
   - The changed control, form, state, or navigation works.
   - Expected data, empty state, validation, or error appears.
   - No obvious console or network failures are visible in the tested flow, if the current agent-browser workflow exposes those checks.
6. Save artifacts under `/tmp/agent-browser-smoke/<repo-or-ticket>/`.
7. If a PR exists and screenshots help reviewers, attach them through pr-tools.

   In Codex CLI:
   ```bash
   bash ~/.config/opencode/scripts/pr-tools.sh attach <pr-number> /tmp/agent-browser-smoke/<repo-or-ticket>/*.png --title "Smoke test" --comment
   ```

   In OpenCode:
   ```text
   pr-tools({ command: "attach <pr-number> /tmp/agent-browser-smoke/<repo-or-ticket>/screenshot.png --title \"Smoke test\" --comment" })
   ```

## Reporting

Include:
- URL tested.
- Routes or screens visited.
- Actions performed.
- Result for each smoke-plan item.
- Screenshot paths or attachment result, when captured.
- Any untested risk or blocker.

Keep the run targeted. This is not a full E2E suite replacement; it is proof that the implemented user-facing path works in a real browser.
