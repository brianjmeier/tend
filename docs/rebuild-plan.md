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

- **Canvas** — the app's main surface: every station's region in one
  window.
- **Station** — one unit of user configuration: a directory under
  `~/.config/tend/stations/` whose `tend.station.ts` default-exports a
  `defineStation({...})` value. A station owns a region and a set of
  sessions. Builds before the rename called it a *context*; for one alpha
  Tend still reads the old spellings as deprecated aliases —
  `defineContext`, `ContextConfig`, `ContextProps`, `tend.contexts`, the
  `contexts.*` tool names, `access: "context"`, a `tend.context.ts` entry,
  the `contextsDirectory` setting and the `--contexts-directory` flag (which
  a remote unit written before the rename still passes) —
  and the daemon migrates its own state to station names when it opens
  it. New code and docs use only station; `context` keeps its ordinary
  meanings (a model's context window, React context).
- **Region** — the area of the canvas a station owns. Its interior is
  rendered by the station's view or the default components. (The
  snapshot field `draw` holds the station's *region draw* — the area and
  the payload are different things.)
- **Session** — a terminal program Tend spawned, shown as a card, owned
  by exactly one station. Its machine and terminal are recorded at spawn
  from the station that spawned it and are its own facts for life.
  `alive` says whether its process still runs; a dead session stays on
  the canvas, revivable from its recorded launch, until archived.
