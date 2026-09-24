# Tend rebuild plan

*This file is the whole plan. The rebuild session follows it exactly.
Everything in it is decided.*

## 1. Goal

Brian uses Tend for everyday work. Tend is small, simple, and direct: a
UI that shows a workflow in action, and an SDK through which the user and
their agents control it.

## 2. Glossary

Every Tend word, defined once. The plan and the code use these terms
exactly.

- **Canvas** — the app's main surface: every context's region in one
  window.
- **Context** — one unit of user configuration: a directory under
  `~/.config/tend/contexts/` whose `tend.context.ts` default-exports a
  `defineContext({...})` value. A context owns a region and a set of
  sessions.
- **Region** — the area of the canvas a context owns. Its interior is
  rendered by the context's view or the default components. (The
  snapshot field `draw` holds the context's *region draw* — the area and
  the payload are different things.)
- **Session** — a terminal program Tend spawned, shown as a card, owned
  by exactly one context. Its machine and terminal are recorded at spawn
  from the context that spawned it and are its own facts for life.
  `alive` says whether its process still runs; a dead session stays on
  the canvas, revivable from its recorded launch, until killed.
- **Ref** — what a session is on: `{kind, id, url?, target?}`, at most
  eight, set at spawn and replaced whole on rename's identity object
  (`null` or `[]` clears). Tend prints each as a chip beside the session's
  name — the id as its text, the url as its tooltip — and opens it:
  `target: {context, desk}` names the desk inside Tend that stands for the
  subject (filled by the ref's author; the chip wears that context's
  icon), `url` alone is the door out. A ref whose target names an authored
  navigation row nests the session under that row in the sidebar. Tend
  never reads a `kind`; there is no claim, hand or link verb — "who is on
  what" is a ref, never a field of the subject.
- **Terminal** — the adapter that runs and holds sessions on a machine.
  Tend defines only the interface (§10); implementations are user-side
  code, written for whatever terminal the user lives in. zellij and tmux
  ship as free defaults (`tend/terminals`). Written explicitly in the
  machine config; take-over attaches through it.
- **Card** — a session's tile: Tend-owned facts (display name, alive)
  plus **two independent draws** — the context's slot and the agent's own
  slot. The slots are how two authors coexist without overwriting each
  other.
- **Draw** — data a context or agent publishes via `tend.draw` (region)
  or `tend.sessions.draw` (card), in whatever shape the author chooses.
  Tend transports it to the author's own components and never reads it:
  the shape is the author's own type, declared once and imported
  (type-only) by both the code that draws and the React that renders, so
  the compiler checks the contract Tend refuses to know (§5).
- **Verb** — one of the twelve SDK write operations (§4). The only writes
  Tend can do. The handle also carries two reads — `sessions.messages`
  and `sessions.await` — which change nothing.
- **SDK / the `tend` handle** — the object passed into every closure
  Tend calls. It holds the twelve verbs, the two reads, and `manage`, the
  public lifecycle boundary for activation-owned asynchronous work.
  Agents' tools and the app's affordances are derived only from the one
  descriptor catalogue (§4) — verbs and reads alike.
- **Action** — a named closure a context defines under `actions`: a
  declared `input` schema, a `run(tend, input, ctx)` body, a JSON
  result. It is how an agent or the user asks a context to do something
  the context knows how to do — and the door to any power beyond an
  agent's direct reach (§5): moving or killing other sessions is an
  action the context chooses to provide. `access: "user"` keeps it with
  the user, absent or `"context"` serves it to that context's agents,
  and `access: "all"` deliberately publishes it to agents in other
  contexts on the same daemon (§6). (Renamed from
  `commands` by amendment, 2026-08-12 — no alias survives; from then on
  **command** means an actual terminal/shell command and nothing else.)
- **Mail** — durable, ordered, author-stamped messages addressed to a
  session, carried by the state document and read on demand (§5). Once a
  message commits, the daemon delivers it to the recipient itself: a
  running agent is handed it at the end of its turn, a settled one takes
  it as its next turn, and a resting one is revived through the ordinary
  revive path to hear it. Delivery is the daemon's, never the sender's, and
  the transcript presents it under **Messages** with its author rather than
  as ordinary human chat. It grants no other capability.
- **Request** — a durable ask from one sender to one context on the same
  daemon, answered once (§5). `tend.requests.open` commits it to the state
  document with its sender stamped from the credential; the receiver finds it
  in `ctx.requests` on its next ordinary run and answers with
  `tend.requests.settle` — a result, or a one-line refusal, stamped with who
  answered; the sender reads the outcome in `ctx.asked` and forgets it. Its
  `kind` is a label and its
  `input` and `result` are opaque JSON: Tend carries them and never reads
  them. A context addresses only contexts on its own daemon
  (`docs/adr/2026-09-23-context-request-routing.md`).
- **Lifecycle owner** — the context recorded on a session at spawn when
  its spawning context declares a `sessionLifecycle` section (§6). The
  one archive/kill/restore implementation dispatches that context's
  hooks before committing; the fact is immutable and rides the live and
  archived record through moves.
- **Loop** — the closure Tend schedules on its `every`: looks at the
  world, restates the context's UI with verbs.
- **Managed work** — asynchronous userland work registered synchronously
  through `tend.manage`. It belongs to exactly one context activation and
  receives exactly one bounded teardown when its result settles or that
  activation is replaced, removed, or shut down.
- **Arrival** — the closure invoked after a session is moved into the
  context (a spawn is not an arrival).
- **Machine** — where a context runs: `local({...})` or
  `ssh({ host, ... })`. Hosting configuration, written explicitly in
  every context.
- **Daemon** — the background Tend process that hosts contexts and
  serves the canvas over a unix socket. One per machine, same binary and
  wire everywhere — there are no kinds of daemon. The daemon on the
  user's computer is simply the one the app talks to; because the
  configuration lives there, it also distributes contexts to their
  declared machines and merges every machine's stream into the one
  snapshot the app reads. Holding the configuration is the whole of
  that role — nothing on the wire or in config names a hub.
- **Wire** — the daemon's HTTP surface over its unix socket:
  `/v1/health`, `/v1/board/stream` (named `/v1/canvas/stream` before the
  0.1.13 board rename; both ends ship together and refuse skew, so no
  alias survives), and the procedure routes (§7) the derived tools, the
  app's affordances, and daemon-to-daemon hosting (§10) call. The
  stream opens with `hello` (build id) and `status` envelope lines;
  snapshots are its payload.
- **Snapshot** — one complete, immutable state document with a
  monotonically increasing revision; the board stream's payload.
- **Frame** — a region's single slot for Tend's own line about its
  machinery: a failing loop, provisioning progress, an unavailable
  context. Narration is successive frame replacements; the latest state
  stands. The one voice that is Tend's.
- **Take-over** — attaching the app's built-in PTY to a session to work
  in it directly, through the session's own machine and terminal. It opens
  full-screen by default and can shrink to a floating window.
- **Agent** — the program running inside a session. It holds the SDK as
  tools, scoped to its direct reach (§5).
- **Credential** — the daemon socket path + session-scoped token Tend
  injects into a spawned session's environment. Every agent call
  carries it; the daemon stamps authorship and enforces the direct
  reach from it.
- **Program adapter** — per-program glue that reads the credential and
  registers the derived tools inside the agent. Tend ships one for pi —
  the coding-agent CLI Tend sessions typically run; any program can
  speak the wire with the credential directly.
- **The hand / print** — the two rendering voices of the default
  components: the agent's card slot renders in the handwritten face,
  everything else prints. Authorship is wire truth; the voice is a
  convention that belongs to whoever holds the component file.
- **Component / `tend/ui`** — the React base library that renders draws;
  its defaults are droppable source the user owns (§9).
- **Template context** — a context Tend ships as full source under the
  §9 deal: a working example, a living test, and the proof of a visual
  claim the SDK must express (§13).
- **View** — `tend.view.tsx` beside a context's entry: an optional React
  component owning the region's interior.
- **Hosting** — a daemon discovering, running, supervising, and
  hot-reloading context files.

## 3. The tree today

The runtime layout is explicit. `apps/daemon/src/` groups daemon code by
feature; `apps/desktop/` and `apps/mobile/` own their entry points and platform
adapters. `apps/cli/`, `apps/relay/`, and `apps/site/` own other executables.
Shared code lives in `packages/{renderer,kit,protocol,boards,tend}/`. One native
crate lives in `native/tend-shell/`, with `desktop/` supervision and a shared
`connection/` module. `tooling/` contains build/visual/maintenance programs and
`tests/acceptance/` contains cross-feature scenarios. Unit tests are colocated.
See `architecture.md` for the detailed map and dependency rules.

Gates: plain `bun test` remains the ordinary whole-tree suite, with no
`--pass-with-no-tests`. The faster CI workflow runs the same ordinary tests
through `bun run test` (five shards: core, contexts, machines, ui, examples)
and runs real binaries, sidecars, bounds and every `*.gate.ts` through
`bun run test:gate`. The shard runner refuses unclaimed files, missing gate
entries and any requested shard with no tests; a missing suite cannot pass.
Both CI commands run on every pull request; the gate also runs on main, on
every tag, nightly and by hand. The whole pipeline targets under five minutes
with a seven-minute ceiling — not yet verified. Also `bun run check-types`,
`bun run check-deps`, desktop, mobile and sidecar builds, and Cargo tests in
`native/tend-shell/`. Generated native output stays in ignored `.cache/`; it
must not enter Bun discovery.
The rebuild archive (`claude/two-props-daily-driver` at `da96f33b`) remains for
deliberate salvage only. Never touch the installed `~/.config/tend/` tree.

### Architecture amendment — 2026-09-04

The architecture cleanup implements the existing contract with explicit owners:

- A durable document owner serializes writes, publishes only after durable save,
  and fences uncertain commits. Equal normalized region/card draws skip disk I/O
  after serialized authority checks.
- A context activation owns its handle, loop, and managed work. Terminal runtime
  owns spawn/commit/retirement and bounded cleanup; session policy keeps custody
  and credentials. Remote context ownership owns generations and receipts.
- No core code inspects workflow-specific fields in a draw. (The optional
  `inbox(draw)` projector this amendment introduced was retired with the Inbox
  on 2026-09-23; see the Inbox retirement amendment below.)
- An optional `present(ctx)` export from the existing context view supplies generic
  navigation, subtitle, menu actions, related sessions, and board intake mapping.
  It is pure renderer-local projection, never persisted wire state. Missing or
  invalid projection falls back to the generic view. Public types ship through
  the existing author surface; neither extension adds an SDK verb.
  Its optional nonempty `configurationKey` is opaque authored identity. The
  renderer may apply exact `{contextId,key}` requests only after active presented
  keys match, using normal reload admission and bounded stream/presentation
  observation. Core never interprets a key or filters the context registry.
- `present(ctx).search` optionally publishes a separate renderer-local search
  catalog: named sections of rows with titles, subtitles, aliases, generic
  preview fields, and the same opaque desk/session targets as navigation.
  It does not expand the sidebar. Core matches all query terms across the
  declared fields and ranks title matches first; it never reads draws or
  interprets people, PRs, filters, or workflow vocabulary. Absent search retains
  navigation/session fallback; an explicit empty catalog opts out. Filtered
  destinations are ordinary authored desks, not daemon actions or SDK verbs. A
  view may open the shared command center through renderer-local
  `stage.openCommandCenter(mode)`: the author supplies a title, a pure search
  callback, result rows, checked marks, and selection callbacks. A selection
  may return a replacement mode or finish. The returned disposer is scoped to
  that opening. Core owns presentation and keyboard/focus behavior; authored
  code owns matching, selections, and domain actions. This adds no wire field
  or SDK verb and does not change the global search catalogs.
