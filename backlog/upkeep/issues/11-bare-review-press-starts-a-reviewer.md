# UPK-11 — A bare Review press starts a reviewer, and no press is answered with an empty success

ID: UPK-11
Status: done
Type: bug
Created: 2026-10-22
Project: upkeep

## Why

With Brian not a requested reviewer, `actions.prs.review` answered `{}` and no
reviewer started (report R-8, report 3 on dev-brian). `wantsReview` in
`stations/prs/rules.ts` counted a person's press only when it carried an
instruction, so a bare press on a not-asked PR threw `Cannot review #N: not
asked`. And `press` in `lib/lanes/store.ts` returned silently when a session
was busy or a press was pending, so the action resolved to nothing.

## What

- `wantsReview` takes `pr.memory.pressed && pr.memory.pressedFor === "review"`
  as the ask: a person's press is itself the request. The page still offers no
  press on not-asked rows; the action can.
- The refusal of a press on a busy PR, and the status a press returns, came
  with UPK-09 (R-71), which landed first; Review rides it unchanged.

Tests in `stations/prs/presses.test.ts`: a bare press on a not-asked PR starts
one reviewer; a second press while it runs rejects `already has a worker
running`. The given-up, not-asked row now reads `not asked`, since a press
would start a reviewer there.

## Comments

Fixed by the commit containing this ticket, `fix(prs): a bare Review press
starts a reviewer` (station code; reload).
Mirrored in ai-sharing's `brian-setup/tend/contexts/prs/` as the `rules.ts`
line and the test edits; its `presses.test.ts` cannot load there (no `tend`
package resolves), so the mirror's `properties` and `page` suites are its proof.

Red: both new tests failed with `Cannot review #3462: not asked`. Green: the
`stations/prs` and `lib` suites, `bun install --frozen-lockfile`,
`bun run check-types` and `bun run check-deps`.
