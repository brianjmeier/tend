ID: FRAME-36
Status: needs-triage
Status was: todo
Type: bug
Created: 2026-11-28
Project: kit-frame
Blocked by: nothing
Spec: [The app drawn from the kit](../spec.md)

# The composer names the model as the Start sheet does

**Why**: One choice has two names. The Start sheet reads "pi-stand-in · Stand-in Thinker · high", and the composer under the same Tendy's conversation reads "pi-stand-in · thinker · high". The composer draws the model's id (shortened by `shortModel`), and a person should never read a raw id. Both draw through `ChosenRoute`. The sheet gets the name from the program's kept model list (`tendies.picks`, `catalogued.kept`). The composer gets only `hosting.runsOn.model`, the id.

**What**: The composer's route press names the model by the name the program lists for it, word for word as the Start sheet does. Where no name is listed, it falls back to the id as it does today.

**How**: There are two ways in. Each changes something that is ruled today:
- (a) The conversation reads `tendies.picks` when it opens and takes the offer's name. This is app-only. It breaks the conversation test "…opening the conversation asks for no picks" and adds one daemon call each time a conversation opens.
- (b) The daemon's hosting answer carries the name: a required `modelName: string | null` on `TendyHosting`, filled from the catalogue in `compose.ts`. No expectation changes. But it is a wire change, which may ride what two linked machines exchange. About 8 test files that build a hosting need the field: the protocol procedures and picks tests, `procedure-answers.json`, `compose.test`, `tendies/index.test`, the app's conversation, box and live tests, and two tracers.

The night of 28 November chose neither, because a wire change for a name was too much for that night. Pick one, or a third way.

**How it is proved**: A conversation test where the hosting runs on a listed model, and the route press reads the model's listed name. A shot of the composer beside the Start sheet on a scratch daemon, both reading "Stand-in Thinker".

**Ref**: `apps/app/src/composer/composer.tsx` (`routeWords`), `apps/app/src/kit/route-picker.tsx` (`modelWords`), `apps/app/src/conversation/conversation.tsx` (`shownRoute`); night-eye item 5 in `/Users/brianmeier/dev/tend-worktrees/night-eye-REPORT.md`; shot `eye2-4-path.png` (the composer reads "thinker").

## Comments
