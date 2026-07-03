---
name: handoff
description: Compact the current conversation into a handoff document for another agent to pick up, then offer to continue in a new session.
argument-hint: "What will the next session be used for?"
---

Write a handoff document summarising the current conversation so a fresh agent can continue the work.

## File location

Save the handoff under a **project-local** `tmp/` directory (i.e. `./tmp/`, relative to the workspace root — NOT the global `/tmp/`). Create the directory if it doesn't exist (`mkdir -p tmp`).

The filename **must** be a short, human-friendly slug that summarises the task in **3 words or fewer**, kebab-cased:

```
tmp/handoff-<slug>.md
```

Examples: `tmp/handoff-fix-auth-bug.md`, `tmp/handoff-rls-audit.md`, `tmp/handoff-migrate-schema.md`.

If a file with the same name already exists, append a numeric suffix (`-2`, `-3`, …).

## Content guidelines

- Suggest the skills to be used, if any, by the next session.
- Do not duplicate content already captured in other artifacts (PRDs, plans, ADRs, issues, commits, diffs). Reference them by path or URL instead.
- If the user passed arguments, treat them as a description of what the next session will focus on and tailor the doc accordingly.

## After writing the handoff

Ask the user: **"Do you want to continue this in a new session?"**

### If the user says yes and you are inside zellij (`$ZELLIJ_PANE_ID` is set):

1. Create the session:
   ```bash
   PANE_ID=$(bash ~/.codex/scripts/session-tools.sh create --name session)
   ```
2. Send the resume command:
   ```bash
   bash ~/.codex/scripts/session-tools.sh send "$PANE_ID" "\$resume"
   ```
3. Tell the user the new session is ready in the adjacent pane.

### If the user says yes but you are NOT inside zellij:

Tell the user to start a new terminal and run:
```
codex
```
Then type `$resume` to pick up from the handoff document.

### If the user says no:

Report where the handoff file was saved and remind them they can resume later with `$resume`.
