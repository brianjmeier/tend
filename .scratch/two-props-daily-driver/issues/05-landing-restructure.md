# 05 — Landing restructure: workflow-led

Type: task
Status: open
Blocked by: 04

## Question

Restructure `tend/site/index.html` (+ `wip-page.js`) to lead with prop 1, keep
the board as a later act, and fix every claim that is false today.

## Spec

- **Workflow-led:** hero + early sections tell prop 1 — contexts as workflow
  pieces, a session *moving* between them (currently shown nowhere on the
  page), take over / hand back, daemon persistence framed as "outlives your
  laptop, never invisible: everything it does is on the canvas" (reconciles the
  current §02-02 which sells invisible background work). The board vignette and
  §03 board demo move later as prop 2 — kept, not deleted.
- **False claims to fix regardless of layout:**
  - `$ tend status …` snippet (~line 1242) — no `tend` CLI exists; replace with
    the real mechanism (agent tools / `board_update`) or cut.
  - "boards link real sessions — click through" (~:1201) and "link a session,
    group sessions" (~:1084) — the feature died in the board teardown
    (`docs/board-api.md` records the loss); soften or cut.
  - "Sessions are Pi agents inside Zellij — those two are the requirements"
    (~:1213) + footer — contradicts program-agnostic sessions
    (core-direction); rephrase as "today it runs …".
- **`wip-page.js`** — one sentence on what Tend is (the only page most
  visitors see).
- Title/meta (lines 6–7) updated to the two-prop framing.
- Vercel deploys only when Brian pushes — no deploy step here. Verify locally
  (open the file / `bun test` in `tend/site` for the middleware suite).