- Explicit session `parentId` is generic lineage. It never implies a worker role;
  the wire relationship takes precedence over authored related-session grouping.
- M6 uses one Rust shell. Desktop supervision stays platform-scoped; the sealed
  connection and request budgets are shared with mobile. The daemon still owns
  the TypeScript end of the seal.
- Mobile terminal take-over uses a daemon-owned PTY attachment transport. It
  resolves the existing recorded `sessions.attach` command, including SSH when
  needed; the phone only renders output and sends input/resize. Device-bound
  ephemeral leases own bounded streams and attach-client cleanup. This adds no
  durable SDK verb and never restricts an authored shell to Tend files.

## 4. Architecture

**Tend is a library; the daemon hosts what you define with it.** A
context file default-exports one value built by one call —
`defineContext({...})` (§6). Tend discovers the file, runs it, and calls
the closures inside that value; all machinery around them — loop cadence,
supervision, backoff, the "which loop failed and why" display, the
graying of a failing loop's output, hot reload — is Tend's, written once.
There are no magic export names and no implicit contracts:
`defineContext`'s parameter type is the whole authoring surface. Authors
write plain `async`/`await` TypeScript; Effect stays inside the daemon.

*One SDK.* The `tend` handle is passed into every closure Tend calls. Its
twelve verbs and two reads are the same SDK for the user's context code, for
agents, and for the app: an agent's toolset and the app's affordances are
mechanically derived from the one descriptor catalogue — each entry
`kind: "verb"` or `kind: "read"`, one list read twice — and callers differ
only in scope, enforced by identity (§5). Projections never fork behavior:
an app affordance, a context closure, a direct API caller, and an
authorized agent all reach the same verb implementation — there are no
caller-specific archive, kill, restore, or cleanup paths (amendment,
2026-08-12). The handle also exposes
activation-local lifecycle hosting through `manage`; it performs no write and
never becomes an agent tool or app affordance. Every write carries its author
on the wire;
the default components render the agent's slot in the hand while
everything else prints — a convention that travels with the component
files (§9), while authorship itself is wire truth.

**The twelve verbs — all Tend can do** (three joined by amendment,
2026-08-03: the archive box and the rename pencil kept their meanings;
send joined by amendment, 2026-08-12; permanent archive deletion joined by
amendment, 2026-09-03):

- draw to the context
- move sessions to another context
- spawn a session
- kill a session
- revive a dead session
- update a session's card ui
- archive a session
- restore an archived session
- permanently delete one archived session
- permanently delete every archived session in scope
- rename a session
- send a message to a session
- open, settle and forget a request between contexts (amendment,
  2026-09-23; SDK-08)

Beside the verbs, the catalogue carries two reads — `sessions.messages`
and `sessions.await` — which change nothing and are projected with the
same one-list discipline.

`tend.manage` is public lifecycle machinery, not a verb, tool, or wire
procedure. It lets context code register an operation synchronously so hosting
owns the operation before it can race a reload. It does not add a capability to
the canvas or cross the wire.

**Context loading** (approved 2026-09-05). `tend.stations.load` is a
catalogued write available to the user and trusted context code; direct agent
tools omit it. An authored action may expose it under that action's ordinary
authority. Its input is `{ requestId, source: { machine, directory, expectedManifest? },
destinationName, operation }`. The operation is `{ kind: "create" }` or
`{ kind: "replace", expectedContextId, expectedSourceDigest }`. The current
bounded implementation accepts canonical absolute source directories and
creates or replaces one directory under the configuration owner's contexts root.
Replacement requires the expected canonical context identity and source digest;
the new declaration may return a different identity, while historical sessions
keep their existing identity and resource facts. An identical active generation
keeps its running resources. A trusted action on a remote daemon can publish
captured source through that daemon's existing managed connection. It names the
canonical source machine and supplies an `expectedManifest` containing intended
file paths, byte lengths and SHA-256 hashes, formed before writing those files.
Direct user calls cannot impersonate this authenticated remote-origin path.

The daemon captures and retains source bytes before publication, checks the
canonical destination and context identity through hosting, and returns
`{ requestId, contextId, sourceDigest, destinationName, activation: { machine,
fingerprint, revision }, viewStatus }` only after the activation receipt is
durable. `viewStatus` is `absent`, `built`, or `failed`; it does not attest to
mounting a view in a client. A failed replacement build or view preserves the
previous working activation. Fresh replacement expectations are checked through
hosting before local capture or canonical admission; an unadmitted request ID
can be corrected. A
proven refusal after admission is retained before releasing its reservation,
while uncertain publication keeps its recovery barrier. A pending infrastructure
outcome tells the caller to retry the same request ID. Retries resolve the
original admission before reading source again, including across daemon restart.
Changed inputs and
another context's request ID refuse; replacement retries bind both expected-old
fields. Completed retries return their historical receipt even after a later
replacement. The user can recover local admissions; the authenticated relay
recovers remote-origin admissions under their retained generation binding. An
activation lease is required before admission, after which the daemon owns the
operation independently of its originating context's retirement.

The configuration daemon provisions a private binding to the remote peer,
originating context and active generation through ordinary hosting activation.
Remote custody retains the requested bytes while the configuration daemon is
offline. Its runtime-owned relay pulls through the existing managed channel,
admits into the same canonical journal, publishes under the configured root and
uses ordinary hosting for local or SSH execution. The receipt carries the actual
execution machine's fingerprint, revision and view outcome. Remote-to-local
replacement confirms retirement while retaining recovery custody in the existing
remote ownership ledger; local-to-remote replacement retires the local activation
before remote activation. No reverse SSH, renderer, per-call transport process or
second authoritative context-source registry is involved. A terminal result is
durable at the origin before its captured payload is released.

The canonical journal is the only canonical admission inventory. One daemon admits at most
64 retained requests, 256 MiB of decoded source and 384 MiB of admission JSON
across all source scopes; capacity refuses new work without eviction. Remote
custody has its own 64-request, 256 MiB decoded and 384 MiB encoded bounds. The
private authority file holds at most 256 issued and 256 received bindings. One load
runs at a time; concurrent calls retry. Boot restores canonical publication
reservations before discovery can activate an interrupted operation. Remote
capture verifies and retains the exact manifest bytes; an explicitly supplied
local manifest is also checked and retained as immutable request input. The isolated two-process
proof establishes the round trip and replacement/restart behavior, but does not
establish actual Linux SSH packaging, worker move/spawn continuation or the full
client scenario.

**A draw is yours end to end.** Rendering is user code: your
`tend.view.tsx` is plain React with full liberty over the region — any
component, any layout, `tend/ui` optional (§8–9). A draw's shape is
whatever your components expect; Tend transports it and constrains
nothing. The split into code and data exists only because context code
runs in the daemon and pixels render in the app — your code crosses that
boundary as the compiled view, your data crosses as draws, and both
halves are yours. A new power joins Tend only as a new verb on this
list. Every write is a verb; a procedure that is not a verb (§7) only
reads or carries hosting — it can change nothing.

**Everything is explicit.** A context states every choice in its file;
an omitted field never means something. The flagship case: `machine` is
always written — `local({...})` or `ssh({...})` (§10). Explicitness
governs choices, not powers: a section — loop, actions, view,
arrival, sessionLifecycle — may be absent, and absence means the context does not have
one, never a silent default choice.

**The context is a component, one level up.** Facts in, UI derived: the
loop looks at the world and restates what it sees each pass. A fact born
elsewhere (an action, an arrival) uses the same verbs.

## 5. The SDK

```ts
/** The one handle, generic over YOUR draw shapes. Declare the region and
 *  card types once in your context dir; both the context and the view
 *  import them (type-only), and the compiler checks both halves of the
 *  contract. Tend itself never reads a draw — the runtime's only demand
 *  is JSON-serializable, enforced with a speakable error. The type
 *  parameters default to `unknown` so untyped quick starts still work. */
export interface Tend<Region = unknown, Card = unknown> {
  /** Host asynchronous work for exactly this context activation. */
  manage<T>(start: () => ManagedWork<T>): Promise<T>
  /** Verb: draw to the context — the region's interior. */
  draw(view: Region): Promise<void>

  sessions: {
    /** Verb: spawn a session. Records the context's machine + terminal on it. */
    spawn(input: {
      displayName: string
      subtitle?: string
      refs?: SessionRef[]
      launch: { executable: string; args?: string[]; cwd?: string; env?: Record<string, string> }
    }): Promise<{ id: string }>
    /** Verb: kill a session — removes it from the canvas. */
    kill(id: string): Promise<void>
    /** Verb: revive a dead session — clears the terminal's remnant of it,
     *  re-runs the recorded launch: same id, same card. Reviving an
     *  alive session is a successful no-op. */
    revive(id: string): Promise<void>
    /** Verb: move a session to another context — ownership only, and legal
     *  only between contexts declaring the same machine and terminal. */
    move(id: string, contextId: string): Promise<void>
    /** Verb: update a session's card UI — the caller's slot on that card. */
    draw(id: string, card: Card): Promise<void>
    /** Verb: archive a session — off the canvas into the document's
     *  archive, record kept whole (facts, launch, card); the terminal's
     *  session is killed. */
    archive(id: string): Promise<void>
    /** Verb: restore an archived session — back onto its owning context's
     *  region, alive: false, revivable. A missing owner is a speakable
     *  error. */
    restore(id: string): Promise<void>
    /** Verb: permanently delete one archived session. */
    delete(id: string): Promise<void>
    /** Verb: permanently delete every archived session this caller owns. */
    deleteArchived(): Promise<{ deleted: number; skipped: number }>
    /** Verb: rename a session — literal display text, optional subtitle,
     *  and the refs it is on (a whole list; `null` or `[]` clears). */
    rename(id: string, identity: { displayName: string; subtitle?: string | null; refs?: SessionRef[] | null }): Promise<void>
    /** Verb: send a message to a session's mailbox. The author is stamped
     *  from the caller's credential, never from input. The send ends at the
     *  commit; the daemon then delivers the message to the recipient. */
    send(input: { id: string; body: string }): Promise<void>
    /** Read: a mailbox page in revision order. An agent reads only its own
     *  inbox (its `id` is implied and another is refused); the user and
     *  context code may address any session. */
    messages(input?: {
      id?: string
      afterRevision?: number
      limit?: number
    }): Promise<{ messages: SessionMessage[]; nextRevision: number }>
    /** Read: park until mail arrives past a revision, a session's
     *  lifecycle reaches a state, or the bounded wait times out. Never
     *  polls, never holds the state writer. */
    await(input: {
      message?: { afterRevision: number }
      session?: { id: string; until: "resting" | "alive" | "gone" }
      timeoutMs?: number
    }): Promise<
      | { kind: "message"; revision: number }
      | { kind: "session"; state: "resting" | "alive" | "gone" }
      | { kind: "timeout" }
    >
  }

  requests: {
    /** Verb: open a durable request to a context on this daemon. The sender
     *  is stamped from the caller's credential; the same `id` reopened by the
     *  same sender with the same `to`, `kind` and `input` answers the request
     *  that stands, and with anything else is refused. */
    open(input: { to: string; kind: string; input: unknown; id?: string }): Promise<{ id: string }>
    /** Verb: the receiver (or the person) answers a pending request once — a
     *  result, or a one-line refusal. */
    settle(input: { id: string; result: unknown } | { id: string; refusal: string }): Promise<void>
    /** Verb: the sender drops a request that is no longer pending; the
     *  person drops any request. */
    forget(input: { id: string }): Promise<void>
    /** Read: whole requests, oldest first — a context's, or one by id. */
    list(input?: { contextId?: string; id?: string }): Promise<{ requests: ContextRequest[] }>
  }
}

export type ContextRequest = {
  id: string
  from: MessageAuthor    // stamped from the credential, never from input
  to: string             // a context on this daemon
  kind: string           // a label the receiver agrees on; Tend never reads it
  input: unknown         // opaque JSON, at most 16 KiB
  openedAt: string
  outcome:                // `by`: who answered, from the credential —
    | { state: "pending" }  // absent only on Tend's receiver-gone refusal
    | { state: "settled"; result: unknown; at: string; by?: MessageAuthor }
    | { state: "refused"; refusal: string; at: string; by?: MessageAuthor }
}

// Both terminal and conversation spawn accept an optional string subtitle.
// Omission at spawn means absent. On rename, omission preserves the current
// subtitle, a string sets it, and null clears it. Stored session facts carry
// only an optional string; archive/restore retain it. ContextProps and lifecycle
// session identities expose it without interpreting it as a goal or workflow key.
// Name-only callers use rename(id, { displayName }); persisted names are not rewritten.
// `refs` rides the same way: `SessionRef = {kind, id, url?, target?: {context, desk}}`,
// bounded at the verb's schema (kind `^[a-z][a-z0-9-]{0,39}$`, id one line ≤ 200,
// url http(s) ≤ 2048, target.context a context id, target.desk ≤ 200, at most 8);
// omitted on rename preserves, a list replaces whole, null or [] clears. Stored as
// an optional key beside subtitle (no document version), projected onto the wire,
// decoded strictly by the board, the daemon-to-daemon channel and the document.

export type MessageAuthor =
  | { kind: "user" }
  | { kind: "agent"; sessionId: string }
  | { kind: "context"; contextId: string }

export type SessionMessage = {
  id: string
  revision: number       // per-mailbox, monotonic from 1
  from: MessageAuthor
  body: string
  createdAt: string
}

export type ManagedWork<T> = {
  readonly result: Promise<T>
  teardown(): void | Promise<void>
}
```

