# Tend architecture

*What is built, how it fits together, and where to change it. The product
law lives in [`rebuild-plan.md`](rebuild-plan.md); this file explains the
shipped shape. Vocabulary (context, region, session, card, draw, verb,
frame, machine, terminal) is defined once in the plan's glossary and used
here without redefinition.*

## 1. The law and the five layers

**Tend is a library; the daemon hosts what you define with it.** A user
writes a workflow as trusted TypeScript — a *context* — and Tend renders
it. Tend core interprets nothing it is handed: what counts as a worker, a
PR, or a review is context code's business. Every power Tend has is one of
ten verbs on one SDK (`draw`, and `sessions.{spawn,kill,revive,move,draw,
archive,restore,rename,send}`), held identically by context code, by agents
inside sessions, and by the user through the app — callers differ only in
scope, enforced by identity. Beside the verbs the handle carries two reads
that change nothing — `sessions.messages` and `sessions.await`, the mail
reads — and an agent's tools and the app's affordances are derived
mechanically from the one descriptor catalogue holding both halves, each
entry stamped `kind: "verb"` or `kind: "read"`.

Six responsibility and process layers:

| Layer | Where | Language | Owns |
|---|---|---|---|
| Trusted context code | inside the daemon | author's TypeScript | the workflow: loops, actions, arrivals, draws |
| Daemon (`src/`) | one long-lived process per machine | TypeScript (Bun), Effect only internally | state document, wire, hosting, sessions, remote machines, the phone gateway and the home end of the seal |
| Native shell (`src-tauri/`) | the app process | Rust | window, PTY attachment, settings, daemon lifecycle, the UDS bridge |
| Phone shell (`launcher/`) | the phone app process | Rust | the seal's phone end, the line keeper, the local door the page fetches through (§10) |
| Renderer (`ui/`) | the app's webview, and the phone's | React | pixels from plain view models; ephemeral state only |
| Program adapters | inside each session | shipped source | registering the derived tools in the agent |

Context code is *installed and trusted by the user* — the security boundary
is not around it. The hardening (exact decoders, allowlists, owner-private
files) is against accidents, drift, and the local multi-user surface, not
against the author.

`src/sidecar-entry.ts` is the packaged executable router. Its ordinary mode
loads the long-lived `src/daemon-sidecar.ts`; its other mode runs the
short-lived discovery worker described below. The reading and hosting custody
roles are detailed in §6.

## 2. Modules, seams, and sources of truth

The modules below are deep where a small interface provides leverage to many
callers and keeps implementation knowledge local. Their seams mark where an
adapter can vary; they are not themselves a measure of depth.

### The state document and its one writer

- `src/state-document.ts` — the document shape (`revision`, `contexts`,
  `archived`, `invocations`, `retainedInvocations`) and its public
  projection `projectSnapshot`. Each context's `updatedRevision` is the
  owning writer revision of its last serialized public change;
  `sameVisibleContext` compares that projection canonically, ignoring the
  stamp itself, object prototypes, and JSON object-key insertion order.
  `SessionRecord` keeps what the wire never
  sees: the recorded `launch`, the session `token`, the
  `terminalSessionId`, the durable `mail` mailbox (its own monotonic
  `revision`, retained `bytes`, and message bodies), and the
  `lifecycleOwner` recorded at spawn when the spawning context declares a
  `sessionLifecycle` section. Both are optional exactly like
  `updatedRevision`, so documents written before them decode unchanged; the
  wire's sessions carry only the `mail: {revision, count}` summary
  `projectSnapshot` derives, never a body or an owner.
  `frameOf` derives the standing frame from active
  conditions in the pinned `FRAME_KINDS` order. `decodeStateDocument` is a
  hostile exact-key decoder — an invalid file refuses boot loudly rather
  than starting empty.
- `src/state-writer.ts` — the deep module at the durable-mutation seam.
  Modules that own asynchronous effects (terminal calls, remote calls,
  teardown) perform those effects outside the writer; every accepted document
  change from every caller eventually enters as a synchronous pure update
  function applied by this one serialized writer. The writer bumps the
  revision, stamps only contexts whose public projection changed,
  deep-freezes the result, persists whole-file via temp-write +
  `rename`, and only then resolves — *a verb's promise resolves on accept, not
  on render*. Monotonic revisions, immutable snapshots, and last-write-wins
  draw slots all fall out of this one rule.
- `src/snapshot-merge.ts` — the reading daemon's merged canvas: the local
  snapshot plus each machine's last-good remote snapshot, renumbered on the
  reader's own revision counter. It extends the local writer clock and
  re-mints every later visible local or remote context change onto that one
  comparable clock; raw remote revision magnitudes never escape. A remote
  context's first observation is a neutral revision-0 baseline, not invented
  activity. Also the home of cross-machine ambiguity
  (`contextIsAmbiguous`, `sessionIsAmbiguous`) and the `reconnecting` /
  `provisioning` machine states.

**Per-daemon sources of truth.** Each daemon owns state beneath
`dirname(socketPath)`: the reading daemon normally uses the app's local-data
directory, while a provisioned daemon uses its private remote daemon root. The
reading daemon's merged local-plus-remote canvas is in-memory state for that
process; it is not written into its local state document. Therefore a reading
daemon restart restores local recency but truthfully re-baselines first remote
observations; preserving remote history would require a separate durable
reader-owned ledger.

| File | Truth it holds |
|---|---|
| `state-document.json` | that daemon's own hosted canvas: contexts, sessions (launch + token + terminal id + mailbox + lifecycle owner), draws, conditions, archive, invocation store |
| `remote-context-ownership-v1.json` | the reading daemon's durable SSH declarations, including pending/unconfirmed ownership and confirmed activations (§6) |
| `hosted-staging/` + promoted trees | context source this hosting daemon was handed |
| `program-adapters-v1/` | the materialized pi shim + extension (§5) |
| `files/` | private machine-local attachment snapshots, leases, and durable session claims |
| `tend.sock` / `tend.sock.lock` | the wire and the pid lock the next daemon retires this one through |

Settings are the shell's truth (`settings.rs`, `settings.json` in the app
config dir), never the daemon's. `contextOrder` is `recent` by default and is
omitted at that default for downgrade compatibility; `directory` is the
explicit alternative.

### The wire

`src/daemon-server.ts` serves HTTP framing — not REST — over the unix
socket: `GET /v1/health`, `GET /v1/board/stream` (NDJSON: `hello` with
build identity and optional deployment generation, `status`, then coalesced
snapshots, every line in the
`{protocolVersion, daemonInstanceId, streamId, sequence, type}` envelope),
`GET /v1/views/<contextId>/<fingerprint>` (immutable view bundles), and
`POST /v1/rpc/<name>` for everything else. The procedure namespace mirrors
the SDK: the ten verbs — `sessions.send` among them —
`actions.<contextId>.<action>`, the reads (`tools`, `sessions.attach`,
`sessions.archived`, and the mail reads `sessions.messages` /
`sessions.await`), and the daemon-to-daemon hosting procedures
(`host.sync`, `host.activate`, `host.reload`).
The user-only `machines.upload` and `machines.discard` infrastructure calls
address a machine rather than a session. The machine strategy executes them
in process for local contexts or forwards them to the owning SSH daemon.

The stream and every read are open to socket holders — the socket is
user-private — with mail the one deliberate exception: a call carrying a
session credential reads only that session's own inbox, and naming another
is refused. That is not secrecy against the user, who holds the socket; it
is the guarantee that an agent never reads as someone else. Authorship on
`sessions.send` is stamped from the same verified credential and never from
the body. `ProcedureExecutionContext` is what carries that: the resolved
`caller` (user or agent, with its session and context) and the caller's
`AbortSignal`, so a bounded `sessions.await` ends when its request does
rather than outliving it.

Three identities deliberately answer different questions. `protocolVersion`
says only that the wire envelope has a compatible shape. `TEND_BUILD_ID` in
[`src/wire-vocabulary.ts`](../src/wire-vocabulary.ts) identifies the Tend
product build carried by health and `hello`; today it is pinned to the app
version, so it detects version skew but cannot distinguish two rebuilds of the
same version. An optional `artifactGeneration` identifies the exact Linux
runtime-and-daemon-bundle pair deployed on a remote host. Local daemons omit
it. Remote daemons capture it from their active manifest once at startup and
reuse it on health and `hello`. Generation is private deployment identity, not
a second product version or a public SDK concept (§6).

