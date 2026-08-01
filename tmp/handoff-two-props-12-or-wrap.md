# Handoff → after 11: the charted route is walked

From: ticket 11 ("Lightweight ad-hoc contexts", resolved 2026-08-01 —
`ff5bc865`, `43e22363`, `89ce5c4b`). Worktree `/Users/brianmeier/dev/tend-wt-canvas`,
branch `claude/two-props-daily-driver`. **Never push.**

## Where the effort stands

The map (`.scratch/two-props-daily-driver/map.md`) charted eleven tickets and
**all eleven are resolved**: 01–03 were the decisions, 04–05 said the two
propositions in the README/docs/code and rebuilt the landing around prop 1,
06–11 were the four daily-driver frictions plus the board flag and the upgrade
handshake. Two tickets have been added to the map since it was charted — 12
(unordered, from Brian's landing feedback) and 13 (chartered the same day 11
landed, from an audit Brian ran) — so this is not the end of the map, only the
end of the route it was drawn with.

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

Prop 2 sits behind `boardEnabled: false` (08), board-scoped: intake,
presentation strips, statuses and generic artifacts were untouched.

Gates as of 11: **885 bun / 0 fail**, `bun run check-types` clean on all three
projects, **110 cargo** unmoved (nothing since 09 has touched Rust). Judge by
`0 fail` and grep for `(fail)`; never chase the total.

## What is actually left

### 1. Ticket 13 — the builder's program is user configuration (next ordered)

Chartered by Brian on 2026-08-01 (`698b68c7`) while 11 was being built, so it
is not in 11's spec and 11 did not touch it.
`.scratch/two-props-daily-driver/issues/13-builder-program-is-config.md`. It
closes the one hole in "no feature gets a special Tend code path because it
appears in Brian's setup": `src/daemon-sidecar.ts` imports his Pi profile from
`examples/`, and `src/context-builder.ts` keeps `piContextBuilderAdapter` in
core as the default. Both move into user configuration; absence becomes
honestly unavailable; a ratchet pins that nothing under `src/` imports from
`examples/`.

**11 hands it two things.** The place it wants to load the adapter from —
`~/.config/tend/profiles/` — is exactly the import root 11 documented as
sanctioned, in the starter, the README and the Context Builder prompt; and the
tsconfig `install-context-types` writes already has `profiles/**` in its
`include`, so a builder profile written there is typechecked by the same tree a
context is. Whoever takes 13 should read 11's answer before designing the
convention.

Two things in 13's spec touch files 11 changed, so expect to edit rather than
add: `src/context-builder.ts` (11 added three paragraphs to the prompt — they
are about contexts, not about the adapter, and should survive untouched) and
`src/context-builder.test.ts`.

### 2. Ticket 12 — the hero hand-off animation (unordered, never blocked)

`.scratch/two-props-daily-driver/issues/12-hero-handoff-animation.md`. Landing
polish Brian asked for: show a session *moving* between contexts as motion
inside `site/index.html`'s hero mockup, not only as copy. Loose spec — single
file, existing tokens and animation idioms, both themes, honest "transfer of
control" motion, `prefers-reduced-motion` respected, QC captures per the 05
recipe into a fresh `docs/ui-audit-<date>-hero-handoff/`. Not gated on 13.

### 3. Four live manual smokes, in one install round

None of these can be done by a subagent against a fake; they need the installed
app and Brian's machine. All four are recorded in `HANDOFF.md` beside the
tickets that owe them:

- **11 (new):** run `bun run install-context-types` against the real
  `~/.config/tend`, and `cp -R examples/contexts/starter
  ~/.config/tend/contexts/my-context`. Confirm the editor autocompletes `tend`
  imports inside that directory, and that the context appears in the app with
  no daemon restart. Note the script will *refuse* if a `node_modules` already
  sits in `~/.config/tend/` without `.tend-vendored` — that refusal is the
  feature; move the directory aside rather than forcing it.
- **10:** break a watcher's token, confirm the region shows the labelled line
  (`poll pull requests: gh auth token expired`), fix the context, watch the
  fingerprint-change reactivation clear it.
- **06:** press the Revive button itself on a stopped card after a real reboot
  (the API path was driven directly and passed; the button is unit-tested).
- **08:** flip `boardEnabled: false` and glance — chips, window column and
  board tools should go quiet together.

### 4. Daily use

The map's "what daily use reveals" is explicitly unmeasurable until the
frictions fall. They have. The next tickets on this effort come from Brian
running Tend for real work, not from another planning pass — 13 is the proof
that is already happening: it came out of an audit Brian ran, not out of the
original chart.

## Open questions for Brian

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

Still open from earlier tickets, unchanged:

1. **From 06** — five items: adapter-gone refusing a revive; the HTTP code for
   `session-revive-unavailable` (503 today, 400 defensible); two user-facing
   revive strings for veto; archiving keeping the launch on the record. Full
   text in `tmp/handoff-two-props-07-hazard.md`.
2. **From 05** — the hero mockup still shows the board (prop 2 peeking before
   its act), and the moved session is copy rather than motion. The second half
   of that is now ticket 12. See `tmp/handoff-two-props-06-revival.md`; the 04
   items on that list are closed by `3f975d6e`, do not re-raise them.
3. **From 10** — the three watcher strings (`poll failed ×N` on pr-babysitters
   and pr-fleet, `snapshot failing ×N` on pr-medics) are awaiting veto.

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
- **`ZELLIJ_SOCKET_DIR=/tmp/tend-zellij-<uid>`** — Tend's Zellij universe is
  private, and a bare `zellij` from a shell will swear a tend session does not
  exist.
