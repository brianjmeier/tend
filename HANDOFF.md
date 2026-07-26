# Tend handoff — 2026-07-26 (orchestrated session)

Supersedes the handoff of the same date that opened this session. Everything the
first fan-out named is **shipped and merged to local main** (nothing pushed).
Gates at close, run on `main` itself and not just on branches:
**683 bun / 87 cargo / 0 fail**, and `check-types` now runs **three** projects.
Run everything from `tend/`, never the repo root — and use absolute paths: this
shell has a zoxide `cd` shim that hijacked a bare `cd tend` into an unrelated
project once today.

32 commits. The whole queue below item 3 is what is left.

## What shipped

- **P1 — context tool injection.** A context's commands arrive as its sessions'
  own tools. Discovery route was already in; this session added the pi glue,
  then hardened it twice.
- **F5 — arrival intake.** A context can ask a question at its own door.
  `docs/context-ui-proposal.md` P3, all three of Brian's closed decisions
  honoured. Captures: `docs/ui-audit-2026-07-26-arrival-intake/`.
- **P2 — `toolkit.companion`.** A session can keep a companion agent alongside
  it. Consult + dispatch on one serial queue, conversation persistence with
  rotation at 50, bounded transcript, grant-scoped capabilities, home-routed,
  invisible until it fails. Captures: `docs/ui-audit-2026-07-26-companion/`.
- **`examples/` is under a typecheck gate for the first time** — it was invisible
  to tsc. Turning it on surfaced 31 errors, 25 of them test doubles that had
  drifted off the interfaces they stand for.
- **The wire vocabulary is single-sourced.** `src/wire-vocabulary.ts` (imports
  nothing, ratcheted against four evasion shapes), `ui/src/issue-copy.ts` for
  renderer-side safe copy. Two drift bugs fell out of it: a session's fault read
  differently depending which path it arrived by, and **`wireFailure` stored a
  remote daemon's sentence verbatim** — an unvalidated wire string in a local
  error, which is exactly what the hostile decoders exist to prevent, arriving
  through a side door. It derives from the code now. One small forensic loss
  worth knowing: a skewed remote's actual wording used to show up in local logs
  and no longer does. The cheap remedy, if remote-home debugging ever wants it,
  is logging the discarded sentence at the decode site when it mismatches.
  Also fixed in passing: `identity-unavailable` and `artifact-already-exists`
  were **live wire traffic** the renderer rejected, so a real artifact conflict
  surfaced to the user as "invalid response".
- **Nine mechanical simplifications**, zero test files touched.

## Bugs found and fixed (six, none of them the assignment)

1. A context command named `read`/`bash`/`edit` **silently replaced pi's core
   tool** — pi seeds built-ins then `set()`s extension tools over them, and
   `registerTool` never throws. Fixed by consulting `pi.getAllTools()`, which the
   repo's hand-written `PiExtensionApi` had simply omitted.
2. `catchAllCause` **outside** an `Effect.forever` ended the companion worker
   loop instead of protecting the iteration. A defect via `publishModel`'s
   `orDie` killed the worker while `Queue.offer` kept accepting; later consults
   hung forever with no issue line. The consult that *triggers* it succeeds — a
   failure with no first victim.
3. The intake panel compared its document **by object identity**, so any snapshot
   tick closed it mid-typing and discarded the user's answers.
4. `git clone` argv in the Workers provisioner had no `--` before the repository
   path. Reviewers' copy always did. Each fork held a fix the other lacked.
5. The two board compilers disagreed by one — and **`board-parity.test.ts` was
   structurally blind to it**, because `problemsOf` rethrows anything that is not
   a `BoardValidationError` and the size cap throws a plain `Error`.
6. `PathField` attached a native keydown listener in a **passive** effect, so the
   listener lagged the popover by a beat and Tab walked focus out of the field.
   Had been failing ~20% of runs since before this session.

## The pattern worth carrying forward

**Every must-fix was an invisible failure.** Not one was caught by a passing
suite, because a test asserts what someone thought to check and silence is what
they did not.

And the surveys found a name for the underlying habit: **this codebase's fakes
skip the codec.** `createFakeTendClient` never freezes where production freezes
17 times; the readback fakes hand back the object just written where production
does `readFile → JSON.parse → validateRegistry`; the companion runner's test
adapter can never fail where production has three failure paths. Six instances,
six unrelated subsystems, one habit. Tasks 16 and 17 below.