Canvas streams are intentionally quiet between committed revisions. The
private Unix-domain HTTP server therefore disables its server-wide idle
timeout; otherwise Bun can destroy a healthy raw stream before its next
snapshot. Explicit shutdown still force-closes every accepted connection, and
the native stream pump remains responsible for reconnecting after a real exit.

The invocation store lives *in the state document*: every call may carry an
`invocationId`; the daemon persists the answer before the caller hears it,
replays errors exactly like results, dedupes in-flight duplicates, and
keeps the newest 512 ordinary answers plus every retained one. Stored
identity is a tagged tuple — user and agent namespaces are disjoint, and
the agent tuple carries a token digest, never the raw credential. Store
infrastructure failure is a transport-ambiguous 500, never a refusal.

`src/procedures.ts` builds the verb arms exhaustively over
`TEND_TOOL_DEFINITIONS` (`satisfies Record<TendVerbName, Procedure>` — a
new verb that misses a procedure arm fails to compile), and
`makeActionProcedureResolver` resolves the live `actions.*` namespace at
call time. `src/daemon-channel-client.ts` is the strict client the reading
daemon uses to speak to another daemon's socket; it requires the local
`buildId` and validates the optional generation's strict shape on `hello`.

### The authoring surface

`src/tend/index.ts` is the whole author contract: `defineContext`,
`local()` / `ssh()`, the `Tend` interface, and the public `Terminal` /
`Machine` seams. Two load-bearing derivations keep the "one list read
twice" promise:

- `TendToolName` is a mapped type over the `Tend` interface itself
  (`manage` excluded as lifecycle-only), split into `TendReadName` and
  `TendVerbName`; `TEND_TOOL_DEFINITIONS` (the twelve descriptors — ten
  verbs, two reads — whose schemas are served to agents and the app) is
  pinned equal to it by test and by *four* compile-time assertions, one per
  direction per kind. A missing entry, a read filed as a verb, or a verb
  filed as a read all fail to compile here rather than at a caller's
  expense.
- An action's declared `input` (in `src/tend/action-schema.ts`'s JSON
  Schema subset) is simultaneously the runtime validator, the TypeScript
  type of `run`'s `input`, and the tool schema adapters serve.

**An action knows its caller.** `run`'s `ctx` is `ActionProps` — the
ordinary context props plus `caller`, an `ActionCaller` of `{kind: "user"}`
or `{kind: "agent", sessionId}` resolved in `context-hosting.ts` from the
credential the wire verified, never from input. `access: "user"` keeps an
action with the user; absent or `"context"` serves it to that context's
agents; `"all"` deliberately publishes it to agents in other contexts on
the same daemon. A user-only action is omitted from every agent's served
tool list *and* refused at the daemon boundary when a session credential
calls it — the omission is presentation, the refusal is the boundary.

**`sessionLifecycle` is the fourth optional section**, beside `loop`,
`actions`, and `arrival`: a required `remove(tend, event, ctx)` and an
optional `restore(tend, session, ctx)`, validated by `defineContext` like
every other key. When a context declares it, spawn records one narrow core
fact on the session — `lifecycleOwner: {contextId}`. It is a durable
dispatch address, not authored metadata: it rides the live and the archived
record, survives daemon restart, and never changes on move, so archive,
kill, and restore can still reach the code that owns the session's external
resources.

`tend.manage` (backed by `src/managed-work.ts`) is public lifecycle
machinery — not a verb, not a catalogue entry, not a wire procedure: work
registered synchronously against the
current activation has teardown invoked exactly once when the result settles
or the activation is replaced, removed, or shut down. Tend awaits that teardown
for at most five seconds; a timed-out teardown may continue outside the wait.
If a fulfilled operation's teardown fails or times out, `manage` rejects with
the generic speakable teardown error. If the result already rejected or the
activation was retired, that primary error remains and cleanup produces only a
sanitized secondary diagnostic. `manage` never crosses the wire and never
becomes a tool.

`src/tend-handle.ts` implements the handle per activation. `toJsonPaint`
is the single JSON-serializability gate for every draw — it refuses with a
speakable path to the offending value. `MutationLease` is how a retired
activation's stale closures are fenced from writing through old handles.

### Hosting: discovery → build → activation → supervision

- `src/context-discovery.ts` — walks the contexts root one level deep and
  fingerprints each directory twice: the *whole* tree (any change) and the
  *activation* graph (the entry's actual Bun-resolved import graph — a
  view-only change rebundles without reactivating). Also collects the
  bounded transfer snapshot for remote sync (4,096 files / 64 MiB,
  external links carried beside their logical anchors).
- `src/context-discovery-worker-{client,entry,protocol}.ts` — the resource
  boundary around those resolver-graph scans. Bun 1.3.5 retains substantial
  native bundler memory after repeated graph builds in a long-lived process,
  so each hosting poll fingerprints its complete, stably ordered directory
  list in one disposable sidecar process; a remote transfer snapshot gets one
  disposable process of its own. Request and response files live in a private
  temporary directory, responses are bounded, and the parent revalidates and
  freezes the result. This is deliberately neither a concurrency mechanism nor
  a semantic cache: every required byte is still inspected on every pass.
- `src/context-build.ts` — bundles and evaluates `tend.context.ts` with
  the daemon's own `tend` / `tend/terminals` modules synthesized in (no
  install step exists; the compiler identity is shared, so `defineContext`
  in author code *is* the daemon's), then re-validates the export through
  `defineContext` itself. 30 s evaluation timeout.
- `src/context-hosting.ts` — the reconciler and the largest hosting
  module: activations, hot reload (a failed reload keeps the last working
  version and wears `reload-failing`), duplicate-id arbitration,
  `context-unavailable` for removed contexts with retained sessions, the
  per-version view store, action invocation, and the delegation seam to
  remote machines. It owns exactly three frame kinds; every other kind has
  exactly one owner elsewhere.
- `src/loop-host.ts` — one-shot timer chains (a loop never overlaps
  itself), failure backoff (2×, 4×… capped at max(5 min, `every`)),
  `loop-failing` narration. Also home of the injected-clock seam
  (`Timers`) the rest of the daemon reuses.
- `src/condition-narration.ts` — the one way any module speaks on a frame:
  replace exactly your own kind, write nothing when unchanged. Per-kind
  ownership holds by construction.

### Sessions

`src/session-host.ts` owns every terminal process Tend creates, reached
only through the public `Terminal` interface. Its custody law: the daemon
owns a spawn/revive operation until the session fact is durably committed;
the persistence hook detaches accepted operations before publication (so
accepted sessions survive daemon shutdown); refusal, timeout, or shutdown
retires still-owned operations, and a revealed process identity joins an
orphan ledger for bounded retry and one final shutdown reconciliation. The
alive-poll (2 s) flips `alive` facts; `adapter-failing` is its voice. It is
also where the one archive/kill/restore path dispatches a session's recorded
lifecycle owner, bounded at 60 s per hook invocation.

`src/session-mail.ts` owns the mailbox: the `send` verb and the two reads.
`send` commits through the same one writer as every other write, with the
bounds (16 KiB per body, 1,000 messages and 1 MiB per mailbox) applied in
the pure update function so serialization is what makes per-mailbox
revisions monotonic; a full mailbox refuses rather than dropping speech, and
reading never frees space. `await` is a waiter registry rather than a poll:
*one* `writer.subscribe` subscription serves every parked waiter, each
waiter settles through *one* guarded path (answer, timeout, abort, or
shutdown — first outcome wins, and it deregisters, clears its timer, and
removes its abort listener there), and registration re-reads the current
document once so a commit racing the parking cannot be missed. `drain()`
unsubscribes and ends every parked wait speakably, so shutdown never blocks
on a wait; `parkedWaiters()` is the leak check exit paths owe.

`src/tend/terminals.ts` ships zellij and tmux as free defaults written
purely against the public interface — the file is `rebuild-plan.md` §9
droppable source, so it reaches Bun/Node only through a locally-typed runtime
global and holds
no private hooks. Both adapters keep private universes
(`ZELLIJ_SOCKET_DIR=/tmp/tend-zellij-<uid>`, `tmux -L tend-<uid>`) and both
carry launch environment through an owner-private wrapper file (§5) rather
than argv or serialized layouts.

### Views and components

