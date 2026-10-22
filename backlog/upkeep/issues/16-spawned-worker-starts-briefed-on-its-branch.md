# UPK-16 — A Worker started along a workflow arrow starts with its stage brief and handoff, on the previous stage's branch

ID: UPK-16
Status: done
Type: bug
Created: 2026-10-22
Project: upkeep

## Why

A Worker spawned by a workflow arrow started with only `Work the "Build" stage
of …`, on `main`. The node brief and the handoff reached it by mail only if its
landing succeeded, and a failed landing was silent: empty Workers sat idle for
hours (R-19, report 14). `spawnAlong` built a generic goal and launched on the
default workspace; `landed` returned silently on a missing record or node and
`settleSlots` swallowed its failures in `quietly`.

## What

- `spawnAlong` stores the handoff, then launches with the node's brief plus the
  handoff text as its goal.
- It launches on the caller's checkout: an isolated or inherited workspace
  gives `{mode: "isolated", repository, branch}` on its current branch, through
  `workspaceAfter`, now shared with task stacking. A checkout on no branch or
  an unpushed branch throws "push your branch first" and starts nothing. A
  handoff that cannot be stored throws naming the path and starts nothing.
- `landed` turns a failure (workflow or node gone, handoff gone, brief or
  handoff send refused) into `failed to start: <reason>`: the spawning stay is
  marked `spawnFailed`, a task on the slot fails, and the owner and the
  spawning session are mailed with tag `spawn-failed`. A landing held because
  the session already entered the node stays a quiet no-op.
- The post-landing brief and handoff mails stay as the durable copy.

## Comments

- Built test first in `stations/workers/workflows/workflow-actions.test.ts`:
  pushed-branch launch with brief and handoff in the goal, unpushed refusal,
  and a refused handoff send on landing. The missing-path test already passed:
  the handoff was checked before launch; it stays as a guard.
- Landed in the commit that carries this ticket.
