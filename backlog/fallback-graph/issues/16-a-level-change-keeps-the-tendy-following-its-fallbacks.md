ID: FG-16
Status: needs-triage
Type: feature
Created: 2026-12-04
Project: fallback-graph
Spec: [Fallbacks are two kinds of map](../spec.md)

# A level change keeps the Tendy following its fallbacks

**Why**: In the picker a pick is made by pressing an effort level. While a Tendy follows its garden's fallbacks, that press pins it to the account it stands on, so it stops moving along the map when that account is spent. The person who only wanted another level has taken the fallbacks away without being told.

**What**: Pressing a level while the Tendy follows its fallbacks changes the level and nothing else: it keeps following the map, at the new level. Pinning an account stays its own, visible choice.

**How**: The level becomes its own field beside what the Tendy follows, so a pin of the level alone exists (today a pin always names an account). The picker's level press writes that field when the Tendy follows a map, and the whole route when a model under an account is chosen. Open for his ruling: whether the level then holds on every card of the map or only on cards of the same program.

**How it is proved**: A Tendy follows a map of two accounts; a level is pressed; the first account is refused for a limit; the Tendy moves to the second account at the pressed level, and the picker still checks the map.

- 4 Dec, 09:53 (FD-R565): filed on his word from the questions left open after the picker and the fallback fix landed. Not begun; his to rule.
