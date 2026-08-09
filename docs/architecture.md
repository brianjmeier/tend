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
nine verbs on one SDK (`draw`, and `sessions.{spawn,kill,revive,move,draw,
archive,restore,rename}`), held identically by context code, by agents
inside sessions, and by the user through the app — callers differ only in
scope, enforced by identity.

Five responsibility and process layers:

| Layer | Where | Language | Owns |
|---|---|---|---|
| Trusted context code | inside the daemon | author's TypeScript | the workflow: loops, commands, arrivals, draws |
| Daemon (`src/`) | one long-lived process per machine | TypeScript (Bun), Effect only internally | state document, wire, hosting, sessions, remote machines |
| Native shell (`src-tauri/`) | the app process | Rust | window, PTY attachment, settings, daemon lifecycle, the UDS bridge |
| Renderer (`ui/`) | the app's webview | React | pixels from plain view models; ephemeral state only |
| Program adapters | inside each session | shipped source | registering the derived tools in the agent |

Context code is *installed and trusted by the user* — the security boundary
is not around it. The hardening (exact decoders, allowlists, owner-private
files) is against accidents, drift, and the local multi-user surface, not
against the author.

The daemon is one implementation everywhere: the compiled macOS sidecar and
the Linux bundle carried to SSH machines are the same `src/daemon-sidecar.ts`
entry (§6). There are no kinds of daemon; the one on the user's computer is
simply the one holding the configuration, so it also distributes contexts
and merges every machine's stream into the one snapshot the app reads.

## 2. Modules, seams, and sources of truth

The modules below are deep where a small interface provides leverage to many
callers and keeps implementation knowledge local. Their seams mark where an
adapter can vary; they are not themselves a measure of depth.

### The state document and its one writer

- `src/state-document.ts` — the document shape (`revision`, `contexts`,
  `archived`, `invocations`, `retainedInvocations`) and its public
  projection `projectSnapshot`. `SessionRecord` keeps what the wire never
  sees: the recorded `launch`, the session `token`, the
  `terminalSessionId`. `frameOf` derives the standing frame from active
  conditions in the pinned `FRAME_KINDS` order. `decodeStateDocument` is a
  hostile exact-key decoder — an invalid file refuses boot loudly rather
  than starting empty.
- `src/state-writer.ts` — the deep module at the durable-mutation seam.
  Modules that own asynchronous effects (terminal calls, remote calls,
  teardown) perform those effects outside the writer; every accepted document
  change from every caller eventually enters as a synchronous pure update
  function applied by this one serialized writer. The writer bumps the
  revision, deep-freezes the result, persists whole-file via temp-write +
  `rename`, and only then resolves — *a verb's promise resolves on accept, not
  on render*. Monotonic revisions, immutable snapshots, and last-write-wins
  draw slots all fall out of this one rule.
- `src/snapshot-merge.ts` — the reading daemon's merged canvas: the local
  snapshot plus each machine's last-good remote snapshot, renumbered on the
  reader's own revision counter. Also the home of cross-machine ambiguity
  (`contextIsAmbiguous`, `sessionIsAmbiguous`) and the `reconnecting` /
  `provisioning` machine states.

**Per-daemon sources of truth.** Each daemon owns state beneath
`dirname(socketPath)`: the reading daemon normally uses the app's local-data
directory, while a provisioned daemon uses its private remote daemon root. The
reading daemon's merged local-plus-remote canvas is in-memory state for that
process; it is not written into its local state document.

| File | Truth it holds |
|---|---|
| `state-document.json` | that daemon's own hosted canvas: contexts, sessions (launch + token + terminal id), draws, conditions, archive, invocation store |
| `remote-context-ownership-v1.json` | the reading daemon's durable SSH declarations, including pending/unconfirmed ownership and confirmed activations (§6) |
| `hosted-staging/` + promoted trees | context source this hosting daemon was handed |
| `program-adapters-v1/` | the materialized pi shim + extension (§5) |
| `tend.sock` / `tend.sock.lock` | the wire and the pid lock the next daemon retires this one through |

