# Board scenarios

A scenario is one small file here, played by `tooling/visual/board-proof.mjs`
against the visual harness's whiteboard (`visual.html?state=whiteboard`):

```
bun tooling/visual/board-proof.mjs --scenario smoke                     # every profile the scenario lists, on the dev server
bun tooling/visual/board-proof.mjs --scenario smoke --profile ipad-land # one profile
bun tooling/visual/board-proof.mjs --scenario smoke --prod              # vite build + vite preview, for frame numbers
bun tooling/visual/board-proof.mjs --scenario smoke --base http://127.0.0.1:5173  # a server already up (another checkout's, for a "before" run)
```

The run writes `.cache/board-proof/<scenario>/`: `<profile>.webm` (the whole
run, at most 1080 px wide), `<profile>--NN-<label>.png` for each `shot`, and
`<profile>.facts.json`. A PR copies what it cites into
`backlog/board/evidence/BD-NN/`. Chromium, and the ffmpeg that writes the
video, are the ones Playwright downloaded under `/opt/pw-browsers`
(`PLAYWRIGHT_BROWSERS_PATH`, which the script sets to that when the shell did
not), or `TEND_CHROMIUM` for the browser; the script installs none and never
touches `~/.config/tend/`. A run is written beside the scenario's folder and
takes its place once every profile has played, so a run that dies on the way
leaves the last completed one's evidence where it was.

## The shape

```ts
import type { Scenario } from "../board-proof/proof"

const example: Scenario = {
  name: "example",                 // the file's name
  about: "one line on what it proves",
  profiles: ["desk", "ipad-land", "ipad-port"],   // desk 1440×1000 mouse; iPads 1366×1024 and 1024×1366, touch and pen
  run: async ({ board, mouse, finger, pen, keys, shot, fact, check, timing, settle, profile }) => {
    await board.open()             // the sidebar's Planner → Notifications rollout, by click or tap
    await board.tool("Select")     // a strip button by its title; focus drops back to the page
    const box = await board.shapeBox("intake")            // screen pixels
    const before = await board.geometry("intake")         // board units: { x, y, w, h, selected }
    await timing.reset()
    await mouse.drag(centre, { x: centre.x + 80, y: centre.y })   // or finger.drag, pen.stroke
    await timing.take("drag")      // prints p50/p95 event-to-paint and long tasks as a fact
    await shot("dragged")          // <profile>--01-dragged.png
    fact("intake after drag", await board.geometry("intake"))
    check(moved, "intake moved 80 px right")   // a false check makes the run exit 1
  },
}
export default example
```

