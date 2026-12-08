ID: PLUG-27
Status: done
Type: feature
Created: 2026-12-08
Landed: dce6ca4d40
Project: toolkit-plugins
Spec: [Toolkits, roles and flows](../flows-spec.md), "Foundation first"

# A call a toolkit's code makes is admitted through the call or listener it runs in

**Why**: A tool body or a toolkit listener that calls another tool is checked against the role's picks (`packages/tend/src/admission.ts`), so every role lists tools its Tendies never call themselves: lookout-reviewer picks `pr.review` and `pr.reply` only so `reviewers.post` can post, and its skill has to say "Never call pr.review or pr.reply yourself"; loop-builder picks `pr.startReviewer`, `pr.gates` and `pr.ready` only for `review-loop.handIn` and its `ready` listener. A pick an agent must be told not to use is a rule kept by prose. Meanwhile `pr.startReviewer` checks itself whether the started role picks `pr.review` (`noReviewPickWords`), a second owner of what `briefRefusal` already decides, and pr's nudge settles silently on any `denied` (`toolkits/pr/nudge.ts:84`), which hid both missing picks and Safety's refusals.

**What**: A call made from inside a toolkit's code (a tool body or a toolkit listener) is admitted because its outer call or listener was admitted. A call with no toolkit around it (the agent, a role listener, a written listener, the isolate) is checked against the role's picks as before. Identity does not change: the caller stays the Tendy, `madeBy` stays the outer one, and Safety judges every nested call as it judges the Tendy's own.

The widening this accepts: picking any one tool of a toolkit T puts T in the Tendy's holding, which runs all of T's listeners. From now on those listeners' nested calls are held back only by Safety and settings, no longer by missing picks. This is not containment: toolkit code already holds the whole `World`; the boundary is Safety and the person's install press.

**How**:
- `Host.call(tend, within, call, input)`: `openTend` passes the opening's toolkit, which the agent cannot set; the listener wrapper forwards it; the runtime's `called`/`through` and the fake garden carry it to `admit` in `Call.within`. Press, MCP and offer paths pass `null`.
- `admit`: a Tendy caller with `within !== null` is admitted as that Tendy; with `null` it is checked against the picks.
- `pr.startReviewer` loses its own pick check; `reviewBrief` says "Post your review with pr.review" only when the started role picks `pr.review`. `briefRefusal` stays the one check that a brief names nothing the role cannot call.
- pr's nudge: the `denied` → silent branch goes. Only the holder nudges, decided in pr's own code (`heldByCaller` in the watch listener); `pr.botAsk`, `pr.botNudge` and `pr.botNudgeAfter` stay as they are. A Safety refusal of the ask now reaches the holder's letter.
- Picks removed: lookout-reviewer `pr.review`, `pr.reply` and the skill line forbidding them; loop-builder `pr.startReviewer`, `pr.gates`, `pr.ready`; the reviewers fixture's lead carries `reviewers` only. Kept: gardener `pr.startReviewer`, the fixer's picks, loop-builder `messages.mail`.
- `review-loop.handIn` refuses a pull request `pr.held` does not list for the Builder (`pr.open` leaves the one it opens held), in words naming the ones it holds.

**How it is proved**: contract tests on the fake garden and the daemon bench (`nestedCalls` in `packages/tend/src/testing/contract.ts`): a picked tool's nested call of an unpicked tool is done and recorded under the Tendy; the same call made directly is refused "does not pick"; a tool calling its own toolkit's unpicked tool goes through; a held toolkit's listener's nested call goes through; a supervisor still refuses the nested call; a written listener is still refused an unpicked call. Toolkit tests: a Lookout's Reviewer posts through `reviewers.post` and its own `pr.review`/`pr.reply` are refused; the Builder's own `pr.gates`/`pr.ready` are refused while the loop readies; `handIn` of a pull request the Builder does not hold is refused; a role that picks `pr.review` is still briefed to post with it, one that does not is started without that sentence; only the holder nudges, and a Safety refusal of the nudge is told.

**Ref**: owner's rulings of 8 Dec: `pr.open` holds what it opens, so `handIn` scopes to `pr.held`; only the holder nudges. The ticket for the paths off the Tendy path is PLUG-28.

## Comments

- 2026-12-08: filed from the final design for nested-call admission.
- 2026-12-08: landed. A tool body's or a held toolkit listener's call is admitted as the Tendy through `Call.within`; a Tendy's own, a role listener's and a written listener's calls are still checked against the picks, and Safety judges all of them. lookout-reviewer, loop-builder and the reviewers lead lost the picks held only for nested calls; `pr.startReviewer` leaves the pick check to `briefRefusal`; pr's nudge tells the holder a refusal instead of settling; `review-loop.handIn` takes only a pull request the Builder holds. Tests that asserted the old refusal (a toolkit listener refused an unpicked call; pr's asking and afters "role does not pick" cases; the Builder-become-Fixer case) now assert the new rule or were removed. The review-loop tests open each Builder's pull request with `pr.open`, as the real flow does; the ready-listener tests quiet the Fixer's own `owed` listener, whose reads the held pull request now draws.