Context code runs in Bun; pixels render in the browser. The split is the
whole reason draws exist as data. `src/context-view.ts` bundles
`tend.view.tsx` browser-target with the six shared specifiers
externalized; `src/context-view-surface.ts` is the cross-process interface
at that seam (size caps, route pattern, the exact module/name lists),
imported by the daemon, the renderer, and mirrored by the Rust bridge.
`ui/src/tend-view-runtime.ts` publishes the singletons blob-imported
bundles resolve against; `ui/src/RegionView.tsx` imports the bundle behind
`view.href`, caches per href, and falls back to the default view inside an
error boundary.

A context view is a leaf of the render world: data reaches it through the
draw and leaves through dispatch. `buildContextViewModule` refuses a view
whose graph reaches `node:` or the daemon SDK (`tend`, `tend/terminals`),
naming the import chain and the remedy; pure local modules and `@ui/` shared
components pass untouched.

`ui/src/tend-ui.tsx` is the design system *and* the droppable source users
copy (`src/droppable-source.ts` inlines it at build time via the
`read-source.macro` and rewrites private specifiers to public ones on
copy). The two voices — the agent's card slot in the hand, everything else
in print — are a convention that travels with the component file;
authorship is wire truth either way.

### The native shell

`src-tauri/` is deliberately small (~5k lines) and canvas-schema-blind:

- `uds.rs` — the unary bridge. Three allowlist arms exactly (`/v1/health`,
  view GETs, rpc POSTs ≤ 64 KiB); responses cap at 1 MiB; the canvas
  stream rides its own channel (`board_stream.rs`) and is exempt. The
  bridge moves bytes and knows no field names.
- `daemon.rs` — ensure/probe/retire. It keeps the exact spawned `Child` while
  available, recognizes a live owner-private PID lock as cross-process startup
  after an app restart, joins matching health, and replaces a proven mismatch
  through the lock (SIGTERM, wait, SIGKILL). Destructive replacement still
  requires valid adjacent Tend health. Sessions survive retirement because
  they live in the terminal, not the daemon.
- `board_stream.rs` — the native stream pump and startup wait. It waits
  cancellably for a live lock owner to publish its socket, so the bounded local
  restore/discovery barrier remains **Opening Tend…** without an arbitrary
  timeout or a duplicate sidecar. SSH deployment and stream convergence begin
  only after the socket is published, then the pump reconnects the canvas after
  real transport exit.
- `attachment.rs` — the take-over PTY. It runs whatever argv
  `sessions.attach` answered and names no terminal anywhere.
- `wire_vocabulary.rs` — `include_str!`s `src/wire-vocabulary.ts` so the
  crate rebuilds when the vocabulary moves and the shell's `buildId` is
  parsed from the same line the daemon exports. The version ring —
  `TEND_BUILD_ID` = `Cargo.toml` = `tauri.conf.json` — is pinned by test.

## 3. Principal user flows

**Discovery, activation, managed work.** Boot: signal/rollback custody is
installed → a remote host captures its active artifact generation (local skips
this) → writer restores the document → the daemon exclusively publishes its
PID lock → program adapters materialize → session host → hosting `tick()`
→ session reconcile → *then* the wire opens (`daemon-boot.ts` — the first
snapshot a client reads is reconciled, never raw). On the reading daemon that
hosting step is explicitly two-phase: restore durable remote declarations and
publish the locally discovered world first; open and capture the socket; then
continue the already-owned full SSH convergence and ordinary poll schedule in
the background. Durable remote cards therefore remain honest provisioning
placeholders while the local canvas is already usable. Local declarations,
new SSH declarations, and restored remote ownership are arbitrated together
before any activation, so opening earlier cannot create a duplicate-id window.
A context directory
appears → a disposable worker fingerprints the complete discovery batch →
build → validate → activate; the file's top level runs once per activation,
and each activation gets a fresh managed-work scope. Edit the entry graph →
rebuild, validate, atomically swap
activations (replacement publication never waits for old teardown; the old
scope drains bounded). Edit only the view → rebundle without reactivating.
Break the build → last working version keeps running under
`reload-failing`.

**The five shipped UI/session flows.** These are template contexts, not Tend
features: each is full source under the `rebuild-plan.md` §9 deal and proves a
different composition of loops, actions, views, sessions, and draws.

- [Shells](../examples/contexts/shells/tend.context.ts) is the copy-first
  minimum. Its **Open shell** button dispatches `open-shell`, which spawns one
  ordinary `/usr/bin/env bash -l` session. The default card supplies take-over
  and **Kill Shell**; no loop or special shell route exists.
- [Workers](../examples/contexts/workers/tend.context.ts) is pull-driven
  automation. Each loop reads assigned Linear tickets, then spawns, revives,
  renames, and redraws one working session per ticket. Work that is no longer
  assigned is archived only after a complete follow-up read proves it is no
  longer active.
- [Planner](../examples/contexts/planner/tend.context.ts) separates seeing from
  starting. Its loop draws assigned tickets grouped by Linear project and
  starts nothing; the human's **Plan** button dispatches the user-only `plan`
  action, which point-reads the ticket (a stale identity refuses speakably)
  and reuses, revives, or spawns the ticket's session. The ticket link remains
  a normal browser link; an agent's tools never carry the action.
- [PR Babysitters](../examples/contexts/pr-babysitters/tend.context.ts) is
  object-first supervision. Its loop draws the authored PRs with their stack
  and CI facts, redraws the cards of sessions the user already started, and
  archives a babysitter only after a complete GitHub read proves its PR is no
  longer open — it never spawns or revives on its own. The user-only
  **Babysit** action re-reads the chosen PR and spawns (or returns) its one
  focused session.
- [PR Reviewers](../examples/contexts/pr-reviewers/tend.context.ts) is the
  deliberate middle ground. The loop draws incoming review requests with
  stack/CI state and prepares nothing — no checkout, no waiting session. The
  user-only **Review** action point-reads the PR, prepares its private
  checkout, and spawns the reviewing session, in that order. A merged PR's
  session leaves through the one `sessions.archive` implementation: the
  context's `sessionLifecycle.remove` hook deletes the managed checkout
  before the archive commits, and a failed removal refuses the verb, leaving
  the session visible and recoverable. Stack/CI presentation and the PR link
  remain view code.

**Disposable workflow visualization.** An installed-app demonstration used four
ordinary contexts named Intake, Inspect, Prove, and Done. An action spawned
ordinary sibling sessions; arrival callbacks moved them forward; the same
session ids and agent card draws survived each ownership move and made the
workflow visible. This is architectural composition, not a sixth product flow:
Tend stored no workflow graph, stage kind, or coordinator concept. The
disposable context code supplied those meanings using sessions, moves,
arrivals, and opaque draws. The demonstration predates the forward-endpoint
repair; final live acceptance is tracked in
[the rebuild progress log](../.scratch/rebuild/progress.md).

All external feeds in the shipped templates paginate to exhaustion within a
1,000-page bound and fail the whole refresh closed on a partial read. Their
subprocess adapter also demonstrates the lifecycle callback a copied context
should normally use: `tend.manage(() => ({ result, teardown }))` synchronously
registers custody before the child can race a reload. Its teardown clears the
timer, TERM/KILLs the detached process group when needed, drains both bounded
output streams, and reaps the child. This is shipped user code in
[`command.ts`](../examples/contexts/workers/command.ts), backed by the
activation owner in [`src/managed-work.ts`](../src/managed-work.ts), not a
special privilege for these workflows.

**Session lifecycle.** Spawn records machine + terminal as the session's
own facts for life, records the `lifecycleOwner` when its context declares
one, and injects the credential. Kill removes from the
canvas; a self-died session lingers `alive: false`, revivable. Archive and
kill are one implementation with one ordering: terminal custody stops first
(so the process can no longer write into its workspace), *then* the owner's
`remove` hook runs outside the writer lock on that context's current
activation, bounded at 60 s, and only its success reaches the commit — which
is the single requested disposition, archive retaining the whole dead record
and kill removing it with its mailbox. Failure is fail-closed and visible: a
hook that throws, outruns its bound, or whose owner is not running refuses
the verb with the speakable sentence and leaves the stopped session on the
canvas as resting, so retry is safe. A session already inside its own hook
refuses re-entry rather than recursing. Restore runs the owner's `restore`
hook *before* the archived record returns, so the owner can reprovision what
a later revive will need; failure leaves it archived. Move is not removal —
it runs no hook and rewrites no `lifecycleOwner`. Revive
clears the terminal's corpse first, then re-runs the recorded launch —
same id, same card, fresh token. Move is ownership only, legal between
contexts declaring the same machine and terminal; it clears the card's
context slot, the agent slot rides along, and the destination's `arrival`
closure runs after the move commits. Take-over: the app calls
`sessions.attach`, gets an `AttachCommand`, and runs it in its own PTY —
for remote sessions the argv arrives pre-wrapped in the master
connection's ssh (§6). A card labels these process facts quietly as `running`
or `resting`; self-death is a normal revivable terminal state, not an error
stamp. Take-over opens full-screen, makes the canvas inert, and moves focus
inside; **Shrink to floating window** reveals retained floating geometry, and
**Return to canvas** restores focus to the invoking card. Exactly one
attachment can own full-screen while other open attachments remain floating.