Settings are the shell's truth (`settings.rs`, `settings.json` in the app
config dir), never the daemon's.

### The wire

`src/daemon-server.ts` serves HTTP framing — not REST — over the unix
socket: `GET /v1/health`, `GET /v1/canvas/stream` (NDJSON: `hello` with
build id, `status`, then coalesced snapshots, every line in the
`{protocolVersion, daemonInstanceId, streamId, sequence, type}` envelope),
`GET /v1/views/<contextId>/<fingerprint>` (immutable view bundles), and
`POST /v1/rpc/<name>` for everything else. The procedure namespace mirrors
the SDK: the nine verbs, `commands.<contextId>.<command>`, the reads
(`tools`, `sessions.attach`, `sessions.archived`), and the daemon-to-daemon
hosting procedures (`host.sync`, `host.activate`, `host.reload`).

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
`makeCommandProcedureResolver` resolves the live `commands.*` namespace at
call time. `src/daemon-channel-client.ts` is the strict client the reading
daemon uses to speak to another daemon's socket; it verifies the remote
`buildId` on hello.

### The authoring surface

`src/tend/index.ts` is the whole author contract: `defineContext`,
`local()` / `ssh()`, the `Tend` interface, and the public `Terminal` /
`Machine` seams. Two load-bearing derivations keep the "one list read
twice" promise:

- `TendVerbName` is a mapped type over the `Tend` interface itself, and
  `TEND_TOOL_DEFINITIONS` (the tool schemas served to agents and the app)
  is pinned equal to it by type and by test.
- A command's declared `input` (in `src/tend/command-schema.ts`'s JSON
  Schema subset) is simultaneously the runtime validator, the TypeScript
  type of `run`'s `input`, and the tool schema adapters serve.

`tend.manage` (backed by `src/managed-work.ts`) is public lifecycle
machinery, not a tenth verb: work registered synchronously against the
current activation has teardown invoked exactly once when the result settles
or the activation is replaced, removed, or shut down. Tend awaits that teardown
for at most five seconds; a timed-out teardown may continue outside the wait.
It never crosses the wire and never becomes a tool.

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
- `src/context-build.ts` — bundles and evaluates `tend.context.ts` with
  the daemon's own `tend` / `tend/terminals` modules synthesized in (no
  install step exists; the compiler identity is shared, so `defineContext`
  in author code *is* the daemon's), then re-validates the export through
  `defineContext` itself. 30 s evaluation timeout.
- `src/context-hosting.ts` — the reconciler and the largest hosting
  module: activations, hot reload (a failed reload keeps the last working
  version and wears `reload-failing`), duplicate-id arbitration,
  `context-unavailable` for removed contexts with retained sessions, the
  per-version view store, command invocation, and the delegation seam to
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
alive-poll (2 s) flips `alive` facts; `adapter-failing` is its voice.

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
  stream rides its own channel (`canvas_stream.rs`) and is exempt. The
  bridge moves bytes and knows no field names.
- `daemon.rs` — ensure/probe/retire: probe `/v1/health`, join on matching
  `buildId`, replace on mismatch through the pid lock (SIGTERM, wait,
  SIGKILL) — at most once, and never inside the 3 s startup grace, the two
  guards against a kill loop. Sessions survive retirement because they
  live in the terminal, not the daemon.
- `attachment.rs` — the take-over PTY. It runs whatever argv
  `sessions.attach` answered and names no terminal anywhere.
- `wire_vocabulary.rs` — `include_str!`s `src/wire-vocabulary.ts` so the
  crate rebuilds when the vocabulary moves and the shell's `buildId` is
  parsed from the same line the daemon exports. The version ring —
  `TEND_BUILD_ID` = `Cargo.toml` = `tauri.conf.json` — is pinned by test.

## 3. Principal user flows

**Discovery, activation, managed work.** Boot: writer restores the
document → program adapters materialize → session host → hosting `tick()`
→ session reconcile → *then* the wire opens (`daemon-boot.ts` — the first
snapshot a client reads is reconciled, never raw). A context directory
appears → fingerprint → build → validate → activate; the file's top level
runs once per activation, and each activation gets a fresh managed-work
scope. Edit the entry graph → rebuild, validate, atomically swap
activations (replacement publication never waits for old teardown; the old
scope drains bounded). Edit only the view → rebundle without reactivating.
Break the build → last working version keeps running under
`reload-failing`.

