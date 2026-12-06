ID: PLUG-25
Status: done
Type: feature
Created: 2026-12-06
Landed: 8539c709c0
Project: toolkit-plugins
Spec: [Toolkits, roles and flows](../flows-spec.md), "Foundation first"

# A listener may land, give a file, erase a card and describe the garden

**Why**: Six actions are refused to a listener because they need the Tendy's own call (`packages/tend/src/tend.ts:393` `isOwnCall`, `:455` `ownGarden`; refusals at `:403`, `:421`, `:474`, `:523`, `:526`, `:545`, `:549`). A listener that should land, give a file, erase a card or describe the garden has to wake its Tendy instead.

**What**: A listener counts as its Tendy's own call for landing, giving a file, erasing a card and describing the garden. Forking and starting from its conversation stay the Tendy's own, since they copy its conversation. `tendy.listen`'s words (`toolkits/tendy/index.ts:46`) say "every call you hold", not "any call your role picks", and stop presenting mail to yourself as the way to act.

**How**: In `packages/tend/src/tend.ts`, where `isOwnCall` and `ownGarden` are decided: `isOwnCall` and `ownGarden` keep their meaning, and a second value accepts a `madeBy` of `listener` or `written` for those four only. Fork (`:474`), start-from-conversation (`:421`) and `chooseRepository("own")` (`:484`) stay the Tendy's own call. Handed-part listeners run as the hander with `madeBy: handed` (`packages/tend/src/holding.ts:292-297,331-335`); they stay refused.

**How it is proved**: In `tend.test.ts` and the contract suite (the fake garden's landing differs from the real one until PLUG-20, so only refusals are asserted on it): a Tendy's listener lands, gives a file, erases a card and describes the garden; its fork and start-from-conversation are refused in words; a handed part's listener is refused all six.

## Comments

- 2026-12-06: filed from the flows spec's foundation (Brian: "All but the fork ones").
- 2026-12-06: landed. A Tendy's own listener (role, toolkit or written) lands, gives a file, writes and erases board notes and reads its description as its Tendy; forking, starting from the conversation and choosing the repository stay its own call; a part's hander is refused all of them. Proved in `tend.test.ts` and on the fake garden (each listener kind lands its own Tendy's head). Not proved through the daemon host: its listener bench stubs describing, and the host methods are keyed only by the Tendy, so nothing changed there.
