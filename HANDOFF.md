# Tend handoff — 2026-07-26

Work the queue in order. **Every item states what "done" means** — no item is
finished on judgement, and none is gated: the devbox is started.

Gates, run from `tend/` (never the repo root, and use absolute paths — a zoxide
`cd` shim hijacks bare relative `cd`): **683 bun / 87 cargo / 0 fail**,
`bun run check-types` covers **three** projects. Local main, nothing pushed.

## How to work this

The strategy that produced today's 36 commits, and which Brian wants kept:

- **Orchestrate, don't implement.** Lead spreads work across subagents and
  integrates. **Opus implements, Fable reviews** — the split is by role, not by
  who is driving.
- **Every branch gets an independent review before it merges.** Reviewers re-run
  the gates themselves rather than trusting the report. That never caught a liar;
  what it caught was law sweeps, ratchet checks, and revert experiments nobody
  would have run otherwise.
- **Give independent workstreams their own git worktree**, symlink
  `tend/node_modules`, and point `CARGO_TARGET_DIR` at the main clone's warm
  target. Use `git merge-tree --write-tree` to learn conflict shape *before*
  choosing merge order.
- **Close with a simplification + `improve-codebase-architecture` pass**, and let
  **the agents pick the modules and seams** — not Brian, not the lead. Today that
  produced two independent convergences, two convergent *refusals* worth as much,
  and four real bugs nobody was looking for.
- **UI is not done without captures.** Light and dark at 2160×1350 from
  `ui/visual.html`, filed under `docs/ui-audit-<date>-<topic>/` with a README —
  and read the PNGs back yourself. That is how Brian signs off.

## What shipped today

P1 context tool injection · F5 arrival intake (`docs/ui-audit-2026-07-26-arrival-intake/`)
· P2 `toolkit.companion` (`docs/ui-audit-2026-07-26-companion/`) · `examples/`
under a typecheck gate for the first time (31 errors, 25 of them drifted test
doubles) · the wire vocabulary single-sourced in `src/wire-vocabulary.ts` ·
nine mechanical simplifications with zero test files touched.

## Six bugs fixed, none of them the assignment

Kept in full because the mechanisms recur — each is a class, not an incident.

**1. A context command could silently replace pi's core tools.**
`registerTool` is a Map write (`loader.js:138`) that never throws, and
`_refreshToolRegistry` seeds the registry with pi's built-ins then `set()`s
extension tools over them. So a context command named `read` did not collide with
pi's read tool — it *replaced* it for the whole session, and the agent silently
lost the ability to read a file. The guard could not see it because the profile's
**hand-written** `PiExtensionApi` had simply omitted `getAllTools()` — a
capability pi has, invisible because nobody wrote it down. Fixed by consulting
`pi.getAllTools?.() ?? []`, declared *optional* so a harness that cannot
enumerate degrades to the narrower guard instead of breaking.

**2. The companion worker could die and strand its queue forever.**
`companion.ts` had `Effect.forkDaemon(Effect.forever(take→serve).pipe(catchAllCause(…)))`
— the `catchAllCause` **outside** the `forever`, so it ended the loop instead of
protecting the iteration. Reachable: `serve` yields `onOutcome` → `publishModel`
(`runtime.ts:1298-1305`) → `artifactService.inspectSession(...).pipe(Effect.orDie)`,
and `artifact-store-unavailable` is a real error `orDie` turns into a defect. The
dead worker stayed in the `workers` map, `Queue.offer` kept accepting, and every
later `consult` blocked on `Deferred.await` — the 90s timeout is per-subprocess,
not await-side. **The consult that triggers it succeeds**, because `serve` settles
its deferred before calling `onOutcome`: a failure with no first victim. Fixed by
moving `catchAllCause` inside the loop (re-raising on `Cause.isInterruptedOnly`),
plus an `ensuring` that removes the map entry — guarded by queue identity so it
cannot delete a successor — and fails whatever queued behind it.

