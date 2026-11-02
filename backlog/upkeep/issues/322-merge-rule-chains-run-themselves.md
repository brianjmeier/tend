# UPK-322 — Merge-rule chains run themselves: the station turns auto-merge on for each PR in a chain as its turn comes

ID: UPK-322
Status: done
Type: bug
Created: 2026-11-02
Project: upkeep

## Why

R-445 (report 261). Brian chains PRs with merge rules (#4102 after #4101 … #4180 after #4109) so a stack lands in order, and answered ask:67eb92f2 "Yes, chains run themselves". The PRs station never turned auto-merge on by itself: rules only refused or held writes, and `requeue` re-armed only a PR whose auto-merge was on before. So the head (#4101) sat approved and green for about 45 minutes waiting for a press.

## What

- A PR is in a chain when it carries an `after: #N` rule Brian set, or such a rule names it; an agent's `after:` rule orders its own merge but never makes the station arm a PR (`chainOf`, `lib/merge-rules.ts`), derived from the lease book each pass.
- Each pass, after the rules are kept, `armChains` (`stations/prs/merge-rules.ts`) arms every chain PR that is open, not a draft, approved at its head, ready to land (CI green, no conflict, not stacked, not dequeued), self-reviewed or fixed with `landing.land` true and `heldFor` empty at its head, with no open gate, no unmet rule of its own and auto-merge off. It goes through the Merge press's write (lease-guarded, rules re-checked), and the feed says "auto-merge on, armed by Brian's chain rule". The head arms first; a later PR arms once its `after:` PR merged and it is landable.
- The rule book carries a `chain` mark: `runs`, `armed` (the station armed it) or `held`. Brian's auto-merge-off press or Draft press on a chain PR marks it `held`, and it is not armed again until his Merge press marks it `runs`. Brian's hold is recorded whether or not the PR is in a chain yet, and survives leaving and rejoining one: only his Merge press clears it. A lease book written before reads as `runs`.
- A PR outside any chain is never armed.
- The board row of a chain PR armed by the station says "auto merge on · armed by the chain rule"; a landable chain PR not yet armed is Ready to merge with "ready — the chain arms it" and no press.

Tests: `stations/prs/merge-rules.test.ts` (a chain of after: rules runs itself), `lib/merge-rules.test.ts` (a chain of after: rules), `stations/prs/view.test.ts`.

Size: reload.

## Comments

- Landed in the commit that adds this ticket.
- A security review of the first landing found an agent's `after:` rule could make the station arm a PR the agent did not hold, and that a hold could be lost by leaving a chain; both fixed in the follow-up commit.
- Brian turning auto-merge off on GitHub directly, not through Tend, does not hold the chain: the next pass arms it again.