**Shells / Workers / Planner / PR Reviewers / PR Babysitters.** These are
template contexts, not features: full source shipped under the
`rebuild-plan.md` §9 deal, each the living proof of an SDK claim. Shells: one
command, one button,
one plain shell session — the copy-first quick start. Planner: the region
lists Linear tickets grouped Linear's way; its loop never auto-starts work,
and the declared `plan` command is normally dispatched by the human's **Plan**
CTA while remaining available as a tool to agents in that context. PR
Babysitters: a session
per watched PR, stacks read as stacks, CI trouble wears on the card.
PR Reviewers: sessions spawn on PR arrival, review starts on the human's
**Review** CTA by default (the same declared command is available to owning
agents), and a merged PR's session is killed and its checkout cleared — the
middle ground between automation and explicit trigger. Workers:
a session per assigned ticket — the cards-and-views proof. All of them are
ordinary `defineContext` values: loops restate the region from the world,
commands answer buttons and agent tools, paginated feeds walk to
exhaustion within a 1,000-page bound and fail closed on partial reads,
and every spawned process runner is `tend.manage`-registered so reload
drains it.

**Session lifecycle.** Spawn records machine + terminal as the session's
own facts for life and injects the credential. Kill removes from the
canvas; a self-died session lingers `alive: false`, revivable. Revive
clears the terminal's corpse first, then re-runs the recorded launch —
same id, same card, fresh token. Move is ownership only, legal between
contexts declaring the same machine and terminal; it clears the card's
context slot, the agent slot rides along, and the destination's `arrival`
closure runs after the move commits. Take-over: the app calls
`sessions.attach`, gets an `AttachCommand`, and runs it in its own PTY —
for remote sessions the argv arrives pre-wrapped in the master
connection's ssh (§6).

**Card draw and teardown.** A card has two independent slots — the
context's and the agent's — so two authors coexist without overwriting
each other. Draws are opaque to Tend end to end: `toJsonPaint` checks
JSON-serializability with a speakable path, the wire carries the value
untouched, and the author's own React renders it. Archive kills the
terminal session but keeps the record whole in the document's archive;
restore puts it back on its owner's region dead-but-revivable.

## 4. Credentials and native Pi tool discovery

At spawn and revive the daemon mints a session-scoped token and injects
`TEND_SOCKET` + `TEND_SESSION_TOKEN` into the process environment — never
into the recorded launch, so the durable document holds the current token
but a revive always re-mints. The daemon stamps every write with the
identity the token resolves to and scopes the served tool surface from it:
the direct reach (draw own card slot, kill self) plus the owning context's
commands, resolved at call time so a moved session's tools follow its new
owner.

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
any verb, any command, `tools` with an invocation id — first awaits the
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

**Connection.** `Machine.id` is derived by OpenSSH itself (`ssh -G`
resolution to canonical `user@hostname`) — aliases collapse, distinct
names stay distinct. One supervised ControlMaster per machine carries
everything: the tunnel (the `DaemonChannel` — a local socket path
forwarding the remote daemon's socket), provisioning commands, context
sync, the stream merge; each take-over is its own ssh *process* but joins
the master as a channel. Reconnect-with-backoff is Tend's own (the autossh
role), narrated on the `reconnecting` frame. During the current reading-daemon
lifetime, an interrupted stream leaves that machine at its last merged state
and calls answer the canonical unreachable message. After the reading daemon
restarts while the host is still unreachable, the durable ownership ledger can
restore declarations and reconnecting frames, but not the remote snapshot's
full last-good card/session state until the stream reconnects.

**Login environment.** Remote commands that act as the user — the daemon
launch and every attach — run through `/bin/sh -lc 'exec "$@"'`
(`remoteUserCommand`), so the user's own login environment applies without
Tend changing it. Provisioning probes that this works before touching
remote state.