Its sibling: **a claim that a thing is unused, resting on the one channel that
does not consult it.** The six per-directory example tsconfigs looked dead
because `check-types` does not read them — `bun test` does, and deleting them
drops two tests. Only the full-suite run from `tend/` shows it; every scoped run
passes either way.

Third: **three separate tests were named for behavior they do not assert.**
"Replaces daemon-provided issue text with Tend's safe copy" was asserting the
wire text. `companion.test.ts:293` names the missing-binary case and asserts the
wrong code for it, because the fake cannot produce the right one.

## The ordered queue

### 1. Decisions waiting on Brian — nothing below is blocked, but these shape it

1. **Do skipped context commands stay silent?** Errors now reach pi's channel; a
   *skip* is not an error. The daemon accepts command ids the pi extension
   silently drops (`context-command.ts` allows any 1–64 chars; the extension
   requires `^[A-Za-z0-9_][A-Za-z0-9_-]{0,63}$`), so `sync report` is green
   daemon-side and the tool never appears, with nothing anywhere saying why.
2. **A `select` in an intake sends its first option untouched** — at a door that
   decides a move. Pre-existing renderer behavior for bound selects.
3. **Programmatic transfers can carry `data`.** The "agents hand over data via
   typed context commands" boundary is convention now, not structure.
4. **A protocol-violating intake takes the whole home canvas to `unavailable`**
   rather than skipping the question. Matters under remote-home version skew.
5. **A re-declared companion keeps its first `basePrompt`/model until archive.**
6. **A remote companion answers consults but silently cannot write a board** —
   the capability file is local, so a remote consult mints none. Consult
   succeeds, board never changes, "invisible until it fails" never fires because
   nothing fails. Closing it is daemon-homes phase 5.
7. **`reload` runs on a 50ms schedule and re-hashes every context source file
   twenty times a second, forever.** The obvious mtime pre-check is *not*
   behavior-preserving: a write that leaves mtime and length unchanged is
   currently detected. Note `reconcileInterval` is configurable and the reload
   interval is hardcoded.
8. **The `tend` module surface.** The new gate certifies
   `import { ContextCommandError } from "tend"`, which the daemon's build plugin
   then rejects as a bare "context build failed". The mapping offers all of
   `src/index.ts`; the runtime injects two names. Every current example is clean
   (its other `tend` imports are `import type`, erased) — but the lie moved from
   the editor into CI.

### 2. Three bugs, found and verified, not yet fixed  (task 15)

- **Mutation coordinator race** — `session-mutation-coordinator.ts:58-79`. The
  confirm pass runs on `[snapshot]` and skips anything not `awaiting-snapshot`,
  but `run()` sets `pending` synchronously and flips only when the RPC resolves.
  A confirming snapshot that beats the RPC leaves `locks.current` set: the card
  sits in its destination, labelled "Session move in progress", undraggable. All
  five coordinator tests resolve the RPC first.
- **Remote homes dropped** — `tauri-client.ts:729-731`. `remoteContexts` is built
  then discarded when the local snapshot is undefined, while `entityHome` is
  already populated, so mutations route to `ssh:devbox` for sessions the UI
  cannot show. Confirm permanence during implementation.
- **`moveWindow` lacks the no-op guard** both its siblings have, each with a
  comment saying why — `AttachmentWindowManager.tsx:334-358`. Zero tests.

### 3. Make the fakes stop skipping the codec  (task 16)

Cheapest first: `zellij.test.ts:134`'s pane fixture is `terminal_1`/`terminal_3`,
both single-digit, so a lexicographic sort gives the same answer as production's
numeric one — a regression routes input to the wrong pane, exits 0, suite green.
**Two literals: `terminal_2`/`terminal_10`.** Then freeze the fake
(`client.ts:447`), and the `expectFrozen` helper — `model.test.ts:15-31` asserts
only `Object.isFrozen(x?.issue)`, and `Object.isFrozen(undefined) === true`.

### 4. Harden `companion.ts`'s error channel  (task 17)

The test adapter can never fail, so none of the three production failure paths is
reachable. Likely defect inside it: an **out-of-band** failure — spawn, mkdir, or
the 90-second timeout — abandons the consult on the first attempt and never tries
the fallback model, where an in-band model error correctly does. A model that
hangs is exactly when you want the fallback. Decide, then pin.

