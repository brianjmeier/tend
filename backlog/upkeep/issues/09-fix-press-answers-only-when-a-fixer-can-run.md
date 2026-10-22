# UPK-09 — A Fix press answers only once a fixer can run, and "Pushing" never outlives its fixer

ID: UPK-09
Status: done
Type: bug
Created: 2026-10-22
Project: upkeep

## Why

On an existing PR, `actions.prs.fix` from the PRs lead answered success and
the row read "Pushing · the fixer was told", then "Rebase · conflict with
main", with no fixer and no fix lane: only a stopped self-review session
(report R-71, report 58 on dev-brian).

Two faults. `leaving()` in `stations/prs/store.ts` copies a fix landing into
`memory.released` when the fixer goes to Workers, and `moved()` drops the fix
session but kept `released`. It only cleared when the fix lane itself settled,
so with no fixer it never cleared, and the view ranked "Pushing" above every
later row. Second, the lanes store's `press` answered success without starting
anything. It dropped a press silently while a worker ran or a press was
pending. A press the rules stopped kept its words and said nothing. The rule
that stopped this fixer is `isFixable` ("draft"): going to Workers turns the PR
into a draft, and an agent's Fix does not ask for a fix the way a person's
does, so no fixer could start.

## What

- `moved()` clears a fix release when it drops the fix session, and the view's
  `isFixReleased` needs a held fix session, so "Pushing · the fixer was told"
  shows only while a fixer can still push.
- `press` in `lib/lanes/store.ts` answers `{ status: "pending" | "relayed" |
  "started" }`, or `{ status: "waiting", why }` when the rules stop the start
  and the words are kept for it. A press while a worker runs is refused with
  "#N already has a worker running.", and one while a press is pending is
  refused with "A <lane> press is already pending on #N.". A waiting press
  leaves "Could not start <lane> for #N yet: <why>. The words wait for it." as
  the row's `actionError`, and a later start clears it.
- `actions.fix` and `actions.review` answer `{ pr, status }` (plus `why` when
  waiting). Their action descriptions say what each status means.
- The spec named three statuses. `waiting` is a fourth, because the rules-stopped
  press with words (Review on a draft keeps Brian's words for the day it is
  ready) is neither pending nor refused. Calling it `pending` would repeat the
  false success this ticket fixes.

## Comments

Fixed by the commit containing this ticket, `fix(prs): answer a Fix press only
once a fixer can run; drop Pushing with its fixer` (station code; reload).
Mirrored under ai-sharing's `brian-setup/tend/contexts/prs/`.

Red: in `stations/prs/ticks.test.ts` "a fixer that went to Workers", the row
read "Pushing · the fixer was told" after `toWorkers(9)` and tick. With a
stopped self-review held, the agent's Fix answered success and the tick
started nothing. Green: the four cases pass. Five older tests pressed a lane
whose worker was already running, which used to be dropped silently. They now
expect the refusal, and the sync-behavior project-guidance test marks its PRs
self-reviewed so a real fixer starts. `bun install --frozen-lockfile`,
`bun run check-types` and `bun run check-deps` passed. In the full station run,
four source-snapshot and self-review tests hit the 5s timeout under load; they
pass alone.
