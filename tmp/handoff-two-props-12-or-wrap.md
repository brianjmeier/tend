# Handoff → the wrap: the map is walked, only the install round is left

From: ticket 11 ("Lightweight ad-hoc contexts", resolved 2026-08-01 —
`ff5bc865`, `43e22363`, `89ce5c4b`), updated by ticket 13 ("The builder's
program is user configuration", resolved 2026-08-01 — `aecb3711`, `5fe491dd`)
ticket 12 ("Animated session hand-off in the hero", resolved 2026-08-01 —
`7605556b`) and ticket 14 ("The board defaults off and calls itself
experimental", resolved 2026-08-01 — `f858f0b0`). Worktree
`/Users/brianmeier/dev/tend-wt-canvas`, branch
`claude/two-props-daily-driver`. **Never push.**

## Where the effort stands

The map (`.scratch/two-props-daily-driver/map.md`) charted eleven tickets and
**all eleven are resolved**: 01–03 were the decisions, 04–05 said the two
propositions in the README/docs/code and rebuilt the landing around prop 1,
06–11 were the four daily-driver frictions plus the board flag and the upgrade
handshake. Two tickets were added to the map after it was charted — 12
(unordered, from Brian's landing feedback) and 13 (chartered the same day 11
landed, from an audit Brian ran), and 14 came out of the 0.1.2 smoke round
itself. **All three are now resolved as well**, so nothing on the map is open:
what is left is the live smokes and daily use.

The four frictions ticket 03 named have all fallen:

- **Sessions survive restarts** (06) — the record keeps its launch; Revive
  restarts the same session in place. Smoke passed live.
- **Upgrades are painless** (09) — a new build retires the old daemon through
  its pid lock. Verified live at the seventh install, `0.1.1`, no `pkill`.
- **Watchers are visible** (10) — `toolkit.run(effect, { label })` puts the
  label in front of the failure's first line, and `supervisedLoop` is the
  durable shape so nobody writes the silent one.
- **Ad-hoc contexts are light** (11) — a starter to copy, editor types in the
  installed directory, and a Context Builder that sizes the job first.

Prop 2 sits behind `boardEnabled` (08), board-scoped: intake, presentation
strips, statuses and generic artifacts were untouched — and since **14** the
flag rests **off**. A settings file that never mentions the board has no board
at any layer (Rust serde, the renderer's `decodeNativeSettings`, the pi
extension — including when it cannot read the file at all), nothing migrates
anyone's `settings.json`, and the one place that admits the board exists while
it is off is a checkbox at the foot of the Settings dialog reading **Shared
board (experimental)**.

Since then **15/16** simplified the app and realigned the landing to what a
fresh install shows, and **17/18** answered the session-presentation audit by
handing the region over: a context may ship `tend.view.tsx` beside its
`tend.context.ts` and draw its own region's interior out of `tend/ui` — the
components today's rendering is now itself composed from — reading whatever
uncapped JSON it published through `setPresentation({ data })`. Absent leaves
the default view; a build, load or render failure leaves it too, with one
labeled line over it. `presentation.text` retired with no shim. The map is
walked and nothing on it is chartered.

Gates as of 18: **926 bun / 0 fail**, `bun run check-types` clean on all three
projects, **110 cargo / 0 fail** (18 touched Rust: the new
`GET /v1/contexts/:id/view` route needed its `uds.rs` allowlist arm). Judge by
`0 fail` and grep for `(fail)`; never chase the total.

## What is actually left

### 1. ~~Ticket 13~~ — DONE 2026-08-01 (`aecb3711`, `5fe491dd`)

The one hole in "no feature gets a special Tend code path because it appears in
Brian's setup" is closed. The Context Builder's program is loaded from
`<profiles>/context-builder/tend.builder.ts` — the sibling of the configured
contexts directory, derived rather than a settings key, which is exactly the
import root 11 documented as sanctioned — with `context-module.ts`'s bundler,
so the entry default-exports the adapter or a function handed the same
`ContextEnvironment` a context factory gets. Resolved **per builder start**, so
installing a profile needs no restart. Absence and breakage are two honest
sentences with no fallback behind either; the sidecar's `examples/` import and
core's `piContextBuilderAdapter` are gone; `src/core-imports.test.ts` pins that
nothing shipped imports from `examples/` again (verified red against the pre-13
tree). 11's three prompt paragraphs survived untouched. Gates **899 bun / 0
fail**, types clean, sidecar builds without `examples/`; no Rust touched (cargo
still 110). Full detail in the ticket's `## Answer`.

**One thing it owes the next install round**, recorded in `HANDOFF.md` beside
the other manuals: `cp -R examples/profiles/context-builder ~/.config/tend/profiles/`
must happen *before* the next installed build, or Create context is honestly
unavailable on it. Checked the same day: Brian's installed
`profiles/pi-personal-subscription/profile.ts` is byte-identical to the repo's
and already exports the adapter that entry imports, so the one line is the
whole prerequisite.

Two user-facing strings went to Brian for veto: *No Context Builder program is
installed. Copy one into profiles/context-builder, beside your contexts, then
retry.* and *The Context Builder program could not be loaded. Fix
profiles/context-builder, then retry.*

### 2. ~~Ticket 12~~ — DONE 2026-08-01 (`7605556b`)

The hero shows the move instead of only claiming it. `Checkout implementation`
says *done here — passing it to review*, lifts out of Workers leaving an open
slot behind it, crosses the canvas drawing its path, and lands in PR Reviewers
as the same card — same title, same agent, same `Running` stamp, saying *still
running — PR Reviewers has it now*. The counts move with the event and the
floating session window's breadcrumb turns from `Workers /` to `PR Reviewers /`,
which is what proves the thing that moved is the thing still running. Nothing
pauses and no state vocabulary was invented: what transfers is control, not
work. Reduced motion and stacked columns hold the rest state, the way the
typewriter, the caret and the board entrance all go quiet. One file, no library,
no new token; gates 8 site / 0 fail, nothing outside `site/`, `docs/`,
`.scratch/` touched. QC: `docs/ui-audit-20260801-hero-handoff/`. Eight judgment
calls inside the loose spec are recorded in the ticket's `## Answer` and went to
Brian verbatim; nothing there is a new decision.

### 3. ~~One install round~~ — RUN 2026-08-01 (the ninth install, `0.1.3`)

The headless halves are done, verified live by Fable against the installed
app; what remains are three glances only Brian's eyes can perform.

**What passed:**

- **Prerequisite (13):** `examples/profiles/context-builder` copied into
  `~/.config/tend/profiles/` before the build.
- **09, twice more:** `0.1.1` → `0.1.2` (daemon `6100eecc` → `e94df995`) and
  `0.1.2` → `0.1.3` (`e94df995` → `08fd9121`, pid 53244) — quit, swap bundle,
  open; the old daemon retired through its lock both times, no `pkill`. Third
  consecutive painless upgrade.
- **11, types:** `bun run install-context-types` wrote the real
  `~/.config/tend` tree (`.tend-vendored` marker present) and a second run was
  idempotent. The refusal path never triggered — the directory was clean.
- **11, starter:** copied to `contexts/scratch-shell`; appeared live with no
  restart. Note: it surfaces under the id **`starter`** from inside
  `tend.context.ts`, not the directory name — renaming the id is the author's
  first edit.
- **13:** `POST /v1/context-builder/start` → 200 and a genuinely running
  zellij session, the first builder launched with no adapter in the binary;
  archived immediately after.
- **10, partly:** the installed `pr-babysitters` was synced forward to the
  supervisedLoop version (diff was purely the ticket-10 adoption; reviewers
  and workers were already in sync) and fingerprint reload worked twice, live.
  The token-break half **could not run**: with no PRs opted in the poll never
  spawns `gh`, so there is nothing to fail. The failure path stays unit-tested
  and will prove itself the first time a real watched PR meets a bad token.
- **14:** Brian's `settings.json` carries no `boardEnabled` key, so the
  `0.1.3` install is board-dark by default, as shipped.

**Still owed — Brian's three glances:**

- **06:** press the Revive button on a stopped card after a real reboot (the
  API path was driven directly and passed; the button is unit-tested).
- **11:** open `~/.config/tend` in an editor and confirm `tend` imports
  autocomplete inside `contexts/`.
- **08 + 14 (inverted):** the board is off out of the box — no chips, no
  window column, no board tools — until Settings' **Shared board
  (experimental)** checkbox is ticked, and ticking it brings all three back.
  "Board quiet by default, toggle brings it back."

### 4. Daily use

The map's "what daily use reveals" is explicitly unmeasurable until the
frictions fall. They have. The next tickets on this effort come from Brian
running Tend for real work, not from another planning pass — 13 was the proof
that this is already happening: it came out of an audit Brian ran, not out of
the original chart, and it is now shipped.

## Open questions for Brian

Nothing 12 raises is a new decision either. Its eight judgment calls live in
that ticket's `## Answer`; the three most likely to draw a reaction are that the
hand-off **loops** (like the hero's typewriter) rather than playing once, that
**reduced motion and stacked columns show no move at all** rather than a
motion-free cross-fade, and that the **stamp stays `Running`** the whole way
because a "Moving" chip would be inventing a product state on a landing page.
The three lines it wrote — *done here — passing it to review*, *still running —
PR Reviewers has it now*, and the counts `1 session · devbox over ssh` /
`3 sessions` — went to Fable verbatim for his veto.

Nothing 11 raises is a new decision; three judgment calls inside its spec are
recorded in the ticket's `## Answer` and need no reply unless he disagrees:

1. The starter's presentation is a **status and a button, no `canvas`** — the
   drawn line the other examples pair with a button costs 22 of the ~90 lines
   the spec allows the entry. A comment and the README point at
   `examples/contexts/workers` for the pairing.
2. `package.json` gained an `install-context-types` script beside
   `build:sidecar`, because the README tells an author to run it.
3. The types script's tests carry a 300 s ceiling. Warm they are under a
   second; the first run on a machine that had never read `node_modules/effect`
   spent 150 s in the filesystem alone.

The user-facing copy 11 wrote — the starter's entry and README, and the three
paragraphs added to the Context Builder prompt — went to Fable verbatim for
Brian's veto.

~~Still open from earlier tickets~~ — **CORRECTED 2026-08-01 (Fable): the 05
and 06 lists were decided by Brian before this handoff was written**
(`84e68d14` + Comments on those tickets): adapter-gone refusal KEPT,
`session-revive-unavailable` = **400** now, the revive card string de-legacied,
archive keeps the launch, the hero board peek STAYS, the moved-session motion
is ticket 12, `#voices` → `#write-back`. Do not re-raise any of them. 10's
judgment calls and watcher status strings were presented to Brian and stand
unless he objects. Nothing from earlier tickets is awaiting an answer.

## Things learned that outlive this map

- **The line numbers in a spec drift; find things by content.** Every position
  10 and 11 were handed had moved. `grep` the symbol.
- **`check-types:core` sees the example contexts** that a `src/` or `scripts/`
  file imports, where `tend` maps at `src/index.ts` rather than
  `src/context-surface.ts`. A value a context imports from `"tend"` must exist
  on both surfaces. The starter is not imported from either, so it lives only
  in `check-types:examples` — a new example that *is* imported will pay this.
- **Prove the seam, not the pieces.** 11's whole promise is one test that
  compiles a real context against the generated tree; it was checked by
  deleting `effect` from the vendored list and watching it fail by name. A test
  asserting "the files were written" would have passed the sabotage.
- **A cold filesystem is not a hang.** The types test took 150 s on the first
  run of the day and 0.9 s every run after. Before assuming a new test is slow,
  run it twice.
- **`min-height: 0` does not collapse a card.** Under `box-sizing: border-box`
  a grid row that shrinks to `0fr` still keeps the item's padding and border —
  the hero's closed slot left a 21px scar until it gave those up too.
- **Playwright's `fullPage` resizes the viewport**, which fires `resize`
  handlers and lands the shot mid-animation. Capture a long page by making the
  viewport tall instead.
- **`ZELLIJ_SOCKET_DIR=/tmp/tend-zellij-<uid>`** — Tend's Zellij universe is
  private, and a bare `zellij` from a shell will swear a tend session does not
  exist.
