# Handoff → ticket 07, contexts-dir backup hazard

From: ticket 06 ("Sessions survive restarts"), resolved 2026-08-01 (`12835303`).
Worktree `/Users/brianmeier/dev/tend-wt-canvas`, branch
`claude/two-props-daily-driver`. Never push.

## Where things stand

The effort has finished talking (04, 05) and started hardening. 06 was the first
of the four daily-driver frictions ticket 03 named, and the largest: it crossed
the registry schema, the session service, the Zellij transport, the daemon
routes, the Rust bridge, both renderer decoders and the card. 07 is the
opposite — a filter on one enumeration, with three tests. Read
`.scratch/two-props-daily-driver/issues/07-contexts-dir-hazard.md`; it is short
and complete. Verify its line numbers (`src/runtime.ts:782-789`,
`listDirectories`) against the tree before building on them — 06's spec was
written by a planning agent that had read the tree, and its line numbers had
still drifted by a few.

## What 06 learned that matters here

- **Gates.** From `tend/`: `bun test` (**835** pass / 0 fail is the new
  baseline, was 814) and `bun run check-types`. 07 touches no Rust and no
  renderer, so it does not owe `build:sidecar`/`build`/`cargo test` — but grep
  the output for `(fail)` either way. `bun test` reports only the *first* failing
  assertion per test, so a green-looking file can still be hiding later
  breakage behind the one you just fixed; re-run until the count stops moving.
- **Adding a field to a durable record breaks exact-shape assertions far away.**
  `launch` and `revivable` broke 18 `toEqual` blocks across `runtime.test.ts`
  and `daemon.test.ts` that assert whole registry records and whole session
  views. None were wrong; all needed the new field. Two of them legitimately did
  *not* — they seed a registry directly, so their records have no launch, and
  they now double as legacy-record coverage. Expect the same shape of fallout
  from any schema change.
- **Verify outside assumptions against the real binary.** 06's spec assumed
  `zellij delete-session` clears an exited corpse. It does — and the probe found
  something the spec had not: creating over a corpse *succeeds* (exit 0) while
  resurrecting a suspended pane, so revive would have silently started nothing
  without the delete. The assumption was right; the reason it mattered was
  bigger than anyone had written down. Probe with your own throwaway sessions in
  a private `ZELLIJ_SOCKET_DIR`, and never touch the `tend-*` sessions — 52 of
  them belong to Brian's running daemon.
- **Decisions can land mid-ticket.** `3f975d6e` (Brian, 00:23) closed the four
  carried-forward 04 questions while 06 was being implemented. Re-read `git log`
  on the branch before you finish, not only before you start.

## Owed, not done

**The live revive smoke.** 06 shipped code and tests only, by instruction. At
the next install round: reboot or `pkill -9 zellij`, press **Revive** on a
stopped card in the installed app, confirm the program is actually running (not
a suspended pane), and take the session over. TERM the old daemon before
installing or the new app adopts it. This is the one claim no fake transport can
make good on.

## Open questions for Brian (06 raised them, decided nothing)

1. **Adapter-gone refuses a revive.** The ticket's test matrix named the case
   without saying what should happen. `create` and `restore` both refuse a
   session whose program adapter this daemon no longer has, so `revive` refuses
   too, with their code (`session-preparation-failed`). The argument: reviving
   anyway trades a session that is merely stopped for one that cannot be
   archived cleanly. Reversible in a few lines if Brian wants revive to be the
   exception.
2. **`session-revive-unavailable` answers HTTP 503, not 400.** It fell into
   `daemon-host`'s default bucket, beside `session-preparation-failed`. Nothing
   was written to place it there. 400 is defensible — the request is well-formed
   and the *state* forbids it, like `session-not-found` — and it is a one-line
   change.
3. **Two user-facing strings, for veto.** Wire: *"The session cannot be
   revived."* Card: *"Tend did not keep what this session was started with, so
   it cannot be revived. Start a new session instead."* The button is an icon
   action labelled `Revive session <id>`, using lucide's `Play`.
4. **Archiving keeps the launch on the record.** Nothing strips it, so an
   archived session that is restored is revivable again. That seemed right and
   costs nothing, but it was not specified.
5. **Still open from 05:** the hero mockup still shows the board (prop 2 peeking
   before its act), and the moved session is copy rather than motion. See
   `tmp/handoff-two-props-06-revival.md`. The 04 items on that list are now
   closed by `3f975d6e` — do not re-raise them.
