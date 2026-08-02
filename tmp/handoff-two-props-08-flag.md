# Handoff → ticket 08, the board flag

From: ticket 07 ("Contexts-dir backup hazard"), resolved 2026-08-01
(`051174be`). Worktree `/Users/brianmeier/dev/tend-wt-canvas`, branch
`claude/two-props-daily-driver`. Never push.

## Where things stand

04 and 05 said the two propositions; 06 and 07 hardened prop 1. 08 is the other
half of the map's promise — prop 2 goes **behind a flag**, without any of prop
1's surfaces going with it. Read
`.scratch/two-props-daily-driver/issues/08-board-flag.md`: it is the longest
spec in the set and it is self-contained, down to the serde attributes, the
single renderer chokepoint, and the six pi-extension tool names. Ticket 02
holds the scoping decision behind it (what gates, what does not).

It is also the widest ticket left: Rust settings, the renderer, and the pi
extension in one slice. Rust-touching, so the gates grow —
`bun run build:sidecar && bun run build && cargo test` (97, from `src-tauri/`)
on top of `bun test` and `bun run check-types`.

## What 07 learned that matters here

- **Verify the spec's line numbers against the tree.** 07's spec named
  `runtime.ts:782-789`; the function was there, but two tickets running have now
  found drifted numbers. 08's spec cites more of them than any before it
  (`client.ts:67`, `:160-182`, `:868`, `:1797`, `daemon.rs:560-565`,
  `lib.rs:638-642`, `pi-extension.ts:540`). Find each by content first.
- **Gates.** `bun test` is **838** pass / 0 fail as of 07 (was 835). The count
  grows per ticket — judge by `0 fail`, and grep for `(fail)` either way.
  `bun test` reports only the first failing assertion per test, so re-run until
  the count stops moving.
- **The spec's "not gated" list is a decision, not an omission.** 07's spec said
  in as many words *not* to re-scope duplicate-id handling, and that was the
  right call. 08 says the same about intake, presentation strips, statuses,
  `tend_render_artifact`, daemon routes and the vestigial `src/settings.ts`.
  Widening it is a new decision, which means it goes to Brian, not into the
  diff.
- **Guard the line a filter draws, not just the case it was written for.** 07's
  third test exists because `.includes(".bak")` could have swallowed a
  `workers-backup` someone meant. 08 has the same shape twice over —
  `boardEnabled` absent must mean *true*, and `decodeNativeSettings` must
  survive junk. Its test list already names both. *(Ticket 14, 2026-08-01,
  reversed that first half: absent now means **false** at every layer. The rest
  of this brief is left as written — it is the state as of 08.)*

## Owed, not done (carried from 06, still owed)

**The live revive smoke.** 06 shipped code and tests only, by instruction. At
the next install round: reboot or `pkill -9 zellij`, press **Revive** on a
stopped card in the installed app, confirm the program is actually running (not
a suspended pane), and take the session over. TERM the old daemon before
installing or the new app adopts it. No fake transport can make this claim good.

08 adds a second manual owed by its own spec: flip `boardEnabled: false` in
`settings.json` and confirm chips, board column and board tools are gone while
intake, presentation and statuses are alive. Both want the same install round.

## Open questions for Brian

07 decided nothing beyond its spec and raises nothing new. Two small notes are
recorded in its `## Answer` for the record — that `.bak` matching also catches
`.backup`/`.bak2`, and that a context directory may now not begin with `.` — but
neither needs an answer.

Still open, unchanged:

1. **From 06** — five items: adapter-gone refusing a revive; the HTTP code for
   `session-revive-unavailable` (503 today, 400 defensible); two user-facing
   revive strings for veto; archiving keeping the launch on the record. Full
   text in `tmp/handoff-two-props-07-hazard.md`.
2. **From 05** — the hero mockup still shows the board (prop 2 peeking before
   its act), and the moved session is copy rather than motion. See
   `tmp/handoff-two-props-06-revival.md`. The 04 items on that list are closed by
   `3f975d6e`; do not re-raise them.

Nothing 07 touched invalidates any other ticket on the map.
