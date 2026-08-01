# 05 — Landing restructure: workflow-led

Type: task
Status: resolved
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

## Answer

Shipped in `670b4d47` (landing + wip page + QC captures). Gates: 814 pass / 0
fail (`tend`), 8 pass / 0 fail (`tend/site`), `check-types` clean.

**Order now** — hero → canvas mockup → `01 · What it does` (contexts hold the
sessions / sessions move between them / it outlives your laptop) → `02 · How it
works` ("Contexts are code.") → `03 · The other half` ("Your agents write
back.", the voices panel + stamp strip) → `04 · The board` (board demo,
"Whatever needs showing.", six vignettes). Section ids kept (`#what`, `#how`,
`#voices`, `#agent-board`); nav gained a `the board` link since the board is now
far down the page.

**Title/meta.** `Tend — a UI for the workflows you write` · "Tend is a macOS app
that gives the workflows you write a place on screen: contexts hold your agent
sessions, sessions move between them, and the agents inside write back."

**Hero.** "You write the workflow. / Tend gives it a screen." — lede: "Write your
workflow as TypeScript — contexts that hold sessions, sessions that move between
them — and Tend lays the whole thing out: visible, takeable, still running when
you come back. Tend renders your workflow; it never defines one."

**Session movement** is shown the minimal honest way the spec asked for: a card
in `01` whose artifact is three machine rows (`Workers 2 → 1`, `Checkout
implementation → PR Reviewers`, `PR Reviewers 2 → 3`) under the agent's line
"done here — passing it to review". No new visual framework; see the open
question about animating the move in the hero mockup.

**False claims.**

- `$ tend status …` → an agent's real tool call: `⏺ pi: tend_manage_session ·
  set-status` / `"waiting on CI · 3 checks left"` / `✓ showing on the session`,
  in a card retitled "The agents get tools".
- "boards link real sessions — click through" + "link a session, group sessions"
  → both cut. The vignette (now captioned `map the fleet`) keeps its session
  rows minus the `↗` affordances and closes in the agent's hand: "#140 first —
  I'll hold #141 until it lands". The `.vig-sess` CSS comment no longer claims
  live references.
- "Sessions are Pi agents inside Zellij — those two are the requirements" → "A
  session runs the program you choose — today Tend drives sessions through
  Zellij, and the agents that write back run Pi." Footer: "for macOS · today it
  runs sessions through Zellij — local or on your devbox".
- Bonus, same class: §02-02's "Tend runs that whole situation for you" became
  "You write the workflow that handles it; Tend is where it stands up and shows
  itself", carrying the README's "Tend core has never heard of them" clause.

**`wip-page.js`** lede now opens: "Tend is a macOS app that gives the workflows
you write a place on screen — contexts hold your agent sessions, and the agents
inside write back."

**Late alignment with `f4207aff`** (Brian's no-voice-counting decision, landed
mid-ticket): §03's panel is framed dynamic-vs-static, not machine-vs-agent. Sub:
"…So Tend splits the page by what's alive: settled facts print firm, and
anything still moving is drawn by hand — a status while it's happening, a stamp
when something needs you. Glance, and you know what's in motion." Column tags:
`Settled — it prints` / `Alive — it's drawn by hand`. No count anywhere.

QC captures: `docs/ui-audit-20260801-landing-two-props/` (1440px, both themes,
full page, plus the vignette strip scrolled to its end).

## Comments

**2026-08-01, Brian's veto round (all three questions decided):**

1. Hero board peek: KEPT — the attention story stays in the product shot.
2. Session movement: the animated hand-off is WANTED — graduated to
   [ticket 12](12-hero-handoff-animation.md); the copy rows stay meanwhile.
3. `#voices` renamed to `#write-back` (unlinked id, name predated the
   no-voice-counting call).