**Artifact split.** The app carries two Linux artifacts: the gzipped Bun
runtime launcher (the big, rarely-changing half — content-addressed by
digest and Bun version) and the small minified daemon bundle (per Tend
build, ≤ 1 MiB). First provision transfers both; a healthy repeat
transfers neither; an ordinary Tend upgrade transfers only the bundle.
Install verifies the compressed digest, expands into a private stage
(bounded expansion), verifies the runtime digest, and atomically activates
a cache entry. The active pair is a directory of hard links to exact
runtime + bundle plus a two-digest manifest, replaced through six
separately-acknowledged crash-visible boundaries
(`provision-activation.ts`); every locked provision inventories those
names exact-name-first and restores the last complete generation or
rebuilds. Unsupported targets are refused read-only, before any remote
mutation — there is no partial provisioning path.

**Locks and identity.** Provisioning is one cross-process transaction per
canonical machine, held by a foreground process on a multiplexed channel;
the stable lock is an atomic hard link to a complete private owner record.
There is no time lease and no clock-based theft: a contender may recover
only an owner whose *exact identity* (lock shape, token, uid, inode,
`/proc` uid, complete argv) proves it stale, re-proved immediately before
each bounded TERM/KILL. The same law covers daemon replacement: the stable
pair is retired only after lock uid, `/proc` uid, runtime executable,
bundle, and complete argv all match, and only an observed process exit —
never a sent signal — proves retirement. A daemon started but failing its
health check is retired by captured launcher pid under the same
exact-identity proof.

