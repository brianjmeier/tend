# Tend architecture

*What is built, how it fits together, and where to change it. Public contracts
live in the [SDK](../packages/tend/README.md), with focused decisions in
[ADRs](adr/). Read the sections relevant to the change.*

## 1. The product and the ownership layers

**Tend is a library; the daemon hosts what you define with it.** A user
writes a workflow as trusted TypeScript — a *station* — and Tend renders
it. Tend core interprets nothing it is handed: what counts as a worker, a
PR, or a review is station code's business. The `Tend` interface and its
`TEND_TOOL_DEFINITIONS` catalogue define the public verbs and reads. Station
code, agents inside sessions, and the app use the same powers; callers differ
in scope, enforced by identity. Each descriptor is stamped `kind: "verb"` or
`kind: "read"`, and tool schemas and app affordances derive from that catalogue.
Lifecycle registration through `manage` stays local to an activation.

| Layer | Where | Language | Owns |
|---|---|---|---|
| Trusted station code | inside its owning daemon | author's TypeScript | workflow loops, actions, arrivals, heard prompts, draws |
| Daemon (`apps/daemon/`) | one long-lived process per machine | TypeScript (Bun), Effect only internally | state, wire, hosting, sessions, remote machines, phone gateway and home end of the seal |
| Native shell (`native/tend-shell/`) | desktop or mobile app process | Rust | platform lifecycle and capabilities; shared sealed connection, line keeper, and local proxy |
| Platform entry points (`apps/desktop/`, `apps/mobile/`) | the respective webview | TypeScript | client and capability adapters, platform bootstrap and packaging |
| Shared renderer (`packages/renderer/`) and kit (`packages/kit/`) | desktop and phone webviews | React | pixels from plain view models and explicit authored presentation; ephemeral state |
| Public contracts (`packages/tend/`, `packages/protocol/`, `packages/boards/`) | their consumers | TypeScript | authoring surface, wire/presentation contracts, pure board data and operations |
| Program adapters | inside each session | shipped source | registering the derived tools in the agent |

Station code is *installed and trusted by the user* — the security boundary
is not around it. The hardening (exact decoders, allowlists, owner-private
files) is against accidents, drift, and the local multi-user surface, not
against the author.

`apps/daemon/src/bootstrap/sidecar-entry.ts` is the packaged executable router. Its ordinary mode
loads the long-lived `apps/daemon/src/bootstrap/daemon-sidecar.ts`; its other mode runs the
short-lived discovery worker described below. The router reads its mode flags
from leaves, and the daemon reaches the worker client lazily
(`stations/station-discovery-worker-dispatch.ts`), so a worker child evaluates
only the discovery and build modules it runs, never `effect` or the daemon's
runtime. The reading and hosting custody roles are detailed in §6.

The [daemon runtime decision](adr/2026-09-05-daemon-effect-runtime.md) selects
consistent internal Effect ownership after the bounded supervisor comparison.
Bootstrap supplies one common runtime, with owned scopes for supervision,
discovery, activation, loops and managed work. The remote coordinator, hosting
queue, gateway and pool also use its joined ownership, as do session retirement,
conversation work, mailbox waits, terminal readers, wire handlers and durable
publication. The dated runtime inventory records scoped Linux checks and
their failures and limitations; it does not establish a full-suite pass.
EFF-04.4 and EFF-05.4 still require source-matched behavior/resource evidence,
the Mac matched comparison, native/device acceptance and real SSH devbox
gates (see the
[finish inventory](../backlog/research/2026-09-06-runtime-finish-inventory.md)).
No authored API, pure data transform,
external Pi extension or native Rust owner is converted by this decision.
[Daemon runtime ownership](daemon-runtime-ownership.md) is the authoring rule
for those owners — how a scope is taken, the five phases, synchronous admission,
the foreign Promise/callback adapter, the mechanical gate and the owner
checklist.

## 2. Modules, seams, and sources of truth

The modules below are deep where a small interface provides leverage to many
callers and keeps implementation knowledge local. Their seams mark where an
adapter can vary; they are not themselves a measure of depth.

### The state document and its one writer

- `apps/daemon/src/state/state-document.ts` — the document shape (`revision`, `stations`,
  `archived`, `invocations`, `retainedInvocations`, `requests`) and its public
  projection `projectSnapshot`. Each station's `updatedRevision` is the
  owning writer revision of its last serialized public change;
  `sameVisibleStation` compares that projection canonically, ignoring the
  stamp itself, object prototypes, and JSON object-key insertion order.
  `SessionRecord` keeps what the wire never
  sees: the recorded `launch`, the session `token`, the
  `terminalSessionId`, the durable `mail` mailbox (its own monotonic
  `revision`, retained `bytes`, and message bodies), and the
  `lifecycleOwner` recorded at spawn when the spawning station declares a
  `sessionLifecycle` section. Both are optional exactly like
  `updatedRevision`, so documents written before them decode unchanged; the
  wire's sessions carry only the `mail: {revision, count}` summary
  `projectSnapshot` derives, never a body or an owner.
  `frameOf` derives the standing frame from active
  conditions in the pinned `FRAME_KINDS` order. `decodeStateDocument` is a
  hostile exact-key decoder for the *current* shape only: it never
  backfills a fact an older build did not write. `requests` is the list of
  durable requests between stations on this daemon (SDK-08): each
  `RequestRecord` is the SDK's `StationRequest` — `from` stamped from the
  caller, `to`, an opaque `kind`, `input` and outcome — plus the
  `openedRevision` of the commit that opened it; the decoder requires the
  list in strictly ascending `openedRevision` order with unique ids, so a
  receiver reads one total order.
- `apps/daemon/src/stations/station-requests.ts` — the one owner of that
  list, built by the session host beside mail on a child of its scope.
  `open`, `progress`, `settle` and `forget` are plain commits through the writer (each
  checks the scope's admission and refuses with the shutdown sentence once
  it closes); `list` reads the current document. The rules each applies —
  who may, every bound, every refusal's words — are
  `packages/tend/src/request-rules.ts`, pure transitions over a list that
  the request test kit in `tend/testing` applies too. `to` must name a
  station in this daemon's document (ADR 2026-09-23). A sweep at start and
  one subscription keep the list honest: a receiver whose record leaves the
  document has every request still pending to it refused in its name, an
  answered request whose station sender has gone is dropped, and every
  request of a session sender that has gone is dropped. Hosting projects
  `ctx.requests` (pending to the station) and `ctx.asked` (opened by it)
  from the same committed document as `ctx.sessions`; a session-owned
  station's `listRequests` reads only its own. `projectSnapshot` adds each
  station's `requests: { waiting, asked }` counts — never a body — which the
  board stream and the daemon channel decode as an exact pair, and the
  writer stamps a station's recency from that same projection; the renderer
  reads rows on demand through `requests.list` (`listRequests` on the
  client port; remote-routing sends a remote station's read to its
  machine), re-reads them while open as the counts move, and prints them
  with the kit's `RequestList`. A pending row's Refuse (`refuseRequest` on
  the client port, `requests.settle` with a one-line refusal and the
  station's `stationId`, which remote-routing sends to the station's
  machine) is the person's hand; the rules in `request-rules.ts` let the person answer a
  request to any station, and a session only one addressed to the station
  that holds it.
  While a request is pending, the station it is addressed to (or a session
  it holds) sets or clears one line on it with `requests.progress({ id,
  note })`; both sides read it as the pending outcome's `progress`. A note
  that changes stamps the recency of the receiver and the sender's station,
  so an open request panel reads the rows again.
