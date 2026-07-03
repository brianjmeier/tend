---
name: tdd-plan
description: TDD Vertical Plan. Break a task into vertical slices, grind through them one per session using TDD, and carry progress forward in a handoff document. No issues, no tickets. Use when the user says "tdd-plan", wants to tackle a large task incrementally with TDD across sessions, or wants to grind through vertical slices with handoffs.
---

# TDD Plan

A composed workflow that chains `to-issues`, `tdd`, `handoff`, and `resume`
to grind through a large task one vertical slice at a time.

**The `tmp/tdd-plan-<slug>.md` document is the backlog.** There are no Linear
tickets, no GitHub issues — slices live in this file and are marked off as they
are completed.

---

## How the skills combine

```
Plan    →  to-issues  (slice breakdown, skip the publish step)
Execute →  tdd        (one slice = one tracer bullet loop)
Bridge  →  handoff    (write/update the plan doc at end of session)
Resume  →  resume     (load the plan doc at start of next session)
```

---

## Phase 1 — Plan (first session only)

Load the `to-issues` skill. Run the full slice breakdown and quiz loop as
described there, **with one change: do not publish to Linear or GitHub.**
Instead, write the approved slices into a new `tmp/tdd-plan-<slug>.md` file
using the format below.

Mark the first unblocked slice as `[→]` (active). All others start as `[ ]`.

### Plan document format

```markdown
# TDD Plan: <task name>

## Goal
One or two sentences — what "done" looks like end-to-end.

## Slices
- [ ] 1. <title> — <one-line description>  [AFK/HITL]
- [→] 2. <title> — <one-line description>  [AFK/HITL]
- [ ] 3. <title> — <one-line description>  [AFK/HITL]

## Active slice
**<N>. <title>**
Acceptance criteria:
- [ ] ...
Test file(s): <path>

## Completed
### ✓ <N>. <title>
Tests: <path> — <N> passing | commit: <sha>

## Notes
<Anything the next session needs: decisions made, gotchas, where to start.>
```

---

## Phase 2 — Execute a slice

Load the `tdd` skill. Treat the active slice's acceptance criteria as the
behavior list. Run the full red-green-refactor loop as described in `tdd`.

When all criteria are green, update the plan doc:
- Move the slice from `[→]` to `[✓]`, fill in tests + commit
- Mark the next unblocked slice `[→]`
- Write session notes

---

## Phase 3 — Hand off

Load the `handoff` skill. The handoff document just needs to reference the
plan file by path — the plan doc already carries all state. Keep it short.

---

## Phase 4 — Resume

Load the `resume` skill. Point it at `tmp/tdd-plan-*.md` (newest) instead of
`tmp/handoff-*.md`. Follow the same present-then-stop contract from `resume`
before touching any code.

---

## Done

All slices are `[✓]` and tests pass. Ask the user whether to keep or delete
the plan file.
