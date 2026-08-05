# 16 — Templates: planner, pr-babysitters, pr-reviewers

Status: resolved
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

## Answer

Resolved with Planner, PR Babysitters, and PR Reviewers as independent
full-source contexts. All copied command runners are activation-managed. Linear
and both GitHub list feeds paginate to exhaustion within a fixed 1,000-page
safety bound and fail the whole snapshot closed on later-page, partial,
over-bound, malformed-cursor, or duplicate-identity input. Both independent
Linear copies accept only trimmed, control-free continuation cursors of at most
1,024 UTF-16 code units before issuing another command; their living boundary
matrix covers C0/C1 controls, Unicode line separators, whitespace-only values,
and the 1,024/1,025 limit while retaining repeat and page-bound refusal.
Reviewer checkouts use a canonical repository-namespaced state root whose final
root and every Tend-owned namespace component must be private actual
directories; adversarial symlink tests prove outside victim files are untouched.
