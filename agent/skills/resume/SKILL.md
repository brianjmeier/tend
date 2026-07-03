---
name: resume
description: Resume work from the latest handoff document. Presents a plan and waits for explicit user acceptance before taking any action.
argument-hint: "Path to handoff file, or leave blank for latest"
---

## 1. Find the handoff

Look in the **project-local** `tmp/` directory (`./tmp/`) for `handoff-*.md` files, sorted by modification time (newest first).

If the user passed a path argument, use that file directly instead of searching.

If no matching file exists, say so clearly and ask the user for a handoff path or fresh context. **Do not proceed without a handoff.**

## 2. Read and understand

Read the entire handoff document. Verify any referenced files, tickets, branches, or runtime state still exist and are current.

## 3. Present — then STOP

After reading the handoff, present **two things** to the user and then **stop and wait**:

1. **Summary** — A concise explanation of what the handoff is about: what was done, what remains, and what state things are in.
2. **Proposed plan** — A numbered list of concrete next steps you would take to continue the work.

**NEVER continue working after presenting the plan.** Wait for explicit user acceptance or direction on what to do. The user may approve the plan as-is, modify it, pick specific items, or redirect entirely.

## 4. Execute only after acceptance

Once the user explicitly approves (or adjusts) the plan, proceed with the accepted steps. If the user passed arguments alongside the handoff, use them as the current session focus.
