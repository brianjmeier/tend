ID: PLUG-25
Status: ready-for-agent
Type: feature
Created: 2026-12-06
Project: toolkit-plugins
Spec: [Toolkits, roles and flows](../flows-spec.md), "Foundation first"

# A listener may land, give a file, erase a card and describe the garden

**Why**: Six actions are refused to a listener because they need the Tendy's own call (`packages/tend/src/tend.ts:393` `isOwnCall`, `:455` `ownGarden`; refusals at `:403`, `:421`, `:474`, `:523`, `:526`, `:545`, `:549`). A listener that should land, give a file, erase a card or describe the garden has to wake its Tendy instead.

**What**: A listener counts as its Tendy's own call for landing, giving a file, erasing a card and describing the garden. Forking and starting from its conversation stay the Tendy's own, since they copy its conversation. `tendy.listen`'s words (`toolkits/tendy/index.ts:46`) say "every call you hold", not "any call your role picks", and stop presenting mail to yourself as the way to act.

**How**: In `packages/tend/src/tend.ts`, where `isOwnCall` and `ownGarden` are decided: a `madeBy` of `listener` or `written` counts for those four, never for fork or start-from-conversation. Handed-part listeners run under the hander, not the holder (`apps/daemon/src/listeners/index.ts:147-150`); they stay refused.

**How it is proved**: On the fake garden and the contract suite: a Tendy's listener lands, gives a file, erases a card and describes the garden; its fork and start-from-conversation are refused in words; a handed part's listener is refused all six.

## Comments

- 2026-12-06: filed from the flows spec's foundation (Brian: "All but the fork ones").
