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
`backlog/board/evidence/BD-NN/`. Chromium is the one Playwright downloaded
under `/opt/pw-browsers` (`PLAYWRIGHT_BROWSERS_PATH`), or `TEND_CHROMIUM`; the
script installs none and never touches `~/.config/tend/`.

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
  (`click`, `drag`, `move`, `down`, `up`, `wheel`). `finger` is a CDP touch
  (`tap`, `drag` with an optional hold, `pinch`, `rest` for a palm). `pen` is a
  CDP mouse with `pointerType: "pen"`, force and tilt (`hover`, `down`, `move`,
  `up`, `stroke` with `forceAt(t)`). `keys` is Playwright's keyboard
  (`press("ControlOrMeta+z")`). `board` reads the canvas back: `camera()`,
  `toScreen(point)`, `shapeIds()`, `selectedIds()`, `currentTool()`, `mounts()`.
- **Printed facts** are every `fact(name, value)` and every `timing.take(label)`,
  on the console as the run goes and in `<profile>.facts.json`.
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
