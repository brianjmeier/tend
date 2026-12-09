# UPK-519 — The model picker follows the pointer, and a pick on the account a Tendy runs on applies

ID: UPK-519
Status: in-review
Type: bug
Created: 2026-12-09
Project: upkeep
Blocked by: nothing

## Why

Brian: "improve the model picker. There are a ton of bugs. Changing models on pi does not work, hovering is not enough you have to click for the effort selection to change so is really confusing. Make it fast reliable. The fallbacks view is also super weird."

- A pin on another model or effort of the account a Tendy already runs on never reached the running program. `models.decide` answered a `pinned` event with `stay` whenever the pinned route shared the account (program and credential) with the route it runs on, so only a pick on another program or account moved it. Pi shows it most: its models are all on one account.
- The effort column showed the levels of the row last pressed or ticked, not the row under the pointer. Pointing at Sonnet while Opus was ticked and pressing "low" picked Opus at low.
- The effort column came and went as the pointer crossed models with and without levels, so the list reflowed under the pointer; hovered rows scrolled into view and moved the rows again.
- The composer's picker opened on "Reading what may be picked…" every time, and the cursor's start was taken while the list was still empty, so it opened on the rail's first mark (often Fallbacks) instead of what the Tendy runs on.
- The Fallbacks view mixed headings, lists and "Follow …" presses that the keys could not reach.

## What

- `apps/daemon/src/models/index.ts`: a route pin moves a Tendy whenever the route it runs on is not the pinned route (`sameRoute`), not only when the account differs. The program starts again on the new model and level with its conversation kept (`runs.replace`). `routeWords` names the effort beside the model, so the note reads "from Pi on its own sign-in (Stand-in Thinker) to Pi on its own sign-in (Stand-in Deep · high)".
- `apps/app/src/kit/route-picker.tsx`:
  - The pointer is the cursor. Pointing at a model shows its levels at once; a move heading for the levels column across other rows keeps the levels it set out for (`headsFor`). A pointer that has not moved never takes the cursor from the keys. Only key moves scroll a row into view.
  - The levels column keeps its place while the list shows any model with levels, and says why when the row under the cursor has none.
  - A press on a model with levels takes the cursor into its levels.
  - Opened before the list is read, the cursor starts on what the Tendy runs on once it arrives, and the search field takes the focus.
  - The Fallbacks view is a list like the models: the garden's fallbacks and every map are rows, each map's cards in order as one line with the card the Tendy stands on marked now. Keys walk it; a row pressed follows it; the row followed, pressed, closes the picker.
- `apps/app/src/conversation/conversation.tsx`: the picker opens on the last list read for this Tendy and refreshes it behind.

## Comments

- Built in a cloud session without `node_modules` (installing was not allowed there), so neither the tests nor `check-types` have run on this change. Tests written: `models/index.test.ts`, `tendies/routing.test.ts`, `turns/route-words.test.ts`, `tests/tracer/picks.test.ts` (a Pi pick of another model and level relaunches Pi on it), `kit/route-picker.test.tsx`, and the conversation, kit page and RouteField tests that followed a map.
