# 16 — Templates: planner, pr-babysitters, pr-reviewers

Status: ready-for-agent
Blocked by: 15
Plan: §13 (template contexts)

The three that watch the world.

## What must be true

- **planner** — region lists Linear tickets assigned to you, grouped by
  Linear project; per ticket: **Plan** CTA (spawns the planning session
  named for the ticket) + link out. Sessions never spawn on their own.
  Proves view dispatch alongside grouping.
- **pr-babysitters** — a session per watched PR; stacks read as stacks;
  CI trouble wears on the card.
- **pr-reviewers** — a session stands ready per incoming PR, spawned on
  arrival, waiting; **Review** CTA starts it; second CTA links out;
  merged PR → session killed, checkout cleared, reviewed or not.
- Each: full source, living test, visual claim proven.
- CTA labels and any user-read copy: Brian's veto before landing.

## Notes

Previous lives in the archive (babysitters/reviewers/workers) are
salvage donors for the gh/Linear glue.