### 5. Guard the cross-language wire contracts  (task 18)

The precise sentence, after two rounds of verification at the Rust source:
**the shell knows no schema except the health probe's status-issue pairs
(load-bearing) and the attachment sentence (currently inert).**

- **Load-bearing.** `daemon.rs:160-196` `has_valid_health_identity` matches
  `(code, message)` **pairs** — the pairing is enforced, not merely presence, and
  the `mismatched_safe_message` fixture (~:403) feeds it the right code with the
  wrong sentence and asserts *invalid*. Reword TS-side and the shell stops
  recognising an unavailable-but-alive daemon; nothing TS-side points at it.
- **Currently inert.** `attachment.rs:15` owns `ATTACHMENT_UNAVAILABLE_MESSAGE`
  (Rust produces, TS consumes at `tauri-client.ts:269`, typed literally at
  `client.ts:28`) — but both branches of that guard return the same
  `attachmentFailure()`, so drift has no runtime effect **today**. The contract
  is real and one refactor away from mattering.
- `uds.rs` and `canvas_stream.rs` genuinely are schema-free — their `matches!`
  are io-error kinds and URI bytes. Do not soften them.

Single-sourcing **raised** this risk: rewording used to mean touching 3–5 files,
and that friction was the only thing likely to surface the Rust copy.

### 6. Board Agent pattern package

Base prompt + skills + an example context wiring a per-session board companion.
**Blocked on a real gap the survey found:** `companion` lives on `ContextToolkit`
only, so a context *command* (whose toolkit is `TendToolkit`) cannot reach one,
and no companion types are exported from `src/index.ts` — an author can call it
but cannot name its types or discriminate `CompanionError.code`. The seam shipped
without its doorway. Small fix; do it with this.

### 7. Context Builder guidance

Teach it the pattern using the shipped skills. It guides; it never improvises
base prompts. Content work, deliberately last.

### 8. Remaining local test plan

`docs/local-test-plan.md` §4 (codex rehearsal on a scratch clone — never the
working repo) and §5 (fake-remote drill, optional).

### 9. Devbox arc — gated on Brian (`gcloud auth login` + start dev-brian)

`docs/devbox-test-plan.md` → daemon-homes phase 5 (retire `kind:"ssh"`, migrate
pr-medics off the `@tend-status` relay) → board step 4. The scope contract in the
plan is binding; the uninstaller is the off switch.

## Known-ugly, deliberate

- **The structured interaction-delivery rail is NOT built**, on purpose. The
  finding that decides it: the typed `[Tend artifact interaction]` line does two
  jobs — it carries the payload *and* wakes the agent. A queue plus a drain route
  replaces the first cleanly and does not touch the second, because nothing in
  pi's extension surface appends to a live conversation or starts a turn from
  outside one. So the first question is "can pi be woken out-of-band at all",
  and if it cannot, the honest outcome is the typed line *shrinks to a nudge*.
  Four steps in `docs/context-tools-and-companions.md` §6.1.
- Two ungoverned example forks with no ratchet: `pr-fleet`/`pr-medics` and the
  workspaces pair. Both have the pi profile's *justification* and none of its
  *governance*.
- `daemon.test.ts` imports the wire client from `examples/profiles/` — a core
  gate depending on a userland file authors are told to copy and edit.
- Live-config drift: `~/.config/tend/{contexts,profiles}` are copies of
  `examples/`. Still undecided: symlinks, or a deliberate copy-step.

## Gotchas that cost real time

- **zellij silently drops unaddressed input on unwatched sessions (exit 0).**
  `sendInput` is pane-addressed; never trust an unaddressed write.
- **The zoxide `cd` shim** hijacks bare relative `cd`. Absolute paths only.
- A concurrent agent writing files mid-run produces "N fail" that vanishes on
  re-run — the same shape as test contention, different cause. Isolate by
  directory before believing it.
- `cargo test` needs `bun run build:sidecar` first, or the build script fails on
  a missing sidecar binary. A prerequisite, not a failure.
- The daemon outlives the GUI and the shell adopts any protocol-v1 daemon: TERM
  the old daemon at every install or new routes are silently missing.