- `apps/daemon/src/state/state-document-version.ts` — the file's version and
  the migration ladder (CS-05). The persisted file wears two envelope keys
  the in-memory document never carries: `schemaVersion`
  (`STATE_DOCUMENT_SCHEMA_VERSION`, the ladder's length) and `buildId`, the
  `TEND_BUILD_ID` of the build that wrote it. `restoreStateDocument` reads a
  parsed file by walking `STATE_DOCUMENT_MIGRATIONS` — one rung per version,
  applied to the raw JSON from the file's version up to the current one —
  and only then the strict decoder. A rung's place on the ladder is the
  version it lifts, so adding a migration is appending one rung (`bumpOnly`
  when an older document already reads as the new shape) and testing what it
  does; the version, the boot note and the climb tests follow from the
  ladder. Version 0 is the unversioned document
  every earlier build wrote; its rung supplies the facts that used to be
  backfilled ad hoc: `updatedRevision` 0 for a station written before
  recency and first-sighting `createdAt`/`lastActiveAt` for a session
  written before the clocks (ledger 18 a), and the `writerBuild` stamp the
  last unversioned build (CS-04, #101) put on the document itself is read as
  the file's `buildId` and dropped from the document. The 1 → 2 rung names
  the user as the hand of a failed launch written before the caller was
  stored (PR-03); the 2 → 3 rung drops the retired Inbox feed — the
  document's `inbox` record, each station's `inboxItems`, and the refused
  actions' `failed` records it listed (a replayable answer keeps its outcome
  and message; one kept under a minted key only for the feed goes whole); the
  3 → 4 rung adds the empty `requests` list — no request stood before them. A new
  optional field needs no rung; a field the decoder must be
  able to require gets one, and the ladder is the only place a "written
  before X" rule may live. A file a newer build wrote — a `schemaVersion`
  newer than this build's, or the same schema under a build that orders
  after this one in `packages/protocol/src/build-version.ts`'s SemVer,
  prerelease-aware order (CS-04's rule; a build id that is not a version
  orders nothing) — is refused with both versions and both builds named
  (`StateDocumentNewerError`) and is never treated as corrupt: it stays
  where it is, no older generation is consulted, and the daemon exits 1 —
  booting from older state would fork what the newer build recorded, and
  an older build rewriting it would drop what it cannot represent.
- `apps/daemon/src/state/state-document-store.ts` — the document on disk:
  kept generations and quarantine. Beside `state-document.json` the writer
  keeps the last **three** accepted documents
  (`STATE_DOCUMENT_KEPT_GENERATIONS`) as `state-document.json.1` (newest)
  to `.3`: each commit writes and syncs the replacement in its private
  temp, then shifts the generations by rename and copies the standing file
  to `.1` (its own synced temp, renamed into the slot), then renames the
  replacement over the current name. The current name is never absent —
  the remote user service's `ExecStartPre` requires `state-document.json`
  itself before the daemon can run any recovery, so a crash between keeping
  and replacing must leave the name standing — and every file has exactly
  one link: a generation is a copy under its own inode, never a hard link,
  because that same preflight and the state migration refuse a document
  with more than one link. Only a standing regular file is kept: an absent
  one shifts nothing (the generations already are the previous accepted
  documents), and a directory or symlink at the name
  is not copied into a slot but left for the replacement's rename to refuse,
  so a blocked destination still fails the commit loudly; a shift that
  fails is logged and the commit proceeds. Opening reads the current file and then each
  generation newest-first: a file that is not JSON or does not decode is
  renamed aside as `<name>.rejected-<ISO stamp>` and the reason and both
  names are written to the daemon log; the first document that decodes is
  the one the daemon boots from, and none at all means empty. A migration,
  a boot from a kept generation or a quarantine is committed at once under
  this build's version (one revision), so the next boot reads the current
  file as itself and a first sighting is stamped exactly once. Every
  refusal, quarantine and migration is a `daemonLog` line a person can
  read; a permission or I/O failure on the current file is still a boot
  failure, not a quarantine. Opening a document another build wrote keeps
  its bytes as `state-document.json.before-<that build>` (own inode, any
  older slot removed); the generations rotate past it. `tend-daemon
  --prepare --state-directory <dir>` restores a private copy of the first
  generation present under this build and exits 0, or 1 with the refusing
  sentence, before the lock or any migration (`bootstrap/daemon-prepare.ts`).
  `tend rollback` (`apps/cli/src/rollback.ts`) sets the newer document and
  its generations aside as `state-document.json.rolled-back-<build>`
  (`.~N~` when that name is taken), moves the slot back over the document
  and the previous app back from `installs/previous/`, and chooses the
  downgrade of every remote whose last deployed build is newer; the next
  deploy to that remote does the same with the remote's own slot
  (`machines/remote-downgrade.ts`).
  The writer commits the document as a spine and its parts
  (`state-document-parts.ts`, layout `parts-v2`): every session record,
  every station's draw, every archived session and the invocation store
  are each a content-addressed file `state-parts/<sha256>.json`, and
  `state-document.json` keeps the rest of the document with each of those
  places naming its part's hash. The archive is named by its index
  (`archive-index.ts`): a part listing per archived session only what lists
  and lookups need (id, callsign, station, name, a subtitle cut to 80
  characters, refs, machine, dates, board ids) and the hash of its cold
  record, so archiving one session writes that record and the index, never
  the archived mail and runs again. The same index answers
  `sessions.archived` with a `revision`; a caller passing the revision it
  holds is answered `{ unchanged: true }`, and the home daemon and the
  installation client ask each machine with the revision it last gave.
  A `parts-v1` spine, whose archive part holds whole records, still opens
  and is rewritten as `parts-v2` on its next commit; its before slot keeps
  `tend rollback` working. A commit writes and syncs only the parts no
  file holds yet (the encoder remembers each frozen record it already
  hashed, so an unchanged record costs nothing), syncs `state-parts/` once,
  then commits the spine exactly as above. After the commit, a part no
  `state-document.json*` file names any more — current, kept generation,
  before slot, rolled-back or rejected — is removed, so every document on
  disk still opens. Opening joins a spine's parts, checking each against
  its hash; a spine with a part missing or wrong is refused like any other
  undecodable generation. A document written whole (an earlier build, the
  offline maintenance tools' `saveStateDocumentFile`, the state migration's
  stage) opens as it is and is rewritten as a spine on its next commit;
  `readJoinedStateDocument` reads either form whole for tools and tests.
  The spine keeps the pretty-printed envelope, so the remote downgrade's
  `buildId` read is unchanged. Opening also removes the temporary files a
  crash left beside the document.
- `apps/daemon/src/state/mail-tail.ts` — what a conversation's mailbox
  keeps once its mail is spoken: every message not yet spoken, and of the
  spoken ones only a newest tail, never fewer than one: `MAIL_TAIL` (8
  within 32 KiB), or `MAIL_TAIL_WITH_REFS` (64 within 128 KiB) for a
  session that carries any ref, so the mail among a ref keeps its history
  (ADR 2026-10-15 mail among a ref); `bytes` counts what is kept. Mail delivery applies it each time it records how far mail
  was spoken, and the writer applies it once at open. A session that is not
  a conversation reads its own mail through `sessions.messages`, so its
  mailbox is never trimmed.
- `apps/daemon/src/state/state-writer.ts` — the deep module at the durable-mutation seam.
  Modules that own asynchronous effects (terminal calls, remote calls,
  teardown) perform those effects outside the writer; every accepted document
  change from every caller eventually enters as a synchronous pure update
  function applied by this one serialized writer. The writer bumps the
  revision, stamps only stations whose public projection changed,
  deep-freezes the result, and persists through the shared durable document
  owner before publishing or resolving — *a verb's promise resolves on accept, not
  on render*. Monotonic revisions, immutable snapshots, and last-write-wins
  draw slots all fall out of this one rule. A synchronous `beforePublish`
  handoff transfers committed resource custody before subscribers observe the
  revision. Conditional updates may leave the document unchanged; restating
  an identical normalized draw avoids a revision and whole-file write.
- `apps/daemon/src/state/durable-document.ts` — serialized commit-before-publish
  ownership shared by the state writer and phone gateway. A failed save leaves
  the prior in-memory value intact, so retries cannot claim speculative success.
  An uncertain commit fences later writes until the owner is reopened.
  `apps/daemon/src/state/owner-file.ts` creates a private exclusive temporary
  file, syncs its contents, atomically renames it, then syncs the parent
  directory. Failure after rename is explicitly ambiguous rather than treated
  as a rollback. The machine endpoint ledger may reconcile that ambiguity only
  by rereading the exact candidate and successfully syncing its directory.
- `packages/protocol/src/snapshot-merge.ts` — the installation's transport-independent merged canvas: the local
  snapshot plus each machine's last-good remote snapshot, renumbered on the
  reader's own revision counter. It extends the local writer clock and
  re-mints every later visible local or remote station change onto that one
  comparable clock; raw remote revision magnitudes never escape. A remote
  station's first observation is a neutral revision-0 baseline, not invented
  activity. Also the home of cross-machine ambiguity
  (`stationIsAmbiguous`, `sessionIsAmbiguous`) and the `reconnecting` /
  `provisioning` machine states. Behind `reconnecting` stands the typed
  connection state (`packages/protocol/src/connection-state.ts`): the frame's
  `detail` is that state's sentence — a first drop still reads
  `The machine "…" is unreachable.`, later attempts say
  `Reconnecting, attempt 3` or `Reconnect attempt 2 failed: the daemon is
  another Tend build.` — and a tolerated heartbeat miss (the phone line's;
  a machine's misses live in its SSH master) shows no frame.

**Diagnostics.** `apps/daemon/src/runtime/daemon-log.ts` is the daemon's one
sink: `daemonLog.info/warn/error(message, detail)` writes a timestamped,
levelled line with the detail's stack and cause chain to `<state>/daemon.log`,
synchronously and without ever throwing, and echoes it to stderr whenever
stderr is somewhere else (a terminal, a test's pipe). The shell already points
the child's stdout and stderr at the same file, so a `console.error` and a
worker's stderr land there without a code path of their own. Rotation is
copy-then-truncate at 4 MiB with three generations kept: every holder of an
`O_APPEND` descriptor — the shell's hand-off, the sink, an inherited worker
stderr — follows the truncate back to offset zero, where a rename would leave
them writing into the retired file. The shell rotates by rename only before a
spawn, when nothing holds the file. `tend diagnose` prints the tail and, with
`--export`, bundles it with the trace ring read through `diagnostics.read`
([cli.md](cli.md)). The bootstrap chooses these numbers; a Rust test pins the
shell's copy to the protocol module.

**The shared homes (CS-06).** Each stability idiom is written once and
imported; a second copy anywhere is a defect, not a convenience.

| Idiom | Home |
|---|---|
| The injected clock (`Timers`, `realTimers`) | `packages/protocol/src/timers.ts`, re-exported as `apps/daemon/src/runtime/timers.ts` |
| A deadline on a foreign wait (`withDeadline`, the expiry answering, refusing, or returning the aborted work itself) and on an event (`armDeadline`, released synchronously) | `packages/protocol/src/deadline.ts`, re-exported as `apps/daemon/src/runtime/deadline.ts` so the relay races the same wrapper; plain-JS twin `apps/mobile/bootstrap/deadline.js`, pinned by `tooling/verification/deadline-twin.test.ts` |
| The named connection states (`ConnectionState`: connected, heartbeat-missed, reconnecting, reconnect-failed, exhausted, daemon-not-running), their sentences, the heartbeat policy (5 s, dead at 4 misses, bounded when configured), the reconnect grace, and the person's side of an absence: `TransientFailure` (a refusal coded `machine-unavailable`, a 5xx, a request that never arrived) and `UNREACHABLE_AFTER_MS` (two minutes), the one window before anything says unreachable — the renderer resolves each machine's reach once (`packages/renderer/src/shell/machine-reach.ts`), so the sidebar, the chat and every listing read the same calm `reconnecting` until the window passes, and only then the indicator alone says Unreachable — once per machine in the sidebar, as a renderer-only `machine-unreachable` frame that keeps the board column a stub; a send, a station press or action, a session verb, an upload, a reload and the archive listing ride out the window under one invocation id (`packages/protocol/src/ride-out.ts`) and only past it fail for the person to see | `packages/protocol/src/connection-state.ts`, mirrored by `native/tend-shell/src/connection/state.rs`; both pinned to `connection-state-cases.json` |
| Heard-when ledger with TTL, earliest-expiry reaper, periodic sweep chain | `apps/daemon/src/runtime/liveness.ts` |
| The serialized step loop on a scope-owned fiber (`createSerialWorker`) | `apps/daemon/src/runtime/serial-worker.ts` |
| One admitted operation under a scope (`admitOperation`) | `apps/daemon/src/runtime/owned-operation.ts` |
| Where a failure with no caller goes (`report`, `reporterOf`, `reportFailure`), on the daemon log | `apps/daemon/src/runtime/report.ts` |
| The TERM→KILL ladder (`stopByLadder`) beside the kill-and-reap bracket | `apps/daemon/src/runtime/disposable-subprocess.ts` |
| Delay arithmetic (`cappedExponentialDelay`, `REOPEN_LADDER_MS`, `ladderDelay`) under the daemon's schedules, the SSH redial and the renderer's reconnects | `packages/protocol/src/backoff.ts` (schedules in `runtime/backoff-schedules.ts`) |
| The hostile decoder's primitives, refusal as a parameter (`decoderWith`) | `packages/protocol/src/decode.ts` |
| Who a daemon says it is on health and `hello` (`decodeDaemonIdentity`, `decodeReadyHealthIdentity`) | `packages/protocol/src/daemon-identity.ts`, mirrored by `native/tend-shell/src/desktop/daemon_identity.rs` |
| The NDJSON stream envelope, writer and reader | `packages/protocol/src/stream-envelope.ts` |
| `speakably`, `messageOf`, `throwFailures` | `packages/protocol/src/errors.ts` (the `tend` SDK keeps its own in `packages/tend/src/refusals.ts`; `tend/testing` carries a private copy because it is installed as a lone runnable file) |
| The wire's shape version (`WIRE_PROTOCOL_VERSION`) | `packages/protocol/src/wire-vocabulary.ts` |
| The fault harness (CS-07): the mock transports behind the channel client's `fetch` and the native line's door, the real-socket variant over a forwarded Unix socket or a loopback OpenSSH master, and the named cases | `tooling/verification/fault-harness/` and `native/tend-shell/tests/fault_harness.rs`, documented in `tooling/verification/fault-harness.md`; the smoke variant runs in `.github/workflows/fault-harness.yml` |
| Rust: the `{code, message}` issue, the HTTP response head, the private atomic replacement, the window-owned stream slots | `native/tend-shell/src/desktop/{issue,http_head,atomic_file,stream_slots}.rs` |
| Plain-frame and control vocabulary of the sealed line, in both languages | `packages/protocol/src/seal-framing-cases.json`, read by `apps/daemon/src/phone/seal-framing.test.ts` and the tests in `connection/{seal,line}.rs` |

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
| `state-document.json` (+ `.1`…`.3`, `.rejected-<stamp>`, `.before-<build>`, `.rolled-back-<build>[.~N~]`) | that daemon's own hosted canvas: stations, sessions (launch + token + terminal id + mailbox + lifecycle owner), draws, conditions, archive, invocation store — under a `schemaVersion`/`buildId` envelope; the three previous accepted documents beside it, any file the daemon refused set aside by name, the document the build before this one wrote, and the documents `tend rollback` set aside; the spine of the `parts-v2` layout |
| `state-parts/` | the document's content-addressed parts — sessions, draws, archive, invocation store — named by `sha256` and kept while any `state-document.json*` file names them |
| `machines/<id>/downgrade` + `machines/<id>/remote-build` | the reading daemon's per-remote downgrade choice (`tend rollback` writes it, the next deploy spends it) and the build that remote last ran |
| `remote-station-ownership-v1.json` | the reading daemon's durable SSH declarations, including pending/unconfirmed ownership and confirmed activations (§6) |
| `hosted-staging/` + `hosted-stations/` | station source this hosting daemon was handed, staged and promoted |
| `program-adapters-v1/` | the materialized pi shim + extension (§5) |
| `files/` | private machine-local attachment snapshots, leases, and durable session claims |
| `tend.sock` / `tend.sock.lock` | the wire and the pid lock the next daemon retires this one through |
| `daemon.log` (+ `.1`…`.3`) | the daemon's diagnostics: every `daemonLog` line, every bare `console.error`, the discovery worker's stderr and the shell's own restart notes, rotated at 4 MiB into three kept generations (`packages/protocol/src/daemon-log.ts`) |

A state directory a build before the station rename left is moved to these
names once, under the daemon lock, before any store opens
(`apps/daemon/src/state/station-layout-migration.ts`; ADR
`2026-09-30-station-rename.md`).

Settings are the shell's truth (`settings.rs`, `settings.json` in the app
config dir), never the daemon's. `stationsDirectory` names the stations root;
a file written before the station rename says `contextsDirectory`, which reads
as the same key and is saved under the new one.
The agent policy is the exception: which program, model, effort and account a
conversation runs on is resolved where it spawns, so the Tend-wide default, the
fallback ladder and each station's override live in that hosting daemon's
state document (`docs/adr/2026-09-30-agent-policy.md`). The ladder and the
fallback's rules are the person's configuration, edited in Settings › Agents
and written to the machine it names by `agents.configure` — each machine
keeps its own, since what a program means differs by machine; setup uses that
same procedure, never as a second copy. A ladder always carries its rules;
no ladder written
is no fallback, and no rule applies. Stations read the same fallback as
`ctx.fallback` (its `compactFromPercent` is the one compaction floor). A conversation the
ladder moved keeps the choice it came from on its record and, when the rules
say so, goes back at its first idle moment after that choice's limit resets,
whoever moved it since. A limit with no known reset on an account one of the
rules' probes watches holds that account until the probe's tiny turn is
answered. A conversation no rung can take waits, its glance saying
`waitingForAgent`, and the first agent in ladder order to come back takes it
with the prompt the limit refused.
A station may declare seats, `agents: { seats: { lead: { fence, ladder } } }`:
a named place for some of its sessions with its own fence and the ladder it
walks by name, beside the station's fence and the ladder that serves the
station. Only the station's own code puts a session into a seat
(`sessions.spawn` with `conversation.seat` or `resting.seat`); a person's
spawn naming one is refused, and so is a seat the station does not declare.
The seat is recorded on the conversation's run, so its usage-limit moves,
pins, revives, forks and the station's `sessions.landing` preview (given the
same `seat`) all walk the seat's ladder within the seat's fence.
`station-hosting.ts` resolves a seat from the running station; while the
station is loading or failed, or once it no longer declares that seat, the
session runs as a seatless session of that station rather than failing, and a
move to another station drops the seat.
A station may declare a model price ceiling, `models: { maxInputPerMillion,
defaults }`, in USD per 1M input tokens (the catalog's `cost.input` unit).
`conversations/model-limits.ts` owns the rule: a model above the ceiling, or
one whose catalog row reports no price, is refused for that station's
sessions. A subscription provider's model and any model on a home program
(Claude Code, Codex) pass it: they bill a sign-in, not a key's per-token budget. Every path that picks a model enforces it — `stations.configureDefaults`,
`sessions.configure` (model, and a program switch's target model; a switch
naming none takes the declared default for that program or is refused),
`sessions.spawn`, the station's own launches through `resolveStationChoice`,
and the fallback ladder, which skips a refused rung. A capped station never
inherits the Tend-wide default; when its effective choice is refused, the
launch takes the first of its declared `defaults` that is in the ceiling (or
whose program's catalog is not yet learned) and the daemon log names the
refused choice once. `stations.models` and a session's agent info mark each
refused row with its `refusal` sentence, and the model picker shows those rows
disabled with that sentence.

### The wire

`apps/daemon/src/transport/daemon-server.ts` serves HTTP framing — not REST — over the unix
socket: `GET /v1/health`, `GET /v1/board/stream` (NDJSON: `hello` with
build identity and optional deployment generation, `status`, then coalesced
snapshots, every line in the
`{protocolVersion, daemonInstanceId, streamId, sequence, type}` envelope),
`GET /v1/views/<stationId>/<fingerprint>` (immutable view bundles; the desktop imports every station's view into its webview, whichever machine holds the station, while the phone runs views from other machines in an opaque frame), and
`POST /v1/rpc/<name>` for everything else. The procedure namespace mirrors
the SDK: its catalogue verbs — `sessions.send` among them —
`actions.<stationId>.<action>`, the reads (`tools`, `sessions.attach`,
`sessions.archived`, and the mail reads `sessions.messages` /
`sessions.await`), and the daemon-to-daemon hosting procedures
(`host.sync`, `host.activate`, `host.reload`).
A board stream opened with a session credential (an agent's `tend board`) is
served the same snapshots without the person's draft board comments
(`apps/daemon/src/boards/draft-privacy.ts`); the person's socket and paired
devices receive drafts so an unsent comment follows the person between
devices.
The user-only `machines.upload.begin`, `machines.upload.append`,
`machines.upload.complete` and `machines.discard` infrastructure calls address
a machine rather than a session. The machine strategy executes them in process
for local stations or forwards them to the owning SSH daemon. An upload has no
size cap: the client sends it in 8 MiB pieces at consecutive offsets, `begin`
reserves its declared size against the machine's attachment allowance and
free-space reserve, and an upload left idle for ten minutes is dropped.

Request budgets are defined by `packages/protocol/src/request-limits.ts` and
mirrored in `native/tend-shell/src/request_limits.rs`: ordinary request bodies
cap at 64 KiB; only `POST /v1/rpc/machines.upload.append` gets room for one
base64-encoded piece of a file (`MACHINE_UPLOAD_CHUNK_BYTES`, 8 MiB) plus the
ordinary bound. The daemon, phone gateway, relay, and native
proxies apply the route-specific limit while reading the body. Sealed control
frames reserve the further base64 expansion and envelope overhead. Transport
chunking or an absent `Content-Length` does not bypass the budget.

The stream and every read are open to socket holders — the socket is
user-private — with mail the one deliberate exception: a call carrying a
session credential reads only that session's own inbox through
`sessions.messages` and `sessions.await`, and naming another is refused. The
one widening is `sessions.mailAmong`, which answers the mail between the
sessions that share a ref the caller carries. That is not secrecy against the user, who holds the socket; it
is the guarantee that an agent never reads as someone else. Authorship on
`sessions.send` is stamped from the same verified credential and never from
the body, and so is its metadata: the wire refuses `tags`, and `delivery` and
`when` are required. `ProcedureExecutionContext` is what carries that: the resolved
`caller` (user or agent, with its session and station) and the caller's
`AbortSignal`, so a bounded `sessions.await` ends when its request does
rather than outliving it.

Three identities deliberately answer different questions. `protocolVersion`
says only that the wire envelope has a compatible shape. `TEND_BUILD_ID` in
[`packages/protocol/src/wire-vocabulary.ts`](../packages/protocol/src/wire-vocabulary.ts) identifies the Tend
product build carried by health and `hello`: `<version>+<digest>`, where the
version is `TEND_BUILD_VERSION` and the digest is the twelve-hex source digest
`tooling/build/build-id.ts` hands every bundler, so two rebuilds of one version
differ. The relay joins its deploy stamp after the digest with a dot
(`<version>+<digest>.<stamp>`); a build made outside `build-id.ts` is the bare
version. Ordering reads the version alone (`build-version.ts`). An optional `artifactGeneration` identifies the exact Linux
runtime-and-daemon-bundle pair deployed on a remote host. Local daemons omit
it. Remote daemons capture it from their active manifest once at startup and
reuse it on health and `hello`. Generation is private deployment identity, not
a second product version or a public SDK concept (§6).

Builds compare by order (CS-04, 2026-09-10):
[`packages/protocol/src/build-version.ts`](../packages/protocol/src/build-version.ts)
is the one rule the daemon's provisioner, channel client, state writer and
snapshot merger share — SemVer 2.0 precedence, prerelease-aware
(`0.0.1-alpha.15` < `0.0.1-alpha.16` < `0.0.1`), build metadata ignored,
nonsense `incomparable`. (The desktop shell still selects its local daemon by
exact build, §12: it installs the daemon it retires.) A remote daemon on an
older or incomparable build is upgraded; one on a newer build is joined as it
stands and never silently downgraded. The downgrade is an explicit choice: the
person writes the remote's exact build to
`<state directory>/machines/<machine id>/downgrade`
(`apps/daemon/src/machines/remote-downgrade-choice.ts`); the skew sentence in
the daemon log names both versions and that path, and while such a machine
reconnects its `reconnecting` frame says the same, after the typed
connection state's own sentence (CS-03). The choice is spent by the
one attempt it authorizes — the provisioner removes the file the moment it
decides to downgrade, before any remote mutation — so a standing file never
re-arms the downgrade at the next reconnect. Same build, different
generation is still a rebuild the provisioner converges. This amends the
[alpha versioning decision](adr/2026-09-04-alpha-versioning.md): its
lower-alpha replacement proof now runs under the explicit choice, where its
rollback guarantee still holds. Mobile package build counters advance
separately from public SemVer.

The state document file records the build that last committed it — the
`buildId` of the CS-05 envelope beside `schemaVersion` — and the ladder in
`state-document-version.ts` refuses a file a newer build wrote by that order
before the first write, saying which two builds disagree (the same
`StateDocumentNewerError` as a newer schema version: left in place, never
quarantined, no older generation consulted; the `writerBuild` stamp the
last unversioned build put on the document is read as that `buildId` by the
0 → 1 rung). The two rules meet at an
explicit downgrade: the older daemon it installs refuses the state the newer
one wrote, so it never becomes ready — the readiness failure carries the
refusal in the remote log tail, and a persistent candidate rolls back to the
newer generation. A chosen downgrade is therefore honest but inert on a
machine the newer build has already written, until a person restores state
written by the older build (a kept generation the older build wrote, or a
fresh document).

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

`apps/daemon/src/transport/procedures.ts` builds the verb arms exhaustively over
`TEND_TOOL_DEFINITIONS` (`satisfies Record<TendVerbName, Procedure>` — a
new verb that misses a procedure arm fails to compile), and
`makeActionProcedureResolver` resolves the live `actions.*` namespace at
call time. `apps/daemon/src/transport/daemon-channel-client.ts` is the strict client the reading
daemon uses to speak to another daemon's socket; it accepts a same-or-newer
`buildId` on `hello` by the order of `build-version.ts` (an older one is
upgraded by the provisioner before a stream is ever opened, so an older or
unorderable hello fails closed, CS-04) and validates the optional
generation's strict shape.
No wait it makes on the peer is unbounded: unary calls and view reads have
the five-second deadline, the board stream's header fetch the same, the
board stream's reads and the forwarded conversation stream's reads a
five-minute idle bound (the hosting daemon says "still here" every minute),
and `machines.upload.append` forwards under `uploadDeadlineMs` of one whole
piece (sixty seconds plus two per MiB, `request-limits.ts`). Every refusal it raises is a
`MachineUnavailable` carrying the unchanged speakable sentence plus a
`reason` — `transport`, `deadline`, `refused`, `skew`, `local`,
`daemon-not-running` — and a `cause`; a protocol refusal and a hello of
another build are logged once per streak, not never.

The accepted [explicit diagnostic context decision](adr/2026-09-07-explicit-diagnostic-context.md)
defines the implemented closed transport-only parent carrier. Shared protocol
vocabulary/limits, the native unary adapter, desktop caller and daemon ingress
own that boundary. It adds no SDK argument, authority, durable invocation
identity or exporter. Invalid optional diagnostics are dropped independently
of strict operational envelopes. The broader tracing, inspection and overhead
proof remain on [TEL-01–03](../backlog/telemetry/spec.md).

### The authoring surface

`packages/tend/src/index.ts` is the whole author contract, re-exported from
its siblings: `handle.ts` (the `Tend` interface and wire types),
`catalogue.ts` (the tool definitions and their decoder), `machines.ts`
(`local()` / `ssh()` and the public `Terminal` / `Machine` seams),
`station-config.ts` (every key `defineStation` takes, each documented once,
in one screen), `station-admission.ts` (the refusals `defineStation` runs once,
and the readings the daemon takes off an admitted config), and `refusals.ts`
(how the surface refuses). Two load-bearing derivations keep the "one list
read twice" promise:

- `TendToolName` is a mapped type over the `Tend` interface itself
  (`manage` excluded as lifecycle-only), split into `TendReadName` and
  `TendVerbName`; `TEND_TOOL_DEFINITIONS` (whose schemas are served to agents and the app) is
  pinned equal to it by test and by one compile-time assertion covering
  both directions and both kinds. A missing entry, a read filed as a verb,
  or a verb filed as a read all fail to compile here rather than at a
  caller's expense.
- An action's declared `input` (in `packages/tend/src/action-schema.ts`'s JSON
  Schema subset) is simultaneously the runtime validator, the TypeScript
  type of `run`'s `input`, and the tool schema adapters serve.

**An action knows its caller.** `run`'s `ctx` is `ActionProps` — the
ordinary station props plus `caller`, an `ActionCaller` of `{kind: "user"}`
or `{kind: "agent", sessionId, callsign, stationId, refs}` resolved in
`station-hosting.ts` from the credential the wire verified, never from input.
The daemon stamps the session's callsign, station and the refs it wears
(kind and id) on every agent call, so a station names the speaker and knows
its role (a Lead's ref, say) even when it holds no session of it. A call
forwarded between daemons carries the callsign and station but no refs. `access: "user"` keeps an
action with the user; absent or `"station"` serves it to that station's
agents; `"all"` deliberately publishes it to agents in other stations on
the same daemon. A user-only action is omitted from every agent's served
tool list *and* refused at the daemon boundary when a session credential
calls it — the omission is presentation, the refusal is the boundary.

**`sessionLifecycle` is an optional authored section**: a required `remove(tend, event, ctx)` and an
optional `restore(tend, session, ctx)`, validated by `defineStation` like
every other key. When a station declares it, spawn records one narrow core
fact on the session — `lifecycleOwner: {stationId}`. It is a durable
dispatch address, not authored metadata: it rides the live and the archived
record, survives daemon restart, and never changes on move, so archive,
delete, and restore can still reach the code that owns the session's external
resources.

**Provider credentials are the host's, read through the handle** (CFG-05).
A station declares the names it needs — `credentials: ["LINEAR_API_KEY",
{ name: "GOOGLE_REFRESH_TOKEN", writable: true }]` — and reads them with
`tend.credentials.read(name)`; the one station that declares a name writable
may `tend.credentials.write` it back. Both are handle-only, like
`stations.host`: no catalogue entry, no wire verb, no agent tool, so a value
has no road into a transcript. `apps/daemon/src/stations/station-credentials.ts`
holds the store: one 0600 file per name under `<state>/credentials/` behind
a `CredentialBackend` seam a keychain can fill later. Each daemon keeps the
credentials of the stations it hosts and none crosses the machine link; the
user-only `credentials.list` (declared names, entered or not, per host) and
`credentials.enter` are what Settings › Credentials draws from.

`tend.manage` (backed by `apps/daemon/src/stations/managed-work.ts`) is public lifecycle
machinery — not a verb, not a catalogue entry, not a wire procedure: work
registered synchronously against the
current activation has teardown invoked exactly once when the result settles
or the activation is replaced, removed, or shut down. Tend awaits that teardown
for at most `OWNER_STOP_BOUND_MS` (one second, derived from the shutdown grace
in `apps/daemon/src/runtime/shutdown-budget.ts`); a timed-out teardown may
continue outside the wait.
If a fulfilled operation's teardown fails or times out, `manage` rejects with
the generic speakable teardown error. If the result already rejected or the
activation was retired, that primary error remains and cleanup produces only a
sanitized secondary diagnostic. `manage` never crosses the wire and never
becomes a tool.

**A closure's `ctx.signal` is its stop.** Every closure's props carry an
ordinary `AbortSignal`: a loop pass gets its own run's, aborted when the loop
stops; everything else gets the activation's, aborted the moment the
activation begins to retire. Authors hand it to their own `fetch`, timers and
subprocesses; `tend.manage` and `tend.sessions.await` already end with the
activation. A loop pass that ignores it is let go after `OWNER_STOP_BOUND_MS`
and reported, so a planned stop never waits on authored code
([daemon runtime ownership](daemon-runtime-ownership.md#cancelling-authored-work)).
A pass also has a deadline, `loopPassDeadlineMs(every)` = max(10 min,
10 × `every`): past it the host reports once (`[tend] the <station> loop pass
has run for …`), wears `loop-failing`, and aborts the pass's signal. The host
starts no pass while one runs: the next one waits for the hung one to end, and
one that still ignores its aborted signal a second deadline later is let go,
reported, and followed by the next pass after the failure wait. A let-go pass
may still be running, so the new pass can overlap it. Station code that shares
work between passes has to drop work begun past the deadline instead of awaiting
it: the lanes store does this for its own tick. A store tick begun more than 10
minutes ago is let go and the next tick runs a whole pass. The let-go pass stops
at its next step and never writes facts older than the ones the newer pass read.
The first let-go of a hang goes to the station's `onStuck` as `pass` trouble, and
nothing more is sent until a pass finishes. Which step a pass hung on is
the station's to say: an authored loop can race its awaits against the signal
so the pass ends with an error naming the step (the Fixers and Reviewers stations'
`lib/pass-step.ts`).

`apps/daemon/src/sessions/tend-handle.ts` implements the handle per activation. `toJsonPaint`
is the single JSON-serializability gate for every draw — it refuses with a
speakable path to the offending value. `MutationLease` is how a retired
activation's stale closures are fenced from writing through old handles.

### Hosting: discovery → build → activation → supervision

- `apps/daemon/src/stations/station-discovery.ts` — walks the stations root one level deep and
  fingerprints each directory twice: the *whole* tree (any change) and the
  *activation* graph (the entry's actual Bun-resolved import graph — a
  view-only change rebundles without reactivating). Also collects the
  bounded transfer snapshot for remote sync (4,096 files / 64 MiB,
  external links carried beside their logical anchors).
- `apps/daemon/src/stations/station-discovery-worker-{client,entry,protocol}.ts` — the resource
  boundary around those resolver-graph scans. Bun 1.3.5 retains substantial
  native bundler memory after repeated graph builds in a long-lived process,
  so each hosting poll fingerprints its complete, stably ordered directory
  list in one disposable sidecar process; a remote transfer snapshot gets one
  disposable process of its own. Request and response files live in a private
  temporary directory, responses are bounded, and the parent revalidates and
  freezes the result. This is deliberately neither a concurrency mechanism nor
  a semantic cache: every required byte is still inspected on every pass.
  Known source/transfer refusals return a separate result per directory, so an
  invalid graph cannot abort healthy discovery. Hosting displays the cause on
  the last-good activation or a directory-titled placeholder and retries on
  ordinary discovery. Unreadable child directories remain present instead of
  triggering removal. Stations-root and worker infrastructure failures still reject the pass;
  publication/journal callers still require every fingerprint to succeed.
  Remote sync prepares transfer bytes before asking hosting to retire a prior
  local activation or remote identity, preserving last-good work when collection
  fails between discovery and handoff. Durable recovery and ownership barriers
  still complete before the daemon exposes its wire.
- `apps/daemon/src/stations/station-build.ts` — bundles and evaluates `tend.station.ts` with
  the daemon's own `tend` / `tend/terminals` modules synthesized in (no
  install step exists; the compiler identity is shared, so `defineStation`
  in author code *is* the daemon's), then re-validates the export through
  `defineStation` itself. 30 s evaluation timeout.
- `apps/daemon/src/stations/station-hosting.ts` — the reconciler and the largest hosting
  module: activations, hot reload (a failed reload keeps the last working
  version and wears `reload-failing`), duplicate-id arbitration,
  `station-unavailable` for removed stations with retained sessions, the
  per-version view store, action invocation, and the delegation seam to
  remote machines. Each condition kind has one owner.
- `apps/daemon/src/stations/station-activation.ts` — one complete activation
  lifetime: its revocable handle, managed-work scope, and prepared loop. The
  writer's synchronous commit handoff installs the next activation and revokes
  the old one before publication. Retirement starts loop and managed-work
  cleanup exactly once and retains their drain promise even after the active
  pointer moves. A replacement does not wait for old work to drain.
- `apps/daemon/src/stations/station-view-store.ts` — the feature-owned immutable
  bundle lookup contract used by hosting, remote coordination, and transport.
  Hosting does not depend on the HTTP server to describe its view store.
- `apps/daemon/src/stations/loop-host.ts` — one-shot timer chains (a loop never overlaps
  itself), failure backoff (2×, 4×… capped at max(5 min, `every`)),
  `loop-failing` narration, the pass deadline, on the injected clock from
  `runtime/timers.ts`.
- `apps/daemon/src/stations/condition-narration.ts` — the one way any module speaks on a frame:
  replace exactly your own kind, write nothing when unchanged. Per-kind
  ownership holds by construction.

**Native stations (the second root).** A desktop daemon may be told the app
bundle's own `native/` tree beside the user's stations root. The bundle ships
one native — Workers (`examples/stations/brian/stations/workers`, its `lib`
link dereferenced, tests and `settings.json` left out). The daemon hosts a
native from a composed directory it owns (`<stateDirectory>/stations/<name>/`):
the shipped tree with the person's overlay laid over it by path. The overlay
is `<stationsRoot>/<name>/` holding no station entry — the person's files for
a shipped station, `settings.json` today. Composition is a real tree, so the
fingerprint, the transfer snapshot, the journal and remote sync see one
ordinary directory; it is rebuilt before the pass reads it whenever either the
shipped tree or the overlay changes, so an app update and a settings save both
land the same way. A directory in the user's root *with* an entry is a written
station and shadows the native by name — that is Customize's copy, and the
copy lands over a standing overlay with the overlay's files winning. Natives
update with the app because a pin records the build that activated the disk
pair: the first boot under a different `TEND_BUILD_ID` re-activates the
bundle's current source and answers an `unpinned-activation` frame for that
one pass. The dev harness and remote daemons are given no native root, so they host no
natives.

### Sessions

`apps/daemon/src/sessions/session-host.ts` owns session policy: authorization,
recorded identity, spawn/revive/move, and dispatch of the recorded lifecycle
owner on the archive/delete/restore path (60 s per hook invocation). A
conversation revive that finds its working directory gone asks that owner's
restore hook once, before the conversation's gate, then resolves it again.
`apps/daemon/src/sessions/terminal-runtime.ts` owns terminal custody: adapter
deadlines, unaccepted spawns, late completions, alive polling, and bounded orphan
reconciliation. The public `Terminal` interface is the adapter boundary.

The runtime retains a spawn/revive operation until its session fact commits;
the writer's handoff accepts it before publication, so an accepted terminal
session survives daemon shutdown. Refusal, timeout, or shutdown retires an
unaccepted operation. A late process identity remains owned and enters bounded
cleanup rather than becoming unreachable. Alive polling runs every two seconds
with bounded concurrency; the session host records the resulting `alive` facts
and speaks through `adapter-failing`. Shutdown joins owned work and makes a
final orphan reconciliation attempt.

`apps/daemon/src/sessions/session-mail.ts` owns the mailbox: the `send` verb and the two reads.
`send` commits through the same one writer as every other write, with the
bounds (1,000 messages and 1 MiB per mailbox; a body has no cap of its own)
applied in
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

`apps/daemon/src/sessions/saved-code.ts` owns a session's saved code: the
agent base verbs `code.save`, `code.list`, `code.get`, `code.remove` and
`code.run`, and the trusted-station reads `code.held` and `code.heldList`. A record (name,
kind fixed at first save, source, args, sha256, revision, who saved it and
when) lives on the session beside its boards, commits through the one
writer, outlives a restart and a program switch, and goes on archive or
delete. Only the session's own call reaches it. `code.run`
(`apps/daemon/src/sessions/code-run.ts`) runs a `program` in the isolate
below, whatever program the session is on: its one binding, `tools` (and
`tool(name, input)`), calls the session's agent-projected Tend tools by
their plain or `mcp__tend__` name, each judged exactly as the session's own
call: first by the checker at the session's program door as
`mcp__tend__<name>` where one gates that program, journalled as ungated in
`permissions.checks` where none does, and then dispatched through the same
procedures, grants and Tend door as the session's own MCP call, so a
program adds no reach. Each resolves `{result, isError, text}`, a refusal
included, so the program goes on. It reaches nothing else: no program tool,
no station action, no nested `code.run`. `render` and `check` records are
kept but do not run yet. One check in `packages/tend/src/saved-code.ts` owns the
limits: 64 KiB a source, 40-character names, 16 KiB of args, 64 records and
1 MiB a session.

`apps/daemon/src/isolate/` owns the isolate, where code an agent wrote runs
on Tend's side. Trusted station code calls `tend.isolate.run({ source, api,
timeoutMs })` (a handle-only verb, never an agent tool); the runner starts
this executable again in its `--tend-isolate` mode with an empty
environment at `/`, and the child runs the source as the body of an `async
function (api)` in a fresh `node:vm` realm that holds only the language's
own intrinsics, with `ShadowRealm` (which hands back a realm with `Bun` and
`process`), `console`, `WebAssembly`, `SharedArrayBuffer` and `Atomics`
removed and no dynamic-import callback. The one way out is `api`: each call
crosses stdin and stdout as a JSON line to the handler the station handed
in, and the answer comes back the same way, so no object of the child's
outer realm, let alone the daemon's, ever reaches the code. Each handler is
called with the call's arguments and a `signal` that aborts when the run
ends, however it ends, so work a handler started stops with the run. The
run is killed at its timeout, a line over 64 KiB is cut with a reason, a
run that calls `api` more than 128 times is cut, and the run is managed
work, so a retiring activation stops it. The child starts under `ulimit -t`
at one second past its timeout, so a busy run whose daemon died hard is
ended by the kernel, and under `ulimit -d` at 1 GiB, which Linux enforces
and macOS refuses, so on a Mac nothing bounds a run's memory but its
timeout. `code.run` holds one run per session at a time. A subprocess, not a Bun `Worker`: a Worker shares the
daemon's process, so one escape from its realm would reach the daemon's
memory, descriptors and environment. The realm is the only boundary:
`node:vm` is not a security mechanism, and the probes in
`isolate-runner.test.ts` (a computed `constructor` key, `Function`,
`process`, `Bun`, `fetch`, `require`, `import`, a shadow realm, a file
write) are its test surface, not a proof. Code that escapes the realm runs
as the user, with the user's files and network, the daemon's state and
credentials on disk among them, and a shell, outside the permission gate;
it does not reach the daemon's memory or environment. No OS sandbox wraps
the child yet, and `code.run` (SC-03) now runs agent-written programs in it.

`apps/daemon/src/conversations/conversation-host.ts` owns conversation
custody over the program's `ChildTransport`: it spawns the child from
`program.command`, runs the probe, encodes every verb (`prompt`, `abort`,
`withdraw`, `respond`, `configure`, `describe`, `history`) and folds each
decoded `ConversationEvent` into the durable conversation state — pending asks
with their `detail`, chips, the busy word, the queue, the program's
description. The host owns the queue for every program: a message queued
while a turn runs is held by the daemon, never handed to the program, so
`sessions.withdraw` can take it back and the turn's end delivers everything
held, whoever sent it, as the next turn in arrival order. Two or more
messages go under one `[tend held]` frame whose line for each item names its
author and its length (`from the user`, `from station <id>`, `from tend`,
`mail`, then `· N characters`), so no message can forge a block; a lone
message goes as it is. A batch stops before the item that would pass the
transport's `promptLimits` or push the joined text past the inline bound, so
only a single over-long message becomes a text attachment
(`packages/protocol/src/long-message.ts`). `readHeld` reads the frame back
into letters. Only a steer reaches a running program, where its transport
declares one, and steer is the delivery Tend chooses by default: the
composer's Send, the daemon's own mail and every station notice steer. pi's
steering mode is the user's own pi setting: Tend steers each message and pi
drains them per its own mode. `sessions.steer` moves a held message into the running turn
now, keeping its author. A steer counts as spoken only once the program reads
it back as a user item; a settle or exit before that drops it so its mail goes
again on the retry ladder. When a turn ends with only reasoning (no text, no
tool call, no stop, no open ask, nothing held), Tend sends the session one
nudge as Tend and none more until a turn produces text or a tool call; a turn
cut by length that carries only reasoning gets that one nudge, by design.
`conversation-pages.ts` pages the state's items into rows (`{ item, cursor?,
preview? }`) under the preview budget; `conversation-stream.ts` fans a
`ConversationSnapshot` and the transient `ConversationProgressEvent`s to
subscribers (`packages/protocol/src/conversation-wire.ts` is the shared
vocabulary and its hostile decoders). `packages/renderer/src/chat/chat-session.ts`
folds snapshots (authoritative) and progress (transient) into one
`ChatModel`; `SessionSurface` and `option-cards.ts` paint from it, and
`program-palette.ts` shapes `sessions.agentInfo` for authored stations from
the program's description. No module on that path names a program.

`packages/tend/src/terminals.ts` ships zellij and tmux as free defaults written
purely against the public interface. It ships as droppable source, so it
reaches Bun/Node only through a locally-typed runtime
global and holds
no private hooks. Both adapters keep private universes
(`ZELLIJ_SOCKET_DIR=/tmp/tend-zellij-<uid>`, `tmux -L tend-<uid>`) and both
carry launch environment through an owner-private wrapper file (§5) rather
than argv or serialized layouts.

### Views and components

Station code runs in Bun; pixels render in the browser. The split is the
whole reason draws exist as data. `apps/daemon/src/stations/station-view.ts` bundles
`tend.view.tsx` browser-target with the shared specifiers
externalized; `packages/protocol/src/station-view-surface.ts` is the cross-process interface
at that seam (size caps, route pattern, the exact module/name lists),
imported by the daemon, the renderer, and mirrored by the Rust bridge.
`packages/renderer/src/stations/tend-view-runtime.ts` publishes the singletons blob-imported
bundles resolve against; `packages/renderer/src/stations/RegionView.tsx` imports the bundle behind
`view.href`, caches per href, and falls back to the default view inside an
error boundary.

A station view is a leaf of the render world: data reaches it through the
draw and leaves through dispatch. `buildStationViewModule` refuses a view
whose graph reaches `node:` or the daemon SDK (`tend`, `tend/terminals`),
naming the import chain and the remedy; pure local modules and `@ui/` shared
components pass untouched.

`packages/kit/src/` holds the public components and droppable source users
copy. Its `board-authoring/` half (ST-08) is pure — Tend's board actions and
flowchart and placement helpers, no React — and is the one part of `tend/kit`
the daemon also serves to a station's own code (`station-build.ts`; the
specifier is `STATION_CONTROLLER_KIT_SPECIFIER`). `apps/daemon/src/stations/install-station-types-plan.ts` names the
served SDK and kit entries; `install-station-types.ts` emits their editor
contracts from the repository's actual sources. Build-time source embedding for
shipped program adapters uses `read-source.macro.ts`. Shared tokens and semantic
component styles live in `packages/kit/src/design-system.css`; station view styles compile
against that same source. `station-view-resolution.ts` owns the shared `@ui/`
lookup rules used by discovery, bundling, and style compilation, keeping those
consumers independent of one another. The two voices — the agent's card slot in the hand, everything else
in print — are a convention that travels with the component file;
authorship is wire truth either way.

Authored views may also export `present`, typed by
`packages/protocol/src/presentation.ts`. The renderer passes it the draw and
sessions; it returns explicit navigation rows, subtitle, menu actions, related
sessions and optional board intake transformation. Only author code interprets
the workflow data. Shared UI consumes these presentation slots and falls back
to generic session presentation if the export is absent or fails. This browser
projection is never persisted, and presentation introduces no daemon workflow
schema.

### The native shell

`native/tend-shell/` is one canvas-schema-blind Rust crate with platform-selected
entry points. `src/desktop/` owns desktop window behavior, settings, daemon
lifecycle and PTY attachment; `src/mobile.rs` owns mobile bootstrap and scanner
integration. `src/connection/` compiles the seal, line keeper and local HTTP
proxy once for both platforms. The Tauri platform overlays and mobile build
scripts select packaging, rather than maintaining a second native crate.

The bundled mobile launcher registers its selected HTTP(S) origin with the
native pairing plugin before navigating to a relay, LAN page, or sealed local
proxy. That origin receives only `pairing:allow-open-scanner`, which navigates
to a fixed bundled scanner URL, carrying only a bounded draft code and the
light/dark appearance. The bundled-only station getter exposes these UI values
without the captured return URL. Camera access, origin registration, and the
return command remain bundled-only. Returning restores the captured URL
exactly, including the local proxy port that owns the device credential.
This plugin has its own ACL manifest and does not change the desktop
application-command policy.

The desktop modules retain narrow responsibilities:

- `src/desktop/uds.rs` — the unary bridge: health GETs, immutable view GETs,
  and RPC POSTs. Request budgets follow the shared route policy below; responses
  cap at 1 MiB. The canvas stream rides its own channel and is exempt from that
  unary response cap. The bridge moves bytes and knows no canvas field names.
- `src/desktop/daemon.rs` — ensure/probe/retire. It keeps the exact spawned
  `Child` while available, recognizes a live owner-private PID lock after an
  app restart, joins matching health, and replaces a proven mismatch through
  the lock (SIGTERM, wait, SIGKILL). Destructive replacement requires valid
  adjacent Tend health. Terminal sessions survive daemon retirement. The
  child is spawned with stdout and stderr on `<state>/daemon.log`; a
  confirmed daemon whose socket later refuses is an exit nobody asked for and
  consults `daemon_restart.rs`.
- `src/desktop/daemon_log.rs` — opens the log for append (mode 0600), shifts
  a full one through its generations by rename before a spawn, and writes the
  shell's own `shell: …` notes in the daemon's line format.
- `src/desktop/daemon_restart.rs` — the respawn rule: an unexpected exit is
  answered with a respawn after a bounded delay (0 s, 1 s, 2 s by recent
  count) and reported as `restarted`, which the desktop client shows as
  "daemon restarted" while the board reconnects; a second exit inside one
  minute stays down with the `daemon-crashed` reason (it names the log) until
  a person's Retry (`native_bootstrap { retry: true }`) or a quiet minute. A
  LaunchAgent-owned daemon is launchd's to respawn (`KeepAlive`); its plist
  names the same log.
- `src/desktop/board_stream.rs` — the native stream pump and startup wait.
  It waits cancellably for a live lock owner to publish its socket, keeping
  bounded local restore/discovery **Opening Tend…** without an arbitrary timeout
  or duplicate sidecar. SSH convergence begins after socket publication; the
  pump reconnects the canvas after real transport exit.
- `src/desktop/attachment.rs` — the take-over PTY. It runs the argv answered by
  `sessions.attach` and names no terminal implementation.
- `src/desktop/issue.rs`, `http_head.rs`, `atomic_file.rs`, `stream_slots.rs`,
  `daemon_identity.rs` — the shell's one issue shape, one response-head
  parser (policy stays with `uds.rs` and `board_stream.rs`), one private
  atomic replacement (settings, board preferences, the LaunchAgent plist),
  one generic window-owned stream-slot map, and the health identity reader
  that mirrors `packages/protocol/src/daemon-identity.ts`. `daemon.rs` climbs
  one `climb_retirement` ladder for upgrade and shutdown retirement alike.
- `src/desktop/wire_vocabulary.rs` — includes
  `packages/protocol/src/wire-vocabulary.ts`; the shell's build identity is
  `TEND_BUILD_VERSION`, parsed from the same line the daemon exports, joined
  with the digest cargo was built with. Tests pin the version ring
  across that constant, `Cargo.toml`, and `tauri.conf.json`.

Platform composition is explicit in `apps/desktop/src/main.tsx` and
`apps/mobile/web/src/main.tsx`. Shared renderer and kit modules receive host
capabilities through ports; they do not import Tauri APIs or infer native
capabilities from a narrow viewport. Mobile bootstrap assets live in
`apps/mobile/bootstrap/`; the daemon-served phone app uses the shared renderer.

## 3. Principal user flows

**Discovery, activation, managed work.** Boot: signal/rollback custody is
installed → a remote host captures its active artifact generation (local skips
this) → the private state directory exists → the daemon exclusively
publishes its PID lock → writer restores the document (a migration, a boot
from a kept generation or a quarantine is a write, and only the lock's owner
may make it) → program adapters materialize → session host → hosting `tick()`
→ session reconcile → *then* the wire opens (`daemon-boot.ts` — the first
snapshot a client reads is reconciled, never raw). On the reading daemon that
hosting step is explicitly two-phase: restore durable remote declarations and
publish the locally discovered world first; open and capture the socket; then
continue the already-owned full SSH convergence and ordinary poll schedule in
the background. Durable remote cards therefore remain honest provisioning
placeholders while the local canvas is already usable. Local declarations,
new SSH declarations, and restored remote ownership are arbitrated together
before any activation, so opening earlier cannot create a duplicate-id window.
A station directory
appears → a disposable worker fingerprints the complete discovery batch →
build → validate → activate; the file's top level runs once per activation,
and each activation gets a fresh managed-work scope. Edit the entry graph →
rebuild, validate, and once the directory has stood still for two seconds
(`STATION_QUIET_WINDOW_MS`) atomically swap activations on their own, with a
`Reloaded on its own` History entry (replacement publication never waits for
old teardown; the old activation drains its in-flight actions). A remote
station has no window of its own: its owner activates whatever synced. Edit only the view → rebundle without reactivating.
Break the build → last working version keeps running under
`reload-failing`.

**The three shipped UI/session flows.** These are template stations, not Tend
features: each ships as full source the user owns and proves a
different composition of loops, actions, views, sessions, and draws.

- [Shells](../examples/stations/shells/tend.station.ts) is the copy-first
  minimum. Its **Open shell** button dispatches `open-shell`, which spawns one
  ordinary `/usr/bin/env bash -l` session. The default card supplies take-over
  and **Kill Shell**; no loop or special shell route exists.
- [Workers](../examples/stations/workers/tend.station.ts) is pull-driven
  automation. Each loop reads assigned Linear tickets, then spawns, revives,
  renames, and redraws one working session per ticket. Work that is no longer
  assigned is archived only after a complete follow-up read proves it is no
  longer active.
- [Planner](../examples/stations/planner/tend.station.ts) separates seeing from
  starting. Its loop draws assigned tickets grouped by Linear project and
  starts nothing; the human's **Plan** button dispatches the user-only `plan`
  action, which point-reads the ticket (a stale identity refuses speakably)
  and reuses, revives, or spawns the ticket's session. The ticket link remains
  a normal browser link; an agent's tools never carry the action.

**Disposable workflow visualization.** An installed-app demonstration used four
ordinary stations named Intake, Inspect, Prove, and Done. An action spawned
ordinary sibling sessions; arrival callbacks moved them forward; the same
session ids and agent card draws survived each ownership move and made the
workflow visible. This is architectural composition, not another product flow:
Tend stored no workflow graph, stage kind, or coordinator concept. The
disposable station code supplied those meanings using sessions, moves,
arrivals, and opaque draws. The demonstration predates the forward-endpoint
repair; the final live acceptance record remains in Git history
(`.scratch/rebuild/progress.md`, before the September 2026 backlog cleanup).

All external feeds in the shipped templates paginate to exhaustion within a
1,000-page bound and fail the whole refresh closed on a partial read. Their
subprocess adapter also demonstrates the lifecycle callback a copied station
should normally use: `tend.manage(() => ({ result, teardown }))` synchronously
registers custody before the child can race a reload. Its teardown clears the
timer, TERM/KILLs the detached process group when needed, drains both bounded
output streams, and reaps the child. This is shipped user code in
[`command.ts`](../examples/stations/workers/command.ts), backed by the
activation-owned scope in [`managed-work.ts`](../apps/daemon/src/stations/managed-work.ts), not a
special privilege for these workflows.

**Session lifecycle.** Spawn records machine + terminal as the session's
own facts for life, records the `lifecycleOwner` when its station declares
one, and injects the credential. Archive removes from the
canvas; a self-died session lingers `alive: false`, revivable. Archive and
delete are one implementation with one ordering: terminal custody stops first
(so the process can no longer write into its workspace), *then* the owner's
`remove` hook runs outside the writer lock on that station's current
activation, bounded at 60 s, and only its success reaches the commit — which
is the single requested disposition, archive retaining the whole dead record
and delete removing an archived one with its mailbox. There is no kill (2026-09-30). Failure is fail-closed and visible: a
hook that throws, outruns its bound, or whose owner is not running refuses
the verb with the speakable sentence and leaves the stopped session on the
canvas as resting, so retry is safe. A session already inside its own hook
refuses re-entry rather than recursing. Restore runs the owner's `restore`
hook *before* the archived record returns, so the owner can reprovision what
a later revive will need; failure leaves it archived. Move is not removal —
it runs no hook and rewrites no `lifecycleOwner`. Revive
clears the terminal's corpse first, then re-runs the recorded launch —
same id, same card, fresh token. Move is ownership only, legal between
stations declaring the same machine and terminal — for a conversation, the
same machine and a destination whose machine offers the conversation's own
program by id: it moves as it is, keeping its program, and the destination's
declared `agent` is only the default for new conversations (Brian,
2026-09-23); it clears the card's
station slot, the agent slot rides along, and the destination's `arrival`
closure runs after the move commits. Take-over: the app calls
`sessions.attach`, gets an `AttachCommand`, and runs it in its own PTY —
for remote sessions the argv arrives pre-wrapped in the master
connection's ssh (§6). A card labels these process facts quietly as `running`
or `resting`; self-death is a normal revivable terminal state, not an error
stamp. Take-over opens full-screen, makes the canvas inert, and moves focus
inside; **Shrink to floating window** reveals retained floating geometry, and
**Return to canvas** restores focus to the invoking card. Exactly one
attachment can own full-screen while other open attachments remain floating.

When an ordinary station-, agent-, or remote-initiated move replaces the
snapshot, the renderer measures cards present in both stations and animates a
decorative ghost from old to new while announcing the move. Reduced motion,
custom views, filtering, or missing geometry degrade to the same immediate
snapshot swap. A user drag consumes a one-shot acknowledgement so its own
preview is not replayed as a second animation.

**Card draw and archive.** A card has two independent slots — the
station's and the agent's — so two authors coexist without overwriting
each other. Draws are opaque to Tend end to end: `toJsonPaint` checks
JSON-serializability with a speakable path, the wire carries the value
untouched, and the author's own React renders it. Archive kills the
terminal session but keeps the record whole in the document's archive —
mailbox included; restore puts it back on its owner's region
dead-but-revivable.

There is currently no `SessionMail` export, native mailbox drawer, unread
badge, or mailbox composer. The durable mailbox and its public
`sessions.send`, `sessions.messages`, and `sessions.await` operations remain
available to trusted stations, agents, and authorized callers under their
existing scopes. The optional `to: user` addressee remains durable metadata.

**Peers by shared ref.** `sessions.peers({ref})` lists every session on the
daemon carrying a ref with the same kind and id — standing anywhere or
archived, never unlisted — and an agent reads a peer's transcript without a
grant. An agent asks only with a ref it carries; station code with a ref one of
its sessions carries, or one a listed session points at it through
`target.station`. `apps/daemon/src/sessions/session-peers.ts` owns the
equality and the reach; core never reads a kind
([peers by shared ref](adr/2026-10-15-peers-by-shared-ref.md)).
`sessions.mailAmong({ref, before, limit})`, with the same reach, pages the
mail those sessions sent one another, read from their mailboxes: both ends
carrying the ref, newest page first, oldest first within it, at most 32 to a
page ([mail among a ref](adr/2026-10-15-mail-among-a-ref.md)).

**Messages in the transcript.** A delivered coordination message rides the
program's transcript as words, because words are the only thing an agent hears;
it must not therefore read as ordinary human chat. The daemon preserves Tend's
sentinel line (`[tend mail]`, `conversation-pages.ts`) and opens each message
with one header line built from its stamped author and metadata —
`from session s · via workers/reply · tags workers/answer · message 7`
(`mailHeaderLine`; tags print prefixed by the station that declared them) —
never from the body. Every turn the person did not type carries one typed
marker, `said: { letters }` (`Said`, `conversation-pages.ts`), stamped by the
daemon and never by a program: each letter names who spoke (`Speaker`: a
session, a station by its id and the title the station registry gives it when
the row is read, the person through Tend, or Tend), how it came as mail (via,
tags, message number) and what it says — words, or the person's board
comments (`board-comments` / `board-reply`, read back from the daemon's own
`[tend board comments]` text by `readCommentLetter`). Mail is read back from
its framing (`readMail`). A prompt a station or Tend speaks — a station's
`sessions.prompt` without the person's recall, a station's spawn brief, a
repair brief, Continue, the usage-limit handoff prompts, a gate's refusal
words — is kept by its turn on the session's `sent-turns` shelf in
`sendPrompt`, the one place a prompt goes to a program, before it is sent. A
turn is the n-th time its words reach this history of the conversation
(`spokenTurnKey`: the carried history's nonce, the words' fingerprint, the
occurrence): every program's echo keeps the words and their order, so the key
survives it, and the same words from the person and a station are two turns.
`sendPrompt` hands each send the next occurrence after every row and every
send its program has yet to echo (`claimTurn`); a refused send gives its turn
back, a withdrawn one too, and the person's send writes its own record only
over somebody else's that never became a row. A record kept by the words
alone (written before turns were) still reads. A station relaying what the
person typed (its `recall`) stays the person's turn. `withSaidRows` stamps
rows, `withSaidAfter` a row heard live and `withQueuedSaid` queue entries,
and drops any `said` a program sent; carried history rows (a fork's, a
program switch's) keep the `said` and `turn` stamped where they were said,
since the records that told live with the history they came from. The
renderer draws only
from that stamp: one folded trace row per letter on the agent's side
(`FoldedTurn`: `Message from <party>` and the first line, or
`N comments on <board>` whose opened comments each open the Desk's board on
the element they point at; `waiting` while queued), never the user's
right-aligned turn, no fork pencil, no Queued or Steer. Such a turn is never
the person's prompt: it sets no `lastPromptAt`, joins no recall history, is
never withdrawn into the composer, and held turns drain in runs of one speaker,
apart from the person's held words. A `sessions.send` tool call draws its
heading as the same row's sending side. Metadata is stamped in
one place, `session-mail.ts`, from the path a send came by (wire, station
closure, or action and its caller) and the station's declared `mail` tags and
relations (ADR `2026-10-01-mail-metadata.md`); every send names its
`delivery`, and every agent reaches every session on its daemon. Ordinary human chat uses the
conversation composer and `sessions.prompt`. One delivery carries every
message committed since the last: six reports are six messages and one
reading.

## 4. Credentials and native Pi tool discovery

At spawn and revive the daemon mints a session-scoped token and injects
`TEND_SOCKET` + `TEND_SESSION_TOKEN` into the process environment — never
into the recorded launch, so the durable document holds the current token
but a revive always re-mints. The daemon stamps every write with the
identity the token resolves to and scopes the served tool surface from it:
the direct reach (draw own card slot, archive self, durable mail the daemon
delivers to its recipient after the message commits), plus the operations and
resources its current grants permit. Publishing an action across stations
does not grant an agent permission to call it. Discovery narrows the declared
schemas to that session's current scope; execution rechecks authority.

**Provisional identity — why discovery is special.** There is a real
window during a terminal start or program switch where the child is running
with a credential whose publication has not completed. Fresh conversation
spawn and revive already publish their identity before starting the child.
A fast agent immediately asking for its tools
would find its token unknown. The session host therefore publishes a
*starting* identity (`resolveStartingAgent`) for exactly that window, and
the daemon server grants it **only the exact plain `tools` discovery
call** — a read with empty input and no invocation metadata. It answers
`{tools: []}` without evaluating capabilities or minting grants. This lets
MCP initialize without creating authority or waiting on provider readiness.
Everything else — any read, verb, action, or `tools` with an invocation id — first awaits the
starting identity's *publication barrier* (a promise that resolves when
startup either became durable or was conclusively abandoned) and then
re-resolves against durable truth, even if the writer has published the token
while its starting registration is still held. Removing that registration
emits a scope-change event so MCP refreshes after the barrier; discovery must
not rely only on the earlier board publication. A refused commit leaves no
residue: the pending token settles invalid, and no invocation-store entry
was ever created under it. This is the general rule made visible:
**mutation waits for durable publication; only a proof-free read may ride
a provisional identity.**

Every shipped agent program registers Tend's MCP server with a session-scoped
credential. The server derives its tool catalogue from the daemon's current
authority, reads that catalogue for MCP discovery, and executes calls under
the same session identity; a move or station reload updates the advertised
operations. Agents use this MCP connection for Tend operations. The standalone
shell interface remains a person and development tool (`docs/cli.md`); it is
not installed as an agent tool surface.

**Proxied MCP servers.** The daemon owns one MCP client,
`apps/daemon/src/proxied-mcp/`, for the remote Streamable-HTTP servers the
person chooses once per machine in the agent policy
(`agents.configure { proxied: { <name>: { url, pinned? } } }`). It signs in
to each with the MCP SDK's OAuth flow (discovery, dynamic client
registration, PKCE, refresh) and keeps each server's tokens behind an
injected secret store on that machine: the macOS Keychain, or 0600 files
under the daemon's state directory elsewhere, keyed by machine and server.
A token never reaches a session, a transcript, the policy read, a log or the
wire. Settings › Agents shows each server signed in or out with a Sign in
press: the browser opens the server's page, and the person pastes the
address it landed on back into Settings, on the Mac or for a devbox alike
(`proxied.signIn.begin` / `.complete`, routed by machine). Through the one
Tend MCP server a session reaches proxied tools named `<server>.<tool>`; its
tools/list carries only `proxied.search` and `proxied.describe` plus the
tools the policy or its station pins, so a large catalogue never floods it.
A station grants the capability as `proxied.call` (`PROXIED_TOOLS_GRANT`,
on `@tool` for every proxied tool, or on one `<server>.<tool>` name, which
pins it). A call passes the grant, the permission gate as a Tend call named
`proxied.call` with the session and tool, and the grant journal, then goes
out with the daemon's token; the server's result comes back unchanged. A
signed-out or silent server answers a refusal naming the Settings press.
The decision is
[Tend holds proxied MCP tokens per machine](adr/2026-11-04-tend-holds-proxied-mcp-tokens-per-machine.md).

A machine's agent policy may also declare `mcpServers` (Settings › Agents,
`agents.configure`): remote `{ url }` or stdio `{ command, args? }` servers by
name, never `tend` and never a name the policy also proxies, so a session
never meets one name as two servers. Every launch on that machine carries
them beside Tend's own server, each program in its own form
(`packages/tend/src/mcp-registration.ts`):
Claude Code's `--mcp-config`, Codex's `-c mcp_servers.*`, OpenCode's `mcp`
block in `OPENCODE_CONFIG_CONTENT`, and Pi's `TEND_MCP_SERVERS`, which Tend's
Pi extension registers. Each program runs its own OAuth sign-in to a remote
server and keeps the token in its own home; Tend never holds it.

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
owns only the stations delegated to that machine, its own state writer and
terminal sessions, and the active Linux artifact pair it started from.
Discovery therefore walks only the user's computer; remote daemons are told
what to stage and activate. Both processes run the same daemon implementation
and wire. The distinction is custody, not a daemon kind.

**Forwarded agent calls: the sending daemon admits, the receiver trusts it.**
When an agent's station action or `sessions.send` targets another machine, the
daemon that holds the agent admits it (`admitAgentAction`,
`remoteAgentMailAdmission`) and forwards it with a `Tend-Forwarded` identity:
session, station and callsign. The receiving daemon does not admit it again. It
cannot: the sender's grants, mail policy and reviewed targets live only on the
sending machine. It treats that admission as final, the same for actions and
mail. The identity is honoured only on the daemon's owner-only Unix socket,
which a peer reaches through the SSH forward and which already serves
uncredentialed callers as the person. A forged identity there grants no more
than the socket already does. The phone arm refuses the marker. The receiver
still checks what it can know. A forwarded caller reaches only actions and
`sessions.send`, and every other tool answers `CREDENTIAL_CANNOT_REACH`. Its
mail meets the ordinary refusals for an archived or missing session. That mail
is signed with the sender's callsign and the station it came through. The
identity names no machine.

A remote daemon has no link back to the Mac, so mail travels up the link the
Mac already keeps (`machines/home-mail.ts`). An agent's `sessions.send` to a
name the remote daemon does not hold is admitted there and held in its outbox.
The Mac's courier long-polls `machines.homeMail.next` on each remote and
delivers the letter as that forwarded sender, but only when the merged view says
that machine holds the sender, and with the station and callsign from that
view rather than the letter. It then answers
`machines.homeMail.answer` with the delivery or the refusal. Only the person's
socket caller collects. A name no machine holds is refused with the live
callsigns the sender may mean. When the Mac has not polled lately, or does not
collect the letter within the pickup bound, the refusal says the Mac is out of
reach rather than that the session does not exist.

**Carried artifacts and deployment identity.** The build emits three bounded
Linux resources through
[`tooling/build/sidecar-artifacts.ts`](../tooling/build/sidecar-artifacts.ts): a gzip Bun
runtime archive (≤ 64 MiB), a minified daemon bundle (≤ 2 MiB), and a version-1
descriptor (≤ 1 KiB). The descriptor in
[`apps/daemon/src/machines/artifact-generation.ts`](../apps/daemon/src/machines/artifact-generation.ts) pins SHA-256 and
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
[`captureRemoteArtifactGeneration`](../apps/daemon/src/machines/artifact-generation-capture.ts)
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
[`apps/daemon/src/machines/machine-ssh.ts`](../apps/daemon/src/machines/machine-ssh.ts) owns one foreground
`ControlMaster` per canonical id. Provisioning commands, station RPCs, and the
board and conversation streams are multiplexed over it. The board stream is the
one lightweight, machine-wide snapshot channel from which stations such as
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
[`RemoteDaemonProvisioner.deploy()`](../apps/daemon/src/machines/machine-provisioner.ts). It first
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
product build, or an older build requires convergence; a healthy daemon on a
newer build is joined without any mutation of its tree and its channel carries
the skew (see §2, build order); malformed or unexpected health remains
ambiguous and is never permission to signal.

Convergence validates the carried bytes, reuses or installs the two independent
content-addressed cache entries, expands the runtime remotely with a declared
size-plus-one cap, and admits cache files only after exact size/digest checks.
[`runActivePairTransaction`](../apps/daemon/src/machines/provision-activation.ts) then acknowledges
six crash-visible boundaries: prepare hard links, write the temporary manifest,
publish it, move the old active directory to previous, promote the new one, and
clean the previous one. The daemon starts with the promoted runtime, bundle,
and manifest path; readiness must again report the exact build and generation.
A persistent service's cut-over makes one remote call between the held stop
and the candidate's start: the move, the promote, the start intent, the unit
move, the phone proof, the grant verifier and the start run as one batch
([`remote-command-batch.ts`](../apps/daemon/src/machines/remote-command-batch.ts))
that stops at the first refused step and answers each step's exit and output.
The batch runs under a lock on the root and a remote time limit shorter than
the local deadline. The phone probe is published into the staged generation
before the hold, and the phone proof is planned before the stop, so an
enrollment naming another installation refuses with no downtime. Each
refusal keeps its own consequence: a refused move or promote restores the
predecessor, and a refusal after the start intent leaves the machine to the
next deploy's recovery. When the batch's answer is lost, the daemon first waits on that lock until
the batch has exited, then the start intent decides: proved absent, the predecessor is restored; present or unreadable,
nothing is rolled back.
Readiness is a deadline, not a try count: a started generation has 120 s and
an adoption 60 s (`REMOTE_FIRST_RUN_READINESS_TIMEOUT_MS`,
`REMOTE_READINESS_TIMEOUT_MS`), judged on an injectable clock; a bound that
passes fails as `RemoteDaemonNotReady` — still `MachineUnavailable` to the
supervisor, with the typed reason `daemon-not-running` (CS-03) — with the
bound and the remote daemon log's last 40 lines in its message and in the
daemon log.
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
[`apps/daemon/src/machines/remote-stations.ts`](../apps/daemon/src/machines/remote-stations.ts) synchronously installs one
[`RemoteMachineSupervisor`](../apps/daemon/src/machines/remote-machine-supervisor.ts) in its map
before any await, so concurrent authored aliases cannot create two deployment
or stream loops. First contact and a persisted retirement with no adopted
client call `connect()`, which may cross the deployment boundary. Once a client
is adopted, normal stream EOF and transient retry reuse it directly and perform
zero provisioning commands.

The supervisor alone owns the adopted client, stream generations, pre-open
failure count, the typed connection state it narrates, fatal parking, and the
100 ms-doubling retry schedule held at 15 s (`CONVERGENCE_BACKOFF_CAP_MS`) —
long enough for an IAP tunnel or a VPN rebuilding underneath to get one clean
wait. A successful deployment or stream `onOpen` resets failure and backoff
history. The states are `connection-state.ts`'s: a dropped stream is
`reconnecting{attempt: 1, reason: transport}`; every attempt that fails
counts as `reconnect-failed{attempt, reason}` and the next one as
`reconnecting{attempt}`; past the five-minute grace (`RECONNECT_GRACE_MS`)
the same failure reads as `exhausted{attempts}` while the redial keeps its
cap — the redial never stops; a deployment whose daemon never came up reads
`daemon-not-running`. A deployment the provisioner judges `converge` (the
machine runs another build) reads `updating{from, to, loading}` instead:
`dev-brian · updating to alpha.86` while it deploys. Once the new remote has
published its first snapshot the update no longer stands (`machine-update.ts`):
the merger settles the machine, reading
`dev-brian · alpha.86 · loading 3 of 7 stations` while any station it owns
still reports `building` in that machine's snapshots, framing only those rows
with it, and `connected` once none does (`snapshot-merge.ts`). Its live rows
read live and take calls from the first snapshot on. The new remote serves
before its own first station pass, so a stamped call to a station it is still
building answers as an infrastructure failure the caller retries under the
same invocation id, as it would while the machine was updating; nothing waits
for the Mac's re-sync of each station. A first pass that fails retries on a
1 s → 30 s backoff and stops waiting as soon as any pass (the Mac's poll, a
re-sync, or the retry) brings the stations live; from its third failure each
station still building reads `reload-failing` with the latest error instead,
which counts as loaded. While the update stands
the supervisor keeps those words against any reconnect a call meets; a failed
deployment or a lost stream drops it for the failure's own state. The merger
keeps the machine's last snapshot under the updating frame, and routing
refuses every action and change on it with `dev-brian is updating to
alpha.86`; the reads in `INSTALLATION_READS_WHILE_UPDATING` (messages,
transcripts, boards, requests, station source and history, listings) still
pass, and `sessions.attach` does not, because an attached terminal takes
typing. The phone reaches a peer directly, so it never judges an update by its
own link: HOME's phone snapshot carries `machineUpdates`, one entry per peer
HOME is updating or settling, with its `phase`. While the phase is `updating`
the phone's installation client freezes that peer's rows under the same frame
and refuses the same procedures with the same sentence before the peer is
asked, as a transient failure a press rides out as it does on the desktop;
while it is `settling` the peer takes calls and the phone counts the
peer's own building rows into the same `loading N of M` words. HOME's word holds only while HOME is reachable: when
HOME's link drops, the phone forgets every `machineUpdates` entry and each peer
stands on its own link again.
`rearm()` cuts the pause between attempts and starts
the ladder and the count over: the coordinator re-arms every machine when the
shell calls `connections.rearm` (reason `wake`, `network-path` or `manual`;
desktop callers only, so a phone shows a machine's state without a redial press),
which the native shell does on a wake from sleep — read off the clocks: the
wall clock keeps counting through sleep while `Instant` (`CLOCK_UPTIME_RAW`
on macOS, `CLOCK_MONOTONIC` on Linux) does not, so a tick the wall clock
outran by more than thirty seconds is a wake, as is a tick the monotonic
clock itself saw as that late — and on a network-path change read off the
kernel's route address, on every desktop platform
(`native/tend-shell/src/desktop/rearm.rs`). A machine's own heartbeat is the
SSH master's `ServerAlive` probing, which the daemon cannot count, so a
machine never reads `heartbeat-missed`: a tolerated miss there is silence on
the desk, and the fourth miss is the master's exit, narrated as a dropped
stream. Three consecutive attempts that end before `onOpen` schedule one
explicit deployment on the next action; an attempt refused because nothing
listens on the local end of the forward (`ForwardNotListening`, the master is
redialling) does not count, so a retired link reconnects instead of
redeploying. A deployment against a managed persistent service first proves
the standing daemon over the master and reopens the forward; a link that cannot
carry that proof is reported unreachable and retried, and only a daemon proved
absent or incompatible is converged again. Ordinary EOF after an open remains a
direct stream recovery. A deployment failure other than the plain
machine-unreachable answer is preserved for the caller that asked and then
retried after the backoff like any other — the supervisor keeps converging on
its own, as autossh would. Only a stream cleanup failure parks the machine:
every later `connect()` re-throws it and `stop()` propagates it, because the
remote holder's state is unknown until a person looks.

The SSH transport beneath the supervisor keeps its own liveness rather than
borrowing it from `~/.ssh/config`: every `ssh` Tend spawns carries
`ServerAliveInterval=5`, `ServerAliveCountMax=4` and `ConnectTimeout=30` (the master readiness budget, so a slow IAP proxy is not cut short)
(`sshLivenessOptions` over the shared heartbeat policy — a probe every five
seconds, dead at the fourth miss, never one; `settings.json`'s `heartbeat`
rides the daemon's argv as `--heartbeat-interval-ms` / `--heartbeat-misses`,
bounded to 1–60 s and 2–20 misses), and a lost control master is redialled on an
unbounded 100 ms-doubling ladder held at 30 s (`MASTER_REDIAL_CAP_MS`). The
forwarded clients also report timeouts and broken readers against the exact
master generation they used. That generation is retired completely before a
replacement may start; late reports from an older generation cannot retire its
successor, a starting master is not published as a generation until it is ready,
and foreground callers share the same retirement/start promises. A retirement
whose process exit cannot be proved remains latched as a terminal custody
failure; no duplicate report may open a successor around it. Unary response-body
reset and deadline failures report through the same generation fence, while an
explicit caller cancellation does not count as transport evidence. Deadlines on
three requests to at least two endpoints within six request deadlines only
raise suspicion: the forward is retired when an SSH round trip over the same
master (`true`, answered by `sshd`, never by the remote daemon) does not finish
within three request deadlines. A remote daemon that is slow — a thrashing
machine, a handler doing discovery inline — therefore keeps its transport and
its calls keep failing as `deadline` until it answers; only a link that cannot
carry a round trip is redialled.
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
the recovered snapshot publishes. A reconnect restarts the stream whole: a
new `hello`, a new `status`, and one complete snapshot that replaces the
last-good one — there is no catch-up from where the old stream stopped and no
replay of what it missed, on the board stream by design and on the
conversation stream today (the reader re-anchors on the stream's own epoch and
revision). Per-stream sequence numbers with replay are a decision recorded on
CS-03, not a mechanism. During one reader lifetime a broken stream
keeps the last-good cards, draws, and sessions. After a reader restart while the
host is still unreachable, the ledger restores declarations and frames, and the
last snapshot each machine published, retained beside the ledger, shows its rows
under `Connecting to dev-brian…` until the first fresh one arrives.

Reading-daemon restore may perform bounded local `ssh -G` resolution to reduce
persisted aliases to canonical machine identities. It does not deploy, connect,
or open a remote stream before the local wire is serving. The first full
convergence remains owned by the hosting single-flight promise: post-wire
failure is reported once, ordinary polling retries it, and shutdown joins it
without arming another timer.

**Station sync and durable ownership.** The reader collects one immutable,
bounded transfer snapshot whose fingerprints and digest all derive from the
same exact bytes, sends it through `host.sync`, and the host recomputes the
digest, stages, exact-reinspects, atomically promotes, and exact-reinspects again.
`host.activate` returning the exact fingerprint/digest/receipt is the only
acknowledgement; “already active” from sync is not.
[`remote-station-ownership.ts`](../apps/daemon/src/machines/remote-station-ownership.ts)
owns declaration generations, serialized durable updates, restoration,
confirmation and retirement receipts. Its ledger adapter,
[`remote-ownership.ts`](../apps/daemon/src/machines/remote-ownership.ts), restores
before discovery. A successful tombstone belongs to the exact declaration
object; its successor cannot inherit the receipt. The coordinator remains
responsible for clients, view warming and snapshot publication. A removed or relocated declaration is tombstoned through the same
host protocol before the reader forgets it; an unreachable host leaves that
retirement pending. Duplicate station ids are arbitrated before activation,
and the ledger commit precedes acknowledgement so a lost response replays the
same retained invocation instead of activating twice.

**Authentication recovery.** gcloud's own refusals to refresh a token
(reauthentication, `invalid_grant`, an expired or revoked token, no active
account) are classified `auth-required` from the SSH master's stderr. The lane
stops redialing, the forward failure carries the reason, and the supervisor
drops its client and waits for a re-arm instead of retrying: wake, network
path, the person's Sign in or Retry, or a change to gcloud's stored
credentials (`credentials.db`, `active_config` under `CLOUDSDK_CONFIG` or
`~/.config/gcloud`, watched by `machines/sign-in-watch.ts`). The frame reads
"needs you to sign in again"; the renderer shows it as Signed out on the
machine's sidebar row, every station header and every chat on that machine,
with a key-glyph Sign in press on the desktop and no press on a phone. Sign in
runs `gcloud auth login` on the computer through the desktop capability,
opens the local browser, waits for the CLI's successful verdict, and re-arms
connections. The command is fixed, single-flight, bounded, and reaped; its
output never enters the renderer or logs. Authored Workers run their own CLI
on their hosting machine and take the code through `sessions.askForStation`:
a station's question whose answer goes to the station code that raised it,
never mailed with its value. A secret one is answered in the questions
widget's hidden field; its Open press asks the station for the address, the
value goes to the station's `answered` callback alone, the record keeps only
"Answered; the value went to its station only.", and the session hears the
words the station answers. A station that refuses the value leaves the
question open with its reason. Withdrawal, archive or a retired activation
closes it unanswered. Credentials stay in gcloud's own store on that machine.

**Not owned.** Tend manages the connection; SSH configuration and credential
storage remain with OpenSSH and its configured authentication tools. It never
edits shell, terminal, or Pi configuration on either end. Remote daemon/provisioning/hosting state normally lives beneath
`/tmp/tend-daemon-<remote-uid>`; terminal universes and launch-wrapper stores
remain terminal-owned. Unsupported targets are refused read-only rather than
partly provisioned.

## 7. Failure and recovery invariants

The recurring laws, and where tests cross each interface:

- **Accept is durable.** A verb resolves only after the writer persisted
  the document (`state-writer.test.ts` inspects the real file). A
  replacement daemon restores the canvas, draws included. A failed save cannot
  publish speculative gateway or document state; an uncertain directory barrier
  fences subsequent writes (`durable-document.test.ts`, `owner-file.test.ts`).
- **One writer, one order.** All state-document mutation serializes through
  `StateWriter.write`; asynchronous effects and their concurrency live outside
  the document.
- **One recency clock after merge.** Hosting writers detect serialized public
  station changes; the reading merger re-mints observed advances onto its own
  revision and the app sorts descending by that `updatedRevision`, with stable
  discovery-order ties. Visible frames count as updates. First remote
  observations remain neutral, live wires require the stamp, and old persisted
  documents migrate missing stamps to 0 (`state-writer.test.ts`,
  `snapshot-merge.test.ts`, `board-stream.test.ts`).
- **Frames re-derive; every kind has one owner.** Conditions are replaced
  per-kind (`condition-narration.test.ts`); the earliest active kind in
  pinned order stands (`state-document.test.ts`).
- **One activation owns its complete lifetime.** Its stale handles are revoked
  before replacement publication, and loop plus managed work retire exactly
  once even after the active pointer changes (`station-activation.test.ts`,
  `station-hosting.test.ts`).
- **Draws stay opaque.** Core never reads into a draw; navigation and
  relationships come from the view's explicit `present` export
  (`tend-handle.test.ts`, `station-presentation.test.tsx`).
- **A failed reload keeps the last working version** — and a removed
  station keeps its sessions under `station-unavailable`
  (`station-hosting.test.ts`). A session-owned station whose owner left is
  the exception: its resting sessions go home, its running ones keep it
  under `owner-gone` until they rest, and its former owner station or the
  person's Send them home press clears it.
- **Unaccepted processes retain an owner.** Spawn/revive custody, the orphan
  ledger, and shutdown reconciliation (`terminal-runtime.test.ts`,
  `session-host.test.ts`); terminal wrapper cleanup
  follows each adapter's creation contract and, once a session is accepted,
  requires absence proof. Tmux preserves state when failed creation may still
  have left a live session (`tend/terminals.test.ts`).
- **Mail is bounded speech with one lifecycle effect.** A mailbox caps at
  1,000 messages / 1 MiB, refusing rather than dropping; a body past the long
  message bound is spoken as its opening with the whole body attached;
  a message commits before anything is delivered, and delivery is the
  daemon's own errand (`mail-delivery.ts`) rather than the sender's — a
  running conversation is handed the words at the end of its turn, a settled
  one takes them as its next turn, a resting recipient is revived to hear
  them, and a session's own note to the person is never spoken back at it;
  the mailbox rides a
  move, survives a replacement daemon, is kept by archive and deleted with
  the archived record; and a session credential reads only its own inbox
  (`session-mail.test.ts`, and end to end over the real socket in
  `walking-skeleton.test.ts`).
- **One path per verb, lifecycle hooks included.** Archive, delete, and
  restore have no caller-specific variants: custody stops, the recorded
  owner's hook runs outside the writer lock under its 60 s bound, and only
  success commits — a refusal leaves the session resting and retryable, and
  a move rewrites no owner (`session-host.test.ts`).
- **Retries are safe everywhere.** The invocation store answers repeated
  ids with stored results, spawn included; store failure is ambiguous,
  never a refusal (`daemon-server.test.ts`). `host.reload`'s receipt is
  persisted in the same revision that activates the pair
  (`station-hosting.test.ts`, `remote-hosting.test.ts`).
- **Reload commitment and presentation have separate owners.** The native
  client proves the exact replay-safe `host.reload` receipt, then returns it;
  the App keeps the region inert until that fingerprint is actually presented
  (or its default/removed station is observably settled). A receipt revision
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
  (`remote-machine-supervisor.test.ts`, `remote-stations.test.ts`).
- **Fail closed on ambiguity.** Duplicate ids, multi-machine session
  claims, unreachable owners: routing refuses with the speakable message
  (`remote-routing.test.ts`, `remote-stations.test.ts`,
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
daemon's file. A fatal error takes the same road: one process-level handler
(`installFatalHandlers`, installed before the arguments are parsed) owns both
`unhandledRejection` and `uncaughtException`, logs the defect through the
daemon log and routes it through the memoized shutdown with exit status 1 —
the state writer's publication-handoff defect and a startup failure report
through the same reporter. A second fatal during the drain is logged and
otherwise ignored. The supervisor watch treats `EPERM` and a broken parent
link (read live through `getppid(2)`; Bun caches `process.ppid`) as "the
shell is gone" beside `ESRCH`, so a reused pid cannot keep an
orphaned daemon alive (`daemon-sidecar.test.ts`, `daemon-supervisor.test.ts`). The common runtime drains its phases in order: `services`,
`hosting`, `sessions`, `merger`, then `writer`, preserving durable publication
until its dependent owners have finished
([daemon runtime ownership](daemon-runtime-ownership.md)). Each phase drains by
a deadline carved from one five-second grace; a phase that overruns it is
abandoned and the next begins, so the writer still drains and the durable
writes already queued land. A stop in which every phase drained exits 0; a
failed or abandoned phase, or a fatal error, exits 1 with the phases named
([the shutdown budget](daemon-runtime-ownership.md#the-shutdown-budget)).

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

```text
apps/
  daemon/src/             the long-lived host, organized by feature ownership
    bootstrap/            executable modes, boot and shutdown custody
    state/                document, durable publication and snapshot merge
    stations/             discovery, building, activation, loops, view compilation
    sessions/             session policy, terminal runtime, handles and mailbox
    machines/             SSH, deployment, remote ownership/routing, machine files
    phone/                gateway, pairing, device identity and seal
    transport/            HTTP/RPC, framed carriers and daemon clients
    conversations/        transcript and agent process custody
    agents/               shipped program adapters and their materialization
    runtime/              bounded concurrency and runtime primitives
    test-support/         daemon fixtures shared only by tests
  cli/                    CLI entry, commands and bin/tend
  desktop/                desktop React entry and native capability adapters
  mobile/
    web/                  bundled phone entry into the shared renderer
    bootstrap/            small packaged pairing/reconnect page
    *.sh                  mobile build and packaging orchestration
  relay/                  route relay core, Bun/Worker runtimes
  site/                   public site
packages/
  tend/src/               public author SDK, action schemas, default adapters
  protocol/src/           wire and presentation contracts, codecs, request budgets
  boards/src/             pure board models, geometry and operations
  kit/src/                public droppable components, tokens and design-system.css
  renderer/src/           shared application UI, client ports and feature folders
native/tend-shell/
  src/desktop/            desktop lifecycle, UDS, PTY, settings and windows
  src/mobile.rs           mobile bootstrap and scanner integration
  src/connection/         shared seal, line keeper and local proxy
  src/request_limits.rs  native mirror of route budgets
  tests/                  cross-language connection verification
  tauri*.conf.json        common and platform-specific native configuration
tooling/                  builds, maintenance, visual fixtures and boundary checks
tests/acceptance/         tests that cross application boundaries
examples/stations/        authored workflow templates and their tests
docs/                     product, architecture and design contracts
```

Application code and maintained tooling use TypeScript/Bun; native functionality
uses Rust. Shell remains thin command orchestration. Platform languages are used
only where a platform API or tool requires them (for example XCTest and UIKit
probes). Builds, tests, and design generation do not require Python.

The tree separates runtime ownership from reusable contracts, without requiring
separate publishing or dependency installations for each directory. The root
build and lockfile remain the integration boundary. `bun run check-deps`
enforces these rules over production TypeScript imports:

- Shared packages cannot import application implementations.
- The public kit cannot depend on the shared application renderer.
- The daemon cannot import desktop, mobile or relay implementations; common
  contracts belong in `packages/protocol/`.
- Tauri APIs belong in platform entry points and adapters.
- Runtime import cycles are rejected; type-only contracts may connect owners
  without creating initialization dependencies.

A small directory is appropriate when it owns a coherent contract. Large
features split by lifecycle or responsibility, not to equalize file counts.


**Extending Tend, by kind of change:**

- *A new power* is a new verb: extend the `Tend` interface, add its
  `TEND_TOOL_DEFINITIONS` entry stamped `kind: "verb"` (the four type
  equations force both directions on both kinds), its procedure arm, and its
  cross-language tests. A capability that only *reads* joins the same one
  list as `kind: "read"` and is projected by the same machinery — the
  catalogue is not verbs-plus-an-exception. The existing generic Rust RPC
  allowlist arm already carries syntactically valid procedure names; a new verb
  does not need a new Rust route arm. Anything short of a verb must be a station
  action instead.
- *A new frame voice* is a new `FRAME_KINDS` entry with exactly one owning
  module speaking through `narrateCondition` — never a second writer of an
  existing kind.
- *A new terminal* is user code: implement `Terminal` against the public
  interface, keep the universe private, self-declare an honest `id`. If
  Tend ships it, it ships as droppable source with no private hooks.
- *A new agent program* is user code against `AgentProgram` and
  `ChildTransport` (the SDK's typed contracts): `command` names the child, `encode`
  and `decode` are pure and speak Tend's reading vocabulary, `probe` is
  what the daemon trusts it on. Nothing in `apps/daemon/src/conversations`,
  `packages/protocol` or `packages/renderer` learns its words — the
  boundary check refuses them — and the acceptance suite runs it beside
  `pi()`, `fakeAgent()`, `claudeCode()` and `opencode()`. A program that
  keeps neither a read command nor a file Tend can read declares
  `liveHistory: "events"`: the fold's items are the record, the daemon puts
  the person's own prompt on the transcript, and a resting session reads
  empty until the program replays its history on revive.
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
behavior through capability ports, including `TendClientPort` for daemon data, verbs, and
attachments; `MainWindowVisibilityPort`; `NativeAppearancePort`; and
`DirectorySuggestionsPort`. Tauri supplies their current adapters. An Electron
main/preload implementation could supply those ports without changing the daemon,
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
Node ecosystem, and desktop and mobile packaging still require platform-specific
toolchains even with a shared native crate.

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
the existing capability ports plus title-bar/window behavior, then compare
installer size, idle/active memory, cold start, PTY correctness, signing/update
flow, and failure recovery. This repository has no current benchmark that
settles those tradeoffs.

## 10. The phone path: gateway, lines, seal, relay, mobile shell

A phone presents the same daemon-owned work as the desktop. Trusted workflows
and their sessions run on their owning local or remote daemon; the phone hosts
presentation and connection machinery. Its native shell carries the bundled
phone page; no daemon serves a page. This section explains how the phone finds
each daemon, proves its identity, and keeps sealed traffic opaque to every
carrier.

```text
Phone shell: native/tend-shell/src/connection → bundled apps/mobile/web
        │ requests over one local door
        │ sealed frames over one WebSocket through the relay
        └─ relay ─► apps/relay/r/<route>/pipe ─► daemon /r/<route>/endpoint
                    forwards sealed frames         │
                                                   ▼
Daemon: phone-gateway → sealed-door → paired-phone daemon routes
        apps/daemon/src/phone/ and transport/
```

**One line, through the relay.** The phone reaches HOME and every enrolled
machine only through the route relay. Each endpoint dials *out* to the relay's
endpoint door and claims the route its own key names; the phone opens that
route's pipe door and the relay joins the two. The gateway's own LAN and IPv6
`/pipe` doors still exist, but the shipped daemon starts with `lan: "off"`, so
nothing answers a phone outside the relay's seal; unit 5 switches the LAN line
on. `GET /v1/lines` on the arm answers the endpoint's seal fingerprint and the
one `relay` line it has. The relay keeps a route only while its key holder's
socket lives, so a fresh relay knows no route until it is claimed again.

**Identity, four things, each with one owner.**

| What | Minted by | Kept in | Proves |
|---|---|---|---|
| Relay key (P-256 ECDSA) | HOME mints its own at first boot into `gateway.json` `relayKey`; each devbox mints its own during SSH activation into `machine-endpoint-v2.json` and reports only its route, which the Mac records | `gateway.json` `relayKey`; the machine's `machine-endpoint-v2.json` | the endpoint to the relay: the route id is the base32 SHA-256 of the key's public point, and the endpoint signs the relay's nonce with it; the private key never leaves its machine |
| Seal key (P-256, static) | daemon, first read | `gateway.json` `seal` | the home to a phone: its fingerprint rides the QR, the phone pins it |
| Device credential | pairing | the phone (a non-extractable key) | the phone to the endpoint; a revoke ends it |
| Session | `POST /v1/session` | daemon memory + an HttpOnly cookie | one phone on one route for an hour, renewed quietly, asked again per streamed chunk; a key's proof names that route and its seal ([D038](decisions.md#d038--the-maintenance-machine-serves-a-phone-door-but-never-pairing-authority), amended) |

Pairing is physical-presence-shaped: the desktop shows a short code, the
phone trades it for a credential, and the code dies on its first success,
its tenth minute, or its fifth wrong guess. The QR is
`https://<relay>/r/<route>/#pair=<code>&key=<fp>`. A phone holds one
credential, a non-extractable P-256 key; a refused session forgets every saved
trust and shows the QR. Settings › Phone holds the two knobs that matter:
**Relay**, one editable URL (`gateway.relay`, default `DEFAULT_RELAY_URL`, the
Worker), and **New key** (`gateway.rekey`), which mints a fresh seal key and
means every paired phone scans again — the confirm sentence says so.

**Who lets a phone into a machine.** Only HOME grants: it sends each machine
the complete revision of paired public keys over the managed channel
(`home-machine-grant-sync.ts`), the machine saves it and answers that exact
revision and digest (`machine-device-grants.ts`), and an unreachable machine
stays pending at HOME until it acknowledges. A machine can only remove:
`devices.revoke` on its own daemon shuts the phone out of that machine at once,
HOME on or off, and the removal is permanent there — a later HOME revision that
still lists the id never verifies it again, and a phone let back in is paired
again at HOME under a fresh id
([D051](decisions.md#d051--a-machine-may-remove-a-phone-on-its-own-only-home-grants)).

**The seal (`apps/daemon/src/phone/seal.ts` ↔
`native/tend-shell/src/connection/seal.rs`).** One wire, two
implementations, held together by `native/tend-shell/tests/interop.rs`,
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

**The relay (`apps/relay/`).** One program, `route-relay-core.ts`, in two
runtimes that a phone or an endpoint cannot tell apart. `route-worker.ts` is a
Cloudflare Worker named `tend-door`: one Durable Object (`TendRouteDoor`,
binding `ROUTES`) per route, which hibernates while nothing is in flight.
`relay.ts` is a Bun server for a box you own — a LAN machine via
`run-local.sh`, a container via the `Dockerfile`, a Fly machine via
`fly.toml`, all the same program. An endpoint proves the route the URL names
with a key: the relay sends `{t:"challenge", nonce}`, the endpoint answers
`{t:"claim", publicKey, signature}` over `tend-route-claim/2.<host>.<nonce>.<route>`,
and the relay answers `{t:"hello", origin, base:"/r/<route>", version,
doors:["pipe"]}`. Here `<nonce>` is the challenge's 43-character base64url nonce,
and `<host>` is the relay's host: the host of `TEND_RELAY_PUBLIC_URL` when the Bun
relay has one, otherwise the `Host` the endpoint dialled (the Cloudflare Worker
routes by `Host`). A proxy that rewrites `Host` needs `TEND_RELAY_PUBLIC_URL`.
A claim that does not hash to the route is refused
(`4403`); a claim after the five-second grace is closed (`4409`). The relay
stores nothing: it holds a route's endpoint socket and its pipes only while
they live, sees no installation id, and the core has no storage port.

| Door | Who | What the relay sees |
|---|---|---|
| `wss://<relay>/r/<route>/endpoint` | HOME or an enrolled machine | the route id, the challenge and claim, pipe control frames and ciphertext |
| `wss://<relay>/r/<route>/pipe` | the phone's sealed line | the route id and connection metadata; application bytes remain encrypted |
| `https://<relay>/r/<route>` | browser | install-the-app and scan-the-QR guidance; no app, asset, API or conversation forwarding |

Frames on an endpoint's socket are `pipe-open`/`pipe-close{code,reason}` plus
ciphertext chunks under the pipe id, the claim handshake, `ping`/`pong`,
`refused`, and the two flow controls below: `pipe-ack{id, bytes}` and
`pipe-admitted{id}`. A pipe carries ciphertext and one kind of text frame, the
phone's acknowledgement `{"t":"ack","bytes":n}`; any other text on a pipe, a
pipe control before the claim, or a second claim closes the socket. Request
framing, response streaming and cancellation live inside each sealed door.

**Backlog, counted in bytes.** Cloudflare's WebSocket exposes no
`bufferedAmount`, so the relay counts each pipe's backlog itself, both ways:
bytes it forwarded toward the phone that the phone has not acknowledged, and
bytes toward the endpoint that the endpoint has not. Each receiver acknowledges
what it has read every `ROUTE_PIPE_ACK_BYTES` (64 KiB): the phone's sealed line
(`line.rs`, and `seal-client.ts` where a daemon stands in for a phone) sends an
`ack` text frame on its pipe, which the relay passes to the endpoint as
`pipe-ack`; the endpoint sends `pipe-ack` for what it read from the phone. A
pipe whose backlog either way passes `ROUTE_PIPE_BACKLOG_BOUND` (two request
frames, about 29 MiB) is closed (`4413`) and the endpoint is told
`pipe-close`. The endpoint counts its own unacknowledged bytes toward the
phone as held, so the sealed door's 4 MiB send ceiling and 30 s stall cutoff
pace an answer end to end and a well-behaved home never meets the bound.

**Admission.** A sealed door closes a pipe that has not sealed within
`SEAL_OPEN_DEADLINE_MS` (10 s), and a sealed pipe that has not opened an
authenticated device session — a new `/v1/session`, or a request under a live
session cookie — within `SEAL_ADMISSION_DEADLINE_MS` (30 s) of its seal
(`4408` both). Sealing proves nothing about the phone, since anyone with the
home's fingerprint can seal, so only that first authenticated session makes the
door tell the relay `pipe-admitted`. The relay keeps at most
`ROUTE_UNADMITTED_PIPES` (8) pipes on a route that are not admitted: a newer
one makes the oldest give way (`4429`), and an admitted pipe never does, so
silent or sessionless sockets cannot hold every place a real phone needs.

Bounds: the 33rd pipe on one route is refused (`4429`); a pipe whose backlog
passes `ROUTE_PIPE_BACKLOG_BOUND` is dropped (`4413`); an unavailable endpoint
closes a pipe at once (`4502`); an endpoint silent for a minute is closed
(`4408`), measured from the last ping the relay remembered before a nap, so a
Durable Object that wakes from hibernation still sweeps a dead endpoint.
Request bodies inside the seal retain the shared 64 KiB ordinary / 16 MiB
upload route budgets described in §2, with control-frame and ciphertext overhead
allowances. The relay sees route ids, claim outcomes, connection metadata,
timing and frame sizes; it holds no reusable secret and cannot decrypt the
sealed application payload.

**The mobile bootstrap (`apps/mobile/bootstrap/`).** Its packaged page scans
the full QR minted by the trusted Mac or Linux installation and hands the
Rust side that pinned route and fingerprint (`open_line`). There is no
typed-code relay lookup. `LineKeeper` dials the relay and keeps the line the
way autossh keeps a tunnel: the door on `127.0.0.1` never moves, a dead line is
redialled behind it on the next request, and while HOME is away the page sees a
`502` with a sentence ("Tend at home is not on the line") rather than a broken
socket. `proxy.rs` is a hyper HTTP/1.1 server on that door: it serves the
bundled trusted shell, passes Host and Origin through for the API, strips
hop-by-hop headers, and turns each request into one sealed request line; a body
nobody reads is dropped and the line carries on. The page then fetches as it
would anywhere and knows nothing about relays. The launcher remembers the route
and opens the door on its own next launch.

**Liveness, both ends, and the named states.** The carrier (`relay-link.ts`,
which also carries machine endpoints) pings its relay 30 s after the greeting
and after every answered pong — a hibernating Durable Object bills each wake,
so the cadence stays at thirty seconds — and gives a pong ten seconds. A late
pong is `heartbeat-missed{n}`: the next probe goes at once, and only the
policy's fourth miss (`HEARTBEAT_MISSES_BEFORE_DEAD`, never one) hangs the
line up (`4408`); then it redials on `RELAY_LINK_LADDER_MS` (1 s doubling to
30 s) for as long as the gateway is on. A socket that opens and never says
hello is refused after `RELAY_LINK_HELLO_DEADLINE_MS` (20 s), and a `refused`
control is terminal — `exhausted`, no redial — until `connect()` is called
again (a new relay, a rotation, the person's hand). `HomeLinkStatus` carries
the typed `connection` beside `state`, so Settings › Phone can say
`reconnecting, attempt 3` rather than `failed`; `rearm()` dials a pending
redial now and probes a connected link at once. The relay pings homes on the
same cadence and drops one silent for a minute. Application response deadlines
belong to the sealed endpoints, not the relay: the relay cannot inspect an
application request or manufacture an HTTP response.

On the phone's side the sealed line (`line.rs`) bounds every wait the same
way: a request's head under the same thirty-second deadline (the door answers
`504`, the home is told to stop, the line carries on; an upload's head gets the
shared body-sized upload budget), a body silent past five minutes
ended with an abort, and the writer task pings every five seconds so a socket
that accepts writes and never answers — a Wi-Fi→LTE roam — is found dead at
the fourth unanswered ping rather than parking every fetch. The pinger's dead
rule needs the peer to have answered a ping once, or a request on the line to
have timed out since the peer last spoke: a hop that never answers pings is
not torn down for that alone while its requests are answered, and a roam that
happens before the first pong still ends in a redial. `LineKeeper`
dials outside its lock through one shared dial, so requests that find the line
dead await the same attempt, and answers `state()` — the same union, which the
`line_state` command hands the launcher. A reconnect on any of these lines
restarts the stream whole (a new hello and a complete snapshot); nothing is
replayed. The relay's route doors and the arm's own `/pipe` (when unit 5 turns
it on) honour held bytes: the answer loop pauses at a 4 MiB ceiling, the
sealed door counts the bytes it has accepted but not yet sealed, and behind the
relay the carrier adds the bytes the phone has not acknowledged, so the
ceiling holds against the seal chain and the far end's reading, and no socket
runs into a runtime's backpressure limit.

**Where to change it.** A new thing the phone may do is a daemon route
first (the arm answers the daemon's own routes as a paired phone — no
phone-only wire dialect); a new way to reach the arm is a new `GatewayLine`
kind in `phone-gateway-wire.ts` and one more door the launcher tries; a
change to the seal is a change to both `seal.ts` and `seal.rs` with
`interop.rs` as the judge; a new relay host is no code at all, only a URL in
Settings.

When editing, run the gates from the README: `bun run test` (the five
shards — core, stations, machines, ui, examples — each a `bun test
--parallel` of its own with a fresh `TMPDIR`, spawned side by side by
`tooling/test-shards.ts`, which reruns a shard's failed files once (a pass
there is reported flaky) and refuses when a test file belongs to no shard
and is not in the gate), `bun run check-types`,
`bun run check-deps`, and `cargo test` from `native/tend-shell/`; judge by
zero failures, never totals. Plain `bun test` from the root still runs
every shard's files in one process; only the gate's `*.gate.ts` files are
outside it, since Bun runs those only when they are named. `bun run
test:gate` is what needs a real binary, sidecar or bound — the packaged
daemon, the real-socket fault harness, the runtime-resources cycle, the
streaming benchmark, the phone home sidecar and every `*.gate.ts` — and
runs before a version bump. CI runs both the five fast shards
(`.github/workflows/tests.yml`) and the full gate
(`.github/workflows/gate.yml`) on every pull request; the gate also runs on
`main`, on every tag, nightly, and by hand. The whole pipeline targets
under five minutes with a seven-minute ceiling — not yet verified. On macOS
the devbox shell scripts' fixtures run through Docker when
`TEND_LINUX_SHELL_IMAGE` and `TEND_GNU_FILESYSTEM_IMAGE` name a local Linux
image with GNU findutils (for example
`public.ecr.aws/supabase/postgrest:v14.14`); tests that need a Linux host
still skip.
