# UPK-218 — Pin a conversation to a named ladder; the pin holds until unpinned

ID: UPK-218
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-317 (report 185), fallback case 5 of 6 (`.scratch/fallback-model/design.md` §2 step 6, §5 slice 5). A hand move to another program or credential was a one-off: at the next freed higher rung the ladder walked the conversation back up, so a sensitive-code conversation moved to the US-only Pi keys (tend-base → tend-backup) climbed back to Claude Code at the next reset. `Home` (`agent-routing.ts`) carried no ladder name, and the host always walked the station's ladder.

## What

- Routing (pure, `agent-routing.ts`): `Home` names its ladder. `homeLadderOf` picks the pinned ladder, else the station's; `pinRefusalOf` refuses an unknown ladder or one the station's fence forbids, naming the fence; `ladderNamesWithin` lists the ladders a fence allows. An idle conversation off its home ladder moves onto it whatever `returnOnReset` says.
- State: the conversation run records `pinned { ladder, by: person | station, at }` (optional key, decoded exactly; no migration needed). Relaunches carry it; model, effort, hand moves and `sessions.configure` never touch it.
- Host: every walk (`ladderOf`) resolves from the pin. `pin`/`unpin` write the record, set `home`, and route at the next idle.
- Verbs: `sessions.pin { id, ladder }` and `sessions.unpin { id }` in the catalogue, procedures (person only: an agent's direct call is refused), session host (person and station surfaces), the Tend handle and the testing kit. `pinActions.pinLadder` in `tend/kit` is the standard action a station spreads into its own `actions` to let its agents pin their own conversation. Brian's Workers `switchProgram` is unchanged.
- Renderer: the conversation's provider line shows "Pinned to us-only" with Unpin, or a Pin press listing the ladders the station's fence allows (`pinnable` on the agents policy station row). A held pinned conversation's "free again at" already comes from its own ladder.
- ADR `docs/adr/2026-10-28-agent-routing-and-credentials.md`: the "until the pin lands" wording is replaced by the pin rule.

Tests: `agent-routing.test.ts` (pinned walk, unpinned walk, off-ladder move, fence refusal), `conversation-host-usage-limit.test.ts` (a pin holds across the reset and unpin moves home; configure leaves it; a pin survives a daemon restart), `state-document.test.ts`, `procedures.test.ts` (person, agent refused, station pins as itself), `pin-actions.test.ts`, `pin-control.test.tsx`, `SessionSurface.test.tsx`.

## Comments

- Landed in the commit that carries this ticket (trailer `R-317 · UPK-218`).