- **Reads are props.** The twelve verbs are all writes. What a closure
  needs to know arrives as an argument: `loop.run(tend, ctx)` and
  `run(tend, input, ctx)` receive `ctx` as `{id, title, sessions}` — the
  context's own identity and its sessions as
  `{id, displayName, alive}[]`. State comes in as props, effects go out
  as verbs. The two mail reads (`messages`, `await`) are the deliberate
  exception: mail is fetched on demand precisely so its bodies never ride
  the snapshot (amendment, 2026-08-12).
- **Mail is durable, bounded speech.** `send` commits to the recipient's
  mailbox through the one writer: ordered, author-stamped from the wire
  credential, idempotent under the existing invocation identity. Mail to
  a resting session commits first and then revives it through the ordinary
  lifecycle path; concurrent deliveries share one wake. A failed wake leaves
  the message durable and refuses the send. Move and daemon
  restart preserve the mailbox; archive preserves it; kill deletes it
  with the record. Bounds are explicit and fail speakably: a body is at
  most 16 KiB, and a mailbox retains at most 1,000 messages and 1 MiB —
  a full mailbox refuses further `send` rather than silently dropping
  speech. The snapshot carries only each session's
  `mail: { revision, count }` summary; bodies are fetched through
  `messages` (at most 32 per page), so no mailbox is copied through the
  wire and renderer on every snapshot. The read cursor is
  receiver/client-owned presentation, never a shared write. `await`
  parks without polling or holding the writer, wakes on mail, lifecycle
  change, timeout (default 10 minutes, at most 2 hours per call —
  re-awaiting is ordinary), cancellation, or shutdown drain.
- **Requests are durable, addressed asks** (amendment, 2026-09-23;
  SDK-08). `requests.open` commits through the one writer and is durable at
  that commit, so a request survives a daemon restart between open and
  settle. The list is kept in commit order, one total order per receiver.
  `to` names a context in this daemon's document or the open is refused — a
  request never crosses the machine link (ADR 2026-09-23). Reads are props:
  the receiver's `ctx.requests` holds what is still pending to it, oldest
  first, and the sender's `ctx.asked` holds what it opened, in any state,
  until it forgets it; there is no wake and no new section. The receiver
  settles — its own code, or a session it holds — and so may the person,
  whose reach is every verb (below); a request is answered once, and the
  outcome names who answered it. The sender forgets an answered request;
  the person forgets any, pending or not — the hand that clears a request
  nobody will answer. When a receiver leaves the document, every request
  still pending to it is refused in its name; a receiver that is only
  failing to load keeps its record, and its requests stay pending. A
  request from a context that has gone is dropped once it is answered; one
  from a session that has gone (neither on the board nor archived) is
  dropped at once, pending or not. The sweep runs at boot and after every
  commit. Bounds refuse speakably: 256 pending per receiver, of which one
  sender holds at most 64, 256 unforgotten per sender, 16 KiB per input or
  result. The rules are one module both the daemon and the request test
  kit (`tend/testing`) apply. Requests are visible to Tend the way the
  plan makes everything visible — through the SDK's own read: the daemon
  holds them, `requests.list` reads them, and `tend call` is the person's
  hand on all four verbs. In the app they stand on the station's own
  page, where the person already looks (the Inbox retirement amendment,
  2026-09-23, keeps its rule: no page of their own, no unread mark, no
  badge). The snapshot carries only each context's `requests: { waiting,
  asked }` counts (absent when both are zero); bodies are fetched through
  `requests.list`, the same rule as mail. The station header prints the
  count as neutral words ("2 requests waiting"), and opening it lists the
  rows — the other party, the `kind` verbatim, the age, where each stands,
  and the input and answer as raw JSON — through the kit's `RequestList`:
  nothing decoded, no per-kind path. The one hand on a row is the
  person's (Brian, 2026-09-24): a pending row's **Refuse** asks for a
  one-line reason and settles the request as the person, over
  `requests.settle`, for a request addressed to any station the person can
  see; a result needs a shape only the receiver knows, so the app offers
  no settle-with-result. The open list is read again whenever the
  station's counts or recency move and after a refusal by hand. A remote
  station's list is read from the machine that holds it, and its Refuse is
  answered there: the settle names the station the row was read among
  (`contextId`), and a request that is neither addressed to nor opened by
  that station is refused, so a key two machines share is never the
  wrong one refused. The
  counts are part of the context's public projection, so they move its
  recency. Agents hold all four; an agent settles only what is addressed
  to the context that holds its session. A session-owned context reads
  only its own requests.
- **One implementation per verb, lifecycle hooks included.** The one
  `sessions.archive` / `sessions.kill` implementation resolves the
  session's recorded lifecycle owner (§6), stops terminal custody so the
  process can no longer write into its workspace, invokes that context's
  `sessionLifecycle.remove` hook outside the state-writer lock, and only
  after the hook succeeds commits the one requested disposition —
  archive retains the whole dead record, kill removes it. Failure is
  fail-closed and visible: a hook that throws, exceeds its bound, or
  cannot be reached refuses the verb with the speakable error, and the
  stopped session stays on the canvas as resting — retry is safe.
  `sessions.restore` likewise runs the owner's `restore` hook before the
  archived record returns; failure leaves it archived. Move is not
  removal: it runs no cleanup and rewrites no ownership.
- **Managed work belongs to an activation.** `start` is called synchronously
  and must synchronously return `{ result: Promise<T>, teardown }`; an async
  `start` is refused. Result settlement or activation retirement claims the
  operation once and invokes teardown exactly once. Reload and removal publish
  the replacement state without waiting for old cleanup, while shutdown drains
  every admitted teardown. Cleanup has a fixed five-second bound. If a fulfilled
  result's teardown fails or exceeds the bound, `manage` rejects with a generic,
  speakable teardown error. If the result already rejected or the activation was
  retired, that primary error is preserved and cleanup is reported only through
  a sanitized secondary diagnostic.
- **Move is ownership only, between like homes.** A session's machine
  and terminal are its own recorded facts; `move` changes whose region
  it sits on, and is legal only when source and destination contexts
  declare the same machine and terminal — anything else is a labeled
  error. A move clears the card's context slot — the new owner hasn't
  spoken; the agent's slot rides along.
- **Kill removes; death lingers.** `kill` takes the session off the
  canvas. A session whose process died on its own stays, `alive: false`,
  revivable from its recorded launch, until killed or revived.
- **A verb's promise resolves on accept, not on render.** The call
  returns when the daemon has committed the write to the state document;
  the UI is a stream subscriber, never a participant in the call —
  whether a window is even open is irrelevant to a verb.
- **One writer owns the state document.** Every verb from every caller —
  a context closure in-process, an agent or the app over the wire —
  becomes a message to a single serialized writer, applied in order.
  Monotonic revisions and immutable snapshots fall out of this rule;
  draws are last-write-wins on their slot, and because a snapshot is
  complete state, subscribers may coalesce to the latest. The writer
  writes the document through to the daemon's state directory; a
  replacement daemon restores it — the canvas survives retirement,
  draws included.
- Errors are plain thrown `Error`s with speakable messages.

**The agent's direct reach.** An agent may draw its own card slot, archive
itself, send mail to any session on its hosting daemon, read its own
inbox, await its own mail or any session's lifecycle, open a request to
any context on its daemon and settle one addressed to the context that
holds it, and invoke its
owning context's context-accessible actions plus every running context's
explicitly all-access actions. Context-local tools follow a move;
exported tools do not depend on ownership. An action declaring
`access: "user"` is outside every agent's reach: omitted from its served
tools and refused at the daemon boundary when called with a session
credential (§6). An agent never reads another session's inbox and never
impersonates an author — authorship is stamped from the credential. A sent
message is delivered to its recipient by the daemon once it commits, waking
a resting one; the sender is not responsible for it. Other lifecycle
authority over another session must come from a context action.
Everything else — spawning, killing or moving other sessions, drawing
the region — is reached through actions the context provides. No hard
limit anywhere: all power beyond the direct reach is behind the context
author's configuration.

**The context's reach.** A context closure acts within its own walls:
its region, spawning into itself, and its own sessions — kill, revive,
archive, restore, rename, card-draw the context slot, move away to
another context. Mail widens like the agent's: a context closure may
send to any session on its hosting daemon (author stamped
`{ kind: "context" }`) and, holding the user's trust (§11), read or
await any session's mailbox there. `move`
belongs to the session's current owner — and to the user.

**How agents hold it.** At spawn, Tend injects a credential into the
session's environment: the daemon's socket path and a session-scoped
token — `TEND_SOCKET` and `TEND_SESSION_TOKEN`. The token is minted at
spawn and at revive, lives in the state document, and stays valid
across daemon retirement. The daemon serves the derived tool surface
against it — the
direct reach plus the owning context's context-accessible actions and
every running context's all-access actions, one tool per entry;
actions declaring `access: "user"` are never served to an agent.
Tool schemas are written once as data beside the `Tend` interface and
pinned equal to it by test (one list read twice) — what a caller is
served is its scoped subset of that list; an action's tool schema is
its own declared `input`. A program adapter registers the tools inside
the agent; Tend ships the pi adapter — a pi extension, salvaged from
the archive. The surface follows ownership: the adapter watches the
stream and re-registers when a move changes its session's owner. The
adapter is convenience, not privilege: any program in any session can
speak the wire with the credential directly. Identity rides the token — the daemon
stamps each write into its author's slot and enforces the reach from it.

**How the user holds it.** The app is the user's hand on the same SDK:
the default components ship session affordances — take-over, kill,
move — wired to the verbs, and a view can dispatch its own context's
actions (a button in `tend.view.tsx` invokes `babysit-pr`). Same
routes, same scope model; the user's identity is the app. The user's
reach is every verb on every context — the shipped affordances are
what the default components render, not a scope limit. The user's
draws land in the context's slot, region and card alike: the user
speaks in their context's voice, and the loop's next pass may repaint
over them — last-write-wins as always; authorship on the wire still
says app. A call without a token is the user — the socket is
user-private, and the bridge is the app's only path. Daemon-to-daemon
calls authenticate by riding the machine's ssh tunnel: the tunnel is
their credential.

The default card renders Tend's process fact separately from authored workflow
state: `alive: true` reads quietly as **running** and `alive: false` as the
normal revivable **resting** state. Take-over begins as one focus-owning,
full-screen attachment and can shrink to its retained floating geometry;
returning restores focus to the invoking card. A snapshot move not initiated by
the current drag animates the same ordinary card from its old context to its new
one and announces it; reduced motion and any card the renderer cannot measure
fall back to the immediate swap. The user's drag preview is acknowledged once
so it is never followed by a duplicate flight.

## 6. The context file

```ts
// ~/.config/tend/contexts/<dir>/tend.context.ts — the whole authoring surface
import { defineContext, local } from "tend"
import { zellij } from "tend/terminals"    // free default — or your own Terminal
import type { BabysitterRegion, BabysitterCard } from "./draws"  // your shapes,
                                           // read by this file AND tend.view.tsx