**Sync and activation.** Discovery walks only the user's computer; remote
daemons are told. The reading daemon collects one immutable transfer
snapshot (fingerprints and canonical digest all derived from that
snapshot's exact bytes), sends it (`host.sync`), and the hosting daemon
recomputes the digest, stages, re-inspects the exact staged tree, promotes
atomically, exact-reinspects the promoted tree, and rolls back on
mismatch — always preserving at least one fully inspected generation.
`host.activate` returning the exact fingerprint/digest/receipt is the only
acknowledgement; a sync merely reporting "already active" is not.

**Durable ownership.** Confirmed remote ownership lives in the versioned
ledger (`remote-ownership.ts`), restored at boot *before* discovery — so
offline deletion or relocation of a context directory cannot orphan its
remote activation. Retirement flows through the same protocol that
created ownership: a disappeared/changed declaration first syncs a
tombstone to the old host; an unreachable old host keeps retirement
pending under `reconnecting` rather than falling through. Duplicate ids
are arbitrated across local and every remote source before any activation
work; a collision freezes the running claimant and fails routing closed
with the duplicate-declaration message. Ledger commit precedes any
acknowledgement, so a lost response replays the same invocation instead
of reactivating.

**Not owned.** Tend manages the connection, never the credentials
(auth is `~/.ssh/config`'s business); it never touches the user's shell
configuration, terminal config, or Pi setup on either end. Remote
daemon/provisioning/hosting state lives under Tend's private daemon root
(`/tmp/tend-daemon-<uid>` unless configured); terminal-owned zellij/tmux
universes and wrapper stores use their own private paths on the hosting machine.
An unsupported target is refused rather than half-provisioned.

## 7. Failure and recovery invariants

The recurring laws, and where tests cross each interface:

- **Accept is durable.** A verb resolves only after the writer persisted
  the document (`state-writer.test.ts` inspects the real file). A
  replacement daemon restores the canvas, draws included.
- **One writer, one order.** All state-document mutation serializes through
  `StateWriter.write`; asynchronous effects and their concurrency live outside
  the document.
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
- **Retries are safe everywhere.** The invocation store answers repeated
  ids with stored results, spawn included; store failure is ambiguous,
  never a refusal (`daemon-server.test.ts`). `host.reload`'s receipt is
  persisted in the same revision that activates the pair
  (`context-hosting.test.ts`, `remote-hosting.test.ts`).
- **Exact identity or nothing** on every remote mutation: locks, daemon
  retirement, staged-tree promotion, orphan recovery
  (`machine-provisioner.test.ts`, `machine-provisioner-adversarial.test.ts`
  — the latter drives real `sh` against scripted `/proc` trees).
- **Fail closed on ambiguity.** Duplicate ids, multi-machine session
  claims, unreachable owners: routing refuses with the speakable message
  (`remote-routing.test.ts`, `remote-contexts.test.ts`,
  `snapshot-merge.test.ts`).
- **Shutdown joins everything it admitted** — managed work drains bounded,
  admitted SSH commands and streams settle before retirement, endpoint
  unlink only removes the exact captured inode
  (`managed-work.test.ts`, `machine-ssh.test.ts`,
  `daemon-sidecar.test.ts`).
- **The two ends of the wire agree by test**: `walking-skeleton.test.ts`
  runs the real daemon socket through the real renderer decoder into
  rendered React; `tend-view-runtime.test.ts` pins the view-bundle
  externals against every live namespace; `wire_vocabulary.rs` pins the
  shell to the TypeScript vocabulary at compile time.

## 8. Directory map and extension guidance

```
src/                     the daemon and both SDKs
  state-document.ts        document shape, projection, frame derivation
  state-writer.ts          the one serialized writer (THE seam)
  snapshot-merge.ts        multi-machine merge + ambiguity
  daemon-server.ts         wire: health/stream/views/rpc + invocation store
  daemon-sidecar.ts        the executable entry; wires the whole graph
  daemon-sidecar-lifecycle.ts / daemon-boot.ts   startup custody, boot barrier
  daemon-channel-client.ts strict client for another daemon's socket
  procedures.ts            verb/command procedure table (exhaustive by type)
  tend/index.ts            the author contract: defineContext, Tend, Terminal, Machine
  tend/command-schema.ts   input schema language (one declaration, four consumers)
  tend/terminals.ts        zellij + tmux free defaults (droppable source)
  tend-handle.ts           the handle impl; toJsonPaint; MutationLease
  managed-work.ts          tend.manage scopes
  context-discovery.ts     directory walk, dual fingerprints, transfer snapshot
  context-build.ts         bundle + evaluate a context with builtin modules
  context-hosting.ts       the reconciler: activations, reload, duplicates, views
  loop-host.ts             loop scheduling/backoff; the Timers seam
  session-host.ts          session custody: spawn/revive/kill/move, poll, orphans
  condition-narration.ts   per-kind frame ownership
  machine-ssh.ts           identity resolution, ControlMaster pool, retirer
  machine-provisioner.ts   runtime/bundle install, locks, daemon replacement
  remote-hosting.ts        the hosted side of host.sync / host.activate
  remote-contexts.ts       the reading-daemon coordinator + ssh gateway
  remote-routing.ts        user-call forwarding + ambiguity refusal
  remote-ownership.ts      the durable ownership ledger
  context-transfer.ts      deterministic transfer digest
  context-view.ts / context-view-surface.ts   view bundling + seam interface
  program-adapters/        pi extension + shim materialization
  wire-vocabulary.ts       imports nothing; FRAME_KINDS, TEND_BUILD_ID
  product-copy.ts          byte-exact user-facing sentences
ui/                      the renderer: App, RegionView, tend-ui, client layer,
                         attachment windows, visual harness (fixtures, no daemon)
src-tauri/               the shell: uds bridge, canvas stream pump, daemon
                         lifecycle, PTY attachment, settings, vocabulary pin
scripts/                 sidecar + Linux artifact builds (three artifacts)
examples/contexts/       the template contexts, each with its own tests
```

**Extending Tend, by kind of change:**

- *A new power* is a new verb: extend the `Tend` interface, add its
  `TEND_TOOL_DEFINITIONS` entry (the type equation forces both), its
  procedure arm, and its cross-language tests. The existing generic Rust RPC
  allowlist arm already carries syntactically valid procedure names; a new verb
  does not need a new Rust route arm. Anything short of a verb must be a context
  command instead.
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

**Current recommendation: keep Tauri.** The renderer already reaches native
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

When editing, run the gates from the README: `bun test`,
`bun run check-types`, `cargo test` from `src-tauri/`, and judge by zero
failures, never totals.
