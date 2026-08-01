# Handoff → ticket 06, session revival

From: ticket 05 ("Landing restructure: workflow-led"), resolved 2026-08-01.
Worktree `/Users/brianmeier/dev/tend-wt-canvas`, branch
`claude/two-props-daily-driver`. Never push.

## Where things stand

The talking is finished. 04 put one framing in the README, `CONTEXT.md`,
`core-direction.md`, `AGENTS.md` and six code strings; 05 (`670b4d47`) put it on
the landing page, which now leads with the workflow and keeps the board as its
second act. Nothing else on the product *says* the wrong thing.

06 is where the effort stops writing and starts hardening: the first of the four
daily-driver frictions ticket 03 named. Read
`.scratch/two-props-daily-driver/issues/06-session-revival.md` — its spec is
self-contained and unusually precise (line numbers, wire codes, the test
matrix). Then `.scratch/two-props-daily-driver/map.md` for the surrounding order.

## What 05 learned that matters here

- **Gates.** From `tend/`: `bun test` (814 pass / 0 fail baseline) and
  `bun run check-types`. From `tend/site/`: `bun test` (8 pass, the middleware
  suite) — 06 does not touch the site, but the split is worth knowing. 06 is
  Rust-touching (`src-tauri/src/uds.rs`), so it also owes
  `bun run build:sidecar && bun run build && cargo test` (97, from `src-tauri/`).
- **The doctrine holds in code, not just prose.** 05's copy rewrites all traced
  back to one rule: never name a workflow concept, never claim Tend does what a
  context does. `revive` is core recovering a session from a persisted launch —
  the spec's "why no context hook" paragraph is that same rule, and it should
  survive review pressure to add an `onSessionRevive`.
- **The landing is now a promise 06 has to keep.** The page says, in the user's
  own second person: *nothing you set in motion dies with the window that
  started it* and *still running when you come back*. Session revival is the
  feature that makes that true after a reboot. If the implementation ends up
  narrower than the claim, say so — the copy is one commit away from changing.
- **Decisions can land mid-ticket.** `f4207aff` (Brian, 00:13) rejected the
  three-voices framing while 05 was being written; the landing's agent section
  was rewritten to dynamic-vs-static before the ticket closed. Re-read your own
  handoff and `git log` on the branch before you finish, not only before you
  start.
- **Browser QC, if any UI lands.** Playwright MCP in this environment reports a
  fractional devicePixelRatio: viewport screenshots come back blank and
  full-page ones carry blank padding. Full-page captures plus a PIL trim work;
  `docs/ui-audit-20260801-landing-two-props/README.md` records the recipe.

## Open questions for Brian (05 raised them, decided nothing)

1. **The hero mockup still shows the board.** Board chips, the in-tile board
   peek and the margin note "it's all on my board" all live in the canvas
   screenshot at the top of the page. Kept deliberately — the mockup's subject
   is contexts holding sessions, and the ticket said keep the craft — but if
   prop 2 should be invisible until its own act, the peek is the piece to pull.
2. **A moving session is copy, not motion.** The spec asked for the movement to
   be *shown*; the honest minimum inside the existing markup is three machine
   rows (`Workers 2 → 1` / `Checkout implementation → PR Reviewers` /
   `PR Reviewers 2 → 3`) plus the agent's line. An animated hand-off in the hero
   mockup is the bigger idea, deliberately not built.
3. **`#voices` is now an unlinked id.** The section kept its id for stability but
   nothing points at it any more; the nav gained `the board` (`#agent-board`)
   instead. Fine to leave, trivial to rename.
4. ~~Still carried from 04~~ — DECIDED by Brian 2026-08-01 (`62413297` +
   `f4207aff`): root description removed, README counts removed, voices
   reframed as dynamic-vs-static. See `tmp/handoff-two-props-05-landing.md`.