export default defineContext<BabysitterRegion, BabysitterCard>({
  id: "pr-babysitters",          // identity is declared, not located (§11)
  title: "PR Babysitters",
  machine: local({ terminal: zellij() }),   // or ssh({ host, terminal })

  loop: {
    every: "30s",                // the cadence sits beside the code it schedules
    async run(tend, ctx) {
      const prs = await watchedPullRequests()              // userland, daemon-side
      const stacks = placeInStacks(prs)                    // userland
      for (const pr of prs) {
        await tend.sessions.draw(pr.sessionId, cardFor(pr, stacks))
      }
      await tend.draw(regionFor(prs, ctx.sessions))
    },
  },

  actions: {
    "babysit-pr": {
      description: "Watch a PR in a new session.",
      input: { url: "string" },  // declared schema — it is also the tool schema
      async run(tend, input, ctx) {
        const session = await tend.sessions.spawn({
          displayName: prName(input.url),
          launch: launchFor(input.url),
        })
        return { sessionId: session.id }
      },
    },
  },
})
```

Hosting behavior — Tend's, never authored:

- **The config value is closed.** `id`, `title`, `machine` are
  required; `loop`, `actions`, `arrival`, `sessionLifecycle` are the
  optional sections;
  unknown keys are refused. `arrival` is an object like `loop` —
  `{ async run(tend, session, ctx) }`. `every` is `"<n>s"` or `"<n>m"`.
  A config still carrying the pre-amendment `commands:` key receives one
  targeted load error telling its author to rename the section to
  `actions:` — there is no alias and no dual registration.
- **The file's top level runs once per activation.** That is all the
  setup there is; there is no setup hook. An activation is each (re)load
  of the file by its hosting daemon: daemon boot, a passing rebuild
  after a change, code arriving on its machine.
- **Discovery + reload.** Contexts are the direct child directories of
  `~/.config/tend/contexts/` holding a `tend.context.ts` — one level
  deep. Each is fingerprinted: a content hash of every file in the
  directory, dot-files and `.bak` names skipped (dot-dirs and `.bak`
  dirs are skipped whole). A change rebuilds and validates — the build
  succeeds and the module evaluates to a valid `defineContext` value —
  before activating; a failed reload keeps the last working version
  running and shows the error on the frame (`reload-failing`). A
  directory whose build has never once succeeded has no declared id, so
  the canvas shows it as a directory-titled region — id synthesized
  from the directory name, never an identity a session can attach to —
  wearing the same frame until a build succeeds. A view-only change
  rebundles the view without reactivating the context; a change
  reaching the entry's import graph reactivates. Both the context entry and
  authored view fingerprints follow their actual Bun-resolved dependency
  graphs through external links: logical aliases, physical targets, and
  reached bytes participate in the whole pair, while only the context-entry
  graph participates in activation. The target build itself is the authority
  for reached bytes: the browser graph fingerprints the exact modules its
  `browser` export condition or legacy browser-field replacement loaded, never
  a second runtime-default resolution of the same specifier. The build resolves
  `tend` and `tend/terminals` to the daemon's own built-in modules (the
  view's `tend/ui` likewise, §8) — no install step exists. Two
  directories declaring the same id: neither *activates* — an
  already-running context keeps running (a failed activation keeps the
  last working version, §11) with the labeled frame naming both
  directories; when neither was running, the id appears once, the id
  for a title, framed the same.
- **Loop ownership.** Tend schedules `loop.run` on its `every` (a
  duration: `"30s"`, `"5m"`): the first run fires at activation, the
  next is scheduled `every` after a run completes — the loop never
  overlaps itself. A failure doubles the next wait (2×`every`, then
  4×…), capped at five minutes or `every`, whichever is larger; a
  success resets it. The labeled failure prints on the frame,
  and the region's interior grays from the chrome outside it — custom
  views included — while the loop is failing.
- **Activation ownership.** Every activation receives a fresh managed-work
  scope. Reload, removal, and daemon shutdown close that scope's admission
  synchronously and trigger all registered teardowns exactly once; stale work
  keeps the standard retired-activation error and cannot write through its old
  handle. Replacement publication does not wait for old cleanup, but shutdown
  waits for the bounded drain. A replaced or removed loop's memoized `stop()`
  drain remains in the host's retirement ledger after its activation pointer
  moves; daemon shutdown joins those old loops and reports their failures with
  the same settled aggregate used for current activations.
- **Closures run concurrently.** The loop never overlaps itself;
  actions and arrivals run when called, mid-loop included — verbs
  serialize at the writer (§5), and userland state shared between
  closures is the author's to guard.
- **Actions** are invocable by agents through the derived tools and by
  the user through the app (§5). An action invoked twice with the same
  invocation id returns the same result — retries are safe. Stored
  answers live in the state document: they survive restart, errors
  replay like results, and a duplicate id arriving mid-run waits for
  the first answer.
- **An action knows its caller** (amendment, 2026-08-12). While an
  action runs, its `ctx` carries `caller`, resolved from the verified
  wire credential and never from input:

  ```ts
  type ActionCaller =
    | { kind: "user" }
    | { kind: "agent"; sessionId: string }

  type ActionAccess = "all" | "context" | "user"
  ```

  Absent means `"context"`: the user and agents currently owned by that
  context may call it. `"all"` publishes the action to agents in other
  contexts on the same daemon. A user-only action is omitted from every
  agent's served tools and refused at the daemon boundary when called
  with a session credential. `ActionCaller` deliberately holds only the
  principals that authenticate an action route — user and agent
  session. Context loops and closures never call action routes; they
  call shared functions or the SDK directly, so context provenance is
  not an authorization kind here.
  When an agent invokes an all-access action hosted on another machine, the
  reading daemon forwards only the verified session id, context id, and
  one-way replay epoch through the authenticated daemon channel — never the
  raw session token and never action input. The hosting daemon admits that
  assertion only to an action route and re-applies the action's access rule
  before `run` receives the agent caller.
- **The `input` schema language** is a JSON Schema subset. Each field is
  a `"string"` / `"number"` / `"boolean"` shorthand or an object node —
  `{ type, optional?, enum?, description? }` for scalars,
  `{ type: "array", items }`, `{ type: "object", properties }` — and
  nothing else; unknown keys are refused like the wire envelope's.
  Absent `optional` means required.
  `input: { url: "string", draft: { type: "boolean", optional: true } }`
  reads both forms. Array and object nodes may carry `optional` and
  `description`; `items` and `properties` hold full nodes, shorthand
  included; absent `optional` means required at every depth; `enum`
  fits strings and numbers. Invalid invocation input answers the
  speakable error before `run` is called; the declared schema is the
  source of `input`'s TypeScript type, and adapters serve it as JSON
  Schema — shorthand expands to its object node, mechanically.
- **Arrivals.** Only a move triggers `arrival` (a spawn does not):
  `async run(tend, session, ctx)`, the moved session arriving as
  `{id, displayName, subtitle?, refs?, alive}`. It runs after the move commits, and its
  failure lands on the frame. Richer semantics (veto) are settled when
  first needed.
- **Session lifecycle hooks** (amendment, 2026-08-12). A context whose
  sessions own external resources — a managed clone, a checkout —
  declares one explicit section:

  ```ts
  type SessionRemovalReason = "archive" | "kill"

  type SessionLifecycleSection<Region, Card> = {
    remove(
      tend: Tend<Region, Card>,
      event: {
        reason: SessionRemovalReason
        session: { id: string; displayName: string; subtitle?: string; refs?: SessionRef[]; alive: boolean }
      },
      ctx: ContextProps,
    ): Promise<void> | void

    restore?(
      tend: Tend<Region, Card>,
      session: { id: string; displayName: string; subtitle?: string; refs?: SessionRef[] },
      ctx: ContextProps,
    ): Promise<void> | void
  }
  ```

  When the section exists, spawn records one narrow core fact on the
  session: `SessionLifecycleOwner = { contextId }`. It is not authored
  metadata and carries no Worker semantics — it is the durable dispatch
  address that lets move, daemon restart, archive, and restore still
  reach the code owning the session's external resources. It rides the
  live and archived record and never changes on move. The one
  archive/kill implementation dispatches `remove` per §5's ordering
  (custody stopped first, hook outside the writer lock, bounded at 60
  seconds per invocation, commit only after success); `restore`
  dispatches before an archived record returns, so the owner can
  reprovision what a later revive will need. The hook runs on the
  owner's current activation with its ordinary context-scoped handle —
  it may itself archive other sessions it manages, each nested call
  taking the same one path. Core never deletes an arbitrary `cwd`; only
  the owning context can prove a path is its own managed, disposable
  resource. Failure anywhere refuses the verb, keeps the stopped
  session visible as resting, and is safe to retry; hooks are therefore
  written idempotent, with durable intent recorded before side effects.

## 7. The wire

**RPC semantics, HTTP framing — not REST.** Every verb and action is a
procedure call: `POST`, JSON message in, JSON answer out, schema from the
one list (§5). The `GET`s are the board stream, the view bundles (§8),
and the probe `/v1/health`; everything else is `POST`. Nothing else of
HTTP is used: no resource modeling,
no method semantics, no status-code vocabulary beyond ok and a speakable
error. HTTP is only the framing, chosen because this wire has three
callers that must share one protocol: an agent — any program in any
language — calls a procedure with nothing but its credential and the
socket (`curl --unix-socket` is a complete integration); the renderer
reaches the same procedures through the shell's `uds.rs` bridge; and a
remote machine's daemon serves the same bytes through an ssh-forwarded
socket. A framing that any of those three cannot speak plainly is the
wrong framing.

Procedure routes are one namespace: `POST /v1/rpc/<name>`. The
namespace, whole: the twelve verbs and `actions.<contextId>.<action>`,
mirroring the SDK; the read procedures — `sessions.attach` (answers the
`AttachCommand`, §10), `sessions.archived` (the archived records, for
the Session-history drawer), `sessions.messages` and `sessions.await`
(the mail reads, §5), and `tools` (the caller's scoped tool
list); and
the hosting procedures daemons speak to each other, `host.sync` and
`host.activate` (§10). A call's body is the SDK signature's parameters
by name, plus the target the caller's identity doesn't imply — `draw`
from the app names its `contextId`; `move` is `{id, contextId}` — and
answers are the SDK return values as JSON. Every call may carry a
caller-generated `invocationId`; the daemon answers a repeated id with
its stored result — retries are safe everywhere, `spawn` included. An
authenticated retry may recover only the exact answer already stored,
completed, or in flight for its one-way credential epoch, exact procedure,
and invocation id, even when that procedure removed the active session. An
internal stored identity is a structurally tagged tuple: user and agent
namespaces are disjoint for every caller-chosen id, and the agent tuple carries
only its one-way credential epoch, exact procedure, and id — never the raw
credential. Retention, atomic reload publication, replay, and acknowledgement
all use that internal identity; callers continue to send and acknowledge only
their own raw id. An
exact miss resolves the durable current identity and scope immediately before
new execution: a stale or unknown credential cannot enter another procedure,
change input, or do new work. An ambiguous `host.reload` transport outcome
reuses that same id until its exact stored receipt or refusal is recovered.
Reload requests also carry the
fingerprint captured from `pendingVersion` and retain that invocation answer
past the ordinary bounded replay window. The client acknowledges the same id
only after it decodes the exact receipt or refusal; a lost acknowledgement
leaves the answer retained safely. Answer-store infrastructure failure is a
transport-ambiguous 500, never a definitive procedure refusal, and a completed
in-process answer is retried without re-entering the procedure. A retained
successful `host.reload` is stronger: its exact fingerprint/revision receipt
and retain lease are persisted in the same StateWriter revision that activates
the code/view pair, so there is no later answer-store decision to lose; the
generic store recognizes that exact answer and adds no revision. A refusal has
no activation to join and uses the generic durable answer path. The affected
region remains behind the existing receipt-and-presentation barrier throughout
recovery. An error
is status 400 carrying `{"error": {"message": "…"}}` — the
speakable message, nothing more. The stream and every read are open to
socket holders — the socket is user-private (§11); the token exists to
stamp agent authorship and scope writes, not to gate reads. Mail is the
one scoped read (amendment, 2026-08-12): a call carrying a session
credential reads only that session's inbox — not a secrecy boundary
against the user, who holds the socket, but the guarantee that an agent
never reads as someone else.

The accepted [diagnostic-context extension](adr/2026-09-07-explicit-diagnostic-context.md)
defines one optional transport-only parent carrier: a native request member
mirrored as two HTTP headers, never an RPC body field or authored input. Under this extension,
invalid or oversized values inside that recognized carrier are the one bounded
exception to exact request decoding: discard them without changing an otherwise valid
operation. Unknown outer fields and all operational, authority
and transport-limit validation remain strict. The extension is not implemented
by this contract clarification.

Every stream line wears the envelope
`{protocolVersion, daemonInstanceId, streamId, sequence, type}`:
`hello` carries `buildId`, `status` carries `status: "ready"`,
`snapshot` carries the document below under `snapshot`. `status` is
`"ready"` — the closed v1 vocabulary; `hello` and `status` open the
stream once; `streamId` is per connection and `sequence` counts its
lines from 0; `protocolVersion` is 1 and bumps only when the envelope
changes. `/v1/health` answers
`{protocolVersion, daemonInstanceId, buildId, status}` — the shell's
probe judges join-or-retire on that `buildId` (§12).

One snapshot document, complete and immutable, revision-monotonic:

```jsonc
// GET /v1/board/stream — NDJSON: hello, status, then snapshots
{
  "revision": 41,                // the reading daemon's own counter — merged
                                 // machine streams are renumbered here
  "contexts": [
    {
      "id": "pr-babysitters",
      "title": "PR Babysitters",
      "updatedRevision": 37,    // last visible change on the reading
                                 // daemon's one comparable recency clock
      "draw": { /* the context's region draw — opaque */ },
      "view": null,              // or {"href","fingerprint"} — lands with views (§8)
      "sessions": [
        { "id": "sess-a1", "displayName": "PR #15", "alive": true,
          "machine": "local", "terminal": "zellij",
                                 // ^ Machine.id + the adapter's self-declared
                                 //   Terminal.id — compared, never interpreted
          "mail": { "revision": 3, "count": 3 },
                                 // ^ the whole mail summary — bodies never
                                 //   ride the snapshot; fetch sessions.messages
          "card": {
            "context": { /* opaque */ },
            "agent":   { /* opaque — the default card renders this in the hand */ }
          }
        }
      ],
      "frame": null              // or {"kind":"loop-failing","detail":"poll: gh timeout"}
    }
  ]
}
```

- `draw` and both card slots are carried, never read. Decoding is strict
  on the envelope — every named key accepted, everything else refused —
  and exactly those opaque values are exempt. Refusal is loud: a failing
  line surfaces a labeled decode error in the client, never a silent
  skip.
- `frame` is Tend speaking about its own machinery — the one voice that
  is Tend's. Its `kind`s are a closed list pinned in
  `wire-vocabulary.ts` — `context-unavailable`, `duplicate-id`,
  `provisioning`, `reconnecting`, `reload-failing`, `adapter-failing`,
  `arrival-failing`, `loop-failing` — and the payload is exactly
  `{kind, detail}`. Hosting re-derives the frame from the conditions
  still active: when one ends, the earliest in that pinned order
  stands; none active, `null`.
- An undrawn slot is `null` — `draw`, `card.context`, and `card.agent`
  all start there — and drawing `null` clears a slot.
- The revision is the reading daemon's own counter; staleness is judged
  on that one number.
- `updatedRevision` is required on the live wire and belongs to that same
  reading-daemon clock. A hosting writer detects changes from the serialized
  public projection; the reader preserves persisted local stamps, treats first
  remote observations as neutral revision-0 baselines, and re-mints later
  visible changes. It never compares raw revisions minted on different
  machines. Old persisted documents alone may omit the field and migrate to 0.
  A visible `frame` change counts as a context update.
- `machine` and `terminal` are the session's recorded facts —
  `Machine.id` and the adapter's self-declared `Terminal.id` (§10).
  Tend compares these strings (move legality) and never interprets
  them: any user-written adapter works because the adapter names
  itself. The app needs no knowledge of the terminal behind the
  string — take-over asks `sessions.attach` and runs the argv it gets.
- The `contexts` array is the reading daemon's stable discovery order, merged
  streams included. It is both the **Directory order** rendering option and the
  stable tie-break for the default **Recently updated** order, which sorts by
  descending `updatedRevision`. The native setting is app-owned, defaults to
  recent, and is omitted at that default for ordinary downgrade compatibility.
  The renderer freezes the visible context ids from pointer-down through drag
  finish or cancellation so ordering cannot move a target under the pointer.
  Within a context, `sessions` is spawn order; a moved session appends to its
  new context.
- The renderer's client layer (`packages/protocol/src/client.ts` / `board-stream.ts` /
  `tauri-client.ts`) is re-cut to this shape. Components stay; App's
  data wiring adapts; the cards-and-views work grows the default card
  and the view pipeline on top.
- Every route the app calls gets its `native/tend-shell/src/desktop/uds.rs` allowlist
  arm (§12); daemon-to-daemon routes (§10) ride the tunnel, never the
  bridge. The bridge's size caps are bridge properties; the canvas
  stream is exempt.

## 8. Views

Context code runs in the daemon (Bun); pixels render in the app
(browser). Draws carry data across; the context's own React turns it
into pixels. Per context: `tend.view.tsx` beside the entry,
default-exporting a React component that owns the region interior —
plain React, full liberty: any component, any layout, `tend/ui` is
convenience, not a vocabulary. **The view receives the whole region as
props** — the context's draw, the sessions with their facts and both
card slots, the frame — plus a dispatcher for its own context's
actions; the props are generic over the same draw types the context
declared, imported type-only, so both halves of the contract are
compiler-checked:

```ts
type RegionProps<Region, Card> = {
  draw: Region | null
  sessions: Array<{
    id: string; displayName: string; subtitle?: string; refs?: SessionRef[]; alive: boolean
    machine: string; terminal: string
    mail: { revision: number; count: number }  // the §5 summary — bodies stay behind sessions.messages
    card: { context: Card | null; agent: unknown }  // the agent's shape is its own
  }>
  frame: { kind: string; detail: string } | null
  dispatch: (action: string, input: object) => Promise<object>  // rejects speakably
}
```

It owns the entire interior, sessions included: the default
view renders cards with the default card component; a custom view
renders anything. Absent → default view; crash → error boundary →
default view with the labeled failure. Pipeline: fingerprint tick →
browser-target bundle (react/tend-ui as externals) → served by the
daemon → blob import. The app supplies the `react` and `tend/ui`
singletons to blob imports through its import map; a context's hosting
daemon builds and serves its bundle, reached like any wire bytes (§10).

## 9. Components are full code in the user's hands

`tend/ui` is Tend's own design system — our components, our tokens, our
two voices; the shadcn *library* appears nowhere. What Tend takes from
shadcn is the distribution model alone: the user is never handed a
component they can only pass props to — they are handed the code. The
default view, cards, and components reach the user as full source they
own: import the defaults for a quick start, or ask the app to copy any
component's source into your configuration and do whatever (an
affordance — the droppable default source, §13) — Tend never writes
there unprompted. What you copy, you own. Copying is
the act — no scaffolds.

The default card renders one pinned shape from either slot — the
context's in print, the agent's in the hand:

```ts
// tend/ui's default card — either slot draws any subset of this
type DefaultCardDraw = {
  title?: string                                       // one line
  chips?: string[]                                     // quiet facts
  tone?: "neutral" | "active" | "warning" | "critical"
}
```

The convention belongs to whoever holds the file: copy the card, change
the shape.

**Messages presentation amendment — 2026-09-13.** The durable mail API keeps
its public names, schemas, bounds, authorship, and delivery behavior. Delivered
coordination appears in the transcript under **Messages**, separate from the
user's ordinary chat through the conversation composer and `sessions.prompt`.
There is currently no `SessionMail` export, native mailbox drawer, unread
badge, or mailbox composer. The optional `to: user` addressee remains durable
metadata.

**Inbox retirement amendment — 2026-09-23.** There is no Inbox. Its page left
the shell on 2026-09-13 (#173); the feed behind it is retired too: no
`inbox(draw)` projector (`defineStation` refuses the key with its own sentence),
no `inbox.*` verbs, no `inbox` on the board snapshot, and no Inbox record or
per-context rows in the state document (the ladder's 2 → 3 rung drops what an
older build wrote). What needs the person is drawn on the station's own board,
where the person already looks. A session's mailbox keeps its name for its own
messages.

The same deal covers every adapter Tend ships: the zellij and tmux
terminals (`tend/terminals`) are free defaults implemented purely against
the public `Terminal` interface — import them, or copy and edit them into
whatever terminal you actually use. Tend's own code holds no privileged
implementation of anything a user could implement.

The copied context templates use `tend.manage` for subprocesses and other
long-lived asynchronous work, so reload/removal/shutdown can drain them. This is
a safe default in Tend's shipped source, not a hidden runtime restriction:
after copying, the source is the user's, and an author may deliberately run raw
unmanaged work when they choose to own its lifetime outside the activation.

Program guidance follows the same copy-owned deal. `pi()` selects shipped pairing
preferences, authored skill source, or no pairing preferences, separately from
the neutral capability reference. Optional generic `AgentProgram.files` source
data becomes private immutable launch files; the recorded digest manifest and
argv survive restart/revive. Context code owns any response to later source edits.
No guidance grants tools or adds a workflow policy. See the
[program guidance decision](adr/2026-09-05-program-guidance-sources.md).

## 10. Machines and terminals

A context writes where it runs and how its sessions live there:
`machine: local({ terminal: zellij() })` or
`machine: ssh({ host, terminal: tmux() })` — both parts always written.
The machine is hosting configuration — it says where the verbs execute —
and the terminal is a user-side adapter implementing Tend's `Terminal`
interface: use a shipped default, or implement it for any terminal. The
author's code is identical in every combination.

**One daemon implementation, one wire protocol, one implementation of every
verb.** The native app daemon remains a compiled sidecar. For Linux/x64 SSH
homes, that same daemon is packaged as a minified bundle loaded by a carried
Bun launcher/runtime; this packaging seam does not create another daemon kind.
Polymorphism lives only at two edges:

```ts
interface Machine {
  readonly id: string                        // derived — "local" or the resolved
                                             // user@host; never author-written
  daemon(): Promise<DaemonChannel>           // reach it, making it exist first — idempotent
  attach(sessionId: string): AttachCommand   // take-over — delegates to its terminal
}
interface DaemonChannel { readonly socketPath: string }  // local socket or tunnel's local end