When an ordinary context-, agent-, or remote-initiated move replaces the
snapshot, the renderer measures cards present in both contexts and animates a
decorative ghost from old to new while announcing the move. Reduced motion,
custom views, filtering, or missing geometry degrade to the same immediate
snapshot swap. A user drag consumes a one-shot acknowledgement so its own
preview is not replayed as a second animation.

**Card draw and archive.** A card has two independent slots — the
context's and the agent's — so two authors coexist without overwriting
each other. Draws are opaque to Tend end to end: `toJsonPaint` checks
JSON-serializability with a speakable path, the wire carries the value
untouched, and the author's own React renders it. Archive kills the
terminal session but keeps the record whole in the document's archive —
mailbox included; restore puts it back on its owner's region
dead-but-revivable.

The default card also carries the mail affordances, and they are droppable
source like everything else in `tend-ui.tsx`. The unread badge is arithmetic
on the snapshot's `mail: {revision, count}` summary alone. The drawer is
lazy: bodies are fetched by paging `sessions.messages` ascending only once
it is opened, because that is the only direction the read answers. The read
cursor is client-owned presentation held in component state — it advances
over what was actually put on screen, and no notion of "read" is ever
written back or shared with another viewer. The send form writes through the
`sessions.send` verb and then re-reads the mailbox rather than trusting its
own optimistic copy. Message typography extends the two voices: user and
context mail print, agent mail wears the hand — authorship is wire truth
either way.

## 4. Credentials and native Pi tool discovery

At spawn and revive the daemon mints a session-scoped token and injects
`TEND_SOCKET` + `TEND_SESSION_TOKEN` into the process environment — never
into the recorded launch, so the durable document holds the current token
but a revive always re-mints. The daemon stamps every write with the
identity the token resolves to and scopes the served tool surface from it:
the direct reach (draw own card slot, archive self, durable mail that wakes a
resting recipient after delivery commits), the owning context's
context-accessible actions, and every running context's explicitly
all-access actions. Context-local tools follow a moved session's new owner;
exported tools remain available across moves.

**Provisional identity — why discovery is special.** There is a real
window where the child process is already running (it got the credential
at exec) but the session fact is not yet durably committed — the writer
hasn't accepted the spawn. A fast agent immediately asking for its tools
would find its token unknown. The session host therefore publishes a
*starting* identity (`resolveStartingAgent`) for exactly that window, and
the daemon server grants it **only the exact plain `tools` discovery
call** — a read with empty input and no invocation metadata. That one call
cannot invoke or retain anything, so answering it from a not-yet-durable
identity is safe even if the spawn is later refused. Everything else —
any verb, any action, `tools` with an invocation id — first awaits the
starting identity's *publication barrier* (a promise that resolves when
startup either became durable or was conclusively abandoned) and then
re-resolves against durable truth. A refused commit therefore leaves no
residue: the pending token settles invalid, and no invocation-store entry
was ever created under it. This is the general rule made visible:
**mutation waits for durable publication; only a proof-free read may ride
a provisional identity.**

The pi program adapter makes tools native. At daemon boot,
`materializeProgramAdapters` writes the pi extension source and a `bin/pi`
shim (owner-private, content-verified, atomically replaced) into the state
directory. Session launches get that bin directory prefixed onto a
validated PATH plus `TEND_PI_PARENT_PATH`; the shim verifies the exact
PATH sandwich, restores the parent PATH, and `exec`s the real `pi` with
`--extension` pointing at the materialized extension — so any `pi`
invocation resolved through PATH inside a Tend session self-registers its
tools, while the authored launch stays byte-identical in the durable record.
The extension watches the
stream and re-registers when a move changes its session's owner. The
adapter is convenience, not privilege: any program in any session can
speak the wire with `curl --unix-socket` and the credential.

## 5. Terminal adapters on each hosting machine: private wrappers and cleanup