- **Ref** — what a session is on: `{kind, id, url?, target?}`, at most
  eight, set at spawn and replaced whole on rename's identity object
  (`null` or `[]` clears). Tend prints each as a chip beside the session's
  name — the id as its text, the url as its tooltip — and opens it:
  `target: {station, desk}` names the desk inside Tend that stands for the
  subject (filled by the ref's author; the chip wears that station's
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
  plus **two independent draws** — the station's slot and the agent's own
  slot. The slots are how two authors coexist without overwriting each
  other.
- **Draw** — data a station or agent publishes via `tend.draw` (region)
  or `tend.sessions.draw` (card), in whatever shape the author chooses.
  Tend transports it to the author's own components and never reads it:
  the shape is the author's own type, declared once and imported
  (type-only) by both the code that draws and the React that renders, so
  the compiler checks the contract Tend refuses to know (§5).
- **Verb** — one of the thirty-one SDK write operations (§4). The only writes
  Tend can do. The handle also carries eleven reads, which change nothing.
- **SDK / the `tend` handle** — the object passed into every closure
  Tend calls. It holds the thirty-one verbs, the reads, and `manage`, the
  public lifecycle boundary for activation-owned asynchronous work.
  Agents' tools and the app's affordances are derived only from the one
  descriptor catalogue (§4) — verbs and reads alike.
- **Action** — a named closure a station defines under `actions`: a
  declared `input` schema, a `run(tend, input, ctx)` body, a JSON
  result. It is how an agent or the user asks a station to do something
  the station knows how to do — and the door to any power beyond an
  agent's direct reach (§5): moving or archiving other sessions is an
  action the station chooses to provide. `access: "user"` keeps it with
  the user, absent or `"station"` serves it to that station's agents,
  and `access: "all"` makes it eligible for agents in other stations on the
  same daemon when their owner grants that exact action (§6). (Renamed from
  `commands` by amendment, 2026-08-12 — no alias survives; from then on
  **command** means an actual terminal/shell command and nothing else.)
- **Mail** — durable, ordered, author-stamped messages addressed to a
  session, carried by the state document and read on demand (§5). Once a
  message commits, the daemon delivers it to the recipient itself: a
  running agent is handed it at the end of its turn, a settled one takes
  it as its next turn, and a resting one is revived through the ordinary
  revive path to hear it. Delivery is the daemon's, never the sender's, and
  the transcript presents it under **Messages** with its author rather than
  as ordinary human chat. It grants no other capability. Beside its body a
  message carries **metadata** the daemon stamps and nobody types — the
  delivery named, the station it went through, that station's declared tags
  (amendment, 2026-10-01; ADR `2026-10-01-mail-metadata.md`).
- **Request** — a durable ask from one sender to one station on the same
  daemon, answered once (§5). `tend.requests.open` commits it to the state
  document with its sender stamped from the credential; the receiver finds it
  in `ctx.requests` on its next ordinary run and answers with
  `tend.requests.settle` — a result, or a one-line refusal, stamped with who
  answered; the sender reads the outcome in `ctx.asked` and forgets it. Its
  `kind` is a label and its
  `input` and `result` are opaque JSON: Tend carries them and never reads
  them. A station addresses only stations on its own daemon
  (`docs/adr/2026-09-23-station-request-routing.md`).
- **Lifecycle owner** — the station whose `sessionLifecycle` hooks (§6)
  release and return a session. Spawn records the spawning station when it
  declares the section; a move to a station that declares it hands the
  session over, and that station becomes the owner; a move to one that
  does not keeps the owner. The one archive/delete/restore implementation
  dispatches the owner's hooks before committing: the station the session
  stands in when it declares the section, else the recorded owner
  (`docs/adr/2026-10-01-one-owner-per-clone.md`).
- **Loop** — the closure Tend schedules on its `every`: looks at the
  world, restates the station's UI with verbs.
- **Managed work** — asynchronous userland work registered synchronously
  through `tend.manage`. It belongs to exactly one station activation and
  receives exactly one bounded teardown when its result settles or that
  activation is replaced, removed, or shut down.
- **Grant** — a daemon-owned, revocable authority record for one session.
  `for: "session"` grants ordinary agent tools and actions;
  `for: "user"` delegates an opted-in user action. `resources` and
  `operations` are exact opaque identifiers; Tend core does not interpret
  them. The daemon derives the issuer, checks session ownership, and resolves
  the grant whenever a scoped operation is called (§5; ADR
  `2026-09-27-generic-session-grants.md`).
- **Arrival** — the closure invoked after a session is moved into the
  station (a spawn is not an arrival).
- **Machine** — where a station runs: `local({...})` or
  `ssh({ host, ... })`. Hosting configuration, written explicitly in
  every station.
- **Daemon** — the background Tend process that hosts stations and
  serves the canvas over a unix socket. One per machine, same binary and
  wire everywhere — there are no kinds of daemon. The daemon on the
  user's computer is simply the one the app talks to; because the
  configuration lives there, it also distributes stations to their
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
  station. Narration is successive frame replacements; the latest state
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
- **Program adapter** — per-program glue that registers Tend's session-scoped
  MCP server with the agent and carries its credential. The agent discovers
  and calls the derived tools through MCP. The standalone CLI is for people
  and development work, not an agent interface.
- **The hand / print** — the two rendering voices of the default
  components: the agent's card slot renders in the handwritten face,
  everything else prints. Authorship is wire truth; the voice is a
  convention that belongs to whoever holds the component file.
- **Component / `tend/ui`** — the React base library that renders draws;
  its defaults are droppable source the user owns (§9).
- **Template station** — a station Tend ships as full source under the
  §9 deal: a working example, a living test, and the proof of a visual
  claim the SDK must express (§13).
- **View** — `tend.view.tsx` beside a station's entry: an optional React
  component owning the region's interior.
- **Hosting** — a daemon discovering, running, supervising, and
  hot-reloading station files.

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
through `bun run test` (five shards: core, stations, machines, ui, examples)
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
- A station activation owns its handle, loop, and managed work. Terminal runtime
  owns spawn/commit/retirement and bounded cleanup; session policy keeps custody
  and credentials. Remote station ownership owns generations and receipts.
- No core code inspects workflow-specific fields in a draw. (The optional
  `inbox(draw)` projector this amendment introduced was retired with the Inbox
  on 2026-09-23; see the Inbox retirement amendment below.)
- An optional `present(ctx)` export from the existing station view supplies generic
  navigation, subtitle, menu actions, related sessions, and board intake mapping.
  It is pure renderer-local projection, never persisted wire state. Missing or
  invalid projection falls back to the generic view. Public types ship through
  the existing author surface; neither extension adds an SDK verb.
  Its optional nonempty `configurationKey` is opaque authored identity. The
  renderer may apply exact `{stationId,key}` requests only after active presented
  keys match, using normal reload admission and bounded stream/presentation
  observation. Core never interprets a key or filters the station registry.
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

### Agent MCP-only amendment — 2026-10-05

Every shipped agent program receives one general `tend` skill and the
session-scoped Tend MCP server. The agent reads the live session catalogue and
uses its MCP tools for every Tend operation; the daemon remains the authority
for names, scope, inputs, and refusals. A station or conversation may add its
own authored skill beside `tend`. Omitted guidance or `false` keeps the
general skill. Tend does not inject CLI instructions or a direct wire route
into an agent's instruction surface. The standalone shell interface remains
for people and development work (`docs/cli.md`). This amendment supersedes
older agent-CLI and pi-extension passages below, and §13's earlier description
of the agent tool surface without naming MCP.

## 4. Architecture

**Tend is a library; the daemon hosts what you define with it.** A
station file default-exports one value built by one call —
`defineStation({...})` (§6). Tend discovers the file, runs it, and calls
the closures inside that value; all machinery around them — loop cadence,
supervision, backoff, the "which loop failed and why" display, the
graying of a failing loop's output, hot reload — is Tend's, written once.
There are no magic export names and no implicit contracts:
`defineStation`'s parameter type is the whole authoring surface. Authors
write plain `async`/`await` TypeScript; Effect stays inside the daemon.

*One SDK.* The `tend` handle is passed into every closure Tend calls. Its
thirty-one verbs and reads are the same SDK for the user's station code, for
agents, and for the app: an agent's toolset and the app's affordances are
mechanically derived from the one descriptor catalogue — each entry
`kind: "verb"` or `kind: "read"`, one list read twice — and callers differ
only in scope, enforced by identity (§5). Projections never fork behavior:
an app affordance, a station closure, a direct API caller, and an
authorized agent all reach the same verb implementation — there are no
caller-specific archive, restore, or cleanup paths (amendment,
2026-08-12). The handle also exposes
activation-local lifecycle hosting through `manage`; it performs no write and
never becomes an agent tool or app affordance. Every write carries its author
on the wire;
the default components render the agent's slot in the hand while
everything else prints — a convention that travels with the component
files (§9), while authorship itself is wire truth.

**The thirty-one verbs — all Tend can do** (three joined by amendment,
2026-08-03: the archive box and the rename pencil kept their meanings;
send joined by amendment, 2026-08-12; permanent archive deletion joined by
amendment, 2026-09-03; show joined by amendment, 2026-09-30; rest joined
by ruling, 2026-10-01):

- draw to the station
- move sessions to another station
- spawn a session
- revive a dead session
- update a session's card ui
- archive a session
- restore an archived session
- permanently delete one session, live or archived (amendment,
  2026-10-01): a running one stops first, then its record and what its
  station's removal hook releases go for good — nothing is archived first
- permanently delete every archived session in scope
- rename a session
- show a session spawned unlisted (amendment, 2026-09-30): a spawn may be
  `unlisted` — openable by id and seen by its owning station, but named by
  no sidebar, palette, count or picker — until `sessions.show` lists it.
  Workers starts a New worker this way before its first word: a draft is an
  ordinary Worker, unlisted until its first word, and archive, restore and
  delete treat it as they treat any Worker — discarding it is one delete
- rest a conversation (ruling, 2026-10-01): its program stops; the
  session stays on its board with its record and words, revivable — not an
  ending. Workers rests a New worker draft when the person steps away from
  its screen and revives it when the draft is on screen again; the draft
  and its clone stay until it is sent, archived or deleted — nothing ages
  it out
- send a message to a session
- open, settle and forget a request between stations (amendment,
  2026-09-23; SDK-08)
- mint and revoke a generic session grant (amendment, 2026-09-27; ADR
  `2026-09-27-generic-session-grants.md`)

Beside the verbs, the catalogue carries eleven reads, which change nothing and
are projected with the same one-list discipline. `grants.mint` and
`grants.revoke` are trusted-station verbs with no direct agent-tool projection.
Revoke may name a grant id or the issuing session and epoch; closing an epoch
before a mint completes persists a tombstone so a late mint cannot restore it.
Their inputs contain no issuer field: the daemon derives it from the caller's
authenticated station and checks that the named session belongs to it. The
minted session is the sole grantee. `for: "session"` carries ordinary agent
reach; `for: "user"` carries explicit user delegation. Neither form can
impersonate another actor. Grant resource and operation labels are opaque,
bounded strings that core matches exactly. The daemon checks current grant
state on every scoped call; a stale tool description carries no authority.
A grant minted with `review: "issuer"` is gated: before each call under it the
daemon asks the issuing station's `grantReview` for a verdict, runs the call
only on allow, returns the reason to the caller on refuse, fails closed on
error or timeout, and journals the verdict beside the call; the caller sees
nothing of the review but a refusal (amendment, 2026-09-30; ADR
`2026-09-30-reviewed-grants.md`).
A station may declare `sessionCapabilities.forSession(session, ctx)`: Tend
calls it before serving or admitting each agent operation, reconciles its
answer against daemon-owned declaration grants after an activation change,
and revokes the previous owner's grants on a move. This declaration belongs
to the station, never a loop-side provisioning step. An action may opt into
delegated invocation with
`delegable: true` beside `access: "user"` or a context-local access, whose own
agents keep their session route while another station's agent needs a
`for: "user"` grant; this does not make either grant verb delegable. An action may declare `grantResource`, naming a required string
input field; without it the exact resource is `@action`. An action may declare
`confirm`, naming a boolean input field: Tend refuses every call that does not
set it `true` — the person's included — the confirmation the station's page asks
of the person before it sets the field. Every call to an action, the person's
included, is one daemon journal entry; the person's records the operation and
an input digest, never the input. A view may press another station's action as
the person through `stage.dispatchStation`, and trusted station code reads the
journal of calls made to its own actions through the handle-only
`tend.stations.calls()`. An action may declare `effect: "outside" | "deletes"`
— it acts outside Tend or deletes something — which core only lists
(amendment, 2026-10-01; ADR `2026-10-01-one-action-seam.md`). Core
matches that resource and the exact action path
against a current grant issued by the agent session's current owner.
Everything a station's UI can do, an agent can do once a grant reaches it:
every action the page dispatches is `access: "all"` or `delegable`, and trusted
station code reads every running station's agent-callable declarations through
the handle-only `tend.stations.actions()` so a person can pick, per agent, what
it may use (amendment, 2026-10-01; ADR
`2026-10-01-every-ui-action-is-agent-callable.md`). A grant
can admit an opted-in action in another station while the authenticated
caller remains the agent; that station's own handle performs any nested work.
Within `sessionCapabilities`, the optional `mail(session, ctx)` closure
returns "base" or "granted" for that owned session. Omission preserves the
ordinary base `sessions.send` reach. "granted" makes every direct agent send
require an exact active grant for `sessions.send` and its target; the daemon
never falls back to base send after that grant is revoked, expires or is
withheld by review. The daemon reevaluates the policy under the current owner,
session token and station activation generation before admitting a send.
Direct agent conversation verbs stay closed. `grants.calls` is a trusted-station
read, added for the issuing station to inspect bounded, redacted daemon journal
entries even after a grant is revoked; it is absent from user and agent RPC
tools. The daemon derives the issuer, joins calls to durable grant records, and
never returns raw action inputs through this read. See the [generic grant
ADR](adr/2026-09-27-generic-session-grants.md).

`tend.manage` is public lifecycle machinery, not a verb, tool, or wire
procedure. It lets station code register an operation synchronously so hosting
owns the operation before it can race a reload. It does not add a capability to
the canvas or cross the wire.

**Station loading** (approved 2026-09-05). `tend.stations.load` is a
catalogued write available to the user and trusted station code; direct agent
tools omit it. An authored action may expose it under that action's ordinary
authority. Its input is `{ requestId, source: { machine, directory, expectedManifest? },
destinationName, operation }`. The operation is `{ kind: "create" }` or
`{ kind: "replace", expectedStationId, expectedSourceDigest }`. The current
bounded implementation accepts canonical absolute source directories and
creates or replaces one directory under the configuration owner's stations root.
Replacement requires the expected canonical station identity and source digest;
the new declaration may return a different identity, while historical sessions
keep their existing identity and resource facts. An identical active generation
keeps its running resources. A trusted action on a remote daemon can publish
captured source through that daemon's existing managed connection. It names the
canonical source machine and supplies an `expectedManifest` containing intended
file paths, byte lengths and SHA-256 hashes, formed before writing those files.
Direct user calls cannot impersonate this authenticated remote-origin path.

The daemon captures and retains source bytes before publication, checks the
canonical destination and station identity through hosting, and returns
`{ requestId, stationId, sourceDigest, destinationName, activation: { machine,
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
another station's request ID refuse; replacement retries bind both expected-old
fields. Completed retries return their historical receipt even after a later
replacement. The user can recover local admissions; the authenticated relay
recovers remote-origin admissions under their retained generation binding. An
activation lease is required before admission, after which the daemon owns the
operation independently of its originating station's retirement.

The configuration daemon provisions a private binding to the remote peer,
originating station and active generation through ordinary hosting activation.
Remote custody retains the requested bytes while the configuration daemon is
offline. Its runtime-owned relay pulls through the existing managed channel,
admits into the same canonical journal, publishes under the configured root and
uses ordinary hosting for local or SSH execution. The receipt carries the actual
execution machine's fingerprint, revision and view outcome. Remote-to-local
replacement confirms retirement while retaining recovery custody in the existing
remote ownership ledger; local-to-remote replacement retires the local activation
before remote activation. No reverse SSH, renderer, per-call transport process or
second authoritative station-source registry is involved. A terminal result is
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
nothing. The split into code and data exists only because station code
runs in the daemon and pixels render in the app — your code crosses that
boundary as the compiled view, your data crosses as draws, and both
halves are yours. A new power joins Tend only as a new verb on this
list. Every write is a verb; a procedure that is not a verb (§7) only
reads or carries hosting — it can change nothing.

**Everything is explicit.** A station states every choice in its file;
an omitted field never means something. The flagship case: `machine` is
always written — `local({...})` or `ssh({...})` (§10). Explicitness
governs choices, not powers: a section — loop, actions, view,
arrival, sessionLifecycle — may be absent, and absence means the station does not have
one, never a silent default choice.

**The station is a component, one level up.** Facts in, UI derived: the
loop looks at the world and restates what it sees each pass. A fact born
elsewhere (an action, an arrival) uses the same verbs.

## 5. The SDK

```ts
/** The one handle, generic over YOUR draw shapes. Declare the region and
 *  card types once in your station dir; both the station and the view
 *  import them (type-only), and the compiler checks both halves of the
 *  contract. Tend itself never reads a draw — the runtime's only demand
 *  is JSON-serializable, enforced with a speakable error. The type
 *  parameters default to `unknown` so untyped quick starts still work. */
export interface Tend<Region = unknown, Card = unknown> {
  /** Host asynchronous work for exactly this station activation. */
  manage<T>(start: () => ManagedWork<T>): Promise<T>
  /** Verb: draw to the station — the region's interior. */
  draw(view: Region): Promise<void>

  sessions: {
    /** Verb: spawn a session. Records the station's machine + terminal on it. */
    spawn(input: {
      displayName: string
      subtitle?: string
      refs?: SessionRef[]
      launch: { executable: string; args?: string[]; cwd?: string; env?: Record<string, string> }
      /** Off every list until `show`; openable by id, seen by its station. */
      unlisted?: boolean
    }): Promise<{ id: string }>
    /** Verb: revive a dead session — clears the terminal's remnant of it,
     *  re-runs the recorded launch: same id, same card. Reviving an
     *  alive session is a successful no-op. */
    revive(id: string): Promise<void>
    /** Verb: move a session to another station — ownership only, and legal
     *  only between stations declaring the same machine and terminal. */
    move(id: string, stationId: string): Promise<void>
    /** Verb: update a session's card UI — the caller's slot on that card. */
    draw(id: string, card: Card): Promise<void>
    /** Verb: archive a session — off the canvas into the document's
     *  archive, record kept whole (facts, launch, card); the terminal's
     *  session is killed. */
    archive(id: string): Promise<void>
    /** Verb: restore an archived session — back onto its owning station's
     *  region, alive: false, revivable. A missing owner is a speakable
     *  error. */
    restore(id: string): Promise<void>
    /** Verb: permanently delete one session, live or archived — a running
     *  one stops first. */
    delete(id: string): Promise<void>
    /** Verb: permanently delete every archived session this caller owns. */
    deleteArchived(): Promise<{ deleted: number; skipped: number }>
    /** Verb: rename a session — literal display text, optional subtitle,
     *  and the refs it is on (a whole list; `null` or `[]` clears). */
    rename(id: string, identity: { displayName: string; subtitle?: string | null; refs?: SessionRef[] | null }): Promise<void>
    /** Verb: list a session spawned unlisted. */
    show(id: string): Promise<void>
    /** Verb: rest a conversation — its program stops, the session stays. */
    rest(id: string): Promise<void>
    /** Verb: send a message to a session's mailbox. The author is stamped
     *  from the caller's credential, never from input. The send ends at the
     *  commit; the daemon then delivers the message to the recipient. */
    send(input: { id: string; body: string; to?: "user"; requestId?: string; expectedInputRevision?: number; advanceInputRevision?: true }): Promise<void>
    /** Read: a mailbox page in revision order. An agent reads only its own
     *  inbox (its `id` is implied and another is refused); the user and
     *  station code may address any session. */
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
    /** Verb: open a durable request to a station on this daemon. The sender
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
    /** Read: whole requests, oldest first — a station's, or one by id. */
    list(input?: { stationId?: string; id?: string }): Promise<{ requests: StationRequest[] }>
  }

  grants: {
    /** Verb, trusted station code only: mint an exact grant for one session.
     *  The daemon derives and checks the issuer. */
    mint(input: {
      sessionId: string
      for: "user" | "session"
      resources: string[]
      operations: string[]
      epoch: string
    }): Promise<{ id: string }>
    /** Verb, trusted station code only: revoke a grant this station issued. */
    revoke(input: { id: string }): Promise<void>
  }
}

export type StationRequest = {
  id: string
  from: MessageAuthor    // stamped from the credential, never from input
  to: string             // a station on this daemon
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
// only an optional string; archive/restore retain it. StationProps and lifecycle
// session identities expose it without interpreting it as a goal or workflow key.
// Name-only callers use rename(id, { displayName }); persisted names are not rewritten.
// `refs` rides the same way: `SessionRef = {kind, id, url?, target?: {station, desk}}`,
// bounded at the verb's schema (kind `^[a-z][a-z0-9-]{0,39}$`, id one line ≤ 200,
// url http(s) ≤ 2048, target.station a station id, target.desk ≤ 200, at most 8);
// omitted on rename preserves, a list replaces whole, null or [] clears. Stored as
// an optional key beside subtitle (no document version), projected onto the wire,
// decoded strictly by the board, the daemon-to-daemon channel and the document.

export type MessageAuthor =
  | { kind: "user" }
  | { kind: "agent"; sessionId: string }
  | { kind: "station"; stationId: string }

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

- **Reads are props.** The thirty-one verbs are all writes. What a closure
  needs to know arrives as an argument: `loop.run(tend, ctx)` and
  `run(tend, input, ctx)` receive `ctx` as `{id, title, sessions}` — the
  station's own identity and its sessions as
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
  restart preserve the mailbox; archive preserves it; permanent deletion
  of the archived record deletes it with the record. Bounds are explicit and fail speakably: a body is at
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
- **Mail metadata** (amendment, 2026-10-01; ADR `2026-10-01-mail-metadata.md`).
  Every send names `delivery` — `"queue"` or `"steer"` — with no default, and
  is answered with the delivery the recipient's program offers. Each message
  carries `meta: { delivery, via?, tags? }`, stamped in one place from the path
  the send came by: `via` is the station whose action or closure carried it;
  tags come only from configuration — an action's `mail.tags`, the station's
  `mail.relations(sender, recipient, ctx)`, or a station closure's inline
  `tags` — at most eight, `^[a-z][a-z0-9-]{0,31}$`, opaque to core, printed
  prefixed by `via.stationId`. The wire refuses tags from the person and an
  agent. A station closure's mail is the station's; a send made inside an
  action the person pressed is authored `{ kind: "user" }`, and one an agent
  invoked `{ kind: "agent" }`, with `meta.via` naming the station either way.
  The recipient reads one header line Tend writes from the author and meta,
  then the body verbatim; no station writes headers into a body.
- **Input admission revision** (amendment, 2026-09-27). Each session keeps a
  durable `inputRevision`, zero for an older record. Every conversation
  prompt or dialog response, session-directed mail from any author, and
  conversation revive advances it before new work reaches the program.
  Mail addressed to the person does not. A send may name
  `expectedInputRevision`: the one state writer checks it with the mailbox
  append. An exact `requestId` retry returns the earlier send before checking
  the revision again; changed bytes under that id refuse. Trusted station code
  may mark a human answer with `advanceInputRevision: true`; an agent may not,
  and the marker does not affect the counter. A program-side refusal after
  input admission may leave the revision advanced, conservatively preventing
  a conditional send based on an earlier view. `sessions.prompt` takes the
  same two guards (amendment, 2026-09-30) and still reads to the session as
  the person's own prompt: `expectedInputRevision` is checked in the write
  that admits the prompt, and a `requestId`, scoped to the person or the
  prompting station and kept durably on the session (the newest 64), makes an
  exact retry a no-op and refuses changed words. A prompt the program refuses
  frees its id; its revision stays advanced. A conversation's revive is
  itself one admitted input, and `sessions.revive` takes the same
  `expectedInputRevision` (amendment, 2026-10-01), checked in the write that
  revives it: a caller can revive only while nobody else has written to or
  revived the session since. An explicit `sessions.revive(id, { refresh: true,
  expectedInputRevision })` restarts the program of a live idle conversation,
  keeping its session, history, and pinned instructions. It requires the
  transcript's revision and refuses busy, queued, or pending-request work. The
  daemon reserves the revision before stopping the old child, then starts the
  next incarnation through the ordinary revive path. A stale view is refused,
  and a failed start remains resting and can be revived again. Ordinary revive
  keeps its existing no-op behavior for a live session. Station props and the snapshot
  expose the revision, without interpreting why an input arrived.
- **Requests are durable, addressed asks** (amendment, 2026-09-23;
  SDK-08). `requests.open` commits through the one writer and is durable at
  that commit, so a request survives a daemon restart between open and
  settle. The list is kept in commit order, one total order per receiver.
  `to` names a station in this daemon's document or the open is refused — a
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
  request from a station that has gone is dropped once it is answered; one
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
  badge). The snapshot carries only each station's `requests: { waiting,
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
  (`stationId`), and a request that is neither addressed to nor opened by
  that station is refused, so a key two machines share is never the
  wrong one refused. The
  counts are part of the station's public projection, so they move its
  recency. Agents hold all four; an agent settles only what is addressed
  to the station that holds its session. A session-owned station reads
  only its own requests.
- **One implementation per verb, lifecycle hooks included.** The one
  `sessions.archive` / `sessions.delete` implementation resolves the
  session's recorded lifecycle owner (§6), stops terminal custody so the
  process can no longer write into its workspace, invokes that station's
  `sessionLifecycle.remove` hook outside the state-writer lock, and only
  after the hook succeeds commits the one requested disposition —
  archive retains the whole dead record, delete removes the record, live
  or archived, for good. There is no kill: archive and delete each stop the
  whole process group, and a session that should leave no record is
  deleted where it stands (amendments, 2026-09-30 and 2026-10-01). Failure is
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
  it sits on, and is legal only when source and destination stations
  declare the same machine and terminal — anything else is a labeled
  error. A move clears the card's station slot — the new owner hasn't
  spoken; the agent's slot rides along.
- **Archive removes; death lingers.** `archive` takes the session off the
  canvas. A session whose process died on its own stays, `alive: false`,
  revivable from its recorded launch, until archived or revived.
- **A verb's promise resolves on accept, not on render.** The call
  returns when the daemon has committed the write to the state document;
  the UI is a stream subscriber, never a participant in the call —
  whether a window is even open is irrelevant to a verb.
- **One writer owns the state document.** Every verb from every caller —
  a station closure in-process, an agent or the app over the wire —
  becomes a message to a single serialized writer, applied in order.
  Monotonic revisions and immutable snapshots fall out of this rule;
  draws are last-write-wins on their slot, and because a snapshot is
  complete state, subscribers may coalesce to the latest. The writer
  writes the document through to the daemon's state directory; a
  replacement daemon restores it — the canvas survives retirement,
  draws included.
- Errors are plain thrown `Error`s with speakable messages.

**The agent's direct reach.** An agent may draw its own card slot, archive
itself, read its own inbox, await its own mail or lifecycle, read its own
station's model catalogue (amendment, 2026-09-30; ADR
`2026-09-30-agent-policy.md`), and send mail to any session on its daemon
(amendment, 2026-10-01; ADR `2026-10-01-mail-metadata.md`) — reading stays
its own inbox. Other
catalogued tools and actions require exact `for: "session"` grants from its
current owner. `access: "all"` publishes an action across stations but grants
no authority by itself. A user-only action requires its own explicit
`for: "user"` grant and `delegable: true`. Agent MCP discovery projects the
session's current usable authority: an operation without a current scope is
absent, and an action with `grantResource` exposes that field constrained to
exact currently granted resource values. An action without `grantResource`
requires the `@action` scope. Applicable SDK identifiers use field-level
`enum` or `pattern` constraints where possible. Cross-field conditions stay
in descriptions and are checked by the daemon. It checks current identity,
resource and operation on every call. Discovery does not preflight the action's
current state or promise that a listed call will succeed. Ownership changes
revoke old grants (amendment, 2026-10-05; PR #517).
An agent never impersonates an author — authorship is stamped from the
credential. The broad base `sessions.send` operation remains available under
its ordinary session rules; its schema may omit targets that are not currently
available without explaining why, and need not enumerate every potential
same-daemon recipient. A sent message is delivered by the daemon once it
commits, waking a resting recipient. Station authors choose the capabilities their
sessions need in `sessionCapabilities`; nothing in core names a Worker role.

**The station's reach.** A station closure acts within its own walls:
its region, spawning into itself, and its own sessions — revive,
archive, restore, rename, card-draw the station slot, move away to
another station. Its own sessions include those standing in a station
one of its sessions owns: a Worker in a workflow node is still its
station's, in `ctx.sessions` and within reach of every verb. Mail widens like the agent's: a station closure may
send to any session on its hosting daemon (author stamped
`{ kind: "station" }`) and, holding the user's trust (§11), read or
await any session's mailbox there. A send made inside an action is
authored by the action's caller — `{ kind: "agent" }` for an agent,
`{ kind: "user" }` for the person — with `meta.via` naming the station
(amendment, 2026-10-01). `move`
belongs to the session's current owner — and to the user.

**How agents hold it.** At spawn and revive, Tend makes the daemon socket path
and session-scoped token available to its MCP server. The token is minted for
the current session incarnation and resolved by the daemon, which stamps
writes and enforces direct reach, grants, and station actions. The MCP server
reads the daemon-derived catalogue and executes each call under that identity.
Tool schemas are written once as data beside the `Tend` interface and pinned
equal to it by test. The catalogue and applicable identifier fields reflect
the caller's current scopes. Every invocation is still checked by the daemon,
including state-dependent action checks. A committed grant transition that
changes authority emits an ordinary event on the existing daemon changes
feed. MCP re-reads the catalogue and notifies a client only if that session's
effective catalogue changed; no board snapshot or revision is involved. Agent
programs receive no Tend CLI instructions or direct-wire operation path.

**How the user holds it.** The app is the user's hand on the same SDK:
the default components ship session affordances — take-over, archive,
move — wired to the verbs, and a view can dispatch its own station's
actions (a button in `tend.view.tsx` invokes `babysit-pr`). Same
routes, same scope model; the user's identity is the app. The user's
reach is every verb on every station — the shipped affordances are
what the default components render, not a scope limit. The user's
draws land in the station's slot, region and card alike: the user
speaks in their station's voice, and the loop's next pass may repaint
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
the current drag animates the same ordinary card from its old station to its new
one and announces it; reduced motion and any card the renderer cannot measure
fall back to the immediate swap. The user's drag preview is acknowledged once
so it is never followed by a duplicate flight.

## 6. The station file

```ts
// ~/.config/tend/stations/<dir>/tend.station.ts — the whole authoring surface
import { defineStation, local } from "tend"
import { zellij } from "tend/terminals"    // free default — or your own Terminal
import type { BabysitterRegion, BabysitterCard } from "./draws"  // your shapes,
                                           // read by this file AND tend.view.tsx

export default defineStation<BabysitterRegion, BabysitterCard>({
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
- **Discovery + reload.** Stations are the direct child directories of
  `~/.config/tend/stations/` holding a `tend.station.ts` — one level
  deep. Each is fingerprinted: a content hash of every file in the
  directory, dot-files and `.bak` names skipped (dot-dirs and `.bak`
  dirs are skipped whole). A change rebuilds and validates — the build
  succeeds and the module evaluates to a valid `defineStation` value —
  before activating; a failed reload keeps the last working version
  running and shows the error on the frame (`reload-failing`). A
  directory whose build has never once succeeded has no declared id, so
  the canvas shows it as a directory-titled region — id synthesized
  from the directory name, never an identity a session can attach to —
  wearing the same frame until a build succeeds. A view-only change
  rebundles the view without reactivating the station; a change
  reaching the entry's import graph reactivates. Both the station entry and
  authored view fingerprints follow their actual Bun-resolved dependency
  graphs through external links: logical aliases, physical targets, and
  reached bytes participate in the whole pair, while only the station-entry
  graph participates in activation. The target build itself is the authority
  for reached bytes: the browser graph fingerprints the exact modules its
  `browser` export condition or legacy browser-field replacement loaded, never
  a second runtime-default resolution of the same specifier. The build resolves
  `tend` and `tend/terminals` to the daemon's own built-in modules (the
  view's `tend/ui` likewise, §8) — no install step exists. Two
  directories declaring the same id: neither *activates* — an
  already-running station keeps running (a failed activation keeps the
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

  type ActionAccess = "all" | "station" | "user"
  ```

  Absent means `"station"`: the action is eligible for that station's
  agents. `"all"` makes it eligible for agents in other stations on the
  same daemon. Either agent still needs a matching session grant from its
  current owner. A user-only action is eligible for an agent only when it
  declares `delegable: true` and that agent holds a matching user grant; a
  context-local `delegable` action is eligible for another context's agent
  the same way, in the person's place.
  `ActionCaller` deliberately holds only the
  principals that authenticate an action route — user and agent
  session. Station loops and closures never call action routes; they
  call shared functions or the SDK directly, so station provenance is
  not an authorization kind here.
  When an agent invokes an all-access action hosted on another machine, the
  reading daemon forwards only the verified session id, station id, and
  one-way replay epoch through the authenticated daemon channel — never the
  raw session token and never action input. The hosting daemon admits that
  assertion only to an action route and re-applies the action's access rule
  and confirmation before `run` receives the agent caller. The grant is the
  reading daemon's to admit (Brian, 2026-10-02, DAY-07): the agent's session,
  its grants and the issuing station's review live there, so it admits the
  call against the action as the hosting machine lists it — refusing an
  ungranted, unconfirmed or unlisted one before anything crosses — journals
  it, and only then forwards; the hosting daemon runs a forwarded identity
  without a grant of its own. `tend.stations.actions()` on a reading daemon
  lists each reached machine's stations, read across the link, `runsOn`
  naming the host.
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
- **Session lifecycle hooks** (amendment, 2026-08-12). A station whose
  sessions own external resources — a managed clone, a checkout —
  declares one explicit section:

  ```ts
  type SessionRemovalReason = "archive" | "delete"

  type SessionLifecycleSection<Region, Card> = {
    remove(
      tend: Tend<Region, Card>,
      event: {
        reason: SessionRemovalReason
        session: { id: string; displayName: string; subtitle?: string; refs?: SessionRef[]; alive: boolean }
      },
      ctx: StationProps,
    ): Promise<void> | void

    restore?(
      tend: Tend<Region, Card>,
      session: { id: string; displayName: string; subtitle?: string; refs?: SessionRef[] },
      ctx: StationProps,
    ): Promise<void> | void
  }
  ```

  When the section exists, spawn records one narrow core fact on the
  session: `SessionLifecycleOwner = { stationId }`. It is not authored
  metadata and carries no Worker semantics — it is the durable dispatch
  address that lets move, daemon restart, archive, and restore still
  reach the code owning the session's external resources. It rides the
  live and archived record and never changes on move. The one
  archive/delete implementation dispatches `remove` per §5's ordering
  (custody stopped first, hook outside the writer lock, bounded at 60
  seconds per invocation, commit only after success); `restore`
  dispatches before an archived record returns, so the owner can
  reprovision what a later revive will need. The hook runs on the
  owner's current activation with its ordinary station-scoped handle —
  it may itself archive other sessions it manages, each nested call
  taking the same one path. Core never deletes an arbitrary `cwd`; only
  the owning station can prove a path is its own managed, disposable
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
namespace, whole: the thirty-one verbs and `actions.<stationId>.<action>`,
mirroring the SDK; the read procedures — `sessions.attach` (answers the
`AttachCommand`, §10), `sessions.archived` (the archived records, for
the Session-history drawer), `sessions.messages` and `sessions.await`
(the mail reads, §5), and `tools` (the caller's scoped tool
list); and
the hosting procedures daemons speak to each other, `host.sync` and
`host.activate` (§10). A call's body is the SDK signature's parameters
by name, plus the target the caller's identity doesn't imply — `draw`
from the app names its `stationId`; `move` is `{id, stationId}` — and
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
  "stations": [
    {
      "id": "pr-babysitters",
      "title": "PR Babysitters",
      "updatedRevision": 37,    // last visible change on the reading
                                 // daemon's one comparable recency clock
      "draw": { /* the station's region draw — opaque */ },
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
            "station": { /* opaque */ },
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
  `wire-vocabulary.ts` — `station-unavailable`, `duplicate-id`,
  `provisioning`, `reconnecting`, `reload-failing`, `program-missing`,
  `adapter-failing`, `arrival-failing`, `loop-failing` — and the payload is exactly
  `{kind, detail}`. Hosting re-derives the frame from the conditions
  still active: when one ends, the earliest in that pinned order
  stands; none active, `null`.
- An undrawn slot is `null` — `draw`, `card.station`, and `card.agent`
  all start there — and drawing `null` clears a slot.
- The revision is the reading daemon's own counter; staleness is judged
  on that one number.
- `updatedRevision` is required on the live wire and belongs to that same
  reading-daemon clock. A hosting writer detects changes from the serialized
  public projection; the reader preserves persisted local stamps, treats first
  remote observations as neutral revision-0 baselines, and re-mints later
  visible changes. It never compares raw revisions minted on different
  machines. Old persisted documents alone may omit the field and migrate to 0.
  A visible `frame` change counts as a station update.
- `machine` and `terminal` are the session's recorded facts —
  `Machine.id` and the adapter's self-declared `Terminal.id` (§10).
  Tend compares these strings (move legality) and never interprets
  them: any user-written adapter works because the adapter names
  itself. The app needs no knowledge of the terminal behind the
  string — take-over asks `sessions.attach` and runs the argv it gets.
- The `stations` array is the reading daemon's stable discovery order, merged
  streams included. It is both the **Directory order** rendering option and the
  stable tie-break for the default **Recently updated** order, which sorts by
  descending `updatedRevision`. The native setting is app-owned, defaults to
  recent, and is omitted at that default for ordinary downgrade compatibility.
  The renderer freezes the visible station ids from pointer-down through drag
  finish or cancellation so ordering cannot move a target under the pointer.
  Within a station, `sessions` is spawn order; a moved session appends to its
  new station.
- The renderer's client layer (`packages/protocol/src/client.ts` / `board-stream.ts` /
  `tauri-client.ts`) is re-cut to this shape. Components stay; App's
  data wiring adapts; the cards-and-views work grows the default card
  and the view pipeline on top.
- Every route the app calls gets its `native/tend-shell/src/desktop/uds.rs` allowlist
  arm (§12); daemon-to-daemon routes (§10) ride the tunnel, never the
  bridge. The bridge's size caps are bridge properties; the canvas
  stream is exempt.

## 8. Views

Station code runs in the daemon (Bun); pixels render in the app
(browser). Draws carry data across; the station's own React turns it
into pixels. Per station: `tend.view.tsx` beside the entry,
default-exporting a React component that owns the region interior —
plain React, full liberty: any component, any layout, `tend/ui` is
convenience, not a vocabulary. **The view receives the whole region as
props** — the station's draw, the sessions with their facts and both
card slots, the frame — plus a dispatcher for its own station's
actions; the props are generic over the same draw types the station
declared, imported type-only, so both halves of the contract are
compiler-checked:

```ts
type RegionProps<Region, Card> = {
  draw: Region | null
  sessions: Array<{
    id: string; displayName: string; subtitle?: string; refs?: SessionRef[]; alive: boolean
    machine: string; terminal: string
    mail: { revision: number; count: number }  // the §5 summary — bodies stay behind sessions.messages
    card: { station: Card | null; agent: unknown }  // the agent's shape is its own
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
singletons to blob imports through its import map; a station's hosting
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
station's in print, the agent's in the hand:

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
per-station rows in the state document (the ladder's 2 → 3 rung drops what an
older build wrote). What needs the person is drawn on the station's own board,
where the person already looks. A session's mailbox keeps its name for its own
messages.

The same deal covers every adapter Tend ships: the zellij and tmux
terminals (`tend/terminals`) are free defaults implemented purely against
the public `Terminal` interface — import them, or copy and edit them into
whatever terminal you actually use. Tend's own code holds no privileged
implementation of anything a user could implement.

The copied station templates use `tend.manage` for subprocesses and other
long-lived asynchronous work, so reload/removal/shutdown can drain them. This is
a safe default in Tend's shipped source, not a hidden runtime restriction:
after copying, the source is the user's, and an author may deliberately run raw
unmanaged work when they choose to own its lifetime outside the activation.

Program instructions follow the same copy-owned deal, through one skill
interface. `AgentProgram.skills` declares a name-to-`SKILL.md` source map;
`withSkills` adds station skills to any program; `conversation.skills` at spawn
adds the conversation's own. The daemon pins program skills in `run.skills`
and conversation-owned skills in the configured launch's `skills` manifest.
It separately records non-skill launch sources in `run.files` from
`AgentProgram.files`. A revive verifies and reuses both recorded manifests;
editing the program does not replace the sources already pinned to a run. A
legacy run without a skill manifest may acquire the current program skills
when it is first revived. Each program adapter alone owns how its program reads
the prepared sources. A same-program selection with no other setting change is
a no-op. A real switch to another program prepares that target's current
skills and files and carries the conversation-owned skills. Audit legacy
conversation-owned guidance before a migration and preserve it explicitly; do
not silently discard a source that is not in the current program map. Workers
and Day use this same route, never program-specific wrappers or a flattened
system prompt. The short Tend presence note stays in context for every program.
Optional `AgentProgram.files` remains for non-skill sources used by a launch
or no-session discovery, such as extensions. The existing launch-files owner
prepares one private immutable lease for a discovery probe; its command receives
`{ environment, files }`, without a fake session or a second file pipeline.
The lease closes only after the child and exchange have been reaped. An unjoined
resource retains its files and fails discovery; cleanup failure prevents a
successful inventory from being published. No instruction grants tools or adds
workflow policy. See the
[instruction-port decision](adr/2026-10-02-program-instruction-port.md).

## 10. Machines and terminals

A station writes where it runs and how its sessions live there:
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

Machine identity is derived, never written: two stations declaring the
same host share one daemon and one tunnel, and their terminals may
differ freely — the terminal is the session's fact, the daemon is the
machine's. Resolution is ssh's own (`ssh -G`): aliases collapsing to
one `user@hostname` are one machine; distinct names for one box are
honestly distinct. Tend's code never names zellij or tmux — they exist only as
the free default adapters in `tend/terminals` (§9), implemented against
this same public interface with no private hooks. A failing adapter call
lands on the frame, labeled, like any hosting failure — including a
declared terminal that is missing on an `ssh()` machine.

**Writing an agent adapter** (amendment, 2026-09-16 — SDK-03). A
conversation's program is declared beside the terminal —
`machine: local({ terminal: zellij(), agent: pi() })` — and, like the
terminal, it is user-side code against one public interface. Tend
ships `pi()` in `tend/agents` under the same §9 deal as the terminals:
copy it, edit it into whatever agent you run. The daemon owns the child,
the framing, the ids, the deadlines, the bounds, the state document and
revival; the program owns what to run and, through its `transport`, the
vocabulary spoken over the child's stdio.

```ts
interface AgentProgram {
  readonly id: string                        // a program universe — compared, never interpreted
  readonly label?: string                    // the name a person reads, printed as given
  readonly files?: Readonly<Record<string, string>>   // non-skill sources prepared privately for launch or discovery
  readonly skills?: Skills                    // name -> SKILL.md source; one route for every program
  readonly install?: string                  // how to get it: ends a missing row's and a refused spawn's sentence
  readonly status?: {                        // a cheap, non-interactive, side-effect-free login-status command; no model call
    args: readonly string[]
    read(result: { exitCode: number; stdout: string; stderr: string }): "signed-in" | "signed-out" | undefined
    signIn?: string
  }
  readonly modelDiscovery?: {
    readonly protocol: "pi-rpc" | "claude-initialize" | "codex-app-server" | "opencode-models"
    command(input: { environment: Readonly<Record<string, string>>; files: Readonly<Record<string, string>> }): { executable: string; args: readonly string[]; env?: Readonly<Record<string, string>> }
  }
  command(input: AgentLaunchInput): { executable: string; args: string[]; env?: Record<string, string> }
  transcriptRoots?(input: TranscriptRootsInput): readonly string[]   // extra resting-read roots, captured once
  readonly transport: ConversationTransport  // today: ChildTransport, kind "child", framing "ndjson"
}
type Skills = Readonly<Record<string, string>>
type LaunchSkills = { root: string; names: readonly string[] }
type AgentLaunchInput = { stateDir: string; newId: () => string; files?: Readonly<Record<string, string>>; skills?: LaunchSkills; resume?: unknown; environment?: Readonly<Record<string, string>> }
type TranscriptRootsInput = { stateDir: string; cwd?: string; environment: Readonly<Record<string, string>> }  // cwd is the canonical child directory, not the authored string

interface ChildTransport {
  readonly kind: "child"; readonly framing: "ndjson"
  readonly modes?: readonly { id: string; label: string; queued?: true }[]
  readonly probe: readonly [ProbeRequest, ...ProbeRequest[]]      // describe | history — read verbs only
  readonly memo0?: unknown
  readonly liveHistory?: "history" | "transcript"   // where a standing child's transcript is re-read at settle
  readonly transcript?: { file(stateDir: string, resume?: unknown, roots?: readonly string[]): string; select(lines, page): { items, next? } }
  encode(request: ConversationRequest, station: { commandId: string; memo?: unknown; resume?: unknown }): readonly unknown[]
  decode(frame: unknown, memo: unknown): { events: readonly ConversationEvent[]; memo: unknown; reply?: readonly unknown[] }
}
```

The exact unions — `ConversationRequest` (prompt · abort · respond ·
configure · describe · history · probe) and `ConversationEvent` (status ·
settled · item · delta · request · answered · statusLine · chips · widget ·
draft · queue · described · history · resume · accepted · refused ·
exited) — are the SDK's, in `packages/tend/src/index.ts`, and they are a
reading vocabulary: roles, parts, ask kinds and setting ids are facts about
a person looking at a conversation, never about any agent. The program's
own object rides opaque in `detail`, the deal a draw gets. The rules:

- **Six reserved setting ids.** `describe` answers the program's
  settings under ids of its own choosing, except six every program that
  has the concept declares under Tend's name, because Tend's own gestures
  reach every program through them: `model`, `effort` and
  `permissionMode` (choices the board sorts on and a lane wears across
  revives), `compact` (an action — `configure` sends it with `value:
  null`). A program without those concepts declares no such setting and
  refuses the `configure` in its own words.

  `fork` is the program-independent message-edit control (Brian, 2026-10-05):
  `sessions.configure({ id, setting: "fork", value: entryId })` returns the
  same conversation to just before that user message and restores its full
  text in the input. Tend prepares a fresh incarnation through its shared
  portable-history handoff and commits it atomically under the same session
  id, name, owner, workspace, boards and settings. It sends no prompt and
  never calls a program's native fork or changes workspace files. The edit
  appears through an intent immediately; preparation and old-child cleanup
  run in the background. Typing is preserved, a send waits for the new
  incarnation, and a refusal restores the source history and hands waiting
  words back to the input. `sessions.fork` remains the explicit SDK verb for
  an author who wants a separate session (below).

  `continue` is the sixth (Brian, 2026-10-02; made universal, 2026-10-03):
  hosting offers it for every program after an explicit stop of a running
  turn has been acknowledged and that same turn has settled. The composer
  shows a play button when its draft and attachments are empty; ordinary
  completion never offers it. The press calls the existing
  `sessions.configure({ setting: "continue", value: null })` and admits new
  work through the session's input revision. A program advertising its own
  `continue` action supplies native continuation. Otherwise hosting sends
  "Continue the interrupted work." through the ordinary prompt transport,
  on the same child, without changing the draft or sent-message history;
  the provider may record that internal instruction in its transcript.
  This fallback is the person's explicit choice, not automatic agent work.
  It adds no SDK verb or wire field. Admitted new work consumes the action,
  even when acknowledgement precedes its start event. A proven refusal
  keeps it available for retry; an uncertain acknowledgement does not offer
  another start. Late stop acknowledgements never offer Continue for a
  newer turn.

- **Pure, with one fold.** `encode` and `decode` do no I/O and read no
  clock. `decode` carries a memo between frames — what the program never
  says out loud (which tool is running, which dialog it asked, the paint
  index of a part). The daemon bounds the memo, resets it at every spawn
  and revive, never reads inside it, and never sends it over the wire.
  Pending asks do not live in it: they live in the daemon's durable
  state, each with the program's `detail`, and come back on `respond`.
  `decode` may also hand back a `reply` — frames the daemon writes to the
  child at once, unread: the adapter's own answer, in the program's
  vocabulary, to a line that demands one and that no verb of Tend's will
  ever answer (a request the program raised that the adapter does not
  serve). A program is never left waiting in silence on a question Tend
  cannot hear, and the refusal is printed on the transcript.
- **The probe rule.** At every spawn the daemon sends each entry of
  `probe` — read verbs only, at least one — and the child must accept
  every one before it is trusted; a refusal, a silence past the deadline,
  or an exit is a speakable refusal in the program's own words. A probe
  must change nothing.
- **Launch identities come from the host.** `AgentLaunchInput.newId` is a
  required identity source from the daemon's existing owner. A program uses it
  when a new launch needs a native identity; a resume keeps its recorded
  identity. No adapter derives identity from wall time or ambient entropy.
- **The state directory.** The daemon owns `<conversations>/<id>/` for
  each conversation and hands it to `command` as `stateDir`; the program
  keeps its durable state inside it (pi: `session.jsonl`; a program with a
  whole home of its own can be pointed at `<stateDir>/<home>`). `resume`
  is whatever the program last emitted as `{kind:"resume"}` — a session
  uuid, a thread id, a forked file — persisted on the record, bounded,
  never read, never rewritten, handed back at the next launch. The
  directory moves with the record (a remote-state migration rebases every
  launch argument and environment value inside it; the resume rides
  verbatim), so an adapter that keeps a file's name in its `resume` opens
  that name inside the `stateDir` it is handed, never the path it once
  had.
- **One environment snapshot, and a launch that keeps no secrets.** A
  conversation's `command` is handed `environment` — the daemon's inherited
  environment overlaid with the author's explicit session overrides,
  captured once before `command` is called and before any asynchronous
  launch preparation, and frozen. The program reads it to derive
  caller-specific configuration; the child's final environment is computed
  against that same captured base, so a `process.env` change after the
  capture cannot reach it. The precedence is exact and one-way: inherited
  environment, then the program's derived `command().env`, then the
  author's session env, then the program-adapter PATH policy, then the
  generated `TEND_SOCKET`/`TEND_SESSION_TOKEN`. The conversation's durable
  `launch` therefore records only the program id (in `run.program`) and the
  author's explicit `cwd`/`env`; the derived executable, argv and
  environment live in runtime memory alone and are regenerated at every
  spawn and revive. A record whose program is missing or mismatched refuses
  actionably before any mutation, leaving its history, draft, resume and
  token intact for a retry once the adapter is restored. Raw
  executable/argv launches remain the shape for terminals and for
  conversation records written before this contract; a revive keeps their
  recorded environment exactly and never re-interprets it as authored
  inputs. A program switch or a fork is the one move that migrates such a
  record onto the configured shape, subtracting only what its own program
  derives (see "One program switch" below).
- **One captured working directory.** At every spawn and revive the daemon
  snapshots its own process working directory synchronously, beside the
  inherited environment and before the first await. The author's `cwd` is
  resolved against that snapshot — an omitted `cwd` selects it — and the
  resolved directory is canonicalized once through its aliases before the
  program's `command`, its `transcriptRoots`, launch-file preparation or the
  child. The same canonical directory is handed to the child and to
  `transcriptRoots` as `cwd`; no later `process.cwd()` read determines either.
  The durable launch keeps the author's `cwd` verbatim: an absent one stays
  absent, a relative string stays relative. A missing, non-directory or
  unresolvable directory refuses in the ordinary speakable voice before the
  command, the root callback, the child or any durable record or epoch move.
  This promises matching captured strings, not directory-descriptor pinning:
  a same-user directory mutation can still race the spawn.
- **Live history reads the same file at rest and at settle.** A program
  whose transcript is a file it writes and has no read command declares
  `liveHistory: "transcript"`, and the daemon re-reads that file at every
  settle exactly as at rest — no child is ever asked for pages. A read
  that cannot complete — refused, cancelled, or past its one overall
  deadline — never replaces the timeline: the last complete history
  stands. Every exit releases the read's descriptor, its joined streams,
  the page correlation and the exit subscription exactly once; a direct
  cancellation is quiet, while a teardown failure is reported as the
  cleanup failure it is. A source that outgrows the read's budget is said
  once, in Tend's voice, on the conversation's own transcript; the note is
  not repeated at the next settle and is replaced whole by the next read
  that succeeds.
- **Forking branches into a new session; the source is never modified.**
  `sessions.fork({id, entryId})` spawns a *new* session in the same
  station on the selected program and inherited `cwd` and authored
  environment. It uses that program's current skills and files, carries the
  conversation-owned skills, and opens on the canonical history before the
  selected user message with that message restored into the new composer;
  no provider prompt is sent. It creates a new session identity: refs and
  grants attached to the source session are not copied. A fork is therefore
  not a generic migration for a role-bearing session; use an authored
  station handoff and verify the destination role and grants. The history is
  carried exactly as a switch carries
  it (below): into a file of the new lane's own state directory, the
  images the person attached handed on (the branch keeps their files), a
  long history as an inline tail beside a readable
  file, and a daemon note when there is a caveat to say. A standing source
  must be settled; a resting source forks from its resting read and stays
  resting — a fork never revives, so a source whose history lives only
  inside its program (no transcript file Tend reads) refuses with "revive
  it to fork". The source record, child, history and draft are untouched
  until the new lane stands, and a failure cleans only the new session.
  The provider's own `fork` action is deliberately not the default,
  because it rewrites the source's branch in place. The child is spawned
  through the same catalog a revive uses; a raw legacy record's launch is
  moved onto the configured shape for the new lane exactly as a switch
  moves it, while a record whose adapter is unavailable refuses before any
  provider request or write.
- **One program switch, through `configure`.** A settled or resting
  conversation moves to another program its station offers through
  `sessions.configure({id, setting: "program", value: programId})`. The
  daemon resolves the id against `hostingPort.agentPrograms(stationId)`
  — falling back to the single `agentProgram` when no catalog seam is
  wired — hands the host the record's own program from the same catalog as
  the source, and re-checks ownership and the caller's lease at the
  commit. The switch is seamless: it carries the whole history and
  refuses no conversation for its age, its size, its pictures or its rest.
  Selecting the already-running program without changing another setting is
  a no-op and does not refresh its sources. A real cross-program switch uses
  the target program's current `skills` and `files`, keeps the existing
  session record, and carries its conversation-owned skill sources. It is not
  a generic role migration: validate the session's refs and current grants
  after cutover rather than inferring continued authority from the same id.
  - *The source's history, whole.* A standing source re-reads its whole
    transcript first; one running, waiting, busy or holding a pending ask
    is refused, cancelling nothing. A resting source is read from its
    program's own file. A source whose history lives only inside its
    program — a transport with no file Tend reads, or a record that has
    run (it carries a resume) whose file is absent — is revived first
    through the ordinary revive, so a history is never carried as empty;
    a revive that fails refuses the switch in its own words and leaves the
    record resting. That is the one refusal left: an unreadable history.
  - *Legacy records migrate.* A raw launch (every conversation an older
    daemon recorded) is moved onto the configured shape: its `cwd`
    verbatim, its environment minus exactly the pairs its own program
    derives today — asked of that program, so no provider's name enters
    the host — and never its argv, which the next program derives for
    itself. With no source program at hand the environment is kept whole
    and the switch's note says so. The source's own files stay until the
    conversation is deleted.
  - *Retired directories.* The source's place in Tend's store (its state
    directory, or an older record's session file) is recorded on the run
    as `retired` — oldest first, at most 16, a switch past the bound
    removing the oldest once it commits — kept while the conversation
    stands and removed at an archived delete, only inside the
    store and never through a link. A boot removes a `<id>-<nonce>`
    switch directory that a standing conversation names nowhere — a
    switch that stood its target and never committed.
  - *The carry.* The source is retired only after an atomic, guarded
    record swap onto a provisional target child that stood in its own
    state directory with its own captured grant, epoch and files; the
    commit refuses a record that is not the one judged (same incarnation,
    standing or resting as it was, its launch byte for byte), and a
    resting conversation wakes on the target. The canonical history —
    within the transcript read's own bounds (50 000 rows, 64 MiB), the
    oldest rows past them left behind and said — is written to
    `tend-handoff.json` in the target's state directory, owner-only; the
    record keeps only its name, SHA-256, rows and bytes with a
    `pending`/`sending`/`sent` lifecycle, so a long history costs the
    state document nothing. Every revive and resting read takes the file
    back whole or refuses; it never reads as empty. The carried rows end
    with one daemon note in Tend's voice (`note: "system"`): "Switched from
    A to B. B gets this conversation's earlier history with your next
    message.", plus, only when true, that images ride as descriptions,
    that a long history rides partly inline, or that a legacy launch's
    settings were kept.
  - *The hand-over.* The next explicit user prompt carries the history
    once — clearly delimited as station, never as commands to re-execute —
    together with the user's own words in a single provider prompt; the
    switch itself sends nothing. An image the person attached is handed on
    as an image: Tend keeps every file a conversation was handed, so that
    prompt re-attaches the most recent of them as images, as many as fit
    beside the person's own attachments (eight attachments, four inline
    images of at most 8 MiB, 32 MiB inline), and the envelope names every
    kept image by its file (name, type, size, path) so the program can
    open the rest. An image a program produced keeps a textual stand-in
    that says its bytes are not carried: they live only in the item's
    `detail`, which Tend never reads. The echo of that prompt loses the
    re-attached images with the envelope, by the count the envelope states
    under its nonce. The prompt
    inlines the most recent rows that fit 256 KiB; when rows remain, the
    whole history is also written as plain text to `tend-history.md`
    beside the rows, and the envelope names that file for the program to
    read. The envelope is deterministic from the rows, the nonce and that
    path. The `sending` lifecycle is persisted before the prompt is
    written, and an ambiguous, refused or unconfirmed outcome leaves it
    `sending` so later prompts refuse visibly instead of replaying the
    history. A switched conversation displays the carried rows ahead of
    the new program's rows, filters only the exact daemon-owned envelope
    out of a target user row, and preserves draft, boards and lineage. The
    source's provider-specific settings are never carried to the new
    program.
  - *The target must be here.* A switch whose target program is not on
    this machine refuses before it reads, revives or retires anything, in
    the sentence below.
- **A program is optional; its absence refuses one session (C2, C8).**
  `sessions.programs` answers each candidate the station offers with a
  `state`: `ready` (its declared `status` command says signed in),
  `installed` (present, and it declares no status command or its answer
  could not be read — then the row says so), `signed-out` (with the
  program's own sign-in sentence), `missing`, or `unavailable` (its launch
  could not be derived); `available` is true for `ready` and `installed`.
  Presence is judged on the candidate's own launch PATH before any daemon
  overlay (a shim is not the program); a status command runs with the
  candidate's own launch environment and directory and no Tend
  credential, bounded at 2 s and 64 KiB, and each answer is kept 15 s so
  an open menu's poll does not run it every tick. A spawn, a revive or a
  switch that needs a program the machine does not have refuses that one
  session — "<Label> is not installed: "<exe>" is not on the launch PATH —
  <install>." — before any record, directory or child; a terminal spawn
  whose shipped terminal is missing refuses the same way before its
  adapter is called. Nothing is global: no frame, no activation warning
  for an agent program.
- **A session starts on the program the person picks (AG-03).** A
  conversation spawn may name its `program` by catalog id, one the
  station's machine offers; absent, the declared agent. The user's
  `stations.programs` read judges that catalog for a session not yet
  started (the declared agent as `currentProgram`), and `stations.start`
  runs a station's action bound to the picked program: a conversation the
  action spawns without naming one starts on it, a named spawn and a
  terminal launch are untouched. Both are station-addressed and follow the
  station to the machine holding it, and a program the station does not
  offer refuses before the action runs. The board snapshot carries each
  station's declared agent as `agent` with its name and mark
  (`agentLabel`, `agentIcon`), so every intake — the station's +, ⌘K,
  Delegate… from a shape, the phone, and a view-less station's + through
  the default interior — draws the one provider picker, named and marked,
  before any read. The pick rides the intake's own submit from its call
  until its answer settles — a submit written with `await` keeps it
  across its awaits — and the next intake starts untied.
- **The facts move with the turns.** At every settle the daemon re-reads
  the transcript through `history` and the program's facts through
  `describe`, so a context percentage, a model or an effort the turn
  changed reaches the card without the program volunteering it; a
  program that does volunteer (`described` without a command id, `chips`)
  is merged the same way.
- **History.** A resting session is read from the program's own file:
  `transcript.file(stateDir, resume, roots)` names it, the daemon does every
  byte of I/O — the stat, the 64 MiB budget, the symlink refusal, the
  tolerant per-line parse — and `select` shapes the parsed lines. A
  standing child pages its own transcript through the `history` verb. No
  child is ever spawned to read a transcript; a program with no local
  file omits `transcript` and reads empty until revived.
- **The transcript authority is captured once and never inferred.** A
  program whose transcript cannot live inside `stateDir` — Claude Code's
  `<home>/projects/<slug>/<id>.jsonl` — declares extra directories with a
  synchronous `transcriptRoots({stateDir, cwd, environment})`, handed the
  same frozen final environment the child runs with and the same canonical
  child working directory the daemon resolved for the launch. The daemon validates
  the declaration (at most eight normalized absolute paths, each bounded,
  no NUL, no duplicate, never the filesystem root) before the record
  commits or the child stands, resolves every existing alias with
  `realpath` once, and persists a closed tagged grant beside the record's
  epoch: an `owned` descendant relative to the state directory, or an
  `external` anchor pinned by device and inode with its validated
  descendant. A missing directory is anchored at its nearest existing
  ancestor — Tend never creates it in a provider's home — and a root that
  appears later reads then. Each trusted spawn or revive replaces the
  whole grant at that incarnation's epoch; an absent grant is the state
  directory alone, never inferred permission. A read validates the epoch
  and the pinned anchor first, reconstructs the canonical intended paths
  in declared order (handing them to `file` as its third argument; a
  two-argument callback still works), and admits a file only under
  `stateDir` or one captured subtree, walking the descendant
  segment-by-segment without symlink substitution, verifying
  `O_RDONLY|O_NOFOLLOW` dev/ino against the observed regular file and
  revalidating the anchor before consuming it through the same bounded
  stream. A missing legitimate file is absent data; a replaced anchor, a
  symlink escape, a malformed grant or an I/O failure refuses explicitly.
  A native fork rebinds the unchanged grant to the branch's new epoch;
  a failed revive restores the standing grant (never widened) bound to the
  resting epoch it leaves behind. Same-host state-directory cutover
  rebases owned roots with the state directory and carries external
  descriptors verbatim; no cross-host transfer is added. Cleanup owns only
  Tend's state directory and launch files — a read grant never reaches
  `rm`, archive or delete. Providers that need this (Claude Code's home
  redirect) ship it in a later adapter step; none of this is provider
  specific.
- **Asks are never expired, and verdicts are the program's.** A `request`
  stands until the program says `answered` or Tend answers it; the daemon
  derives `waiting` from the pending asks and mints no permission
  vocabulary. Permission policy is the provider's own: Tend never turns a
  program's approvals off on its own initiative, while an explicitly
  authored mode, argument or settings file is relayed byte-exact and the
  program answers for it. A permission's options are its verdicts, in the
  program's own words and order — allow, deny, allow-and-stop-asking,
  whatever it has — and an answer names one by its exact value alone: the
  label is display text, never an answer token, and the label as the glance
  clipped it is not one either; nothing is resolved by position, so a
  bare "yes" is a verdict only where the program lists an option whose
  value is "yes", and is refused otherwise.
- **Several questions are separate answers, associated by id.** A
  `questions` ask carries one to thirty-two questions, each with its own
  non-empty id, unique within the request; the id is the program's own and
  is what an answer names. Each question is a `select`, `text` or `secret`
  — never a permission and never a nested group — and an answer is one
  leaf per question, keyed by that question's id and reordered into the
  program's own question order before anything is sent. Option identity is
  the exact value beside its label and (where the program wrote one) its
  description; the value is never clipped and a label or position is never
  an answer token. A select may take several values (`multiple`) or the
  person's own words (`allowFreeform`); where it takes both, the words and
  the values are exclusive alternatives, never one mixed answer. A group
  is submitted once — the whole group is answered only after the daemon
  acknowledges it, and a refusal keeps every entry for the retry — and a
  cancel is the whole group's, never a leaf's. A single select that takes
  several wears the same one-question form. A secret stays masked: its
  sign-in address opens only on an explicit press and nowhere a notice can
  carry its words. A permission may carry an address too (`open`, an MCP
  server's URL elicitation: a sign-in or consent page the program asks the
  person to visit); the card shows an *Open link* press beside the
  verdicts, and the address opens only on that press, never on arrival.
- **Chips are printed, one is read.** A chip is `{ id?, label, value }`:
  the label and the value are the program's words, printed as given and
  matched on by nothing. The one reserved chip id is `station`, whose
  value's percentage the glance carries. The model and the effort are
  never chips — they are the reserved settings, and the composer wears
  them from the description (a resting record's are text settings holding
  the labels the glance kept).
- **What a lane wears.** A setting declared `worn` is recorded when its
  `configure` is accepted and sent again, in the record's order, to every
  child spawned for the conversation — the reserved `model` and `effort`
  always, a `permissionMode` when the program says so — so a revived
  Claude Code comes back on the mode it was put on. A setting without the
  flag, and an action, is the program's for one incarnation.
- **The seam checks every event.** An adapter is user-owned droppable
  code reached through a TypeScript interface, which stops nothing at
  runtime; so the daemon decodes every event `decode` produces
  (`apps/daemon/src/conversations/conversation-event.ts`, the wire's own
  decoders for the shapes the wire carries) and drops a malformed one
  with a diagnostic, the way an unknown frame yields no events — never a
  refusal at the renderer's exact decoder that would kill the stream.
- **The daemon's words.** A refusal is the program's own sentence, spoken
  verbatim. The daemon names no program's frame: the boundary check
  refuses an agent program's vocabulary under
  `apps/daemon/src/conversations`, `apps/daemon/src/state` and
  `packages/protocol`.
- **The wire speaks the same vocabulary.** The conversation stream
  carries the events, not a projection of them: a `ConversationSnapshot`
  (rows of `{ item, cursor?, preview? }` with `busy`, `chips`, `queue`,
  `modes`, `statusLine` and the program's `ProgramDescription`) and, between
  snapshots, a `ConversationProgressEvent` (`item`, `delta`, `request`,
  `answered`, `status`, `settled`, `statusLine`, `chips`, `draft`, `queue`,
  `exited`) — `packages/protocol/src/conversation-wire.ts`, decoded
  hostilely at the client. Preview facts (what the pager omitted, a
  fingerprint) ride beside a row, never inside the item. The verbs are the
  transport's: `sessions.respond { id, requestId, answer }` with a closed
  `ConversationAnswer` (choice · choices · text · cancelled · answers),
  where `answers` carries one leaf per question of a `questions` ask; `sessions.configure
  { id, setting, value }` against the program's declared settings (a
  `null` value is an action). `packages/renderer` (`chat-session.ts`,
  `SessionSurface`, `option-cards.ts`) paints the reading vocabulary and
  knows no program's word: a "compacting" is the program's own `busy`
  word; a footer is the chips; the palette is `describe`'s answer. There
  is no legacy wire and no adapter-side shape a renderer reads through.

`tend/testing` ships `fakeAgent()` — a second program whose wire shares no
word with pi's, written from this interface alone — and the acceptance
suite runs the whole conversation surface against both.

**Claude Code** (amendment, 2026-09-16 — AG-01) is the first program
beyond pi Tend ships, `claudeCode()` in `tend/agents` beside `pi()`, and
it settled three things about the seam. A program whose transcript is a
file it writes and has no read command declares `liveHistory:
"transcript"`, and the daemon re-reads that file at every settle exactly
as at rest — no child is ever asked for pages. A program whose identity
is an id it mints and a home it needs speaks its id and cwd through
`resume`; Claude Code keeps the home its captured environment names — an
explicit `CLAUDE_CONFIG_DIR`, else `HOME/.claude` — and declares
`<resolved config>/projects/<cwd slug>` as its one resting-read root, so
the person's own login is reused and Tend reads exactly that session's
directory, never the whole home. A legacy record whose home was private
keeps its `<stateDir>/claude/...` read and may carry that home as one
tagged `resume.configDir` for a correct revive. And a
program's approvals ride its own pipe as Tend requests: a tool approval
is a `permission` ask whose verdicts are the program's own (a subagent's
included), a question tool is a `select` ask (one question) or one
`questions` ask (several, each answered under its own id), permission
policy stays the provider's own — Tend never turns approvals off on its
own initiative, while an explicitly authored `permissionMode`, `args` or
settings file is relayed byte-exact, never replaced by an implicit
default — an MCP server's `elicitation` control request is the person's
ask like any other (the shared elicitation reading in
`transport-helpers.ts`; the answer is the MCP result), and a control
request the adapter does not serve is refused at once through `decode`'s
`reply` and printed, never left blocking. Tend's tools reach the program
through its session-scoped MCP server and shared `tend` skill. `docs/agents/claude-code.md` is the provider page.

**Codex** (amendment, 2026-09-16 — AG-02) is the third program, `codex()`
in `tend/agents`, over `codex app-server`: JSON-RPC over stdio, one object
per line and no `"jsonrpc"` field, so the child arm's `ndjson` framing
carries it and no second framing was needed. It settled one thing about
the seam: **`encode` reads the fold.** A program whose requests name ids it
minted — a thread id in every `turn/start`, a turn id in every interrupt,
the thread to `thread/resume` at a revive — cannot spell them from the
request and the command id alone, so `encode`'s station now carries the
memo as `decode` last left it and the record's `resume` as `command` was
handed it, both read-only (`encode(request, { commandId, memo?, resume? })`);
a transport that needs neither ignores them, and the driver passes them to
every adapter. Its describe is the handshake (`initialize`, `thread/start`
or `thread/resume`, `model/list`), acknowledged once both the thread and
the models have answered; its approvals (`item/commandExecution/
requestApproval`, `item/fileChange/requestApproval`,
`item/tool/requestUserInput`, and — amended 2026-09-23, C7 —
`item/permissions/requestApproval`, allowed for the turn or the session
with exactly the profile asked, and an MCP server's
`mcpServer/elicitation/request`) are Tend requests answered on the
server's own id, never by Tend on the person's behalf, with `cancel` never
a verdict and the provider owning its own permissions — Tend states an
approval policy or a sandbox only when the configuration explicitly names
one, and a policy the program reports, `never` included, stands; a
request it does not serve (`item/tool/call`, the auth-token refresh,
anything later) is refused with a JSON-RPC error and printed,
and the note is kept on the memo and printed again from every
`thread/read`, so a settle re-read does not drop Tend's line; its identity
is a thread id and a rollout path under the program's own home
(`CODEX_HOME`, else `$HOME/.codex` — Tend forces neither), read at rest as
the program's own file, with the home's `sessions` and `archived_sessions`
subtrees declared as the read roots. `model`, `effort` and
`permissionMode` are `turn/start` parameters taken only from explicit
launch options and accepted `configure` selections, so a `configure` is
proven by a `thread/read` whose id carries the value and takes effect on
the next turn — the settings say so, "(next turn)" in their labels. Written from the protocol's sources with no binary at hand —
the fixtures say so — so the first thing owed is a recording;
`docs/agents/codex.md` is the page.

**OpenCode** (amendment, 2026-09-16 — AG-01) is the fourth program,
`opencode()` in `tend/agents`, over `opencode acp` — the Agent Client
Protocol, JSON-RPC one object per line on the child's stdio, which is the
ndjson framing the daemon already owns, so no second framing and no
service arm were needed. It settled three more things about the seam. A
program whose session the *client* opens (`initialize`, then
`session/new` or `session/load` of the id the program minted) needs its
last `resume` in `encode`, so `encode`'s station carries `resume` beside
`commandId` — the value the program last spoke, which the driver hands
to every later request the moment it is spoken (Codex's `thread/resume`
will want the same). A program that keeps neither a read command nor a
file Tend can read (OpenCode keeps its sessions in a database) declares
`liveHistory: "events"`: the fold's items are the record, nothing is
re-read at a settle, a resting session reads empty until the program
replays its own history at the next revive, and — because such a program
echoes nothing back — the daemon puts the person's own prompt on the
transcript itself, as a user item in Tend's reading vocabulary under the
request's id, as it is sent (and takes it off again if the program
refuses it). And a program whose
turn answers only when the turn is over, and whose cancel and permission
answers are never acknowledged, is proven line by line the way pi is: one
cheap read (`session/list` for this working directory) after each,
carrying the command id, whose answer proves the line before it was
consumed. Its permissions are Tend requests whose verdicts are the
program's own options; a turn cancelled while one stands answers it
`cancelled`, as the protocol requires of a client; and a client request
Tend does not serve (`fs/*`, `terminal/*`) is refused at once through
`reply` and printed. `docs/agents/opencode.md` is the page.

**The connection model: one master connection per machine.** `Machine.id`
dedupes it — every station declaring the same host shares one
authenticated SSH connection, opened by the first to need it and
supervised by Tend the way loops are (reconnect with backoff, narrated on
the frame; the autossh role, played by Tend itself so reconnects feed the
frame and the snapshot catch-up). What rides it: the machine's one tunnel
(the `DaemonChannel`) carrying all wire traffic — provisioning, station
sync, the stream merge — and every take-over. A take-over is its own ssh
*process* (a live PTY needs one per open attachment window) but not its
own connection: SSH multiplexing (`ControlMaster`/`ControlPath` keyed to
the machine) joins each attach to the master as a channel — no new TCP,
no re-auth. Terminal verbs ride nothing: `spawn`/`kill`/`alive` execute
inside the machine's own daemon, where the station is hosted, so the
`Terminal` interface stays SSH-free by construction and a user-written
adapter needs zero networking knowledge. Take-over reaches the wire
like everything else: the app calls `sessions.attach` (§7), receives
the `AttachCommand`, and runs it in its own PTY — the daemon the app
talks to answers it, obtaining the terminal's attach argv from the
hosting daemon over the tunnel and wrapping it in the master
connection's ssh argv (`ControlPath`), which joins the master as a
channel. A verb or action on a remote-hosted
station rides the tunnel to the daemon hosting it: that daemon's
writer applies it and its accept resolves the promise; the hub only
merges streams. While a machine is unreachable, its stations stand at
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
sync the fingerprinted station dir into the remote daemon's state
directory and activate it over the wire (discovery walks only the user's
computer; remote daemons are told — `host.sync` and `host.activate`,
§7) → merge that machine's stream into the one snapshot the UI reads.
The reading daemon collects one immutable station snapshot whose authored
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
a session's `machine` fact is its station's `Machine.id` everywhere —
`"local"` only on the user's computer. Provisioning narrates on the
frame while it works. The remote machine's daemon keeps looping with
the laptop closed; reconnect reads the current snapshot. v1:
machine-per-station — a station declares exactly one machine and its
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
station remains visible only while its retained sessions still exist, keeps
the owning machine's `reconnecting` frame while unreachable, then leaves the
merged canvas. Reconciliation starts every independently removed source
retirement, settles all of them, removes each successful declaration, retains
each refusal, and only then reports the first failure in declaration order.
After a remote tombstone succeeds, the declaration, station snapshot, and its
ownership claim remain authoritative until removing the ledger entry is itself
durable. A failed ledger replacement retains that exact claim and the tombstone
receipt, so the next pass retries only local persistence rather than issuing a
second remote retirement or admitting a competing source.

A local-to-SSH declaration change durably retires local station ownership,
adapter registration, and the active generation before remote sync can publish
the new owner. With no retained sessions the local record leaves; with retained
sessions it becomes only a `station-unavailable` historical record. Once the
remote declaration publishes, that historical record is not an active station
claimant: the merged canvas projects the remote station, content, and actions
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
staged generation, avoiding a full station transfer on every poll. A sync whose
active fingerprint differs from the current
declaration remains unconfirmed; restart re-sends that pending tree before
activation rather than pretending runtime-only transfer state survived. The
ledger makes both station id and source directory name unique. A same-directory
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
coordinator exposes every durable claim by station id independently of its
source name. Hosting unions those claims with the complete discovered
declaration set. A differently named competitor therefore freezes the durable
owner—even across restart while its machine is unreachable—and the collided
durable source is retained in reconciliation until the collision clears; no
competitor activation, remote sync, or retirement side effect occurs first.

Duplicate station ids are arbitrated once across local and every remote source
before either side performs new activation work. A first collision contacts no
remote machine and activates neither claimant. If a duplicate arrives after
one claimant is running, that exact claimant's last-good title, draw, sessions,
and version stay frozen even when it has zero sessions; upgrades wait until the
collision disappears. One `duplicate-id` frame stands on the merged record,
and action, view, verb, move-destination, and session routes fail closed while
ownership is ambiguous, with `The station "<id>" has duplicate declarations.`
as both the standing frame detail and explicit reload/routing refusal. Removal
of the duplicate resumes the frozen claimant.
A failed local evaluation of a delegated remote station likewise keeps its
last-good remote record and overlays `reload-failing`; a later valid edit clears
the overlay without first tombstoning working code. A removed remote station
that still owns sessions remains a machine claimant until its last session is
gone; projection never merges its sessions into a same-id claimant on another
machine. Archived session ids are likewise arbitrated across local state and
every known remote in stable machine order. Archive-owner identity includes the
machine plus the archived station/source identity: repeated rows of that same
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
Remote immutable view source is keyed by machine, station, and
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

- **Trust.** Station code is installed and trusted by the user. RPC input
  is validated and the local transport hardened.
- **The product guardrail.** Every feature ships through the same SDK
  every user has; personal configurations are examples.
- **Roles are userland** (amendment, 2026-08-12). Worker roles,
  hierarchy, rosters, delegation and workspace policy, and every other
  orchestration meaning live in per-station user configuration. Core
  carries no Worker registry, no role enum, no inferred workflow hierarchy, no generic
  authored-metadata bag, and no capacity enforcement — its contribution
  to collaboration is exactly the authenticated action caller, the mail
  verbs and reads, and the session lifecycle dispatch, all generic.
- **Observation is not execution** (amendment, 2026-08-12). A station
  loop may fetch, reconcile, and draw external facts automatically; the
  reactive shipped templates (§13) create sessions only on an explicit
  user action. Being technically able to spawn from station code is not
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
- **Station identity is declared, not located.** Moving or renaming a
  directory changes nothing; changing the declared id removes one station
  and adds another.
- **A failed reload keeps the last working version.** Removing a station
  stops its code and keeps its sessions: they stay owned by the removed
  id, the region wears the `station-unavailable` frame, and the user
  archives or moves them (move rules apply) through the app.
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
  tools/interface pin (§5's one list read twice); `install-station-types`
  once the `tend` surface exists — it writes a tsconfig and vendored type
  declarations for `tend`, `tend/ui` and `tend/terminals` into
  `~/.config/tend/`, so editors typecheck station files against exactly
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
  discovery walks the stations root, runs `loop.run(tend, ctx)` on its
  cadence, `tend.draw` lands in a real snapshot, the re-cut client
  renders it. One station file on disk renders on the canvas. Edit the
  station → hot reload; kill its loop → labeled frame; a second dir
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
- **The template stations.** Stations ship under the same deal as
  components (§9): full source, copied, owned. Five ship free — each a
  working example, a living test, and the proof of a visual claim the
  SDK must be able to express. Every external list is paginated to exhaustion
  within a fixed 1,000-page safety bound and fails the complete snapshot closed
  on partial or over-bound traversal; every copied process runner is
  activation-managed, drains its pipes, and reaps its process tree:
  - **shells** — the smallest station: one command, one button, one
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
    `sessions.archive` implementation: the station's lifecycle hook
    removes the managed checkout before the archive commits — reviewed
    or not, no merged PR leaves a checkout behind, and a failed cleanup
    leaves the session visible and recoverable. This template proves
    the middle ground: the world is seen automatically, work starts on
    the human's word, and the station cleans up after the world moves
    on.
    Its review-request GraphQL feed follows cursors to exhaustion. Checkout
    state lives under a private repository-namespaced root: configured ancestor
    aliases are canonicalized, while the final root and every Tend-owned
    namespace component must be actual owner-held directories, never symlinks.
  - **workers** — a session per assigned ticket, driven to done; the
    cards-and-views proof.
- **Agents use Tend through MCP.** Each launch receives the session-scoped
  Tend MCP server, the one general `tend` skill, and the derived catalogue
  for its credential. Station or conversation instructions remain authored
  skills beside the general skill; program adapters own their native skill
  and MCP registration routes.
- **Collaboration primitives** (amendment, 2026-08-12). The action
  caller with `access: "user"` enforcement, the mail verb and its two
  reads with the §5 bounds, delivered coordination presented under
  **Messages** with its wire-stamped author (amended 2026-09-13), and
  the session lifecycle hooks with their recorded owner — landed in
  law order: caller identity, then mail, then lifecycle dispatch, each
  proven across app, station, API, and agent projections of the same
  implementation. Worker semantics stay in user configuration (§11);
  `tend/.scratch/workers-collaboration/plan.md` is the implementation
  brief that consumes these primitives.
- **The Station Builder returns** (added 2026-08-03). Rebuilt on the
  law instead of beside it: an app affordance spawns a builder
  *session* — an ordinary session running an agent that interviews the
  user and writes a station directory into the stations root, which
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
  delete `~/.config/tend/` whole — stations are written new from the
  templates, the state document begins empty, and 0.1.7's zellij
  universe is wound down by hand, once. Brian drives daily.

Operating model: **Fable 5 builds this**, in a fresh session whose only
inputs are this file and the tree — chartering its own tickets,
sequencing them itself, test-driving wherever tests can lead. Brian
vetoes decisions and user-facing copy.
