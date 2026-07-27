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

## THE GOAL: Tend usable for real work

Brian, 2026-07-26: *"I want to get a new session working on a bunch of things we
have on the backlog so this project is usable for work. That requires full
devbox support, so phase 5."*

So the arc below is ordered by that, not by what is most interesting. **Phase 5
is the headline and everything else is either a prerequisite for it or can run
beside it.** The settled decisions are all implementable today with no gate.

### 0. Devbox / daemon homes phase 5 — THE PRIORITY

**Gated on one thing only: Brian starts the box.** `gcloud auth login` if
needed → start the instance → confirm `ssh dev-brian true`. Nothing else in this
document is blocked on anything.

Run `docs/devbox-test-plan.md`'s runbook in order — the **scope contract in §2 of
that plan is law**, and `./scripts/devbox-uninstall.sh` is the off switch:

1. Start the box. 2. Tend → Settings → Remote homes → add `dev-brian` → **Set
up** → wait for healthy. 3. `./scripts/devbox-test-setup.sh` from `tend/`.
4. The test checklist. 5. Uninstall when done.

Then phase 5 proper (`docs/remote-daemon-briefs.md` §Phase 5):

- Migrate `examples/contexts/pr-medics/` to a plain local-execution context
  living in the devbox home's `~/.tend/contexts/` — **delete the `@tend-status`
  relay**; agents use the native capability file.
- `context-builder.ts` prompt: stop offering `sessionExecution kind:"ssh"`;
  describe remote homes instead. Schema support stays for now; removal is a
  later cleanup once nothing uses it.
- Docs + memory.

**Phase 5 grew two items from today's settled decisions — do them here:**

- **Capability provisioning belongs to the execution target** (decision 6). This
  is the one that makes remote *actually* work rather than mostly work: today a
  remote session launch and a remote companion consult both run with **no
  capability**, so anything needing one silently does nothing. A daemon home can
  mint on its own side where an ssh target cannot — which is exactly why
  retiring `kind:"ssh"` and fixing this are the same job.
- **The build fingerprint** (decision 4). `hello` and `/v1/health` carry a build
  id; a protocol failure from a foreign build says "this home runs a different
  Tend build" instead of retrying every 30s forever. Version skew between a
  self-provisioning devbox and the local app is the realistic failure, and right
  now it is indistinguishable from corruption.

Then **board step 4** — the pr-medics fleet board via `board_update`, the
dogfood producer that has been waiting on live verification since 2026-07-17.

### 1. Decisions — SETTLED by Brian 2026-07-26, do not relitigate

All eight are closed. **Tend is unreleased, so backwards compatibility is not a
consideration anywhere below** (Brian, explicitly).

1. **A command id must be a usable tool name, and the daemon enforces it.**
   `defineContextCommand("sync report", …)` fails at declaration, where the
   author is standing — commands exist to become tools, so an id that cannot be
   one is a mistake at the point it is made. Tighten `context-command.ts` to the
   extension's `^[A-Za-z0-9_][A-Za-z0-9_-]{0,63}$`.
   **Known consequence, accepted:** a *collision* with a pi built-in stays
   silent, because the daemon cannot see pi's tool list. Only the unusable-id
   half moves.
2. **A bound `select` starts with nothing selected — everywhere, board and door
   alike — and an author preselects with `value`.** This supersedes the
   `required` flag first considered: unselected becomes the default rather than
   something an author must remember to ask for. Costs one blank leading row
   (no Tend-authored words) and nothing else — **no shipped context authors a
   select today**, so this is free now and never again. Rejected: two components
   split by mount point, because the same list can be handed to `setBoard` and
   `setIntake`, so an author cannot reliably know which surface they are on.
3. **Programmatic transfers keep `data`.** Trusted context code already owns
   launches, cleanup and arrival refusals; typed data riding a transfer into a
   context-owned handler is the general shape. Amend `context-ui-proposal.md` §2
   so the written design matches: programmatic arrivals MAY carry data, and
   handlers tolerate its absence regardless.
4. **Intake decode stays strict, and skew gets named.** A malformed intake still
   rejects the snapshot — consistent with every sibling field, and the only skew
   tripwire the system has. **Land the build fingerprint now** rather than in the
   devbox arc: `hello` and `/v1/health` carry a build id, and a protocol failure
   from a foreign build surfaces as "this home runs a different Tend build" and
   stops the 30-second retry loop that can never converge for that cause.
5. **Redeclaring a companion with a changed definition rotates its
   conversation.** New `basePrompt`/model/capabilities mint a fresh conversation
   id and take effect from the next consult — the mechanism rotation already
   uses at 50. Prior turns drop, correctly: they were answered by a different
   agent.
6. **The remote-capability gap is NOT a companion decision.** Brian: a companion
   should just inherit where the context runs, polymorphically, no questions
   asked — and it already does (`companion.ts:204` takes the same
   `SessionExecutionTarget` a session launch does, through the same
   `remoteLoginCommand`). The one thing that is not polymorphic is **capability
   provisioning**, and that gap is identical for remote *sessions*
   (`interceptSshSessionLaunch` strips it too). So: **provisioning a capability
   is part of what an execution target does** — "run this where the context
   runs" must include "and give it its credentials there." Folded into phase 5,
   which retires `kind:"ssh"` for daemon homes that can mint on their own side.
   Until then a board-granted remote companion is silently inert: **documented,
   not refused** (Brian) — the fix is provisioning, not a warning about absence.
7. **The 50ms reload gets an mtime pre-check AND a configurable interval.** Stat
   first, hash only what moved; and move the interval into
   `StartTendRuntimeOptions` beside `reconcileInterval`. Accepted cost: a write
   preserving both mtime and byte length is no longer detected — say so in the
   tests rather than leaving it implicit.
8. **`tend` becomes a purpose-built surface, and the build error says the
   symbol.** A module exporting the two injected names as *values* and the rest
   as types only; the tsconfig maps `"tend"` at it; **the build plugin's
   synthetic module is generated FROM it**, so the injection list and the type
   surface cannot drift — one statement, not two that agree. Plus pass Bun's
   real "no matching export in `tend` for import X" through `runtime.ts:678`
   instead of flattening it to "context build failed", which fixes every future
   injection gap and not just this one.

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

### 5b. Implement the eight settled decisions

Not gated, not sequenced against each other, and small enough to fan out. Sizes
are rough: **1** id rule (daemon + one test) · **2** select default + `value`
(renderer, ~10 lines, and the vocabulary doc) · **3** doc amendment only ·
**4** build fingerprint — *do it in §0, it is remote work* · **5** companion
rotation on redefinition · **6** *belongs to §0* · **7** mtime pre-check +
`reloadInterval` option · **8** the `tend` surface module + legible build error.

Decisions 4 and 6 live in §0 because they are what make remote usable. The other
six are ordinary local work and a good first fan-out for a fresh session.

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
working repo) and §5 (fake-remote drill, optional). §§0–3 are done.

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