- **Steps** are what `run` does with the drivers. `mouse` is Playwright's mouse
  (`click`, `drag`, `move`, `down`, `up`, `wheel`). `finger` is a CDP touch:
  `down(at, { id, radius })`, `move(to, { id })` and `up({ id })` are the
  primitives (a second `id` is a second finger: a `down` and a `move` carry
  every finger that is down, an `up` carries the one that lifts, so a finger
  can lift while a palm holds and a pen can land while one holds), and `tap`,
  `drag` with an optional hold, `pinch` and `rest` for a palm are made of
  them. `pen`
  is a CDP mouse with `pointerType: "pen"`, force and tilt (`hover`, `down`,
  `move`, `up`, `tap` with `clicks: 2` for a double-tap's second tap,
  `stroke` with `forceAt(t)`). `keys` is Playwright's keyboard
  (`press("ControlOrMeta+z")`). `board` reads the canvas back: `camera()`,
  `toScreen(point)`, `shapeBox(id)`, `geometry(id)`, `strokeWidth(id)`,
  `shapeIds()`, `selectedIds()`, `label(id)` (the painted lines joined by
  `\n`), `editor()` (the open shape editor's value, or null),
  `handleBox(corner)` (the square drawn), `handleZone(corner)` (the
  invisible zone it is grabbed by, BD-10), `currentTool()`, `mounts()`.
- **Printed facts** are every `fact(name, value)`, every `timing.take(label)`
  and every `pointers.take(label)`, on the console as the run goes and in
  `<profile>.facts.json`, whose `video` and `shots` are file names beside it.
- **Timing** is measured in the page: for each input, from the event's
  timestamp to a task queued from the animation frame that painted its
  answer — the frame after the input when the DOM did not change after that
  frame, the next one when it did (React commits a drag's update in its
  scheduler's task, after the input's frame has painted) — so the handler's
  work, the render React defers, and the layout and paint of what it
  changed all count. Long tasks (≥ 50 ms) come from the
  PerformanceObserver. `pointers.take` says what the page received: the
  pointer types, the pressure's range, the tilts, the widest contact — so a
  pen step can state it was a pen with pressure that drew, not a mouse —
  and `doubleClicks`, the dblclicks the browser made of those presses, so
  a double-tap that "opened nothing" is shown to have fired one.
- **The video** shows the hand: a marker follows every pointer the page
  receives (a blue dot for a mouse, a wide orange disc for each finger, a
  purple dot that grows with pressure for a pen). Step screenshots hide it.
- **Exit code**: 0 when every `check` on every profile held and the page threw
  no error; 1 otherwise (a failed check, a thrown step, a page error); 2 when
  the arguments, the scenario file or the browser do not stand.

A "before" scenario for a BD ticket plays the audit's finding and fails on
main with the audit's measured fact; the ticket's PR makes it pass. Keep a
scenario to one finding, and name what it measures in `about`.

## Scenarios

- `smoke` — the harness mounts once (BD-01) and each profile's input reaches
  the board: a mouse drag, a nudge and an undo on the desk; a finger tap and
  drag, and a pen stroke with pressure, on the iPads.
- `letter-key` — BD-03's audit finding: with "rank" selected, R picks the
  Rectangle tool and opens no editor, Enter rewrites nothing, and a drag
  draws one rectangle while "rank" keeps its label (desk).
- `shift-resize` — BD-07's audit finding: "intake" grown to 228×103 by its
  SE handle, then shift-dragged by its NE handle, keeps its ratio and its SW
  corner; so does "rank", and a two-box group by its SE corner (desk).
- `drag-cost` — BD-05's audit finding: the whiteboard's dozen shapes are
  doubled with ⌘A ⌘D until 96 are painted and "intake" is dragged 40 steps;
  the frame timing must show no long task and an event-to-paint p95 of
  16.7 ms or less, then 33 ms or less among 384. Desk only; run it with
  `--prod` on an idle machine, since the numbers are the proof.
- `opens-in-select` — BD-04: the board opens in Select with V pressed; a
  click picks a box and shows its handles, a still click in Pencil picks
  and keeps Pencil, and a double-click in Pencil opens its editor
  (desk); a finger tap picks and a finger drag moves (iPads); two pen taps
  on "rank" (the second witnessed as the browser's dblclick) and one on the
  bare sheet above it, in Pencil, are three dots of ink, "rank" is not
  selected and no editor opens, and a pinch zooms in on the dots for the
  shot (iPads).
- `pen-probe` — BD-42: without `?probe=pen` nothing stands over the sheet;
  with it the probe's summary (pointermove Hz plain and coalesced, the
  predicted and hover APIs, pressure and tilt, fingertip and palm contacts,
  dblclick, the chrome's pinch, a WebKit gesture, rubber-band and the
  viewport's fall) fills in from the five-minute script played with the
  drivers — the fingertip tap and the double-tap witnessed as the contact
  and the dblclick each added — and stays on screen for the shot (desk and
  iPad landscape). The band is checked whole, clear of the tool strip and
  off the box the script taps (so the editor a double-tap opens on it can
  be seen) at the profile's size and at 1194×760 (the 11-inch iPad in
  Safari's landscape chrome), and shot under the dark appearance. The
  numbers are the emulation's; Brian's device runs are BD-52.
- `hit-areas` — BD-10's audit finding: reach and handles are measured on
  the screen. On the desk, zoomed out to 44 %, a click 9 px off "a2" picks
  nothing and one 5 px off picks it; "intake"'s handles are 7 px squares
  in 24 px zones, and a mouse 6 px outside the SE square resizes it by the
  drag. On the iPads a finger tap 10 px off "a2" picks it; the handles are
  12 px squares in 44 px zones; a finger landing 10 px outside intake's SE
  square and a pen 10 px outside rank's NE square resize them by the drag.
- `move-drag` — BD-06's audit finding: a move and a resize show the real
  shape, and its arrows follow every frame. With a mouse, a finger and a
  pen on every profile, read mid-gesture (pressed and moved, not lifted):
  "intake" dragged +140,+120 is drawn itself, solid, at the new place, with
  no dashed copy, and "then" ends on its edge and stands where it lands on
  release (the audit: "a1 during drag: x=434 (before 434, after 521)");
  "rank" grown by its SE corner is drawn at the new size with a1, a2 and a3
  on its edges; then the agent-drawings fixture 03 is laid on the sheet as
  the agent's `board.patch` (`window.tendVisual.agentHand.patch`) and
  "Revise" is dragged with both its routed arrows ending on its edge.
- `arrow-ends` — BD-08's audit finding: a selected arrow wears no handle at
  either end, and nothing marks the shape a drawn end would bind to. With a
  mouse, a finger and a pen on every profile (the pen under Select), "then"
  is picked and wears a round handle at each end; its `to` handle, held
  down, is walked over intake (the other end's shape: no outline), the bare
  sheet (none) and "deliver" (exactly one outline, 2 screen px, outside its
  rim); released, "then" ends on deliver's rim, and one ⌘Z puts it back on
  rank. Then a new arrow drawn from "gate" onto "rank" outlines rank
  mid-stroke and binds to it.
- `snap-align` — BD-09: after moving "intake" off "rank"'s top, a desk mouse
  or iPad finger returns it to three screen pixels from that line. The live
  shape and one horizontal guide stand exactly aligned before release; the
  committed shape stays aligned and the guide leaves after release.
