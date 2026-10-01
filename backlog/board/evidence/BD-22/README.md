# BD-22 — evidence, 2026-10-01

Stored groups. `bun tooling/visual/board-proof.mjs --scenario groups` on the three
profiles (desk 1440×1000 with a mouse; iPad landscape 1366×1024 and portrait
1024×1366 with a finger and a pen), on this branch's own dev server, with
Playwright's Chromium named through `TEND_CHROMIUM`. Every check passes on all three.

- A band picks `intake`, `rank` and the arrow `a1`. ⌘G groups them on the desk;
  the island's Group does it on the iPads.
- A press on the bare sheet lets them go, and one press on `intake` picks all three.
- A drag of `intake` moves `rank` the same distance.
- A double press on `intake` (a pen's double-tap on the iPads) picks only `intake`.
- On the desk, the first ⌘Z takes back the move and the second takes back the
  grouping, so the next press on `intake` picks it alone.

`<profile>.webm` is each whole run, `<profile>--NN-*.png` its steps and
`<profile>.facts.json` what it read. No before run: on main ⌘G does nothing and a
press on a box picks only that box.
