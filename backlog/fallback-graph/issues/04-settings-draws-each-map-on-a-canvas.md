ID: FG-04
Status: done
Status was: done (built on brian/fallback-graph; its one-map shape is replaced by FG-08 to FG-12)
Type: task
Created: 2026-11-27
Blocked by: FG-03
Spec: [Fallbacks as a map you connect by hand](../spec.md), section 4

# Settings › Models draws each map on a canvas, and its cards are changed from their menus

**Why**: The owner asked for "a mini canvas in settings that you have the configurations": the first thing is to see a map, translated ladders included, and to change its cards.

**What**: The ladder rows give way to map rows: name, Serves, Remove, then the canvas: cards at their places (mark, program, account, model and effort, "Starts here" on the start), solid lines with their condition and back words on a label. A card's menu holds Change… (the `RoutePicker`), Make it the start, Remove (the start's Remove asks which card starts instead, or empties the map's start when it is the last). "Add a configuration" places a new card in the first empty spot. The list form under 400 wide, the refused card and map words, and the keyboard order and descriptions of the spec come with it. The app writes maps only; `laddersFor` in `packages/view/src/set-up.ts` writes the map `main`; the daemon now refuses a ladder-shaped write. Lines are not yet made or changed here.

**How it is proved**: tests beside `apps/app/src/settings/` (replacing the ladder rows' tests): a kept ladder draws as its translated map; each card's words wrap and are never cut; changing a card and making another the start each write a map; a card on an unlisted program shows its words; under 400 the same map is a list with the same presses; Tab reads the cards in the map's order and each says its lines. `set-up.test.ts` writes the map `main`. A demo video of the canvas.

**Ref**: `apps/app/src/settings/ladders.tsx`, `declared.tsx:208`, `kit/route-picker.tsx`, `kit/program-mark.tsx`, `settings/list-items.tsx`, `packages/view/src/set-up.ts:229`.

## Comments