interface Terminal {
  readonly id: string                        // "zellij", "tmux", yours — the session's
                                             // recorded terminal fact; move compares it (§5)
  spawn(launch: Launch): RetirableTerminalSpawn
  alive(id: TerminalSessionId): Promise<boolean>
  kill(id: TerminalSessionId): Promise<void>
  attach(id: TerminalSessionId): AttachCommand
}
interface RetirableTerminalSpawn {
  readonly result: Promise<TerminalSessionId>
  retire(): Promise<void>
}
interface AttachCommand { argv: string[]; env?: Record<string, string> }  // run by the app's PTY
```

`Launch` is `spawn`'s launch shape (§5); `TerminalSessionId` is the
terminal's own string name for a session. `spawn` returns its operation
synchronously, before asynchronous adapter work begins. Calling `retire()`
synchronously closes admission to new materialization; the idempotent promise
reports cleanup of work already admitted. Fulfillment guarantees the operation
can never later create or reveal a live process. A rejected or non-settling
retirement is an adapter contract failure and is bounded and diagnosed like
the other terminal calls.

The shipped zellij adapter carries launch credentials only in its private,
owner-held wrapper. Every unsuccessful creation path removes that wrapper,
whether the runner returns a failure or rejects before returning; a cleanup
failure keeps the adapter's established cleanup-error precedence.

The daemon owns every spawn and revive operation until the session fact is
durably committed. The persistence hook detaches an accepted operation before
publication, so accepted sessions survive daemon shutdown. Timeout, refused
commit, or shutdown retires every still-owned operation; a revealed identity
joins the exact terminal-instance orphan ledger for bounded retry and one final
shutdown reconciliation. Shutdown closes process admission before taking its
snapshot of owned work.

A `Terminal.id` names a
session universe: adapters that differ in where sessions live must
differ in id — the string is compared, never interpreted. The hosting
daemon polls `alive` on its own tick (seconds, not configurable) and
reconciles at boot; a death flips the session's `alive` fact in the
next snapshot.

Machine identity is derived, never written: two contexts declaring the
same host share one daemon and one tunnel, and their terminals may
differ freely — the terminal is the session's fact, the daemon is the
machine's. Resolution is ssh's own (`ssh -G`): aliases collapsing to
one `user@hostname` are one machine; distinct names for one box are
honestly distinct. Tend's code never names zellij or tmux — they exist only as
the free default adapters in `tend/terminals` (§9), implemented against
this same public interface with no private hooks. A failing adapter call
lands on the frame, labeled, like any hosting failure — including a
declared terminal that is missing on an `ssh()` machine.

**The connection model: one master connection per machine.** `Machine.id`
dedupes it — every context declaring the same host shares one
authenticated SSH connection, opened by the first to need it and
supervised by Tend the way loops are (reconnect with backoff, narrated on
the frame; the autossh role, played by Tend itself so reconnects feed the
frame and the snapshot catch-up). What rides it: the machine's one tunnel
(the `DaemonChannel`) carrying all wire traffic — provisioning, context
sync, the stream merge — and every take-over. A take-over is its own ssh
*process* (a live PTY needs one per open attachment window) but not its
own connection: SSH multiplexing (`ControlMaster`/`ControlPath` keyed to
the machine) joins each attach to the master as a channel — no new TCP,
no re-auth. Terminal verbs ride nothing: `spawn`/`kill`/`alive` execute
inside the machine's own daemon, where the context is hosted, so the
`Terminal` interface stays SSH-free by construction and a user-written
adapter needs zero networking knowledge. Take-over reaches the wire
like everything else: the app calls `sessions.attach` (§7), receives
the `AttachCommand`, and runs it in its own PTY — the daemon the app
talks to answers it, obtaining the terminal's attach argv from the
hosting daemon over the tunnel and wrapping it in the master
connection's ssh argv (`ControlPath`), which joins the master as a
channel. A verb or action on a remote-hosted
context rides the tunnel to the daemon hosting it: that daemon's
writer applies it and its accept resolves the promise; the hub only
merges streams. While a machine is unreachable, its contexts stand at
their last merged state wearing the reconnect frame, and calls to it
answer `The machine "<canonical user@hostname>" is unreachable.` A host that
OpenSSH cannot resolve answers `The SSH host could not be resolved.`

Connection-pool shutdown closes admission once and gives every concurrent
caller the same drain. Startup and forward installation revalidate shutdown
and the exact master generation after every awaited boundary; shutdown joins
all admitted startup/forward work before it completes, so no later check,
forward, or ready publication can escape daemon retirement. Every admitted
short remote command is registered under a composed abort signal and bounded
deadline. One process-custody law covers failed master startup, live or stale
masters, and every spawned remote channel: TERM, bounded KILL escalation, then
the process's actual exit. The short-command production runner and both remote
daemon replacement paths keep bounded exact-identity polling after KILL; no
promotion, restart, or pool drain can claim success merely because KILL was
sent. Fulfillment of the observed process exit is the only exit proof; a
rejected exit observation is a custody failure, never permission to publish
retirement. A child that still does not report exit after KILL makes shutdown
reject after the bound rather than report false completion; registered command
drains still join before that failure is propagated.

`ssh()` is fully Tend-managed; the user installs nothing by hand:
open/reuse the connection (auth from `~/.ssh/config` — Tend manages the
connection, never the credentials) → probe the remote socket → provision
if absent (upload the compressed Bun Linux/x64 launcher/runtime and the
minified daemon bundle Tend carries, verify and start their exact pair) →
retire-and-replace on build mismatch (the upgrade handshake, reused) →
tunnel the remote socket to a local path (that path is the channel) →
sync the fingerprinted context dir into the remote daemon's state
directory and activate it over the wire (discovery walks only the user's
computer; remote daemons are told — `host.sync` and `host.activate`,
§7) → merge that machine's stream into the one snapshot the UI reads.
The reading daemon collects one immutable context snapshot whose authored
whole/activation fingerprints and canonical transfer digest are all derived
from that snapshot's exact logical paths, resolution identities, and bytes.
There is no later live-tree equality pass: a changed collection may retry once,
and only one complete snapshot is sent. Collection enforces the inclusive
4,096-file and 64-MiB aggregate limits before retaining each file's bytes;
ordinary tree files, linked external graphs, and package-boundary manifests
share that one running budget. The hosting daemon recomputes the transfer
digest before staging; the authored fingerprint never substitutes for byte
integrity. Fingerprinting and transfer consume the same Bun-resolved entry/view
graph. A linked external
file carries its own transitive graph beside its logical anchor in a stable
layout; independent anchors stay independent, and a projected collision or
escape is refused before delegation. A direct relative edge whose authored
layout escapes the hosted root, or a direct absolute edge outside that root,
is likewise refused before gateway resolution or ownership/remote side
effects. For accepted bare packages, the transfer
includes only Bun-loaded modules and the bounded ancestor package manifests
needed to preserve exports, entry fields, and nested package boundaries; it
does not copy unrelated `node_modules`. The emitted snapshot is rebuilt under
the same target and compared with the source snapshot's canonical resolver
transcript: success, loaded logical and physical modules, and
importer/resolve-directory/specifier/kind edges must all match exactly. A
package-manifest or resolution swap therefore cannot ride a merely successful
second build. Immediately before promotion,
`host.activate` re-inspects the exact staged tree for owner, mode, file/link
shape, bounds, and the canonical transfer digest. After promotion and before
hosting starts, it exact-reinspects/digests the promoted tree and compares its
generation plus device/inode identity with the inspected staged root; mismatch
rolls back. Rollback always preserves at least one fully inspected generation:
the promoted active tree is not removed unless the previous tree was restored,
and every admitted move/fsync/rollback outcome settles before the first stable
failure is reported and hosting reconciles to the durable survivor. This final
check does not claim to prevent later same-uid writes.
If replacement promotion reaches its activation receipt but the following
directory sync fails, rollback restores and reloads the last-good active tree
and returns the attempted replacement to a receipt-free staged generation.
Restart recovery removes the same stranded staged receipt before retry. A
first-generation promotion has no previous active tree to restore, so its
post-rename receipt remains the idempotent acknowledgement of that generation.
Activation tells the remote daemon the machine identity it hosts under;
a session's `machine` fact is its context's `Machine.id` everywhere —
`"local"` only on the user's computer. Provisioning narrates on the
frame while it works. The remote machine's daemon keeps looping with
the laptop closed; reconnect reads the current snapshot. v1:
machine-per-context — a context declares exactly one machine and its
sessions cannot leave it; take-over rides the session's recorded
machine and terminal.

The carried launcher is Bun 1.3.5's `bun-linux-x64-baseline` glibc target. Its
remote execution contract is checked read-only before Tend creates or changes
its private root: Linux x86-64, kernel >= 3.10, guest-visible SSE4.2, executable
interpreter `/lib64/ld-linux-x86-64.so.2`, and a bounded exact loader banner
proving glibc >= 2.25. The loader producer itself runs under `LC_ALL=C`, not
only the streamed parser consuming its banner. The target must also expose a
numeric uid and readable
`/proc/self/{status,cmdline}`, and provide POSIX `sh` plus the GNU/Linux command
surface provisioning uses: `stat -c`, `sha256sum`,
`gzip`, `mv -T`, `find -printf`, `nohup`, `sed`, `awk`, `cmp`, `readlink`,
`curl --unix-socket`, `chmod`, `mkdir`, `rmdir`, `rm`, `cat`, `ln`, `wc`,
`kill`, `sleep`, `sort`, `sync -f`, `grep`, `basename`, and
`dirname`. An unsupported target is refused before remote state mutation:
`The machine "<canonical user@hostname>" does not support Tend's Linux/x64
runtime.` There is no partial best-effort provisioning path.

The remote runtime cache is content-addressed by its exact expanded artifact
digest and Bun version. The app transports it as deterministic gzip; install
verifies the compressed digest, expands into a private stage, verifies the
expected runtime digest, atomically activates the executable cache entry, and
discards the gzip bytes. A Tend build has its own content-addressed daemon
bundle. First provision transfers both; a healthy repeat transfers neither;
an ordinary Tend upgrade on the same Bun runtime transfers only the small
bundle. Symlinked, wrong-owner, corrupt, or wrong-digest cache entries are
ambiguous and fail closed. The stable active pair is retired only after the
lock uid, `/proc` uid, runtime executable, bundle, and complete argv all match.
Every private owner/lock/manifest/cache candidate is type/link/owner/mode and
size checked before its content enters a shell variable, parser, or hasher;
runtime and bundle cache bounds come from the locally carried byte lengths.
Carried local artifacts obey the same custody before SSH work: descriptor-first
`O_NOFOLLOW` reads require a stable, non-group/world-writable regular pathname
through the exact read, with hard ceilings of 64 MiB for the runtime gzip and
8 MiB for the daemon bundle (including the portable board rasterizer and fonts). Gzip expansion is incremental and refuses output
above 256 MiB before allocating the final buffer. The healthy exact-daemon fast
path may skip those artifact reads, but any target prepare, mutation-capable
recovery, orphan retirement, damaged-generation discard, or replacement first
validates both carried artifacts before its first target mutation.

Provisioning is one cross-process transaction per canonical machine. Its lock
owner is a foreground process on a supervised multiplexed SSH channel; the
stable lock is an atomic hard link to a complete private owner record. After
retiring the local SSH slave, Tend explicitly stops only a remote holder whose
lock shape, token, recorded uid, candidate inode, `/proc` uid, and complete
argv are re-proved immediately before each bounded TERM or KILL. There is no
time lease and no clock-based lock theft: a contender may recover only an
owner whose exact identity proves it is stale. Final release accepts a missing
lock or validated busy successor, recovers only the exact stale owner, and
fails closed while its own token or ambiguous ownership remains. An
unresponsive socket is recoverable only while this exact transaction lock is
held and the private root, socket, daemon lock, uid/link shape, and recorded
dead process prove one orphan; live or ambiguous occupants remain untouched.
Transaction and lock-release outcomes are observed separately. When both fail,
the transaction failure remains first in an aggregate and release failure stays
visible; cleanup can never replace the primary provisioning error.

The stable active pair is a directory containing hard links to the exact
runtime and bundle plus a two-digest manifest. Replacement has separately
acknowledged prepare, temporary-manifest, manifest-publish, old-pair move,
new-pair promote, and prior-pair cleanup boundaries. Every locked provision
first inventories those crash-visible names, validates file type, ownership,
shape, and digests, then restores the last complete generation or rebuilds.
Inventory is exact-name-first and independent of filesystem type, so a symlink,
file, directory, or other wrong shape carrying a Tend transaction name is
refused before recovery mutates anything.
Daemon health and active-pair validity are independent facts: a healthy socket
cannot hide a missing or corrupt durable pair. Interrupted upload stages and
orphaned owner records are removed only after exact validation; cache GC never
unlinks the active inode and retains at most two unreferenced generations of
each artifact kind.

Remote ownership ends through the same internal hosting protocol that creates
it. When a discovered directory disappears, changes id, or resolves to a
different canonical machine, the reading daemon syncs and activates a
tombstone on the old host before it forgets that declaration or activates the
replacement, except for the explicit same-ID SSH-to-local suspension rule
below. An unreachable old host keeps ordinary retirement pending under
`reconnecting`; that rule alone permits local activation without remote RPC.
A removed remote
context remains visible only while its retained sessions still exist, keeps
the owning machine's `reconnecting` frame while unreachable, then leaves the
merged canvas. Reconciliation starts every independently removed source
retirement, settles all of them, removes each successful declaration, retains
each refusal, and only then reports the first failure in declaration order.
After a remote tombstone succeeds, the declaration, context snapshot, and its
ownership claim remain authoritative until removing the ledger entry is itself
durable. A failed ledger replacement retains that exact claim and the tombstone
receipt, so the next pass retries only local persistence rather than issuing a
second remote retirement or admitting a competing source.

A local-to-SSH declaration change durably retires local context ownership,
adapter registration, and the active generation before remote sync can publish
the new owner. With no retained sessions the local record leaves; with retained
sessions it becomes only a `context-unavailable` historical record. Once the
remote declaration publishes, that historical record is not an active context
claimant: the merged canvas projects the remote context, content, and actions
once, while attaching the historical sessions once and routing their verbs to
the local machine that spawned them. A genuinely active local claimant still
collides with a remote declaration and routes nowhere. Once the handoff is
committed locally, an ambiguous remote failure does not resurrect the local
activation: the next pass retries the remote handoff, preventing local and
remote generations from becoming live together.

A same-ID SSH-to-local declaration change while the remote machine is
unavailable persists suspended remote custody before local activation. Suspension
does not retire or release the remote controller, call the remote host, or alter
its terminal sessions. Later remote snapshots remain session history rather
than authority for the selected local draw/actions; session-targeted operations
continue through their recorded machine. A later local-to-SSH selection retires
the local controller and resumes remote authority through the ordinary authored
SSH path. Genuine duplicate declarations and session IDs remain fail-closed.

Confirmed remote ownership is durable reading-daemon state, not an inference
from the latest discovery pass. A bounded versioned ledger lives as a mode-0600
file under the validated private state directory and is replaced through a
synced temporary file, atomic rename, and directory sync. Entries retain the
canonical `user@hostname` identity as authority; the authored SSH alias is only
source metadata and may change or disappear. Boot restores confirmed ownership
before discovery so offline deletion, relocation, and retirement cannot orphan
a remote activation. The ledger proves ownership, not continued remote
liveness: each unchanged confirmed pass sends the exact generation a small,
idempotent `host.activate` proof. Only an exact refusal that its fingerprint is
not synced falls through to a full transfer and reactivation; other failures
remain errors or `reconnecting`. The liveness proof may also activate the exact
staged generation, avoiding a full context transfer on every poll. A sync whose
active fingerprint differs from the current
declaration remains unconfirmed; restart re-sends that pending tree before
activation rather than pretending runtime-only transfer state survived. The
ledger makes both context id and source directory name unique. A same-directory
declared-id change retires the old activation before registering the new id; a
second directory claiming the durable source name is refused before gateway or
hosting side effects. A sync report that the requested fingerprint is already
active is not an acknowledgement: unconfirmed ownership stays pending until an
idempotent `host.activate` returns the exact decoded fingerprint, transfer
digest, and receipt revision. The sync that hears "already active" for an
unconfirmed generation sends that proof request itself — a lost activation
answer is recovered on the next reconnect, not left as an "outdated" chip for
a person's reload; a refused proof stays pending and the reload speaks it. A retained public reload threads its stable
invocation id through this remote activation hop, so a lost response after a
remote commit replays that exact receipt or refusal without activating again.
Exact activation confirmation is first committed to the durable local ledger;
only then may Tend acknowledge the retained remote answer or publish confirmed
in-memory ownership. If that ledger write fails, the answer remains retained
and ownership pending so replay uses the same invocation without reactivation.

Before each discovery pass can activate locally or sync remotely, the
coordinator exposes every durable claim by context id independently of its
source name. Hosting unions those claims with the complete discovered
declaration set. A differently named competitor therefore freezes the durable
owner—even across restart while its machine is unreachable—and the collided
durable source is retained in reconciliation until the collision clears; no
competitor activation, remote sync, or retirement side effect occurs first.

Duplicate context ids are arbitrated once across local and every remote source
before either side performs new activation work. A first collision contacts no
remote machine and activates neither claimant. If a duplicate arrives after
one claimant is running, that exact claimant's last-good title, draw, sessions,
and version stay frozen even when it has zero sessions; upgrades wait until the
collision disappears. One `duplicate-id` frame stands on the merged record,
and action, view, verb, move-destination, and session routes fail closed while
ownership is ambiguous, with `The context "<id>" has duplicate declarations.`
as both the standing frame detail and explicit reload/routing refusal. Removal
of the duplicate resumes the frozen claimant.
A failed local evaluation of a delegated remote context likewise keeps its
last-good remote record and overlays `reload-failing`; a later valid edit clears
the overlay without first tombstoning working code. A removed remote context
that still owns sessions remains a machine claimant until its last session is
gone; projection never merges its sessions into a same-id claimant on another
machine. Archived session ids are likewise arbitrated across local state and
every known remote in stable machine order. Archive-owner identity includes the
machine plus the archived context/source identity: repeated rows of that same
identity dedupe, while distinct claims remain ambiguous even on one machine.
The drawer publishes one stable representative per id. Restore and every user
session-addressed route refresh one global claim set that unions live and
archived ownership. Any live/archive overlap or multiple owner is ambiguous,
and answers `More than one machine claims the session "<id>".` An unavailable
owner keeps routing fail-closed, and execution proceeds only for one proved
owner. Each global archive refresh starts its remote reads
together and settles every admitted read before selecting the first failure in
stable machine order; no archive RPC outlives the invocation that arbitrates
ownership.

Unary daemon-channel RPC and view reads have one five-second deadline spanning
fetch and body consumption, compose caller cancellation, and remove their abort
listeners on settlement. Snapshot streams likewise await cancellation of each
accepted response body; cancellation failure participates in the joined
outcome without replacing the primary protocol or handler failure. Coordinator
shutdown closes admission synchronously, aborts the coordinator-wide operation
signal, and joins every admitted reconcile/sync/activate/remove operation plus
the ownership-write chain before draining streams and the gateway. Awaited
boundaries recheck shutdown before RPC or publication, so an unreachable or
non-settling remote cannot wedge daemon retirement or mutate state after it.
Remote immutable view source is keyed by machine, context, and
fingerprint and pruned to semantic references only: current, active, pending,
collision-frozen last-good, and retained-session versions. Snapshot replacement,
retirement/relocation, collision release, and shutdown discard every
unreferenced source.

SIGTERM and SIGINT handlers and their shared abort owner are installed before
asynchronous boot starts. Both signals share one memoized sidecar shutdown
owner; the first signal closes admission once, and a slow boot immediately
hands every already-created or later-created owner into the same rollback
drain. Published socket and lock endpoints retain their captured device/inode
identity, and rollback/final shutdown unlink only that exact object, never a
successor at the same pathname. All component owners and both endpoint outcomes
settle in stable order, and the process outcome is chosen only after that
complete aggregate finishes.

## 11. Doctrine

- **Trust.** Context code is installed and trusted by the user. RPC input
  is validated and the local transport hardened.
- **The product guardrail.** Every feature ships through the same SDK
  every user has; personal configurations are examples.
- **Roles are userland** (amendment, 2026-08-12). Worker roles,
  hierarchy, rosters, delegation and workspace policy, and every other
  orchestration meaning live in per-context user configuration. Core
  carries no Worker registry, no role enum, no inferred workflow hierarchy, no generic
  authored-metadata bag, and no capacity enforcement — its contribution
  to collaboration is exactly the authenticated action caller, the mail
  verbs and reads, and the session lifecycle dispatch, all generic.
- **Observation is not execution** (amendment, 2026-08-12). A context
  loop may fetch, reconcile, and draw external facts automatically; the
  reactive shipped templates (§13) create sessions only on an explicit
  user action. Being technically able to spawn from context code is not
  permission for a loop to auto-spawn.
- **Where Effect lives.** Inside the daemon, where concurrency, typed
  failure, resources and streams are real; plain TypeScript for plain
  data. The authoring surface never sees it. The
  [2026-09-05 runtime decision](adr/2026-09-05-daemon-effect-runtime.md)
  is implemented by one daemon-owned runtime with scoped feature lifetimes and
  joined foreign-resource cleanup. Every owner is accounted for in the
  [finish inventory](../backlog/research/2026-09-06-runtime-finish-inventory.md);
  dated scoped Linux results and their limitations are recorded there rather
  than a full-suite pass. EFF-04.4 and EFF-05.4 still require source-matched
  behavior/resource evidence, the Mac matched comparison, native/device
  acceptance and real SSH devbox gates; neither the supervisor comparison
  nor individual owner receipts close them.
- **Context identity is declared, not located.** Moving or renaming a
  directory changes nothing; changing the declared id removes one context
  and adds another.
- **A failed reload keeps the last working version.** Removing a context
  stops its code and keeps its sessions: they stay owned by the removed
  id, the region wears the `context-unavailable` frame, and the user
  kills or moves them (move rules apply) through the app.
- **Snapshots carry revisions**, complete and immutable; clients ignore
  stale ones.
- **Never spawn a process per SDK call.**

## 12. Operational rules

- The default terminal adapters keep their universes private: zellij
  runs with `ZELLIJ_SOCKET_DIR=/tmp/tend-zellij-<uid>`, tmux on its own
  socket (`tmux -L tend-<uid>`). A bare `zellij` or `tmux` in a user
  shell addresses the default namespace and will swear a tend session
  doesn't exist. A user-written adapter should keep its universe private
  the same way.
- The wire vocabulary is pinned across two languages: `TEND_BUILD_ID` in
  `packages/protocol/src/wire-vocabulary.ts` and the versions in `native/tend-shell/Cargo.toml` and
  `tauri.conf.json` agree; Rust reads the TypeScript at compile time to
  say so. Bump all three together, and always before an install —
  same-version builds are indistinguishable to the handshake.
- The upgrade handshake, whole: probe `/v1/health`; on build mismatch,
  retire the old daemon through its pid lock — SIGTERM, brief wait,
  SIGKILL — and replace it. Sessions survive retirement: they live in
  the terminal, not the daemon process; the next daemon reconciles them
  from the terminal and its state directory. Socket, pid lock, and
  state directory keep 0.1.7's paths — salvage the constants — so the
  cutover handshake can retire the installed daemon. The cutover itself
  is the one exception to session survival: a fresh start (§13).
- Every daemon route gets its `uds.rs` allowlist arm; a route without one
  is refused as `bridge-invalid-request` and wears the symptoms of a dead
  daemon. POST bodies cap at 64 KiB, responses 1 MiB (bridge properties;
  the board stream is exempt).
- A daemon lets the next one retire it: write the pid lock, exit on
  SIGTERM cleaning socket and lock.
- Worktree `/Users/brianmeier/dev/tend-wt-canvas/tend`, branch
  `claude/fresh-canvas`. Absolute paths (a zoxide shim resets cwd). Never
  push. `git rm -r` is how a directory goes. Conventional hand-voice
  commits ending
  `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`. Commit with
  explicit pathspec (`git commit <paths>`) whenever a subagent shares
  the worktree — a bare commit sweeps its staged files in.
- Tests the rebuild must carry: a "wire-vocabulary imports nothing"
  ratchet; the
  tools/interface pin (§5's one list read twice); `install-context-types`
  once the `tend` surface exists — it writes a tsconfig and vendored type
  declarations for `tend`, `tend/ui` and `tend/terminals` into
  `~/.config/tend/`, so editors typecheck context files against exactly
  the modules the daemon serves for those imports.

## 13. The build — requirements, not an order

Salvage rule: `claude/two-props-daily-driver` holds working
implementations — Zellij pane addressing, corpse clearing (a terminal's
remnant of a dead session, cleared before revive re-spawns), revive,
the discovery/fingerprint walk, the view bundler, the pi extension
glue. Salvage deliberately: copy, trim to this plan, own it.

The plan states only what must be true; the builder decides the order.
Every increment lands green (gates from §3), test-driven as much as
possible.

- **A walking skeleton.** The stub grows into the real daemon:
  discovery walks the contexts root, runs `loop.run(tend, ctx)` on its
  cadence, `tend.draw` lands in a real snapshot, the re-cut client
  renders it. One context file on disk renders on the canvas. Edit the
  context → hot reload; kill its loop → labeled frame; a second dir
  claiming the id → the labeled frame.
- **Managed userland work.** The installed `tend` declarations expose
  `ManagedWork` and `tend.manage`; activation replacement, removal, and shutdown
  prove synchronous ownership, exact-once cleanup, the fixed five-second bound,
  and primary-error preservation. The derived tools/procedures remain exactly
  the catalogue's verbs and reads — `manage` joins neither.
- **Sessions.** `spawn` / `kill` / `move` over the `Terminal` seam,
  the daemon knowing only the interface; the two free default adapters
  land in `tend/terminals` — zellij salvaged from the archive, tmux
  written fresh — against the public interface alone; actions land
  whole — the schema language, validation, the invocation store, the
  `actions.*` routes; cards appear; take-over works through both;
  revive returns; a move triggers `arrival`. Manual smoke per adapter:
  spawn from an action (`curl` against its route — §7's complete
  integration), attach, type, kill.
- **Cards + views.** `sessions.draw` with both slots, the default
  card's documented convention, the `tend.view.tsx` pipeline with the
  full region props, the types installer, droppable default source. The
  workers template is the proof.
- **The template contexts.** Contexts ship under the same deal as
  components (§9): full source, copied, owned. Five ship free — each a
  working example, a living test, and the proof of a visual claim the
  SDK must be able to express. Every external list is paginated to exhaustion
  within a fixed 1,000-page safety bound and fails the complete snapshot closed
  on partial or over-bound traversal; every copied process runner is
  activation-managed, drains its pipes, and reaps its process tree:
  - **shells** — the smallest context: one command, one button, one
    plain shell session. The copy-first quick start.
  - **planner** — the region lists the Linear tickets assigned to you,
    grouped by Linear project — Linear's own grouping, visible on the
    canvas. Each ticket wears two CTAs: **Plan**, which spawns the
    planning session named for the ticket, and a link out to the ticket
    itself. Sessions never spawn on their own — the human pulls the
    trigger. This template proves view dispatch alongside grouping.
  - **pr-babysitters** — the region lists the user's authored PRs and
    their actionable state; stacked PRs read as stacks, and a PR with
    CI trouble wears it visibly. Discovery draws objects only
    (amendment, 2026-08-12): no session, checkout, or process exists
    until the human's user-only **Babysit** action re-reads the chosen
    PR and spawns one focused session for it. Its authored-PR GraphQL
    feed follows cursors to exhaustion.
  - **pr-reviewers** — the region lists incoming review requests with
    stack and CI facts, the same claims from the reviewer's side.
    Discovery draws objects only (amendment, 2026-08-12): no waiting
    shell, checkout, or session exists until the human's user-only
    **Review** action point-reads the chosen PR, prepares its private
    checkout, and spawns the reviewing session; a second CTA links out
    to the PR. When a PR merges, cleanup goes through the one
    `sessions.archive` implementation: the context's lifecycle hook
    removes the managed checkout before the archive commits — reviewed
    or not, no merged PR leaves a checkout behind, and a failed cleanup
    leaves the session visible and recoverable. This template proves
    the middle ground: the world is seen automatically, work starts on
    the human's word, and the context cleans up after the world moves
    on.
    Its review-request GraphQL feed follows cursors to exhaustion. Checkout
    state lives under a private repository-namespaced root: configured ancestor
    aliases are canonicalized, while the final root and every Tend-owned
    namespace component must be actual owner-held directories, never symlinks.
  - **workers** — a session per assigned ticket, driven to done; the
    cards-and-views proof.
- **Agents hold the SDK.** Credential injection at spawn, the tool
  surface derived from the `Tend` interface (direct reach + actions),
  the pi program adapter, the agent slot wearing the hand.
- **Collaboration primitives** (amendment, 2026-08-12). The action
  caller with `access: "user"` enforcement, the mail verb and its two
  reads with the §5 bounds, delivered coordination presented under
  **Messages** with its wire-stamped author (amended 2026-09-13), and
  the session lifecycle hooks with their recorded owner — landed in
  law order: caller identity, then mail, then lifecycle dispatch, each
  proven across app, context, API, and agent projections of the same
  implementation. Worker semantics stay in user configuration (§11);
  `tend/.scratch/workers-collaboration/plan.md` is the implementation
  brief that consumes these primitives.
- **The Context Builder returns** (added 2026-08-03). Rebuilt on the
  law instead of beside it: an app affordance spawns a builder
  *session* — an ordinary session running an agent that interviews the
  user and writes a context directory into the contexts root, which
  activates through ordinary discovery. The builder program ships under
  the §9 deal; no builder kinds, no special routes.
- **Machines.** `ssh()` end to end against the devbox
  (`dev-brian`, linux x64 — the compressed runtime and daemon bundle Tend
  carries):
  provision, tunnel, narrate, merge.
- **The daily driver.** Brian's copies of the pr-babysitters /
  pr-reviewers / workers templates drive real work (their previous
  lives are in the archive); version 0.1.0; the install ritual returns
  (quit → swap → open → health check). The cutover is a fresh start:
  delete `~/.config/tend/` whole — contexts are written new from the
  templates, the state document begins empty, and 0.1.7's zellij
  universe is wound down by hand, once. Brian drives daily.

Operating model: **Fable 5 builds this**, in a fresh session whose only
inputs are this file and the tree — chartering its own tickets,
sequencing them itself, test-driving wherever tests can lead. Brian
vetoes decisions and user-facing copy.