When a launch carries environment values, both shipped adapters spawn through
an *owner-private environment wrapper*: a `0700`, owner-held,
`nlink==1`-verified shell file carrying `export`s of the launch environment,
created `O_CREAT|O_EXCL|O_NOFOLLOW`, fsynced, and fstat-verified before use. A
launch without environment runs its executable directly. Only the wrapper's
*path* enters the terminal's world (zellij's KDL layout, tmux's `new-session`
argv) — credentials never appear in argv, layouts, or the terminal server's
environment. The wrapper deliberately persists with an accepted session so
daemon retirement does not strip credentials from a revive. For an accepted
session, both adapters remove the wrapper only after proving the session absent
(kill and revive's corpse-clearing). Immediate retirement of a still-owned spawn
can prevent creation entirely; once creation has begun, retirement uses the
same absence-proof removal path. During creation, tmux routes a failed or
ambiguous create through that path and preserves the wrapper if the session may
exist; zellij treats a thrown or nonzero create command as failed creation,
removes the wrapper, and on nonzero makes only a best-effort kill before
reporting. These deliberately different current contracts are pinned by
adapter tests. A substituted or wrong-shape wrapper is refused, not repaired.
Both adapters address their private universes only (`ZELLIJ_SOCKET_DIR`,
`tmux -L`), so a user's own zellij/tmux never collides with Tend's.

## 6. Remote machines: SSH, provisioning, reconciliation

**Reader and host roles.** The local *reading daemon* owns discovery, the
packaged Linux resources, SSH machine resolution, deployment convergence,
durable remote declarations, and the merged canvas. A remote *hosting daemon*
owns only the contexts delegated to that machine, its own state writer and
terminal sessions, and the active Linux artifact pair it started from.
Discovery therefore walks only the user's computer; remote daemons are told
what to stage and activate. Both processes run the same daemon implementation
and wire. The distinction is custody, not a daemon kind.

**Carried artifacts and deployment identity.** The build emits three bounded
Linux resources through
[`scripts/sidecar-artifacts.ts`](../scripts/sidecar-artifacts.ts): a gzip Bun
runtime archive (≤ 64 MiB), a minified daemon bundle (≤ 2 MiB), and a version-1
descriptor (≤ 1 KiB). The descriptor in
[`src/artifact-generation.ts`](../src/artifact-generation.ts) pins SHA-256 and
byte length for the archive, the expanded runtime (≤ 256 MiB), and the bundle;
the build also proves the archive expands to the exact runtime. The large,
rarely changing runtime and small per-build bundle are independently
content-addressed, so an ordinary Tend change normally transfers only the
bundle.

The reader opens the packaged descriptor once through the stable-regular-file
seam and caches success or refusal for its lifetime. It opens the archive and
bundle only when a deployment transaction needs their bytes, then checks the
descriptor-pinned length and digest before any artifact-driven remote mutation.
The remote active directory contains hard links to the exact expanded runtime
and bundle plus a mode-0600 canonical two-line manifest:
`runtime <digest>\ndaemon <digest>\n`. `artifactGeneration` is SHA-256 of those
canonical manifest bytes, so the desired descriptor and the active transaction
cannot use different identity recipes.

The remote daemon is launched with that manifest's absolute path. As the first
rollback-owned boot operation after signal handlers are installed—and before
the writer, PID lock, socket, or server exists—
[`captureRemoteArtifactGeneration`](../src/artifact-generation-capture.ts)
performs a same-uid, exact-mode, exact-size, no-follow stable read and retains
only the derived generation. Health and `hello` never reread `active/`. Local
daemons receive the packaged resource paths instead, require no manifest, and
omit generation. The Linux launcher validates the external bundle's absolute
path, publishes it under a private in-process symbol, and imports it; disposable
discovery workers re-enter that exact bundle rather than accidentally re-entering
the compiled launcher.

**Canonical SSH connection and forward custody.** `Machine.id` is OpenSSH's
own `ssh -G` result reduced to canonical `user@hostname`; aliases that resolve
to the same identity share one connection. The connection pool in
[`src/machine-ssh.ts`](../src/machine-ssh.ts) owns one foreground
`ControlMaster` per canonical id. Provisioning commands, context RPCs, and the
board and conversation streams are multiplexed over it. The board stream is the
one lightweight, machine-wide snapshot channel from which contexts such as
Workers learn the complete roster; it does not require every conversation to be
open. Each visible conversation has its own logical channel. A newly hidden tab
retains that channel for five minutes so quick switches stay warm, while a tab
that starts hidden stays cold and a closed tab releases immediately. The native
bridge keys those readers by window plus stream id, so two panes never cancel
one another. Opening a native conversation reader first awaits registration of
that exact slot; its later start may only adopt the registered slot, so an
immediate close cannot overtake registration and leave an orphan reader. The
transaction holder is the deliberate exception: it uses one
dedicated non-multiplexed `BatchMode` connection because terminating a mux slave
does not causally or promptly close the master-owned remote channel. Each
take-over remains its own SSH process because it owns a live PTY, but joins the
master as a channel.
User-facing remote commands—the daemon launch and take-over—run through
`/bin/sh -lc 'exec "$@"'`, preserving the user's login environment without Tend
editing it.

The control socket is normally
`/tmp/tend-ssh-<local-uid>/<machine-hash>.ctl`; the exact local end of the daemon
forward is the same path with `.sock`. That endpoint is owned by the canonical
connection, not inferred from `ssh -O forward` returning zero. Before a lazy
install or replacement-master reinstall, the connection verifies its private
runtime directory and requires the local endpoint to be absent. It may remove
only a same-uid, non-symlink Unix socket whose local connection refuses, after
re-proving the same device/inode and then proving absence. Files, directories,
symlinks, wrong-uid sockets, live sockets, and raced replacements are refused.
After the mux operation, Tend adopts only the fresh same-uid socket and records
its device/inode. Every later forward grant re-proves that captured inode and
connects to its listener; a missing or refusing owned endpoint re-enters the
same stale-removal and mux-install transaction, while a live replacement is
refused. The shared `forwarding` promise exists only while one grant is in
flight, never as a permanent substitute for liveness. A zero exit with no such
endpoint retires the unusable master and enters the existing bounded connection
recovery. Shutdown removes that captured endpoint only after the master has
drained and only if the same inode still stands; a foreign successor is left
untouched.

**Exact deployment transaction and adoption.** Deployment is the explicit
control-plane boundary owned by
[`RemoteDaemonProvisioner.deploy()`](../src/machine-provisioner.ts). It first
establishes the master and proves Linux, x86-64, uid, required tools, bounded
expansion behavior, and the user's login environment before mutating remote
state. It then holds one foreground, hard-link-published transaction lock for
the canonical machine. No time lease exists: recovery or retirement requires
the exact lock token/shape, uid, inode, executable, manifest, and complete
`/proc` argv to be re-proved immediately before bounded TERM/KILL, and actual
process exit—not a sent signal—is the retirement proof.

The dedicated holder's retained SSH stdin is an EOF tether to local custody.
Normal release closes that input and allows one bounded second for graceful
remote exit; if ownership remains, Tend re-proves and retires the exact remote
holder before joining the local SSH process. Every transaction command also
takes shared custody of one stable private
`provision.gate` inode and re-proves the exact holder before executing. Holder
EOF or TERM first publishes an exact token-scoped closing marker, then takes
the gate exclusively; the marker rejects late shared readers while the
exclusive gate drains commands admitted earlier. Exact release, stale
recovery, and destructive fallback all use the same drain and post-wait
re-proof. The protocol therefore depends on neither flock fairness nor a time
lease. A hard network partition remains fail-closed until SSH/TCP detects the
lost channel, and legacy pre-gate provisioners must remain quiescent during
rollout, operation, and rollback.

Under that lock, every run inventories and repairs only exact Tend transaction
names, restoring the last complete active generation or rebuilding. A healthy
daemon is adopted only when its strict health identity has both the desired
`TEND_BUILD_ID` and the descriptor-derived generation. An exact match reads the
small descriptor once and performs no archive/bundle read, upload, or daemon
retirement. A missing generation, a different generation even under the same
product build, or a build mismatch requires convergence; malformed or
unexpected health remains ambiguous and is never permission to signal.

Convergence validates the carried bytes, reuses or installs the two independent
content-addressed cache entries, expands the runtime remotely with a declared
size-plus-one cap, and admits cache files only after exact size/digest checks.
[`runActivePairTransaction`](../src/provision-activation.ts) then acknowledges
six crash-visible boundaries: prepare hard links, write the temporary manifest,
publish it, move the old active directory to previous, promote the new one, and
clean the previous one. The daemon starts with the promoted runtime, bundle,
and manifest path; readiness must again report the exact build and generation.
A wrong identity after start invokes the exact failed-start cleanup.

Post-health artifact GC remains inside that transaction lock. It validates the
complete reserved cache namespace before pruning, never counts the active hard
links against its retained two generations, and re-proves every selected inode
before removal. An ambiguous entry therefore fails closed against cache
mutation. Cache maintenance is not part of daemon identity or forward custody,
however, so it cannot withhold adoption or a grant from an exact healthy active
daemon. A maintenance failure is retained internally and retried by the next
deployment; successful GC clears it, while a later genuine deployment failure
reports both causes in stable primary-first order. After the transaction is
released, the provisioner installs and proves the local forward and returns the
channel that may be adopted.

Each provisioner also owns one memoized internal stop boundary. Normal
connection work is arbitrated by first settled outcome against its lifetime:
failure-first errors retain their identity, while stop-first work is handed
back to the SSH connection owner and cannot publish a later success. A holder
spawn is the deliberate exception: success transfers the process handle even
if stop begins before its continuation, so the provisioner still performs the
uncancelled exact release; only a stop-first pending spawn remains
connection-owned. Exact holder inspection, retirement, and recovery never use
the cancellation path. This separates deployment mutation custody from
transport custody without losing either owner.

**One lifecycle supervisor per machine.** The coordinator in
[`src/remote-contexts.ts`](../src/remote-contexts.ts) synchronously installs one
[`RemoteMachineSupervisor`](../src/remote-machine-supervisor.ts) in its map
before any await, so concurrent authored aliases cannot create two deployment
or stream loops. First contact and a persisted retirement with no adopted
client call `connect()`, which may cross the deployment boundary. Once a client
is adopted, normal stream EOF and transient retry reuse it directly and perform
zero provisioning commands.

The supervisor alone owns the adopted client, stream generations, pre-open
failure count, `reconnecting` narration, fatal parking, and the
100 ms-doubling retry schedule held at 15 s (`CONVERGENCE_BACKOFF_CAP_MS`) —
long enough for an IAP tunnel or a VPN rebuilding underneath to get one clean
wait. A successful deployment or stream `onOpen` resets failure and backoff
history. Three consecutive attempts that end before `onOpen` schedule one
explicit deployment on the next action; ordinary EOF after an open remains a
direct stream recovery. A deployment failure other than the plain
machine-unreachable answer is preserved for the caller that asked and then
retried after the backoff like any other — the supervisor keeps converging on
its own, as autossh would. Only a stream cleanup failure parks the machine:
every later `connect()` re-throws it and `stop()` propagates it, because the
remote holder's state is unknown until a person looks.

The SSH transport beneath the supervisor keeps its own liveness rather than
borrowing it from `~/.ssh/config`: every `ssh` Tend spawns carries
`ServerAliveInterval=5`, `ServerAliveCountMax=3` and `ConnectTimeout=10`
(`SSH_LIVENESS_OPTIONS`), and a lost control master is redialled on an
unbounded 100 ms-doubling ladder held at 30 s (`MASTER_REDIAL_CAP_MS`). The
forwarded clients also report timeouts and broken readers against the exact
master generation they used. That generation is retired completely before a
replacement may start; late reports from an older generation cannot retire its
successor, a starting master is not published as a generation until it is ready,
and foreground callers share the same retirement/start promises. A retirement
whose process exit cannot be proved remains latched as a terminal custody
failure; no duplicate report may open a successor around it. Unary response-body
reset and deadline failures report through the same generation fence, while an
explicit caller cancellation does not count as transport evidence.
Conversation readers retry at 250 ms, 500 ms, 1 s, 2 s, 4 s, 8 s, then 15 s;
the last transcript remains visible and the lost banner appears only on the
seventh consecutive failure. A fresh snapshot clears the streak. The remote
daemon itself is started detached (`nohup`, no inherited descriptors), so it
outlives the channel that started it; a reconnect's deployment probes its exact
health identity and adopts it without staging or restarting.

`SnapshotMerger` still owns last-good remote bytes, accepted stream publication,
stale-stream rejection, and the visible machine state. Before publishing a
snapshot, the coordinator warms every referenced immutable view bundle and
prunes only after publication. Initial contact therefore remains
`provisioning` until its first snapshot; recovery remains `reconnecting` until
the recovered snapshot publishes. During one reader lifetime a broken stream
keeps the last-good cards, draws, and sessions. After a reader restart while the
host is still unreachable, the ledger restores declarations and frames, but no
old remote snapshot bytes exist to restore until reconnection.

Reading-daemon restore may perform bounded local `ssh -G` resolution to reduce
persisted aliases to canonical machine identities. It does not deploy, connect,
or open a remote stream before the local wire is serving. The first full
convergence remains owned by the hosting single-flight promise: post-wire
failure is reported once, ordinary polling retries it, and shutdown joins it
without arming another timer.

**Context sync and durable ownership.** The reader collects one immutable,
bounded transfer snapshot whose fingerprints and digest all derive from the
same exact bytes, sends it through `host.sync`, and the host recomputes the
digest, stages, exact-reinspects, atomically promotes, and exact-reinspects again.
`host.activate` returning the exact fingerprint/digest/receipt is the only
acknowledgement; “already active” from sync is not. Confirmed ownership lives in
[`remote-ownership.ts`](../src/remote-ownership.ts) and restores before
discovery. A removed or relocated declaration is tombstoned through the same
host protocol before the reader forgets it; an unreachable host leaves that
retirement pending. Duplicate context ids are arbitrated before activation,
and the ledger commit precedes acknowledgement so a lost response replays the
same retained invocation instead of activating twice.

**Not owned.** Tend manages the connection, not credentials: authentication is
`~/.ssh/config`'s business. It never edits shell, terminal, or Pi configuration
on either end. Remote daemon/provisioning/hosting state normally lives beneath
`/tmp/tend-daemon-<remote-uid>`; terminal universes and launch-wrapper stores
remain terminal-owned. Unsupported targets are refused read-only rather than
partly provisioned.

## 7. Failure and recovery invariants

The recurring laws, and where tests cross each interface:

- **Accept is durable.** A verb resolves only after the writer persisted
  the document (`state-writer.test.ts` inspects the real file). A
  replacement daemon restores the canvas, draws included.
- **One writer, one order.** All state-document mutation serializes through
  `StateWriter.write`; asynchronous effects and their concurrency live outside
  the document.
- **One recency clock after merge.** Hosting writers detect serialized public
  context changes; the reading merger re-mints observed advances onto its own
  revision and the app sorts descending by that `updatedRevision`, with stable
  discovery-order ties. Visible frames count as updates. First remote
  observations remain neutral, live wires require the stamp, and old persisted
  documents migrate missing stamps to 0 (`state-writer.test.ts`,
  `snapshot-merge.test.ts`, `board-stream.test.ts`).
- **Frames re-derive; every kind has one owner.** Conditions are replaced
  per-kind (`condition-narration.test.ts`); the earliest active kind in
  pinned order stands (`state-document.test.ts`).
- **A failed reload keeps the last working version** — and a removed
  context keeps its sessions under `context-unavailable`
  (`context-hosting.test.ts`).
- **No orphan processes.** Spawn/revive custody, the orphan ledger, and
  shutdown reconciliation (`session-host.test.ts`); terminal wrapper cleanup
  follows each adapter's creation contract and, once a session is accepted,
  requires absence proof. Tmux preserves state when failed creation may still
  have left a live session (`tend/terminals.test.ts`).
- **Mail is bounded speech with one lifecycle effect.** Bodies cap at 16 KiB
  and a mailbox at 1,000 messages / 1 MiB, refusing rather than dropping;
  mail to a resting session commits before reviving it, and concurrent sends
  share one wake; the mailbox rides a
  move, survives a replacement daemon, is kept by archive and deleted by
  kill; and a session credential reads only its own inbox
  (`session-mail.test.ts`, and end to end over the real socket in
  `walking-skeleton.test.ts`).
- **One path per verb, lifecycle hooks included.** Archive, kill, and
  restore have no caller-specific variants: custody stops, the recorded
  owner's hook runs outside the writer lock under its 60 s bound, and only
  success commits — a refusal leaves the session resting and retryable, and
  a move rewrites no owner (`session-host.test.ts`).
- **Retries are safe everywhere.** The invocation store answers repeated
  ids with stored results, spawn included; store failure is ambiguous,
  never a refusal (`daemon-server.test.ts`). `host.reload`'s receipt is
  persisted in the same revision that activates the pair
  (`context-hosting.test.ts`, `remote-hosting.test.ts`).
- **Reload commitment and presentation have separate owners.** The native
  client proves the exact replay-safe `host.reload` receipt, then returns it;
  the App keeps the region inert until that fingerprint is actually presented
  (or its default/removed context is observably settled). A receipt revision
  belongs to its source writer and is never compared with the reading daemon's
  merged canvas revision (`tauri-client.test.ts`, `App.test.tsx`).
- **Exact identity or nothing** on every remote mutation: locks, daemon
  retirement, staged-tree promotion, orphan recovery, artifact generation, and
  the forwarded Unix endpoint
  (`machine-provisioner.test.ts`, `machine-provisioner-adversarial.test.ts`
  — the latter drives real `sh` against scripted `/proc` trees — plus
  `machine-ssh.test.ts`).
- **Deployment and reconnect are different actions.** Exact health adoption is
  the only path from packaged descriptor to remote mutation; ordinary stream
  recovery stays on the supervisor's adopted client. Only three consecutive
  pre-open failures escalate the next action to deployment
  (`remote-machine-supervisor.test.ts`, `remote-contexts.test.ts`).
- **Fail closed on ambiguity.** Duplicate ids, multi-machine session
  claims, unreachable owners: routing refuses with the speakable message
  (`remote-routing.test.ts`, `remote-contexts.test.ts`,
  `snapshot-merge.test.ts`).
- **Shutdown joins everything it admitted** — managed work drains bounded,
  admitted SSH commands and streams settle before retirement, and every
  published endpoint is removed only under its captured inode custody
  (`managed-work.test.ts`, `machine-ssh.test.ts`,
  `daemon-sidecar.test.ts`).
- **The two ends of the wire agree by test**: `walking-skeleton.test.ts`
  runs the real daemon socket through the real renderer decoder into
  rendered React; `tend-view-runtime.test.ts` pins the view-bundle
  externals against every live namespace; `wire_vocabulary.rs` pins the
  shell to the TypeScript vocabulary at compile time.

### Shutdown and custody boundaries

SIGTERM and SIGINT share one memoized shutdown owner installed before async
boot. Startup records each resource as soon as it exists; interruption closes
all ordinary owners' admission and drains them, closes the writer last, then
removes the PID-lock and socket paths only if the device/inode captured at
publication still stands. A partial boot follows the same rollback path, so a
successor renamed onto either pathname is never mistaken for the failed
daemon's file.

On a running daemon, server stop first closes RPC admission and force-closes
long-lived canvas connections while joining accepted RPC handlers. Hosting and
session owners close their own admission; every current or retired activation
scope and its managed work drains before the state writer closes. A remote host
closes its remote-hosting controller before ordinary hosting and sessions so an
activation can still reconcile while its higher owner retires.

The native app shell does not own the lifetime of a successfully detached
reading daemon. Quitting the GUI closes its native bridge and window, while the
daemon keeps serving and finishes any owned convergence; a later app launch
adopts the same healthy daemon instance. Explicit daemon retirement and signal
shutdown still follow the custody order above.

The reading daemon's remote coordinator closes admission and aborts all
operations, starts supervisor stops in canonical machine order, and starts the
SSH gateway stop in the same turn so a supervisor waiting on deployment cannot
deadlock its cancellation owner. The gateway closes canonical resolution
admission with first-outcome arbitration, then concurrently stops every known
provisioner in canonical order. Provisioners drain exact transaction release
while SSH remains usable and relinquish pending master startup, commands,
holder creation that has not transferred, and forward installation to the
connection owner. Only after every provisioner settles does the gateway stop
the SSH pool; each connection aborts and joins those admitted operations,
drains its ControlMaster, and only then considers deleting the exact forward
socket it adopted.

The coordinator still joins admitted reconciliation and routing work plus the
serialized ownership write. A durable ownership write that completes after
stop is retained for the next boot but cannot publish declarations or snapshot
state into stopped memory. Supervisor failures are retained in canonical
order, followed by the gateway failure; within the gateway, provisioner
failures precede the pool failure. Synchronous throws cross the same settlement
path, concurrent stops share one promise, and view custody clears in a final
boundary. These nested owners make “stop” mean every custody transfer either
completed or reached the next explicit owner—not merely that cancellation was
requested.

## 8. Directory map and extension guidance

```
src/                     the daemon and both SDKs
  state-document.ts        document shape, projection, frame derivation
  state-writer.ts          the one serialized writer (THE seam)
  snapshot-merge.ts        multi-machine merge + ambiguity
  daemon-server.ts         wire: health/stream/views/rpc + invocation store
  sidecar-entry.ts         executable router: daemon or discovery worker
  daemon-sidecar.ts        long-lived daemon entry; wires the whole graph
  daemon-lock.ts           exclusive early PID-lock claim and stale recovery
  daemon-sidecar-lifecycle.ts / daemon-boot.ts   startup custody, boot barrier
  daemon-channel-client.ts strict client for another daemon's socket
  artifact-generation.ts   descriptor, manifest, exact generation recipe
  artifact-generation-capture.ts / stable-regular-file.ts   remote boot custody
  procedures.ts            verb/action procedure table (exhaustive by type)
  tend/index.ts            the author contract: defineContext, Tend, Terminal, Machine
  tend/action-schema.ts    input schema language (one declaration, four consumers)
  tend/terminals.ts        zellij + tmux free defaults (droppable source)
  tend-handle.ts           the handle impl; toJsonPaint; MutationLease
  managed-work.ts          tend.manage scopes
  context-discovery.ts     directory walk, dual fingerprints, transfer snapshot
  context-discovery-worker-*  disposable Bun-build resource boundary
  context-build.ts         bundle + evaluate a context with builtin modules
  context-hosting.ts       the reconciler: activations, reload, duplicates, views
  loop-host.ts             loop scheduling/backoff; the Timers seam
  session-host.ts          session custody: spawn/revive/kill/move, poll, orphans,
                           the one lifecycle-hook dispatch
  conversation/            pi RPC custody, transcript projection, and per-session
                           resolution of machine-uploaded prompt attachments
  machine-files.ts         private machine-owned uploads, claims, quotas, and collection
  session-mail.ts          mailboxes: the send verb, the two reads, the waiter registry
  condition-narration.ts   per-kind frame ownership
  machine-ssh.ts           canonical ControlMaster + forward endpoint custody
  machine-provisioner.ts   exact deployment/adoption, artifacts, locks
  provision-activation.ts  six-boundary active-pair transaction
  remote-machine-supervisor.ts   one deployment/stream lifecycle per machine
  remote-hosting.ts        the hosted side of host.sync / host.activate
  remote-contexts.ts       the reading-daemon coordinator + ssh gateway
  remote-routing.ts        ownership routing + local/SSH machine procedure
                           strategies + ambiguity refusal
  remote-ownership.ts      the durable ownership ledger
  context-transfer.ts      deterministic transfer digest
  context-view.ts / context-view-surface.ts   view bundling + seam interface
  program-adapters/        pi extension + shim materialization
  wire-vocabulary.ts       imports nothing; FRAME_KINDS, TEND_BUILD_ID
  product-copy.ts          byte-exact user-facing sentences
  phone-gateway.ts         the network arm: document, pairing, door, lines, home link
  phone-gateway-wire.ts    the shapes desktop and phone read; the arm's bounds
  device-sessions.ts       device credentials → sessions → cookies
  relay-link.ts            the outbound carrier to a relay, for a home or a
                           machine endpoint: heartbeat, redial ladder, pipes
  home-link.ts             the legacy home adapter over it (auth + code frames)
  answer-frames.ts         one request/answer loop for both relay doors
  seal.ts                  the seal: ECDHE + HKDF + AES-GCM, counted nonces
  sealed-door.ts           the home end of a sealed pipe (relay or the arm's own)
  seal-client.ts           the TypeScript phone end, for tests and the page path
ui/                      the renderer: App, RegionView, tend-ui, client layer,
                         attachment windows, visual harness (fixtures, no daemon);
                         ui/src/phone* and pairing.ts are the phone's page
src-tauri/               the shell: uds bridge, canvas stream pump, daemon
                         lifecycle + early-lock wait, PTY attachment, settings,
                         vocabulary pin
relay/                   one relay, two runtimes: relay-core.ts (the program),
                         worker.ts (Cloudflare, the default), relay.ts (Bun),
                         frames.ts (the wire both doors share), relay-suite.ts
launcher/                the phone shell (Tauri, Rust): src-tauri/src/seal.rs,
                         line.rs (LineKeeper), proxy.rs (the local door), and
                         page/ (the one page the APK carries)
scripts/                 native sidecar + three carried Linux resource builds
examples/contexts/       the template contexts, each with its own tests
```

**Extending Tend, by kind of change:**

- *A new power* is a new verb: extend the `Tend` interface, add its
  `TEND_TOOL_DEFINITIONS` entry stamped `kind: "verb"` (the four type
  equations force both directions on both kinds), its procedure arm, and its
  cross-language tests. A capability that only *reads* joins the same one
  list as `kind: "read"` and is projected by the same machinery — the
  catalogue is not verbs-plus-an-exception. The existing generic Rust RPC
  allowlist arm already carries syntactically valid procedure names; a new verb
  does not need a new Rust route arm. Anything short of a verb must be a context
  action instead.
- *A new frame voice* is a new `FRAME_KINDS` entry with exactly one owning
  module speaking through `narrateCondition` — never a second writer of an
  existing kind.
- *A new terminal* is user code: implement `Terminal` against the public
  interface, keep the universe private, self-declare an honest `id`. If
  Tend ships it, it ships as droppable source with no private hooks.
- *A new program adapter* follows pi's shape: read the credential from the
  environment, speak the wire, register tools; materialize through
  `program-adapters/source.ts` if the daemon must carry it.
- *A new wire route* needs its `uds.rs` arm (a route without one wears the
  symptoms of a dead daemon), its client-layer decoding, and a walking-
  skeleton-level test crossing both ends.
- *Anything remote* must state its identity proof and its failure
  disposition (fail closed vs. pending) before code: the adversarial
  suite is the pattern book, and every mutation path is expected to prove
  exact identity immediately before acting.

## 9. Native shell choice: Tauri now, Electron if evidence changes

**Decision: keep Tauri; there is no recommendation to migrate now.** The
renderer already reaches native
behavior through four interfaces: `TendClientPort` for daemon data, verbs, and
attachments; `MainWindowVisibilityPort`; `NativeAppearancePort`; and
`DirectorySuggestionsPort`. Tauri supplies their current adapters. An Electron
main/preload implementation could supply all four without changing the daemon,
wire, SDK, terminal adapters, or remote machinery, while also reproducing the
deliberate shell marker and title-bar drag-region behavior. That replaceability
keeps the option open; it does not by itself justify rewriting a small, finished
shell.

Tauri currently provides a renderer without Node authority, uses the operating
system webview instead of shipping another browser runtime, and preserves the
hardened Rust implementations of the UDS allowlist, daemon ensure/probe/retire
handshake, PTY attachment, settings, launch-agent integration, and macOS window
behavior. Its costs are real: maintainers cross a Rust/TypeScript seam, webview
behavior can vary by operating system, PTY work is lower-level than the common
Node ecosystem, and the present native-shell packaging is macOS-only.

Electron would offer one Chromium behavior across platforms, TypeScript/Node
familiarity, the established `node-pty` + xterm stack, broad debugging tooling,
and mature update/signing integrations. It would also add a bundled Chromium
and Node memory/distribution floor while the Bun daemon remains a separate
runtime, require native-addon packaging and signing, expand the ongoing
Chromium/Node security-update surface, and require re-proving mature process,
socket, and cleanup custody under Electron's main/preload/renderer isolation
model.

Reconsider only with concrete pressure: persistent system-webview
incompatibilities, Rust becoming a measured delivery bottleneck, a required
Electron-only capability, or a committed cross-platform shell target for which
Electron materially reduces total risk. Before deciding, prototype adapters for
all four existing interfaces plus title-bar/window behavior, then compare
installer size, idle/active memory, cold start, PTY correctness, signing/update
flow, and failure recovery. This repository has no current benchmark that
settles those tradeoffs.

## 10. The phone path: gateway, lines, seal, relay, launcher

The Mac is the only place Tend runs; a phone is a window onto it. The daemon
serves the phone its page, so the phone app is never a second build of the
product. This section is the machinery under that window: how a phone finds
the daemon, proves who it is, and how nothing between them reads the bytes.

```
 PHONE                                                       HOME MAC (daemon)
┌──────────────────────────────┐                  ┌──────────────────────────────────┐
│ the page (ui/, served by the │                  │ phone-gateway.ts  "the arm"      │
│ daemon; React)               │                  │  ┌─ door: pairing, sessions,     │
│   fetch http://127.0.0.1:P/… │                  │  │  same-origin, bounds          │
│            │                 │                  │  ├─ routes: the daemon's own,    │
│ launcher/ (Tauri, Rust)      │                  │  │  answered as a paired phone   │
│   proxy.rs  local door :P    │                  │  ├─ /pipe → sealed-door.ts       │
│   line.rs   LineKeeper       │                  │  └─ relay-link.ts ──────────┐    │
│   seal.rs   the phone end    │                  └────────────────────────────┼────┘
└──────────────┬───────────────┘                                               │
               │ sealed frames over one WebSocket                              │ dials out on
               │                                                               │ a ladder, forever
   line "lan"  ├──► ws://<lan address>:7420/pipe ─────────────────────────────►│
   line "ipv6" ├──► ws://[<global v6>]:7420/pipe ─────────────────────────────►│
   line "relay"└──► wss://<relay>/h/<home>/pipe ──► relay (worker.ts│relay.ts) ◄┘
                                                    forwards frames unread
```

**Three lines, nearest first.** `GET /v1/lines` on the arm answers the
home's seal fingerprint and every door it has: `lan` (the private address),
`ipv6` (the first global IPv6 address, so a phone on the same provider goes
direct), and `relay` (the pipe door on whichever relay the home link is
dialled into). The launcher tries them in that order and remembers the set.
The arm listens on the private address, loopback, and the global IPv6
address; nothing is ever open inbound beyond those, and the relay line
exists because the daemon dialled *out*.

**Identity, four things, each with one owner.**

| What | Minted by | Kept in | Proves |
|---|---|---|---|
| Home id + secret | daemon, first run | `gateway.json` | the home to a relay (`{"t":"auth"}`), and the routing key in every phone URL |
| Seal key (P-256, static) | daemon, first read | `gateway.json` `seal` | the home to a phone: its fingerprint rides the QR, the phone pins it |
| Device credential | pairing | the phone (secret, or a non-extractable key) | the phone to the arm; a revoke ends it |
| Session | `POST /v1/session` | daemon memory + an HttpOnly cookie | one phone for an hour, renewed quietly, asked again per streamed chunk |

Pairing is physical-presence-shaped: the desktop shows a short code, the
phone trades it for a credential, and the code dies on its first success,
its tenth minute, or its fifth wrong guess. The QR is `#pair=<code>&key=<fp>`.
Settings › Phone holds the two knobs that matter: **Relay**, one editable
URL (`gateway.relay`, default `DEFAULT_RELAY_URL`, the Worker), and **New
key** (`gateway.rekey`), which mints a fresh seal key and means every paired
phone scans again — the confirm sentence says so.

**The seal (`seal.ts` ↔ `launcher/src-tauri/src/seal.rs`).** One wire, two
implementations, held together by `launcher/src-tauri/tests/interop.rs`,
which runs the real TypeScript door against the real Rust client.

```
phone ──hello──►  [1][phone ephemeral P-256, 65 bytes][fingerprint, 20 bytes]
phone ◄─welcome── [1][home static, 65][home ephemeral, 65][sealed empty proof, 16]

secret  = HKDF-SHA256( ECDH(e_phone, s_home) ‖ ECDH(e_phone, e_home),
                       salt = SHA-256(hello ‖ static ‖ ephemeral),
                       info = "tend seal v1", 64 bytes )
keys    = phone→home = secret[0..32]   home→phone = secret[32..64]
frame   = AES-256-GCM, nonce = 12 bytes with a u64 counter per direction
plain   = [0][control JSON]  or  [1][4-byte request id][body bytes]
fingerprint = base32 of SHA-256(raw uncompressed point)[0..20], 32 letters
```

The phone checks the static point's fingerprint against the one it pinned
from the QR before it trusts the welcome; the proof shows the home derived
the same keys. Counters mean neither side may reorder; a frame that does not
open ends the line with `4400`, a hello for another home with `4403`. What
a carrier sees of a sealed line is that it exists.

**The relay (`relay/`).** One program, `relay-core.ts`, in two runtimes that
a phone or a home cannot tell apart (`relay-suite.ts` runs the same
expectations against both): `worker.ts`, a Cloudflare Durable Object that
hibernates while nothing is in flight and is the default; and `relay.ts`, a
Bun server for a box you own — a LAN machine via `run-local.sh`, a
container via the `Dockerfile`, a Fly machine via `fly.toml`, all the same
program. A relay remembers nothing; a home is known while its socket is
up; any relay serves any home, and the home decides who it talks to.

| Door | Who | What the relay sees |
|---|---|---|
| `wss://<relay>/hosts` | a home | its id and secret, then frames it routes |
| `wss://<relay>/h/<home>/pipe` | a phone's sealed line | that a pipe exists; frames pass unread |
| `https://<relay>/h/<home>/…` | a browser without the launcher (path mode) | everything: TLS ends here; one home per phone, since storage is origin-scoped |
| `https://<home>.<domain>/…` | the same, subdomain mode | everything; one origin per home, needs a wildcard certificate |

Frames on the home socket: `req`/`res`/binary chunks/`end`/`abort` for the
page doors, `pipe-open`/`pipe-close{code,reason}` plus chunks under the
pipe's id for sealed lines, `ping`/`pong` for liveness. Bounds: the 33rd pipe
on one home is refused (`4429`); a phone that stops reading is dropped at
4 MiB buffered (`4413`); a home that is away closes a pipe at once (`4502`);
the relay refuses request bodies past 1 MiB and the arm past 64 KiB.

**The launcher (`launcher/`).** A Tauri shell whose one page asks for a
pairing code, looks up which home shows it, and hands the Rust side the
lines and fingerprint (`open_line`). `LineKeeper` dials the nearest line and
keeps it the way autossh keeps a tunnel: the door on `127.0.0.1` never
moves, a dead line is redialled behind it on the next request, and while
the home is away the page sees a `502` with a sentence ("Tend at home is
not on the line") rather than a broken socket. `proxy.rs` is a hyper HTTP/1.1 server on that door: it passes Host
and Origin through, strips hop-by-hop headers, and turns each request into
one sealed request line; a body nobody reads is dropped and the line
carries on. The page then fetches as it would on the LAN and knows nothing
about relays. The launcher remembers `{lines, fingerprint}` and opens the
door on its own next launch.

**Liveness, both ends.** The carrier (`relay-link.ts`, which also carries
machine endpoints) pings its relay 30 s after the greeting and after every
answered pong, hangs up when a pong is ten seconds late (`4408`), then
redials on `RELAY_LINK_LADDER_MS` (1 s doubling to 30 s) for as long as the
gateway is on; the relay pings homes on the same cadence and drops one silent
for a minute. The arm's own `/pipe` and both relay doors honour
buffered bytes: the answer loop pauses at a 4 MiB ceiling, and the sealed
door counts the bytes it has accepted but not yet sealed, so the ceiling
holds against the seal chain and no socket runs into a runtime's
backpressure limit.

**Where to change it.** A new thing the phone may do is a daemon route
first (the arm answers the daemon's own routes as a paired phone — no
phone-only wire dialect); a new way to reach the arm is a new `GatewayLine`
kind in `phone-gateway-wire.ts` and one more door the launcher tries; a
change to the seal is a change to both `seal.ts` and `seal.rs` with
`interop.rs` as the judge; a new relay host is no code at all, only a URL in
Settings.

When editing, run the gates from the README: `bun test`,
`bun run check-types`, `cargo test` from `src-tauri/`, and judge by zero
failures, never totals.