**3. The intake panel closed mid-typing and discarded the user's answers.**
`App.tsx` kept the panel only while `context.intake?.document ===
intakeSurface.document` — **object identity**. But `decodeSnapshot` rebuilds a
fresh object graph on every publish with no structural sharing, and snapshots
republish whenever any session's `activity` or `agentStatus` changes
(`model.ts:325-330`). So any agent anywhere printing a line closed an open door
and threw away what the user had typed. **No test could have caught it:**
`createFakeTendClient` republishes via spread and reuses untouched context
objects *by reference*, so the fake is strictly more stable than the decoder it
stands for. Fixed by comparing `revision` — **and** by deduping
structurally-equal documents in `createContextIntakeState.replace`, because
otherwise a watcher polling `setIntake` (the proposal's own recommended pattern
for refreshing a `select`'s options) still closes the panel on every tick.

**4. A repository path starting with `-` parsed as a `git clone` flag.**
`worker-workspaces.ts` passed `repositoryPath` into argv with no `--` ahead of
it. The Reviewers provisioner — the same clone, forked and edited separately —
always had the guard. **Each copy held a fix the other lacked:** Workers skips
LFS smudging, Reviewers guards the argv. Two files with a shared ancestor and no
ratchet between them.

**5. The two board compilers disagreed, and the ratchet was structurally blind.**
Core: `compiled.length >= maximumComponents`. Profile: `compiled.length + 1 >=
MAX_BOARD_COMPONENTS`. At n=512 core accepted and the profile rejected — while
its message claimed "at most 512" — with two different sentences at n=513, so an
agent reading the refusal could not tell which copy spoke. `board-parity.test.ts`
could not see it: `problemsOf` catches only `BoardValidationError` and **rethrows
everything else**, and the size cap throws a plain `Error`, so a case added to
the battery would have been rethrown rather than compared. Fixed the boundary and
the wording, then added `rejectionOf` beside `problemsOf` — it compares the
refusal **channel** as well as the content, which is what makes the axis
reachable at all.

**6. `PathField` lost focus out of the field on Tab, ~20% of the time.**
It registers a **native** keydown listener (React's delegated keydown never
reaches an input under happy-dom, and Escape must stop before the dialog's window
handler). That listener closes over `open`/`options`/`activeIndex` from the render
that attached it — and it was attached by a **passive** effect, which React
schedules *after* the commit rather than running *with* it. So there is a beat
where the popover is on screen and the listener still believes it is closed:
every key falls through, and Tab, which the field means to swallow, walks focus
out instead of completing. `useLayoutEffect` closes the beat — DOM and listener
change together. Had been failing since before this session.

## Three lessons, each found in several unrelated places

1. **The fakes skip the codec.** `createFakeTendClient` never freezes where
   production freezes 17×; readback fakes hand back the object just written; the
   companion runner's test adapter *cannot fail* where production has three
   failure paths. A fake kinder than production is a blind spot with a green
   checkmark.
2. **A claim that something is unused, resting on the one channel that doesn't
   consult it.** Six example tsconfigs looked dead to `check-types` and are
   load-bearing for `bun test`. Verify by removal, not by reading.
3. **A test name is a claim nothing checks.** Three tests were named for
   behavior they don't assert.

Every must-fix this session was an **invisible failure** — none was caught by a
passing suite, because a test asserts what someone thought to check.

## The queue

### 0. Devbox / daemon homes phase 5

**Done when:** `docs/devbox-test-plan.md`'s test checklist passes end to end
against a live `dev-brian`; `examples/contexts/pr-medics/` runs from the devbox
home's `~/.tend/contexts/` with **no `@tend-status` relay in the tree**;
`context-builder.ts` no longer offers `sessionExecution kind:"ssh"`; a remote
companion with `capabilities: ["board"]` writes a board that appears in the UI;
a daemon on a foreign build reports a named skew issue rather than a repeating
protocol failure; and the pr-medics fleet board renders from `board_update`.
Then `./scripts/devbox-uninstall.sh` leaves the box as it was found.

Run `docs/devbox-test-plan.md`'s runbook in order. **Its §2 scope contract is
law**; `./scripts/devbox-uninstall.sh` is the off switch.

Settings → Remote homes → add `dev-brian` → **Set up** → wait for healthy, then
`./scripts/devbox-test-setup.sh` from `tend/`, then the test checklist.

Phase 5 proper (`docs/remote-daemon-briefs.md` §Phase 5):

- Migrate `examples/contexts/pr-medics/` to a plain local-execution context in
  the devbox home's `~/.tend/contexts/` — **delete the `@tend-status` relay**;
  agents use the native capability file.
- `context-builder.ts`: stop offering `sessionExecution kind:"ssh"`; describe
  remote homes instead. Schema support stays; removal is a later cleanup.
- **Capability provisioning belongs to the execution target** (decision 6). The
  item that makes remote *actually* work: today a remote session launch **and** a
  remote companion consult both run with **no capability**, so anything needing
  one silently does nothing. A daemon home mints on its own side where an ssh
  target cannot — which is why retiring `kind:"ssh"` and fixing this are one job.
- **Build fingerprint** (decision 4). `hello` + `/v1/health` carry a build id; a
  protocol failure from a foreign build says "this home runs a different Tend
  build" instead of retrying every 30s forever. Skew is currently
  indistinguishable from corruption.
- Then **board step 4** — the pr-medics fleet board via `board_update`, waiting
  on live verification since 2026-07-17.

### 1. Decisions — SETTLED by Brian 2026-07-26, do not relitigate

**Tend is unreleased, so nothing below is constrained by compatibility.**

1. **A command id must be a usable tool name, and the daemon enforces it.**
   Tighten `context-command.ts` to `^[A-Za-z0-9_][A-Za-z0-9_-]{0,63}$` so
   `defineContextCommand("sync report", …)` fails at declaration. *Accepted
   consequence:* a collision with a pi built-in stays silent — the daemon cannot
   see pi's tool list.
2. **A bound `select` starts unselected everywhere**, board and door alike; an
   author preselects with `value`. Supersedes the `required` flag first
   considered. Free now and never again — no shipped context authors a select.
   *Rejected:* two components split by mount point, since one list can go to both
   `setBoard` and `setIntake`.
3. **Programmatic transfers keep `data`.** Amend `context-ui-proposal.md` §2 so
   the doc matches: programmatic arrivals MAY carry data; handlers tolerate its
   absence regardless.
4. **Intake decode stays strict, and skew gets named** — the fingerprint, in §0.
5. **Redeclaring a companion with a changed definition rotates its
   conversation** — the mechanism rotation already uses at 50. Prior turns drop,
   correctly: a different agent answered them.
6. **Capability provisioning is the execution target's job** — in §0. A companion
   already inherits where its context runs (`companion.ts:204`); only the
   credential doesn't travel, and that is equally true of remote sessions. Until
   §0 lands, a board-granted remote companion is silently inert: **documented,
   not refused** — the fix is provisioning, not a warning about absence.
7. **50ms reload gets an mtime pre-check AND a configurable interval** beside
   `reconcileInterval`. Accepted: a write preserving mtime *and* byte length is
   no longer detected — say so in the tests.
8. **`tend` becomes a purpose-built surface.** A module exporting the two
   injected names as *values* and the rest as types only; the tsconfig maps
   `"tend"` at it; **the build plugin's synthetic module is generated FROM it**,
   so the injection list and the type surface cannot drift. Plus pass Bun's real
   "no matching export" through `runtime.ts:678` instead of flattening it to
   "context build failed".

### 2. Implement decisions 1, 2, 3, 5, 7, 8

**Done when:** each has a test that fails against the current code and passes
after — `defineContextCommand("sync report")` rejected at declaration; a bound
`select` submits nothing until chosen and honours `value`; §2 of
`context-ui-proposal.md` matches the code; a companion redeclared with a changed
`basePrompt` runs the new one on its next consult; `reloadInterval` is an option
and an unchanged tree does no hashing; `import { ContextCommandError } from
"tend"` fails `check-types` naming the symbol.

Ungated, unsequenced, small — a good first fan-out. (4 and 6 live in §0.)

### 3. Three verified bugs  (task 15)

**Done when:** each has a test that reproduces it against current code before the
fix. All three are currently untested in the failing direction.

- **Mutation coordinator race** — `session-mutation-coordinator.ts:58-79`. A
  confirming snapshot that beats the RPC leaves `locks.current` set: the card
  sits in its destination, labelled "Session move in progress", undraggable. All
  five coordinator tests resolve the RPC first. Fix: `mutations` in the deps.
- **Remote homes dropped** — `tauri-client.ts:729-731`. `remoteContexts` built
  then discarded when the local snapshot is undefined, while `entityHome` is
  already populated. Confirm permanence during implementation.
- **`moveWindow` lacks the no-op guard** both siblings have, each with a comment
  saying why — `AttachmentWindowManager.tsx:334-358`. Zero tests.

### 4. Make the fakes stop skipping the codec  (task 16)

**Done when:** `zellij.test.ts` fails if the pane sort is changed to `.sort()`;
`createFakeTendClient` freezes and rebuilds, and `App.test.tsx:70`'s
"without mutating its snapshot" would fail if the canvas mutated one; and
`expectFrozen` rejects `undefined` at all six call sites.

Cheapest first: `zellij.test.ts:134`'s pane fixture is `terminal_1`/`terminal_3`,
both single-digit, so lexicographic sorting gives production's numeric answer —
a regression routes input to the wrong pane, exits 0, suite green. **Two
literals: `terminal_2`/`terminal_10`.** Then freeze the fake (`client.ts:447`),
and an `expectFrozen` helper — `model.test.ts:15-31` asserts only
`Object.isFrozen(x?.issue)`, and `Object.isFrozen(undefined) === true`.

### 5. Harden `companion.ts`'s error channel  (task 17)

**Done when:** a runner that fails produces `companion-unavailable` under test;
`companion.test.ts:293` asserts the code production actually raises; the service
`timeout` is exercised by a test that fails if `Effect.timeout` is deleted; and
the fallback-on-timeout question is decided and pinned either way.

The test adapter can never fail, so no production failure path is reachable.
Likely defect inside it: an out-of-band failure — spawn, mkdir, or the 90s
timeout — abandons the consult on the first attempt and never tries the fallback
model, where an in-band model error correctly does. Decide, then pin.

### 6. Guard the cross-language wire contracts  (task 18)

**Done when:** rewording a daemon-status sentence in `wire-vocabulary.ts` makes
something red that names `daemon.rs`, and rewording `ATTACHMENT_UNAVAILABLE_MESSAGE`
in `attachment.rs` makes something red that names the TS side.

The precise claim: **the shell knows no schema except the health probe's
status-issue pairs (load-bearing) and the attachment sentence (currently
inert).** `daemon.rs:160-196` matches `(code, message)` *pairs*; `attachment.rs`
owns its sentence in the other direction. `uds.rs`/`canvas_stream.rs` genuinely
are schema-free — don't soften them. Single-sourcing **raised** this risk.

### 7. Board Agent pattern package

**Done when:** a context command can reach a companion (`TendToolkit`), companion
types are exported from `src/index.ts`, and an example context ships a working
per-session board companion an author can copy.

Base prompt + skills + an example context. **Blocked on a real gap:** `companion`
lives on `ContextToolkit` only, so a context *command* (whose toolkit is
`TendToolkit`) cannot reach one, and no companion types are exported from
`src/index.ts`. The seam shipped without its doorway. Small fix; do it here.

### 8. Context Builder guidance, then local test plan §4–5

It guides; it never improvises base prompts. Then `docs/local-test-plan.md` §4
(codex rehearsal on a scratch clone — never the working repo) and §5.

## Known-ugly, deliberate

- **The structured interaction-delivery rail is NOT built, on purpose.** The
  typed `[Tend artifact interaction]` line does two jobs — carries the payload
  *and* wakes the agent. A queue plus a drain route replaces the first cleanly
  and not the second, because nothing in pi's extension surface starts a turn
  from outside one. So the first question is "can pi be woken out-of-band at
  all", and if not, the honest outcome is the typed line *shrinks to a nudge*.
  Four steps in `docs/context-tools-and-companions.md` §6.1.
- Two ungoverned example forks with no ratchet (`pr-fleet`/`pr-medics`, and the
  workspaces pair) — the pi profile's *justification* without its *governance*.
- `daemon.test.ts` imports the wire client from `examples/profiles/` — a core
  gate depending on a userland file authors are told to copy.
- Live-config drift: `~/.config/tend/{contexts,profiles}` are copies of
  `examples/`. Undecided: symlinks, or a deliberate copy step.

## Gotchas that cost real time

- **zellij silently drops unaddressed input on unwatched sessions (exit 0).**
  `sendInput` is pane-addressed; never trust an unaddressed write.
- **The zoxide `cd` shim** hijacks bare relative `cd`. Absolute paths only.
- A concurrent agent writing files mid-run produces "N fail" that vanishes on
  re-run — test-contention's shape, a different cause. Isolate by directory.
- `cargo test` needs `bun run build:sidecar` first, or the build script fails on
  a missing sidecar binary. A prerequisite, not a failure.
- The daemon outlives the GUI and the shell adopts any protocol-v1 daemon: TERM
  the old daemon at every install or new routes are silently missing.
- An agent going idle without reporting may have written its report as plain text
  instead of sending it — **read `git log` before asking again.**
