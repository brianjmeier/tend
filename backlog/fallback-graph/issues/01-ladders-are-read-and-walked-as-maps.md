ID: FG-01
Status: done
Status was: done (built on brian/fallback-graph; its one-map shape is replaced by FG-08 to FG-12)
Type: task
Created: 2026-11-27
Blocked by: none
Spec: [Fallbacks as a map you connect by hand](../spec.md)

# Every kept ladder is read as a map, and `decide` walks the map

**Why**: One mechanism before any editor: the map has to behave exactly as the ladders the owner keeps today, and that has to be proved, not argued.

**What**: The map shape (`FallbackMap`, `Card`, `Line`, `Condition`, `Back`, `CardId`) and `mapOfLadder` live in `packages/protocol`. `readLadders` and `laddersIn` read a ladder item as a map; the setting's stored shape and the app are untouched. `Walk` becomes cards with `usable`, the start and the lines; `walkOf` and `hereOnly` mark cards unusable instead of dropping rungs; `decide` keeps its signature and walks the map by the rules in the spec, including today's wake rule as it is. `servingOf`, `crossingOf`, `malformed`, `unlistedRefusal`, `pinnable`, `resolveSpawn` read maps. No behaviour changes.

**How it is proved**: every test body in `apps/daemon/src/models/routing.test.ts`, `ladders.test.ts` and `index.test.ts` passes unchanged, their helpers reading the ladder as a map first. Today's `decide` moves to `apps/daemon/src/models/test-support/ladder-oracle.ts`, and a new test compares it with the map's `decide` on seeded cases (one to five rungs over two programs and three accounts, every rule and refusal fallback, standings on, off and started on the ladder, warned-off accounts, every event, ledgers with and without marks), drawn from `world`'s controlled random with the seed in the failure. `mapOfLadder` has its own test: each row of the spec's translation table.

**Ref**: `apps/daemon/src/models/routing.ts` (`decide`, `walkOf`, `onRefusalRoute`), `models/index.ts:decide`, `hereOnly`, `models/ladders.ts`.

## Comments
