# The rebuild: Tend with no station in it

Brian ruled this on 2026-11-13 (`README.md`, "Ruling on stations in the
code"). This file is the plan for it. It is a first version: the module
cards are written in step 0, and Brian reviews the SDK before anything is
built on it.

## What is fixed

- **A fresh folder, `next/`.** It starts empty and imports nothing from the
  rest of the repository. Anything kept is copied in on purpose, trimmed and
  owned. The old tree is not edited and stays green, so there is working
  behaviour to compare against. When `next/` passes its acceptance run the
  old tree is deleted and `next/` moves to the root. Both happened on
  2026-11-20: the old tree is on the branch `backup/main-before-gardens`,
  and what this file calls `next/apps/daemon` is `apps/daemon` now.
- **Checks from the first commit.** Nothing in `next/` imports out of it, no
  file in it says "station", and it is in the type check, the dependency
  check, the runtime-ownership check and the test run.
- **One commit per kept thing**, with its tests, saying where it came from.
  The history of `next/` is the list of what was kept.
- **The finish line is written first**: the acceptance run below, in garden
  terms.
- **TypeScript, and role code hot-reloads.** That is the reason to keep
  TypeScript.
- **The module map is the Rust port's** (`../rust-rewrite/modules.md`,
  "Module map"), in the garden vocabulary: a role where Rust says scarf.
- **Upkeep starts nothing new on the old tree.** What it landed since 11
  November is carried in (see "Fixes to carry"); what it has not got to is
  built here or after.
- **Nothing has to stay usable halfway, and there is no migration.**

## The acceptance run

`next/` is done when these pass against two real daemons. Each is a scenario
in `next/tests/acceptance`, written in step 0 against fakes and armed as the
modules it needs land.

1. From Home, the person spawns a Builder Tendy in a garden. It runs a
   program and its rows come back to the board.
2. The Builder spawns a Reviewer beside itself, in the same garden. They mail each other,
   and Home's list shows the garden in its Tendy's words.
3. The same on a second machine. The Tendy runs there; calls reach it by
   Tendy, with no other address.
4. A tool call goes admit, supervise, call. One that Safety
   cannot settle by its rules goes to its reviewer, whose verdict
   lets it through or refuses it. The person is not asked, and the Tendy
   that made the call never hears from Safety.
5. A role's code is edited on disk. The running daemon serves the new code
   without restarting and without losing a Tendy.
6. A Builder becomes a Fixer. It keeps its conversation, its garden and the
   Tendies it started, and takes the Fixer's tools and rules.
7. A tool Home holds (`pantry`) listens on its schedule with no Tendy in
   the middle, and what it publishes feeds a region of Home's board.
8. Home's board is changed by proposing a region and locking the layout;
   no code changes.

As it stands: the harness composes the real daemon on the fake world, and
all eight are armed and pass. 3 runs on two composed daemons linked over
the fake pipe: a Builder on the second machine puts an item on the shelf
through its own daemon, the second machine's state holds that shelf,
and a Builder at Home peeks Home's own shelf, which is empty (a tool
keeps one memory per daemon). 4 was
rewritten around the reviewer's verdict after the ruling of 15 November:
the acceptance code's Safety allows a read, refuses one write by a rule,
and sends every other write to a reviewer helper whose verdict the
scenario plays with the reviewer's own credential. The run against two
real daemons is step 4.

## How it differs from the Rust map

The cards of the Rust map stand for the same module here, with these
differences. Step 0 writes a card only where one of these applies.

| Rust | Here | Why |
|---|---|---|
| D4 `registry`, compiled | `registry` plus a `loader`: find role and tool code, build it, load it, swap it while running | Hot reload stays |
| C1 `wire-gen`, generated from the TypeScript daemon | The wire is written here, in `next/packages/protocol`, and nothing is generated from it | This is the TypeScript daemon, and the Rust port is deleted |
| App track in Dioxus (A1 to A25) | The same modules in React | The garden shell exists in React |
| N1 to N3 native crates | The Tauri shell in `native/tend-shell` is kept, pointed at the new wire at the end | It is not rebuilt |
| Scarves S2 to S22 | Roles, from what the stations do today (below) | Only what exists is carried |
| No old data | No ladder, no layout migration, no cutover tooling | No migration |

## What is kept, and from where

By cluster, as the Rust plan groups its owners. "From" is where the code to
copy lives today; a cluster copies only what its cards name.

| Cluster | Modules | From |
|---|---|---|
| Contracts | wire shapes, world (clock, ids, files, processes, network), SDK (`defineRole`, `defineTool`), program ports, machine ports, view contract, acceptance | `packages/protocol` (the `garden-*` files whole; `client.ts` and `board-snapshot.ts` rewritten), `packages/tend/src` (`station-config`, `station-admission`, `handle`, `catalogue`, `testing`: rewritten as roles and tools) |
| State, boot, handover | state, diagnostics, boot, handover | `apps/daemon/src/state` (`tendies.ts` and the split-parts writer; no ladder), `bootstrap/` |
| Runtime, registry, loader, admission, gate | runtime (admit, supervise, call), registry, loader, admission, gate, listeners, isolate | `apps/daemon/src/stations` (hosting, discovery, build, load, source journal, loop host, health), `sessions/grant-journal.ts`, Safety's checker |
| Tendies and worktrees | tendies, runs, worktrees, files | `apps/daemon/src/sessions` (`session-host.ts` is rewritten, not copied), `gardens/` |
| Conversations | turns, mail, asks | `apps/daemon/src/conversations`, `sessions/session-mail.ts`, the asks |
| Programs and models | pi, claude-code, codex, opencode, models | `apps/daemon/src/conversations` (program transports, policy, ladders) |
| Link, serve, machines | serve, helper, link, machines, phone gateway | `apps/daemon/src/transport`, `machines/` (ssh and the sealed line copied; routing rewritten to reach a Tendy) |
| Gardens, boards, templates | gardens, boards, settings, templates, comments, workflows | `apps/daemon/src/gardens`, `sessions/session-boards.ts`, `packages/protocol/src/garden-*.ts` |
| App | tokens, view model, catalogue, board, face, shell, regions, asks, transcript, composer, palette, settings | `packages/gardens` (whole), `packages/kit`, `packages/renderer/src` (chat, composer, client; the station shell is not copied) |
| Tools | github, pr, tickets, databases, tunnels, push, safety rules, messages, board, tendy | `examples/stations/brian/lib` (`pr-station`, the Pantry pool, tunnels, Safety's rules and decisions) |
| Roles | Builder, Fixer, Reviewer, Plan, Spec writer, Safety, Safety reviewer, Upkeep, Gardener | `examples/stations/brian/stations` |

Roles, from what exists today:

| Today | Becomes |
|---|---|
| Workers | **Builder**. Its lead is the garden's Tendy. |
| Fixers, Reviewers (one PR station, two sides) | **Fixer** and **Reviewer**, both picking the `pr` tool |
| Backlog | **Plan** and **Spec writer**, picking `tickets` |
| Safety | **Safety**, part of every role, and **Safety reviewer**, the session it starts beside each reviewed Tendy |
| Pantry, Tunnels | The `databases` and `tunnels` tools, which Home holds. No role, and no Tendy runs in their name |
| Upkeep | **Upkeep**: a garden with a keeper and the builders it starts |
| Shells | Not a role. Whether a shell is a run is open (see "Open") |
| Retrospective | Dropped |

## Order of work

As the Rust build ran, one step at a time, owners building in parallel and
neighbours reviewing.

| Step | What | Brian |
|---|---|---|
| 0 | `next/` with its checks wired; the contracts with a fake and a contract suite each; the acceptance scenarios; the cards this file leaves to step 0 | Reviews the SDK (`defineRole`, `defineTool`) before step 1 |
| Tracer | One thin slice with real processes: the person types in the garden shell, the daemon starts a Builder in a garden, its rows come back, and one tool call goes through the runtime | Nothing: run and checked by the agent, with Claude Code and the page, on 14 November |
| 1 | What needs only contracts: state, runtime, registry and loader, admission, gate, turns, programs, link, worktrees, most tools | |
| 2 | Tendies, mail, settings, templates, machines, the shell and its regions, the first roles | |
| 3 | Gardens, boards, listeners, asks, the PR roles | |
| 4 | Comments, boot | The acceptance run on the Mac and the devbox |

## The tracer

One thin slice through every layer, with real processes. It is done when
`next/tests/tracer/tracer.test.ts` passes and it has been run with Claude
Code and the page. Brian's word on 14 November: the agent tests and
verifies, he is not the one who looks. It arms no acceptance scenario: each module here is a thin
slice, and the module's own step finishes it.

**What runs.** Four processes.

| Process | Started as | Lives in |
|---|---|---|
| The daemon | `bun next/apps/daemon/src/main.ts --under <folder> --code <folder> --program <path>` | `next/apps/daemon/src` |
| The helper | by the program, as its MCP server: `bun next/apps/helper/src/main.ts mcp --socket <path>` | `next/apps/helper/src` |
| A program | by the daemon: Claude Code, or the stand-in at `next/tests/tracer/stand-in.ts` that reads the same flags and speaks the same lines | `next/packages/programs/src/claude-code` |
| The app | `vite` on `next/apps/app`, a page in a browser | `next/apps/app`, `next/packages/client` |

`--under` is the only place the daemon writes: its socket is
`<under>/tend.sock`, the app's credential `<under>/credentials/app`, a
Tendy's working folder `<under>/work/<tendy>` and a run's folder
`<under>/runs/<run>`. It refuses a folder inside `~/.config/tend` or the
installed app's support folder. `--code` is a folder of `tools/*.ts` and
`roles/*.ts`, loaded once at start; reloading is the loader's step.

**What the test proves**, against a daemon process on a temporary folder
with the stand-in program:

1. The daemon answers `GET /v1/health`.
2. `tendies.start` of a `builder` under Home answers the new Tendy, and the
   data stream then shows it under Home, wearing `builder`.
3. `tendies.say` "put jam on the shelf" reaches the program. The transcript
   then holds the person's words once, a `shelf.put` tool row that is
   `done`, and the agent's words once. Exactly one run was launched.
4. The tool call was made by the program, through the helper, as that
   Tendy: `tools.call` of `shelf.peek` as the Tendy answers `["jam"]`, and
   a call the role does not pick is refused `denied`.
5. A request with no credential, or another Tendy's, is refused.
6. Stopping the daemon ends the program and the helper, and removes the
   socket.

**The wire of the tracer.** HTTP/1 on the unix socket, as the old daemon
and the Rust port both served it.

| Route | Who | What |
|---|---|---|
| `GET /v1/health` | anyone | `{ "status": "ready", "instance": "<id>" }` |
| `POST /v1/rpc/<procedure>` | the app, or a Tendy for `tools.call` | The body is the procedure's input, decoded by `PROCEDURES`; the answer is its value, status 200 |
| `GET /v1/data/stream` | the app | Lines of JSON, `{ "sequence": n, "data": Data }`, the whole value on every change and once at the start |
| `POST /v1/mcp` | a Tendy | One JSON-RPC message for each POST: `initialize`, `ping`, `tools/list`, `tools/call`; a notification answers 202 |

A request that cannot be served answers `{ "error": { "kind", "why" } }`:
400 for an input that does not decode, 401 for a missing or unknown
credential, 404 for an unknown route or procedure. The credential rides in
`Authorization: Bearer <credential>`. The app's is drawn when the daemon
starts and written to `<under>/credentials/app`, readable by the person
only. A Tendy's is drawn for each run and handed to the helper in
`TEND_TENDY_TOKEN`, never in an argument. An MCP tool is named by its call
with `_` for the dot (`shelf_put`), and the daemon maps it back from its
own listing. A tool call's result is
`{ "content": [{ "type": "text", "text" }], "structuredContent", "isError" }`.

**How Claude Code is launched in the tracer.**
`claude -p --input-format stream-json --output-format stream-json --verbose
--replay-user-messages --append-system-prompt <guidance> --mcp-config <json>
--allowedTools mcp__<server>`, with `--resume <token>` when the run continues
another. The server is named `tend_<16 hex>`, drawn for each launch so it
cannot collide with the person's own, and is marked `alwaysLoad`. It is added
beside the person's own MCP servers, never in place of them (GDN-06). Since the gate's hook landed the launch also carries
`--settings <the PreToolUse hook>` and the flag that skips Claude Code's
own permission prompts: every call that is not one of Tend's own tools
waits on the gate.

**The thin slices**, each under `next/apps/daemon/src/<module>`:

| Module | In the tracer | Left to its step |
|---|---|---|
| `scope` | The daemon's one runtime and its scopes (from `apps/daemon/src/runtime/daemon-runtime.ts`), trimmed to the phases this daemon has | The shutdown budget |
| `serve` | The four routes, the credentials, the decoders at the door | Idempotent calls, the tools-changed stream, forwarding to another machine |
| `registry` | Tools and roles read once from `--code` | Building, reloading, the source journal |
| `runtime` | One call: the role picks it, the supervisors over the Tendy rule, the action runs under its deadline. No supervisor is picked in the tracer | Listeners, published values, the other verbs, runs that are listed and cancelled |
| `tendies` | The roster in memory: the Gardener in Home, and the Tendies started under it | State on disk, ending, moving, the archive |
| `runs` | One run for each Tendy: its record, its credential, its folders, the launch | Replacing a run, resuming, removing left folders |
| `turns` | The program's events become transcript rows in memory; the person's words are delivered | Pages on disk, steering, stalls, compaction, mail |

The app in the tracer is one page: Home's Tendies, a button that starts a
Builder, and the picked Tendy's transcript with a composer. It reads the
view contract's `Data` and nothing else. The garden shell proper, with its
board and regions, is the app's step.

## How `next/` is written

Every builder reads this before its first file.

- **Where things live.** `next/packages/<module>/src` for what more than one
  side shares (the wire, the world, the SDK, the ports, the app's packages),
  `next/apps/daemon/src/<module>` for the daemon's modules,
  `next/tools/<tool>` and `next/roles/<role>` for authored code, and
  `next/tests/acceptance` for the acceptance run. A module's tests sit
  beside its code as `*.test.ts`.
- **A contract is three files.** `index.ts` holds the port: types, and pure
  helpers over them. `fake.ts` holds the fake every later module builds
  against. `contract.ts` exports the suite as a function that takes a
  factory, and the fake and every real adapter run that one suite. A real
  adapter that belongs with its port is `real.ts`.
- **The reference.** The card in `../rust-rewrite/modules.md` and the crate
  under `dioxus/crates/` say what the module does and what it must keep.
  The TypeScript in the old tree is where code is copied from. Both left
  `main` on 20 November 2026 and are read on the branch
  `backup/main-before-gardens`. Where the two
  disagree on a board or a template, the old tree's `garden-*.ts` files win:
  they are the newer ruling.
- **Vocabulary.** A role (the Rust cards say scarf), a tool, a Tendy, a
  garden, a board. `bun run check-next` fails on the old word and on any
  import that leaves `next/`.
- **Plain TypeScript.** `type` aliases with `readonly` fields; a union with a
  `kind` field where Rust has an enum; `T | null` where Rust has `Option`;
  required fields, no optional field with a default. Plain `async`/`await`;
  where dropping a Rust future cancels it, the TypeScript takes an
  `AbortSignal`. No comment that explains the code, no nested ternary, no
  `continue`.
- **IO is injected.** Only a `real.ts` reads the clock, arms a timer, draws
  randomness, reads the environment, touches files, starts a process or
  opens a connection. Everything else takes the world.
- **Tests first, through the interface.** A test asserts what a caller can
  observe and fakes only the world's edge.
- **One commit per kept thing**, with its tests, its subject ending in where
  it came from: `feat(next): the manual clock (from packages/kit/test-support/manual-timers.ts)`.
- **The checks.** `bun test next/<folder>`, `bun run check-types:next`,
  `bun run check-next`.

## What step 0 left to the modules

Step 0 wrote the contracts in `next/packages` (`protocol`, `world`, `tend`,
`programs`, `repo`, `pipe`, `view`) and the acceptance run in
`next/tests/acceptance`. Each builder left out what no contract needed yet.
The module that needs it adds it to the contract, its fake and its suite.

| Module | Left to it |
|---|---|
| `boot` | The configured install file and the launchd label (`world`) |
| `worktrees` | A checkout read on the repository port (`repo`) |
| `models`, program adapters | Model discovery, compaction on request, and the turn events' ask-again, notify, wake and note (`programs`); the tap that records a real program's traffic |
| `models`, `diagnostics` | The health, model and ladder views (`protocol`) |
| `tendies`, the app's shell | The archive as something a board can be opened on; where on a canvas an ask points (`view`) |
| `runtime`, `gardens` | The verbs the SDK's card does not list: a Tendy's own reads, the library, machines and the memory floor (`tend`) |
| `runs`, `state` | Keeping a Tendy's runs: the record is in `programs`, with no decoder and no store yet |
| `isolate` | Built 16 November. The SDK's bench and the daemon's bench map known source to closures; the real isolate is tested alone and through `compose` |
| `helper`, `serve` | A tool call that carries its input through the fake program's MCP server; the scenarios call `tools.call` as the Tendy until then (`programs`, acceptance) |
| `runtime` | The clock on the SDK's bench, so the runtime passes the one-minute limit the fake garden passes (`tend`) |

## Fixes to carry

Upkeep stopped on 2026-11-14 with main at `ecc8518cf5` (alpha.260). Its
keeper listed 84 cases landed since 11 November
(`.local/upkeep-keeper-status.md`). Each is on the module that carries it
below; in step 0 it becomes a test on that module's card. The placing is
from each case's one-line description, so a card may move one.

| Module | Cases it carries |
|---|---|
| `pr` tool, Fixer, Reviewer | R-497 a preview round is a recorded step that holds the merge · R-531, R-532, R-627 a description is edited as a file and a late hand-back never overwrites a newer one · R-541, R-542 a lease holder can decline a write, and the draft is marked ready once it lets go · R-609 a draft leaves draft only after self-review, green CI and no blocker · R-612 a "Preview live" comment reads as passed · R-602, R-613, R-614 who may request reviewers, and Safety's reason shown · R-616 block and unblock know the caller's role · R-568, R-569, R-635 a self-reviewing Fixer has the preview actions, tells the owner what it pushed, and does not push when told not to |
| `messages` tool | R-610 Tend schedules Slack messages itself · R-632 a scheduled send does not skip when a GitHub read is large |
| Builder | R-533 inspect resolves a short id only to a match · R-534 a cancelled Tendy stays cancelled · R-563 a Tendy is not archived as a side effect of freeing its checkout · R-638 a pass does not overrun inside the card redraw · R-666 the Ogidoc tests end every bridge they start · R-554 a garden's Tendy writes "for you" lines the person can act on |
| `databases` tool | R-540 a clear refusal when the checkout has no `node_modules` · R-544 an idle lease is taken back · R-667 asking again after a migration changed builds again · R-671 a request carries one digest and fits the input cap · R-634 any role's Tendy can get a database, not only a Builder |
| Safety, Safety reviewer, `safety-rules` | R-570 the gate sees an approval given in a board comment · R-571, R-640 a reviewer that ends without a verdict, or hit its spend limit, moves to the next step · R-631, R-639, R-670 reviewers ride the core's fallback ladder and never fail open · R-604, R-663 the person sets each step's program, account and model · R-605 a switch only the person flips turns checks off on one machine · R-607 the gate's region shows its real reviewers and whether verdicts arrive · R-615 a program's own subagents are refused and pointed at delegate · R-623 read-only git passes under a saved decision · R-625 git never runs a program from a planted config · R-665 a decision replaces the ones it names, checked against the ticket's project |
| `models`, program adapters | R-535 delegate launches the model it was offered · R-619 a refused model drops one step, and a subscription switch keeps the chosen model · R-670 the ladder moves on a spent budget (any 4xx), a refused key, a missing model and an outage · R-606 one model picker for settings and every role |
| `turns`, `tendies`, `runs` | R-664 a message sent during a turn shows once · R-633 a long session keeps one conversation folder, not one per switch · R-561 a Tendy restarted during an update keeps its brief · R-550, R-557, R-575, R-601 building transcript pages never blocks the main thread · R-637 a Tendy's processes end with it, and new work waits when the CPU is full |
| `listeners`, `mail` | R-535 whoever started a Tendy hears when it goes quiet without reporting, unless it has background work |
| `worktrees` | R-539 one leftover workspace that cannot be deleted does not stop the rest · R-621 a stopped pass leaves no dead handle that fails every later launch |
| `registry` and `loader` | R-536 code waiting on its owner reads as waiting, not as no daemon · R-566 code built through a linked import keeps its name · R-555 stopping a host does not hang |
| `boot`, `diagnostics` | R-551 a daemon stopped while starting exits cleanly · R-603, R-608, R-618, R-620, R-622, R-626, R-630 start-up does not hold the main thread, first runs are spread out, and the watch that reports a freeze costs little · R-675 a failed memory or CPU read never takes the daemon down |
| `machines`, `link` | R-668 the daemon's own settings pass the other machine's service check, and "unreachable" says why · R-669 a machine out of reach for ten minutes shows a banner with the cause and a retry |
| `boards`, `comments`, `asks` | R-537, R-617 board pages have readable tables and step flows · R-545 a question is answered by a board comment on it, and closes when its case moves on |
| App | R-546 comment pins, scrolling and shortcuts · R-549 a board error does not stay forever · R-562 pages render when zoomed out · R-548, R-556, R-558, R-559, R-560 ⌘K ranking, scrolling, focus and history · R-564, R-565 archive search by name or id, a better page, and restore in place |
| Tests | R-553 the program-check test does not wait a minute for a pid that never comes |

Decided on its card in step 0, not here: R-624 (each role's view stylesheet
rebuilt at start-up) stands only if a role still ships its own view sheet.

Recorded by the keeper and not built: R-676, the gate price-checks its
reviewers before the model catalogue has loaded and refuses them all. Here
the price check waits for the catalogue.

Not got to, and parked by Brian "for after Garden work": R-530 monitors that
keep a board page current, R-538 board components from data, R-547
board-only mode, R-611 worktrees Tend handles, R-552 a hosting test flake,
R-543 held for evidence.

Two rules the keeper named to keep whatever the shape: the fallback ladder
is the core's and every role uses it, and Safety's reviewers never use the
base account, refuse a model with no price, and never fail open.

## Ruled on 2026-11-13, after the first version of this file

- **Retrospective is dropped.** Nothing of it is copied.
- **The Rust port is deleted.** `dioxus/` goes with the old tree and nothing
  in `next/` keeps it in step: no generated wire, no drift test, no second
  copy of a rule. Its module map and cards in `../rust-rewrite/` stay as the
  reference until this build's own cards replace them.

## Ruled on 2026-11-14, on the SDK of step 0

Brian read the SDK and ruled these. The SDK in `next/packages/tend` was
rewritten to match, and its three examples show each shape in use:
`testing/fixture-tool.ts` (the `databases` tool), `testing/fixture-role.ts`
(Builder) and `testing/fixture-supervisor.ts` (Safety).

- **Pantry is not a role.** Its work, and Tunnels', is tools that Home
  holds. No Tendy runs code in their name.
- **Home's Tendy wears a role of its own, a special one: the Gardener**
  (`gardener`). Home stays the name of the root garden and of its board.
  Exactly one Tendy is the Gardener, the one with no parent.
- **What a restart replaces is a run.** A run is one launch of a program
  for a Tendy: one process, one folder, one resume token, from start to
  exit (`next/packages/programs/src/run.ts`). The word "session" is not
  used. A run records what it was launched with and how it ended: it
  exited, someone stopped it, or another run replaced it. A Tendy has at
  most one live run, and what was said is the Tendy's, not the run's. A run
  that continues another launches from its token in its folder; a run that
  starts in a folder of its own leaves the old folder to be removed
  (`leftFolders`), which is the rule R-633 was missing. The `runs` module
  owns this and is the only caller of a program's `launch`.
- **One primitive for listening, with no kinds.** A listener is a condition
  and an action, two closures looked at on an interval:
  `{ id, every, when, then }`. `when` answers a value, or nothing. `then`
  runs with that value **on every look while `when` holds**, not only when
  it changes; a listener that wants once-per-change keeps the last value in
  its store. A look is skipped while the last `then` is still running.
  Rules, monitors and Tendies that ran code are all this. A tool and a role
  declare theirs in `listens`.
- **An agent sends a listener as source.** `tend.listen` takes the two
  closures as text, and they run as that Tendy in an isolate, with what
  that Tendy may call and nothing more.
- **A tool publishes values a board reads.** `publishes` names a shape, an
  interval and a read. A board region binds to `<tool>.<name>`, so a
  component follows Tend or the outside world with no agent in the middle.
- **Supervising.** `when` looks at a call and answers what it saw, or
  nothing; `then` allows or refuses (it never asks the person: ruled 15
  November, below). A Tendy never hears from what supervises it. Where
  supervising is declared and what it covers: "Decided on 2026-11-16:
  Safety", below.
- **Every call is `tool.action`.** A role lists the calls it may make by
  that name.
- **The Tendy is the unit on the wire.** Ids are a Tendy's and the
  procedures are `tendies.*`. A garden is what a Tendy has, and starting
  its Tendy creates it (`README.md`, "What a garden is").
- **Stricter type checking in `next/` is right.**
- **The name `Cx` said nothing.** What a call or a listener is handed is
  named `tend`.

## Fixed on 2026-11-14, from the review of the SDK

Brian read the six design questions the review had left to the modules and
said to fix them. Each has one spelling now:

| Was | Is |
|---|---|
| The bench and the daemon each combined supervisors' rulings, and a held call named one ask | `hear` and `weigh` in the `tend` package, used by both; since the ruling of 15 November a ruling is allow or refuse and no call is held on an ask |
| "Acting as a supervisor" was Tend's hand with a role set, checked in three places | A caller is one of three kinds: `tendy`, `supervisor`, `tool` |
| `Verbs` listed the same verbs as `Host` | `Verbs` and its fake are gone |
| `tendies.start` answered its own shape; `home.tendy` was a procedure; `tools.call` named its call `tool` | `tendies.start` answers `Answer` (`done.started`); Home is the Tendy with no parent in `tendies.list` and the data stream; `tools.call` takes `{ call, input }` |
| Turn events were keyed by Tendy | Each event names its run, so a replaced run's late events close only what that run left open |
| A roster entry said `host` | It says `machine`, as the wire does |

## Decided on 2026-11-16: what a garden is

The decisions are in `README.md`, "What a garden is". With them:

- A Builder's own listener starts its Reviewer and its Fixer.
- The Fixer is a role the Builder takes, not a second Tendy.
- A self-review never posts to GitHub. A review of someone else's pull
  request posts only under a setting the person turns on.

Also decided that day, in `README.md`, "How work moves between Tendies":
workflows are made of messages, listeners, roles and results, and
nothing in core decides who receives work.

To build from both:

1. A Tendy's start says where: in its own garden, or beside it in the
   garden it stands in. Code places it; nobody is asked. Home's Tendy
   has nothing to stand beside. **Landed 16 November**: `tend.start`
   and `tend.startOnce` take a required place, `inside` or `beside`.
   A start goes to the machine of the Tendy that made it.
2. A Tendy writes a listener for itself while it runs. **Landed 16
   November**: `tend.listen` and `tend.unlisten` are wired, a written
   listener is kept under its Tendy (`listeners/written/<tendy>/<id>`),
   and its source runs in the isolate (`next/apps/daemon/src/isolate`,
   from `apps/daemon/src/isolate`), reaching only `call`, `mail` to its
   own Tendy and its store. The isolate is a realm in a child process,
   not an OS sandbox.
3. A listener, and a Tendy by a tool call, change that Tendy's own
   role. **Landed 16 November**: `tend.takeRole(role)` and
   `tendy.takeRole` take no Tendy and change the caller's own role
   under the same checks as the person's change. `MadeBy` gained the
   kind `written`, so Safety reviews a call a written listener makes
   as it reviews the Tendy's own. Not working: a Tendy on another
   machine taking a role itself.
4. A Tendy leaves a result that a listener can read. **Landed 16
   November**: `tend.leaveResult(outcome, words)` and
   `tend.resultOf(tendy)`, the actions `tendy.leaveResult` and
   `tendy.result`; a roster entry and a Tendy's line carry
   `result: { outcome, at } | null`; kept on the Tendy's record. The
   view's `Tendy` leaves it out, and the listing between machines does
   not carry it.
5. A listener keeps what it knows per Tendy. **Landed 16 November**: a
   role's declared listener and a written one are handed their Tendy's
   own store; a tool's listener keeps the tool's store.
6. `tend.handOff`, its waiting queue and the refusal that sends mail
   for a role to it leave core. **Landed 16 November**, and `WorkState`'s
   `done` went with item 4.
7. The review loop as the first workflow built from these: a Reviewer
   role, the Builder's listeners, the Fixer taken as a role, a listener
   on GitHub's checks. **Landed 16 November**:
   `next/roles/reviewer`; the Builder's declared listeners `review`
   and `review-back` (`next/roles/builder/index.ts`); the Fixer's
   declared listener `owed` (`next/roles/fixer/index.ts`), which asks
   `pr.owes` for the pull request its own last result names.
   `tendy.startOnce` was added for a start a listener may ask twice,
   and a pull request's facts gained its state. Nothing outside
   `next/roles` knows of the loop. Not built: marking the draft ready
   when its review approves.
   **Rewritten 19 November** on the four pieces the loop showed
   missing: a result has an `id` Tend mints (`ResultId`), so two
   results are told apart by id and never by time;
   `RosterEntry.result` is the whole result, words included, and
   `RosterEntry.turns` counts the turns of work a Tendy has ended
   (a compaction alone does not count); both ride the listing two
   machines exchange. A Tendy's `tendy.result`, `tendy.peers` and
   `tendy.listeners` inside its reach are allowed by Safety's
   built-in rule `reads-in-reach` without the reviewer, unless a
   rule or decision of the person's names the read. The Builder
   reminds a Reviewer on the first look after its turn ended with
   no result. No reading of older kept state was written.
11. A Tendy ends only Tendies inside its own garden (answered later
    that day). **Landed 16 November**: the garden decides, not who
    started it. A Tendy ends any Tendy inside its own garden, however
    deep, and none outside it; one it started beside itself is the
    person's to end.
12. The Fixer's listener marks its draft pull request ready once the
    review approved, trying again every two minutes while a check
    runs; a stacked or ADR pull request stays a draft and the Fixer is
    told once (answered later that day). **Landed 16 November**, as
    the Fixer role's listener `ready`; the Builder keeps the approval
    in the Tendy's own store before it takes the Fixer role.
8. The person names a garden when starting it. A Tendy proposes a name
   for its own garden and the person keeps it or not. **Landed 16
   November**, on one machine: across machines a proposal is refused
   until the one interface is built.
9. Scenario 2 starts the Reviewer beside the Builder. **Landed 16
   November.**
10. `RoleInfo.base`, which nothing reads, goes. **Landed 16 November.**

## Decided on 2026-11-16: machines

The decisions are in `README.md`, "Machines". The code for a second
machine was built to another design (one daemon, Home's, ran and kept
everything for Tendies on the other) and does not fit them: every
entry under "Open" and "as it stands" that speaks of a far Tendy, a
linked daemon or Home's note describes that code, not the design. To
build: one interface for what one Tendy does to another, with one
implementation here and one over the link, designed before any code.

Answered later that day (`README.md`, "Machines", 7 to 11), and what
each means for that design:

- Peers: neither daemon is the one that asks. The link carries calls
  both ways.
- A secret never crosses: each daemon reads its own secret store, and
  a tool that runs on a machine uses that machine's. The settings page
  must say which machine a secret is given on.
- A tool's memory is one per daemon. That is what is built
  (`toolStore`), and with a tool running on its owner's machine it
  needs no change.
- The person's machine is an end of the same interface. Tunnels wait
  on that design.
- To build now, on one machine: a `pr` action that opens a pull
  request, and the Builder's skill pointing at it.

## The one interface between Tendies: proposed 2026-11-16, step 1 of 6 built

From the decisions in `README.md`, "Machines" 1 to 11. Each daemon
owns the Tendies that run on its machine, whole: record, conversation,
board, pages, comments, asks, its garden's settings, its tools' calls
and memory, its listeners, Safety and its reviewer, and the secrets
given there. The daemons are peers.

**The interface is the socket's own table.** The procedures the app
already calls (`next/packages/protocol/src/procedures.ts`) are the one
interface. Nothing new is invented for the link:

1. Each procedure says what it addresses: one Tendy (the input field
   that names it), one machine, or the daemon it is asked of.
2. A daemon answers a procedure about a Tendy it owns. One about a
   Tendy a peer owns it forwards over the link, unchanged, and passes
   the answer back. One router does this for every procedure, in the
   place the socket is served. Today sixteen places in `compose.ts`
   branch on where a Tendy lives.
3. The hand crosses with the call: the person, or the Tendy that made
   it. Today only "the person, yes or no" crosses. A daemon believes
   the hand a peer states: both are the person's machines and the link
   is opened with a credential the person's own daemon minted.
4. What a Tendy's code does to another Tendy goes the same way. Mail
   becomes a procedure like the rest; the sender's daemon keeps a
   letter it could not deliver and sends it when the link is back, as
   the courier does today.
5. The tree spans machines: a Tendy's parent may live on a peer. Each
   daemon lists its own Tendies and keeps the last listing it read
   from each peer, so the tree, `tendy.peers` and names answer with
   the link down, marked as last read.
6. A setting is read up the chain of gardens. Where a garden above
   lives on a peer, the daemon asks that peer and keeps what it last
   read (decided). A secret is never asked for across the link.
7. A Tendy started by a Tendy runs on its starter's machine (decided),
   so that start is always local, with a parent that may be elsewhere.
   A start by the person names its machine and is forwarded there.
8. The app talks to the daemon of the machine the person sits at. That
   daemon joins its own data with each peer's stream. Pages and
   transcripts are read by forwarded procedures when opened.
9. The machine the person sits at is a peer like any other, so a
   procedure addressed to a machine reaches it: a tunnel opens there
   by asking that machine's daemon.
10. With the link down: reads answer what was last read and say so; a
    change to a peer's Tendy is kept and applied when the link is
    back, like mail (ruled 17 November, against the lean of refusing
    it in words, which is what the code does until 2.4.3).

**What goes.** Home's note of what it placed elsewhere; a far Tendy's
tool calls, gate and listeners run at Home; a far Tendy's board,
pages, comments, asks and settings kept at Home; the fourteen
forwarded verbs and the four `…FromHome` calls; `tendies.told`,
`worktrees.push`, `worktrees.squash` and `turns.stop` as link calls of
their own; the rule that only Home may ask; the hand `machine`.

**Step 1, landed 17 November.** Each procedure declares what it
addresses (`Address` in `procedures.ts`: daemon, tendy, machine,
caller, or something kept by its id). `machines/route.ts` wraps the
whole handler array and forwards a procedure about a Tendy a peer
hosts, in the caller's hand. The fourteen verbs' own list is gone;
`tendies.keepName` and `tendies.dropName` are forwarded by the same
rule. A daemon reached over the link answers a forwarded procedure
from its socket's own handlers, as the person or as the Tendy the
frame names. Still to go, and named in one list in `route.ts`: eight
procedures about a Tendy that Home answers from its own stores
(settings, boards, pages, `comments.send`) until step 2, and
`tendies.start`, `tendies.restore` and `tendies.forget`, which keep
their own `…FromHome` link calls until step 5. What step 2 meets: a
Tendy's own `proposeName` and `resultOf` still refuse across machines;
mail still rides the hand `machine`; a linked daemon serves its link
before its socket, so a forwarded call can arrive before the daemon
has finished starting; a forwarded run is not counted by the far
daemon's diagnostics.

**Step 2 in slices, planned 17 November.** A map of the code showed
that every store is already built on both daemons and that a Tendy's
data sits on whichever daemon runs the call that writes it. So the
runtime cannot move before the other daemon can read what it will
then keep, and settings must be readable across the link first. The
app's own `Data` (Tendies with their boards, asks, drawn regions,
pages, threads) is the shape a peer reads.

- 2.1 (landed 17 November) Each daemon serves a listing of its own Tendies, whole lines,
  and follows its peer's, keeping the last read. A linked daemon
  knows Home's Tendies, so a call about one goes up the link by the
  same router, in the caller's hand. A daemon answers a forwarded
  procedure only when it is about a Tendy it hosts. What Home still
  answers from its own stores is sent to Home from a linked daemon's
  socket.
  What it showed: each daemon has a root Tendy of its own named
  "home", so no daemon lists its root and Home's Tendies stand on a
  linked daemon under a parent it does not list (`beside` in
  `machines/joined.ts`). One root across machines is not designed.
  `tendies.start` naming Home's machine on a linked daemon's socket
  is refused in the link's words. With Home gone a write waits a
  ping's wait, 15 s, before it is refused.
- 2.2 (landed 17 November) A garden's settings are kept where its Tendy runs. Reading up
  the chain across the link uses the peer's last-read resolved
  values. A secret is never read across.
  What it showed: the listing carries, for every Tendy a daemon
  hosts and its root, what each setting reads there and where it
  came from; a write pulses the daemon's changes and the peer reads
  the whole listing again, one round trip later, two for a chain
  that crosses twice. A daemon answers a peer nothing about its own
  root (`forPeers` in `route.ts`), so a machine's own settings are
  changed on that machine. `endedAway` in `machines/forward.ts` is
  dead and goes with Home's bookkeeping in step 5. On a linked
  daemon's socket a call about Home's root is answered locally,
  since no roster holds the other's root: part of the one-root
  question.
  Before 2.3: the first slices of Safety in every role (supervising
  declared by a tool, over every role by construction, picks
  deleted, the setting read up the gardens). The gate on a linked
  daemon would otherwise need Home's picks across the link.
- 2.3 The flip, in two parts, so the app never loses a board or an
  ask between them.
  - 2.3a (landed 17 November) What a daemon keeps for its Tendies is shown by its peer.
    The listing is the app's own `Data` for the Tendies a daemon
    hosts: each one's board, and the asks, drawn regions, pages and
    threads that name it. The peer joins them with its own. A
    procedure about a kept ask or thread goes to the daemon that
    hosts the Tendy it belongs to. Nothing moves: Home still keeps
    and runs everything for a Tendy elsewhere, so a linked daemon
    lists nothing new for its own, and Home shows the board it keeps.
    What a tool publishes is not listed: both daemons publish under
    the same names, and joining them is not designed.
    What it showed: `listingOf` in `machines/listings.ts` filters on
    both ends; the router asks `keeps(what, id)`, this daemon first,
    then the peer whose last listing holds the id; ids are random and
    name no daemon. An answered ask leaves the listing, so
    `asks.undo` is not forwarded (it refuses everywhere today). Every
    change on a daemon costs its peer one read of the whole listing
    and one commit if it differs; a listing with one Tendy is 1 to
    2 KB. `farShown` in `compose.ts` is the one place where Home
    still shows a far Tendy's board from its own document.
  - 2.3b (landed 17 November) A daemon runs its own Tendies' tool calls, gate, Safety
    reviewer, listeners and memory, and keeps their boards, pages,
    asks and threads. The kept-at-Home list empties. The calls a
    linked daemon sends up for its Tendies' tools and gate go, with
    the count of what the person said, `turns.stop` and the two
    worktree calls. `tendies.told` is served by both daemons, about
    a Tendy the daemon hosts and never its root; it is called in
    Tend's hand, which no socket procedure runs in, so it enters the
    table with mail in 2.4. Home reads a live Tendy on a linked
    machine as that machine lists it, role and parent included,
    since a Tendy there now changes its own role; Home's note still
    says whether Home placed it and what an archived one was.
  What 2.3b left on the link, checked against the code:
  `tendies.listed` and its frames, `daemon.build`, the four
  `…FromHome`, `tendies.told`, `mail.deliver`, `mail.collect`.
  `machines/calls.ts`, `turns.ts` and `worktree-calls.ts` are gone,
  with `ToHome` and the lists in `route.ts`. What it showed:
  - A far Tendy with no note at Home is on Home's roster when its
    parent chain reaches Home's roster (`joined`): children and
    reviewers started on a linked daemon have no note. A stray is
    now one whose chain reaches nothing, or that Home's note places
    on another machine (`misplacedWhy` in `compose.ts`).
  - A start made by a hosted Tendy beside itself, or a helper beside
    one, is accepted under a parent the peer hosts, listed or not
    (`parentRefusal` in `tendies/index.ts`, the `beside` flag). The
    unlisted case is the peer's root: part of the one-root question.
  - The listing carries each Tendy's whole result, so `resultOf` a
    Tendy on the peer answers from the last listing.
  - `compose.ts` still branches on Home or linked in five places:
    the note's filter on the far list, `joined` against `beside`,
    who links out, who reports strays, and what each serves
    (mail, `daemon.build` and the `…FromHome` calls on a linked
    daemon alone). Steps 2.4 and 5 take them.
  - From a linked daemon, ending a Tendy the peer hosts is refused
    in words until 2.4.
  What a map of the code showed before 2.3b: tool memory splits per
  daemon (the `pr` tool's claims, the pulls cache, filed tickets);
  each daemon reads its own secrets, and the app cannot give one to
  a linked daemon until a procedure can name a machine (step 6);
  the saved Safety decisions were per daemon until Safety's item 5
  made them settings on gardens (landed 17 November);
  a helper beside a Tendy whose parent is on the peer needed the
  peer's listed entries as `elsewhere` (since 18 November a helper
  stands under its Tendy, which its own daemon hosts); listeners are built on Home
  alone and walk the joined roster.
- 2.4 Mail is a procedure like the rest. A Tendy's hand is believed
  only from the daemon that hosts that Tendy; the rule is written
  with the first forwarded procedure that runs as a Tendy. In four
  parts, planned 17 November from a map of the code:
  - 2.4.1 (landed 17 November) The table gets a third door beside the app's and a Tendy's
    own program's: a daemon's runtime, acting in a Tendy's hand or
    Tend's. A name has one handler per door. Tend's hand is stated
    on a frame and arrives as Tend's. A call from a peer runs at the
    app's door in the person's hand and at the runtime's door in a
    Tendy's or Tend's. A Tendy's hand stated by a peer is refused
    when that Tendy is hosted here or listed by another machine; one
    nobody else claims is believed, so a listing that lags a start
    refuses nothing. `tendies.told` enters the table and
    `machines/told.ts` goes. `tendies.end` gains a runtime handler,
    so a Tendy ends one inside its garden on the peer, either way,
    and a garden is judged over the joined roster.
    As built: `Caller` gains `{ kind: "runtime", hand }`, `doorOf`
    in `serve/index.ts` finds a handler by name and door, the rule
    for a peer's Tendy hand is `unbelieved` in `machines/far.ts`,
    and the runtime's ports call `asked(name, input, hand)` in
    `compose.ts`. `tendies.endFromHome` stays for the one start that
    could not be noted. Not reachable in a test: a Tendy on a linked
    machine ending one at Home inside its garden, since nothing puts
    a Tendy at Home under one elsewhere.
  - 2.4.2 The listing names its daemon's root. A linked daemon's
    roster holds Home's root, so Home's Tendies there stand under a
    known parent, a procedure about Home's root goes to Home, and a
    setting is read up to it. The app's data is unchanged: one root
    across machines stays open. A daemon answers a peer about its
    own root only in a Tendy's hand. **Landed 17 November.**
    As built: `FarListing.root` is the root's line without its
    board, kept only when it names the lister's machine and has no
    parent; `Listed.roots()`; the one place the roster holds what
    the app's data does not is `onRosterNotInData` in `compose.ts`.
    The walk up the gardens already met Home's root and answered it
    from the listing. What it showed: on a linked daemon the name
    "home" now names two Tendies, so a lookup by that name answers
    both (by id it works); `resultOf` Home's root asked there is
    still answered as unknown; mail in Tend's hand to a peer's root
    will be refused by `forPeers`, which 2.4.3 has to rule on.
    With it, two fixes from the security review of 2.4.1: the
    roster drops an entry the peer lists under an id it holds
    (`elsewhere` in `tendies/index.ts`), and `RunsOn` answers every
    machine that claims a Tendy, a peer's root included, so a hand
    is refused when any machine but the sender lists it.
  - 2.4.3 `mail.deliver` enters the table at the runtime's door,
    addressed to the recipient, in the sender's hand. Each daemon
    forwards over its link, keeps what it could not deliver and
    sends it when the link is back; `mail.collect` and Home's
    courier go.
    Since item 10 was ruled, keeping is the router's and not mail's:
    one list per daemon of the calls its link could not carry, each
    with its procedure, input, hand, machine and the time it was
    made, asked again in order through the same routed handler when
    the link connects, when the daemon starts and on a timer. Each
    entry of the table declares what a link that gives no answer
    means: refused, or kept with the answer the caller gets
    meanwhile. In this slice `mail.deliver` alone is kept; mail has
    no outbox of its own. A kept call refused when it is asked again
    is told to whoever made it. A kept call must be safe to deliver
    twice, which mail is by its key. **Landed 17 November.**
    As built: each entry of `PROCEDURES` has `silent`, refused or
    kept with the answer meanwhile; `machines/waiting.ts` keeps the
    list in the state document part `machines/waiting` and asks
    again on connect, on start and every `ASK_AGAIN_MS`;
    `keptOrTried` and `askedAgain` in `machines/route.ts`; a call is
    kept without being sent when the link is not connected or calls
    already wait for that machine, and kept after a send only when
    the link gave no answer (unreachable, signed out, deadline);
    `compose.ts` hands the router a teller per kept procedure, and
    mail's is `untold`. The receipt is the receiving daemon's alone.
    What it showed: every letter now has a key, so every letter
    writes a receipt holding its body, never trimmed; the list has
    no limit; on a linked daemon mail to a Tendy at Home not yet
    listed is refused as unknown where the courier queued it; mail
    in Tend's hand to a peer's root is refused by the root rule, and
    only `tools/pr/landing.ts` could send such mail.
  - 2.4.4 The hand kind `machine` is deleted from the protocol, the
    view and the app. **Landed 17 November.** As built: `Hand` is
    the person, a Tendy or Tend; a call frame's `by` is read after
    the frame (`heardIn` in `link/index.ts`), so one in no hand or
    in a hand that does not read is answered `failed` in words;
    `callerOf` is total; a call of the link's own hears the stated
    hand. With it, from the security review of 2.4.3: `mail.deliver`
    carries no sender words, the delivering daemon writes them from
    the hand. What `compose.ts` still branches on, Home or linked:
    `farLive` (Home's note), `joinedOf`, the strays report, what a
    linked daemon alone serves (`daemon.build`, the four
    `…FromHome`), and the refusal to start with no link to Home.
  - 2.4.5 A call asked twice is applied once, by the router. A
    call's id is its caller's: the router mints one per call it
    forwards, keeps it with a waiting call and asks again under it.
    The receiving daemon remembers, per sending machine and through
    a restart, the last 256 ids of kept procedures it applied, each
    with its answer, and answers one it sees again without running
    it. Mail's key is the caller's own again, with a receipt only
    when there is one, so a letter no longer writes a receipt by
    default. **Landed 17 November.**
    As built: `Link.request(id, by, procedure, input, signal)` and
    `Served.call(id, by, procedure, input, signal, from)`; nothing in
    the link mints an id, and the router, the listing, the build
    check and the `…FromHome` calls each pass one from the injected
    ids. `keptOrTried` in `machines/route.ts` mints a kept call's id
    once, `Waiting` holds it and `askedAgain` sends under it.
    `machines/applied.ts`: `once(from, id, signal, run)`, called by
    `farServed` for an entry that says kept, after the door and the
    hand are judged. One remembered call is one small file,
    `<under>/applied/<sending machine>/<n>.json` holding the id and
    the answer, written before the call is answered; past 256 the
    oldest file is removed. A call running under an id that arrives
    again is joined. A refusal the handler gave is an answer and is
    remembered; a failure before the run is not. A waiting list that
    does not read is reported and the daemon starts with none, where
    it refused to start before. With it: a request on a link under
    an id that link has not answered yet is thrown back, since the
    first would never have been answered.
    What it showed: a run cut by a cancel or by its daemon stopping
    is not remembered, so a handler that finished all the same runs
    again when the call is asked again, as one cut by a crash
    between the run and the write does; applied once holds across a
    lost answer and a restart, not across those. A call that never
    returns on the other machine now holds that machine's queue,
    since every ask again joins it: dropping a call (2.4.6) has to
    stop the one being asked. The 256 are shared by every kept
    procedure of a sending machine.
    Closed 19 November, with nothing new on the wire: "began" is
    written before the run and the answer after, so an id that began
    and has no answer (a cancel, a stop, a crash between the run and
    the write) is refused in one sentence naming the machine and is
    never run again; an ask again while the first run is still going
    waits for it. That is at most once, and said; exactly once would
    need every kept handler to write its mark in its own commit and
    is not built. Beside it: the runtime keeps each tool's `ended`
    hook that did not finish (`endings/unfinished`, at most 256) and
    runs it again when a link connects, at start and on the waiting
    list's period, which is what closes a tunnel left up by a Tendy
    that ended while the link was down; and the time a link was last
    heard is kept (`machines/heard`) and dropped with the machine.
    The state writer now writes what was asked before it let go:
    at stop it waited for its queue and refused what was in it.
    Closed 19 November, the last two: a call frame and a listing
    carry `listed: { instance, revision }` (the sender's daemon and
    its change count), and the far end judges a call only once the
    listing it keeps of the sender has reached that pair, waiting at
    most 10 s and then refusing in words with nothing done; a
    machine's own procedures never wait. One form on the wire: an
    unstamped frame or listing does not decode.
  - 2.4.6 Every procedure that changes something is kept while the
    link is down (item 10), and the person sees what waits. In three
    parts: (a) the envelope says a call waits, `{ kind: "waits", id,
    machine }` beside read and refused, an entry of the table says
    only kept or refused, and the app reads every answer through one
    helper; (b) the eighteen procedures are kept, a call refused when
    it lands late stays on the list for the person or is told to the
    Tendy that made it, the app's data lists what waits, a procedure
    drops one and stops it if it is being asked, and the list has a
    limit; (c) the app shows what waits. **(a) landed 17 November.**
    As built: `Read` in `serve/index.ts` has `{ kind: "waits", id,
    machine }`, the router's alone (`kept` in `machines/route.ts`);
    `Silent` is the word `refused` or `kept`, and `meanwhile` is
    gone; on the socket it is status 202 with `{ waits: { id,
    machine } }`; the client answers a marked `Waits` beside
    `Refused` (`Called<N>`); `apps/app/src/outcome.ts` is the one
    place the app reads an answer (`outcomeOf`, `noticeOf`,
    `waitsForOf`), in place of four copies of `refusalOf`; mail
    turns the outcome into `queued` for its sender in the words it
    had, and `compose.ts` does the same for `tendies.end` at the
    runtime's door (reached by no test until (b) keeps it). A peer
    that answered `waits` over the link is not believed (`readOf`).
    What it showed: a comment or an answer to an ask that waits is
    shown on the app's "refused, try again" line, the only surface
    it has for "not sent yet"; (c) gives it one.
    **(b) landed 17 November.** As built: fifteen entries say kept
    (`KEPT_NAMES`): `tendies.say`, `end`, `takeRole`, `rename`,
    `adopt`, `pin`, `unpin`, `settings.write`, `boards.propose`,
    `boards.drop`, `asks.answer`, `comments.send`, `reply`,
    `resolve`, `mail.deliver`. `tendies.keepName`, `dropName`,
    `boards.discard` and `boards.lock` say refused: their input
    names nothing of what they judge, so asked again later they
    would land on a name or proposals the person never saw. Every
    kept one opens at the app's door, `tendies.end` also at the
    runtime's and `mail.deliver` only there, so the hand names the
    door and the list keeps the hand. `Waiting` in
    `machines/waiting.ts` holds `about` (the `Address` of its input)
    and `refused`; `Data.waiting` is that without the input
    (`WaitingCall`). One rule in `settled`: refused late in the
    person's hand it stays on the list marked with why, is not asked
    again and holds nothing; in a Tendy's hand it is told as mail
    from Tend under the key `refused-<id>`; in Tend's it is
    reported. `Tellers` and mail's `untold` are gone. `waiting.drop`
    addresses the daemon at the app's door; a drop of the call being
    asked aborts that ask, the link cancels it at the other end and
    the drain goes on. `keep` answers `full` at 256 per machine and
    the router refuses in words.
    What it showed: the daemon that receives remembers every
    forwarded call of the fifteen, so its 256 per sending machine
    turn over faster; `refusedAs("boards.drawn", …)` reads a machine
    refusal as an answer (a read, pinned in the route test, not
    fixed); an entry about an ask or a thread does not name its
    Tendy, the app joins through `asks` and `threads`.
    **(c) landed 17 November; step 2 is built.** As built: what the
    app shows of a call that waits is read from `Data.waiting`,
    never remembered from the answer. `packages/view/src/waiting.ts`
    is the one place that words a kept procedure for a person;
    `fill.ts` gives `AsksView.waiting` (the lines of "Needs you",
    scoped as asks are, a call whose Tendy the data does not know at
    Home), `AskView.waitsFor` and `TendyRowView.waiting`; the act
    `dropWaiting` calls `waiting.drop`. No new region, component or
    source. A surface that holds typed words (queued words in a
    conversation, drafts on a page of comments) shows them while a
    matching entry waits and lets them go with the first frame that
    has none. What it showed: without the call's input the app
    cannot say the new name, the role, or which way a resolve went;
    a comment send refused late and tried again is matched by its
    Tendy, so an old refused entry still listed can flip the line
    back to refused; a board change to Home's own board is addressed
    to the daemon and is listed at Home only. As leaned before each
    brief:
    - What says "it waits" is the envelope, not each answer: a third
      outcome beside read and refused, since only an `Answer` can
      say queued and `Stopping`, `Proposed`, `BoardChanged`,
      `Answered` and `Done` cannot. Thirteen places in the app
      handle an outcome today, with four copies of one helper; they
      become one.
    - Kept: as built, above. Not kept, refused in words:
      `tendies.stop` and `resume` (they act on the turn that runs
      now), `tendies.startOver` (it would wipe a conversation that
      carried on), the four that judge what is proposed then, and
      `tendies.start`, `restore`, `forget` until step 5 moves them
      off their `…FromHome` calls.
    - The app's data lists what waits on this daemon, each with what
      it is, for which machine and since when; one procedure drops
      one. A change refused when it lands late stays in that list,
      marked refused with why, until the person drops it.
    - A limit on the list.

**Order.** (1) Each procedure declares what it addresses, the hand
crosses, and one router forwards: the fourteen verbs collapse into
it. (2) A daemon that is not Home runs
its own runtime, gate, tools, listeners and Safety, and keeps its own
board, pages, comments, asks and settings. (3) Listings and data join
both ways, and the app works against either daemon. (4) Settings read
up the gardens across the link, with the last-read copy. (5) Home's
note and what it kept for far Tendies are deleted. (6) Procedures
addressed to a machine, and tunnels on the person's machine.

**Step 3, first part, landed 17 November: one root across machines.**
From "Machines" 7 ("Home on the devbox" only means the root Tendy
runs there): the tree has one root, the Tendy with no parent, and it
runs on one machine. As built:

- Until 19 November `openTendies` took `hostsRoot` (bound from `here`
  in `compose.ts`) and a daemon with the flag made the root by
  itself; see "Landed 19 November" below for what replaced it. The
  roster is the one owner of which Tendy is the root: `Tendies.root(): TendyId |
  null`, its own, else the parentless one it is told runs elsewhere,
  else none. Settings, boards, listeners, the router and the peers'
  refusals take `root: () => TendyId | null` and read it at use.
- `FarListing.root`, `FarRoot` and `Listed.roots()` are gone: the
  root is in `live` with its board. A daemon that hosts the root
  drops and reports a parentless Tendy a peer lists.
- One join, `joined(root, here, far)` in `machines/joined.ts`: a
  Tendy is on the joined roster, in the lines and in `Data` when its
  chain of parents reaches the root. `beside` is gone, and the report
  of a listed Tendy that is not shown runs on both daemons.
- `Addressing = Address | { kind: "root" }` in `procedures.ts`: a
  board procedure whose `board` is `{kind:"home"}` addresses the
  root. `addressOf` in `machines/route.ts` resolves it to the root's
  id before anything else reads the address, so `Address`, the
  `about` of a waiting call and the peers' refusals never see it.
  With no root heard the call is refused as unknown, in words.
- Until 19 November `aboutRefusal` refused `settings.write` about
  the root from a peer. That refusal is gone (below).
- In settings the top of the chain is the root, asked at use; secrets
  stay the daemon's own; `settings.list` on a daemon that does not
  host the root answers the root's values from the listing and its
  own secrets. A secret is the one thing still declared for Home
  alone; `machines.linked` is each daemon's own since 19 November.

**Landed 19 November: where Home runs is a choice.** From the
ruling of 18 November (Home's Tendy runs on the machine picked; the
machine the person sits at keeps a small daemon for the window; the
two are peers):

- Opening a daemon never makes a root, and no flag says who hosts
  it. A daemon hosts the root when its roster holds the parentless
  Tendy (`Tendies.homeOn(): string | null`). Kept state with a root
  is a root's host; kept state without one hosts none. Listings read
  the roster at each read, so a daemon that holds a root reports and
  drops a parentless Tendy a peer lists.
- `tendies.startHome` takes `{ machine }`, is addressed to a machine
  as `tendies.start` is, and is for the person's hand alone. The
  roster makes the root inside its own turn, so two starts at once
  make one. A daemon that already knows a root refuses before any
  routing: "Home already runs on X. Moving it to another machine is
  not built."
- `machines.linked` is the daemon's own, in its `settings/machine`
  part: read and written with no root known (`settings.listHere`,
  `settings.writeHere`, never forwarded), never in a listing. A
  value kept the old way in Home's settings is ignored; nothing is
  installed anywhere, so no conversion is written.
- A daemon answers `settings.write` about its root from a peer in
  the hand the peer states. A secret still never crosses and is
  never read for a peer.
- In code the daemon the person sits at is the dialing one:
  `here.kind` is `"dialing"` or `"linked"`, `DIALING_MACHINE` names
  its id. "Home" means only the root and where it runs.
- The app: with no root in the data, the dialing daemon's page asks
  "Where should Home run?" (`first-page.tsx`, decided by
  `homeKnownOf` in the view) with this machine and each linked one.
- Tests get their root the way a person does: one helper per harness
  (`rootOf` on the runtime bench, `homeStarted` in the compose
  tests, the acceptance harness and the tracers).

Closed 19 November: with three machines the dialing daemon's
listing relays the root's line and its garden settings
(`FarListing.relayed`) to every linked daemon but the root's own,
so a linked daemon that does not hold the root refuses a second
one, places a start under it, shows the tree and reads settings up
to it. Calls are not relayed: one about a Tendy on a machine a
daemon has no link to is refused in words. Moving Home and a second
root are not built.

**Landed 19 November: the set-up flow, on that same first page.**

- `machines.hosts` is answered by the dialing daemon only, for the
  app's credential, never forwarded: the host aliases in
  `~/.ssh/config` and the files it includes, read through
  `world.files` with `HOME` from `world.env` when asked and never
  at start. Only aliases the machine-name rule and `hostRefusal`
  accept leave the read. Bounds: 256 KB a file, includes 8 deep,
  32 files, 64 hosts, each with a sentence.
- `machines.programs` is addressed to a machine as `tendies.start`
  is: for each adapter kind, the path of its command on the
  daemon's launch `PATH`, or missing. Each adapter says its command
  name beside its kind (`next/packages/programs/src/adapters.ts`);
  nothing else types a program's name. No process is started.
- A link's start has one more stage, `asking`, while the machine is
  asked what it runs.
- The page is steps over plain data: `setUpOf` in the view decides
  the rows, the chosen row's press (start, connect or wait) and the
  programs step; `first-page.tsx` draws it and makes the calls.
  Connecting writes the chosen host into `machines.linked` with
  `settings.writeHere`; nothing links by itself. The page stays
  through the programs step in the window that showed it; a reload
  goes to the board.

**Landed 19 November: a window of its own, the launch agent, the
install command.**

- The window is a Tauri 2 shell for the Mac at `next/native/shell`
  ("Tend Gardens", `dev.tend.gardens`). It opens no port. The page
  reaches the daemon through five commands (`window.rs`):
  `daemon_call` (`POST /v1/rpc/<name>`; a name that is not a plain
  name is refused before anything is sent), `daemon_stream`
  (`GET /v1/data/stream` and a Tendy's live line, each line handed
  to the page, then how it ended; a line over 64 MiB ends it in
  words), `daemon_stream_stop`, `open_outside` (http, https and
  mailto only) and `own_window` (a second native window on a tab's
  address, titled by the tab). `door.rs` speaks HTTP over the
  daemon's unix socket and reads the app's credential again for
  every request; the page never holds it.
- The client has a third adapter, `bridgeClient` over an injected
  bridge (`next/packages/client/src/bridge.ts`), passing the shared
  client contract beside `real` and `fake`. `main.tsx` stays the
  one composition root: `bindingsOf(shell | null, browser, said)` in
  `shell-bridge.ts` answers the client, the link opener and the
  board windows once, the shell's or the browser's. The only Tauri
  import is `next/apps/desktop/src/shell.ts`. Opening a board
  window answers a refusal as a promise, so the shell's refusal
  reaches the page.
- Where the daemon is, is said once, in
  `next/packages/world/src/install.ts`. The pack writes it into the
  app as `Resources/place.json` (data folder relative to the home
  folder, socket, credential) and the shell spells none of it. The
  socket has one name, `daemon.sock`. Started with `--under
  <folder>` the shell uses that folder and a page data store of its
  own.
- `bun run build:next` builds the page (`build:next-app`, into
  `.cache/next-app`) and makes `Tend Gardens.app` beside the two
  programs: the window, the Mac's `tend-daemon`, the code folder,
  the Linux archive and `place.json`, signed ad hoc
  (`next/apps/pack/src/app.ts`).
- `next/apps/install` is the install as a module over the injected
  world: `install` refuses off an Apple silicon Mac, with no packed
  build of the checkout's head, while `tend-gardens` runs, and over
  a folder in Applications that is not this app; boots out
  `gui/<uid>/dev.tend.daemon` and waits until launchd has let it go
  (killed after 5 s, given up 5 s later); copies the app to a name
  beside its place and renames it in; writes the launch agent
  (`RunAtLoad`, `KeepAlive`, its output in
  `~/Library/Logs/dev.tend/`); bootstraps it; and waits up to 30 s
  for `/v1/health` to answer with the packed build's name, else
  fails with the end of the log. `remove` stops and removes the
  agent and the app and keeps the data. The shell never writes the
  agent. Run only on a fake world and under a scratch home.
- Not built: updates, desktop notifications, the phone.

What it showed (and since 19 November holds on every daemon until
Home is started): a second machine that has never heard from Home has
no root, so its data is empty, `settings.list` answers nothing and a
secret cannot be given there until Home has connected once; a Tendy
whose chain does not reach the root is left out on either daemon, its
own included. Still different between the two sockets: `published`
and `waiting` (each daemon's own), `tendies.archived` and
`tendies.start`, `restore` and `forget` (Home's note, step 5),
`machines.links` and `machines.press` (step 6), `asks.list` (served
from the daemon's own asks; the app reads `Data.asks`).

**Step 5, landed 17 November: started, restored and forgotten through
the one router; Home keeps no note.** As built:

- The router forwards a procedure addressed to a machine
  (`machineTarget` in `machines/route.ts`): this machine is here, a
  machine this daemon reaches goes over the link in the caller's
  hand, any other is refused as unknown with the closest names. A
  peer is answered a machine-addressed procedure only when it names
  this machine. An address says where a call runs, so
  `machines.press` is addressed to the daemon asked.
- `tendies.start`, `restore` and `forget` are plain handlers in the
  table. `STARTED_FROM_HOME` is gone. For an ended Tendy the router
  sends `restore` and `forget` (`TO_THE_ARCHIVE`) to the machine that
  keeps it and refuses everything else as ended.
- The roster that runs the Tendy judges the start with the caller's
  hand and computes the place (`placeIn` over `settings.read`, which
  crosses the link). The person starts under any live Tendy on the
  joined roster; a Tendy's and a helper's rules are as they were.
  `Asked.home`, `startFromHome`, `restoreFromHome`, `sentPlace`,
  `prepare` and the `place` codec are gone.
- `placedUnder` keeps a parent that is live elsewhere
  (`elsewhere()`), refuses one that ended elsewhere
  (`TendiesOptions.endedElsewhere`), and falls to the root otherwise.
- `FarArchived = ArchivedLine`; `tendies.archived` is the daemon's
  own and its peer's, on both.
- Deleted: `machines/forward.ts`, `machines/placed.ts`, their tests,
  `misplacedWhy`, `noting`, `heldAs`, `settling`, `endedAway`, the
  four `…FromHome` link calls. `Host` lives in `route.ts`.
  `Machines.reaches()` names the machines a daemon has a link to.
- Left in `compose.ts` that asks whether this daemon is Home: whether
  it hosts the root, the build call a linked daemon serves, and the
  refusal of a linked daemon to start with no link socket.

What it showed: the daemon that judges a start reads the other's
last listing, so a call sent right after a change on the sending
machine is judged one listing behind (a start after a setting write:
"not chosen"; a start right after linking: the root unknown; a
restore after its parent ended: restored under a parent still listed
live). The tests wait for the listing where they met it. Not built,
and not planned unless ruled: every request and answer on the link
carries its sender's change sequence (`Pulse.sequence()`), a listing
carries the sequence it was computed at, and a daemon runs a peer's
call, and returns a peer's answer, once the listing it holds from
that peer is at least that far, or a read of it fails, or the link is
not connected. Across machines only the person's calls through the
app are made today, and the app follows `Data`, so only tests meet
the window. The state document does not refuse a part it
does not know, so an old note would sit unread; none exists. One
test of the calls that wait hung once under a full run and never
again; cause not found.

**The app names the machines, landed 17 November.** `Data.machines`
is `readonly MachineEntry[]`: this daemon's machine first
(`here`), then each machine it has a link to (`connected`, or
`notConnected` with `lastConnected: At | null`). The codec is in
`protocol/src/machines.ts`. `machines/heard.ts` (`heardOver`) reads
one link and touches the data's pulse only when the link goes from
connected to not or back, so nothing wakes per ping or per listing
and the two daemons cannot loop. The time is kept in memory, not
across a restart. The view words a machine in one place
(`machineWords`: the root's machine is "Home's machine"), and
`heardWords`, `machineChoices` and `homeSettingsWords` in `fill.ts`
give the row, the header, the floating Tendy, the dialog and the
settings page their words. The start sends the machine chosen.
Left of step 4: a tool that reads a setting gets no mark that it is
last read.

**Step 6, landed 17 November: a tool runs its own action on a machine
it names.** `tend.onMachine(machine, call, input)` in the SDK asks
one new procedure, `tools.run` (`{ machine, call, input }`, addressed
to the machine, never kept), through the router: this machine runs it
here, a linked one is sent it, any other is refused as unknown, and
with the link down it is refused in the link's words. Only the
runtime asks it, in Tend's hand; the app's socket, a Tendy's
credential and a peer in any other hand are refused. The daemon that
answers runs the action in the tool's own hand (`toolHand`) over the
root's garden, with its own world, tool memory, settings and
secrets, and does not judge it again. `Opening.tool` says whose code
holds a `tend`, so the SDK refuses another tool's action before
anything crosses.

The tunnels tool is the first user. `tunnel`, `closeTunnel` and
`list` each run an inner action (`openHere`, `closeHere`,
`listHere`) on the machine of the roster entry with no parent; the
opener crosses in the input. `ended` lists what is up there and
closes what the ended Tendy opened. The runtime now runs a tool's
`ended` only on the daemon of the machine the Tendy ran on
(`RuntimeOptions.machine`); it used to run on every daemon that saw
the Tendy leave the joined roster.

Calls made, open to overrule: the machine the person sits at was
taken to be the root's machine (until 19 November, when the root's
machine became the person's choice and tunnels open on it); a secret is given on its own machine
and nothing is built to give one across the link; `machines.links`
and `machines.press` stay Home's alone, since a link is opened from
Home's side. Left open: tunnels a Tendy opened stay up when it ends
with the link down, and nothing closes them later.

## Decided on 2026-11-16: Safety

The decisions are in `README.md`, "Safety". Safety as built is a role
with `supervises`, picked on a garden and covering every Tendy inside
it; the Gardener names it, so Home picks it at first boot. That is
the shape the decisions replace. Read from his words, to build:

Landed 17 November: items 1 and 2 without the deletion of picks, and
item 4's setting read up the chain. `defineTool` has a required
`supervises`: null, or `{ covers: "owner" | "garden", supervisors,
helpers }`. `supervisorsOver(roster, tools, tendy)` in
`packages/tend/src/ports.ts` gives every supervising tool once with
the Tendy as owner, and once more per garden above for one that covers
a garden. A supervisor's caller names its tool and owner; its store is
the tool's. The registry's `supervising()` is what the runtime reads,
so no role can leave a tool out. `roles/safety` is deleted; its rules
are `tools/safety-rules/judging.ts`. Then, the same day, picks deleted:
`tendies.supervise`, the `supervisors` field on records, lines,
Home's note and the listing, `TendyHosting.supervised` and
`forward.ts`'s `supervisedBy` are gone. A record or note written
before still reads, with the field dropped (`withoutPicks` in
`tendies/index.ts`, and the same in `machines/placed.ts`).
Item 3 (the reviewer on its Tendy's machine) landed with step 2.3b of
the one interface.

Item 5 landed 17 November. A control kind `list` (`{ kind: "list",
titledBy }`) holds a JSON array on a garden; read at a garden it is
that garden's items, then each garden's above, then the default's
(`grown` in `settings/index.ts`); the walk stops at the first garden
the daemon does not host and takes the peer's joined items.
`ListedSetting.items` and `GardenValue.items` carry each item with
where it was chosen. `safety-rules.decisions` is such a list and
`safety-rules.rules` a `json` setting whose default has every tier
empty; a decision is `{ says, grants, role, until }` and covers a
call when it is in force and its role is null or the caller's.
`save`, `remove`, `scope`, `replaces`, the store's `decisions` key
and `safety-rules.rulesFile` are gone. `HOME` is still read: it
expands `~/` in patterns and paths. Not built: a refusal that names
the garden a bad value was chosen on (a tool's `tend.setting` gets
the value without its origin); a listing kept before this slice has
no `items` and is not read until the link next reads.

Its follow-up landed 18 November. `SettingDecl.refuses` (required; a
pure function from the whole value a garden would hold to a
refusal's words or null; the SDK's `refusesNothing` for a
declaration with nothing to check) is asked by `settings.write` on
the daemon that hosts the garden, after the control's own check and
never for a clear. `defineTool` and `defineRole` refuse a
declaration whose default its own `refuses` refuses. The `list`
control gains `starts`, what a new item starts as. Safety's rules
use `decodeRules` and its decisions `decisionOf`, the same readers
judging uses, so what is refused at a write is what judging would
skip or refuse. `repositoryRefusal` and the linked machines' check
stay in `compose.ts`: both need more than the value.

Item 8 landed 18 November. `startHelper` in `runtime/index.ts` is
given the supervisor's `owner` where it was given its `garden`, so a
helper's parent is the Tendy it helps; the key that starts one once
is scoped to that Tendy. No field names whom a helper helps. The
roster already ended a Tendy's helpers with it and refused Tendies
under a helper. In the view a row has `started` (children that are
not helpers) and `helpers`; the `tendies` and `conversation` sources
list what the owner started. In the app `regions/lines.ts` owns the
fold rule, the lines and the keyboard steps for every list of lines
(`gardenLines`, `startedLines`, `withHelpers`, `shownOf`, `stepOf`),
and `LineTree` in `regions.tsx` draws them; folds stay in
`ListingKept`. Left as it was: the roster's branch that lets a
helper start under a Tendy another machine hosts, which a tool that
covers a whole garden could still reach.

1. Supervising is declared by a tool: `supervises` leaves the role's
   declaration and `supervisedBy` goes. The `when` and `then` pair, and
   `hear` and `weigh`, stay as they are.
2. Every role holds the Safety tool, put there by the registry and not
   by the role's own list, so a role's code cannot leave it out. A
   garden's picks and `tendies.supervise` go: nothing picks Safety.
3. The reviewer stays a separate Tendy in the Safety reviewer role,
   started beside the Tendy whose call it reviews, on that Tendy's
   machine. Today it starts at Home for a Tendy on another machine.
   (Since 18 November it is started under that Tendy: see "Item 8
   landed" below.)
4. One setting turns Safety down, read up the chain of gardens, with
   one row on the settings page (`gate.safety` is this already). A
   Tendy on another machine keeps the value it last read and uses it
   while the link is down.
5. The person's saved decisions and the shared rules file become
   settings on gardens, inherited downwards. Landed 17 November:
   see "Item 5 landed" below.
6. Others that fit the same concept and are not asked for now: one
   that keeps a Tendy on its goal, a lead that decides on the person's
   behalf, Upkeep's transcript watchers.

Answered later that day: a supervising tool says what it covers, its
owner alone or its owner's whole garden. Safety says its owner alone.

## Ruled on 2026-11-15

Brian's answers to what "Open" held, in his words where quoted.

- **A supervisor never asks the person.** "supervisors never ask, and goal
  4 is rewritten around the reviewer's verdict." It replaced "`then`
  allows, refuses, or asks the person": a supervisor allows or
  refuses, and what its rules cannot settle goes to its reviewer. Goal 4
  of the acceptance run is rewritten and `admit-gate-call` is armed on
  it. Built: a supervisor's ruling is allow or refuse in the SDK's types,
  so a rule that asks does not compile; the bench and the daemon hold no
  ask of a supervisor's.
- **Who judges a listener's calls.** "every listener should not go to
  home. Each tendy should handle its own listeners." A listener "is a
  generalization of a monitor, works just like one", and on a tool five
  Builders pick: "They are not aware of each other ... if 5 different
  agent ask for the same thing, yeah, it must run 5 times and the
  results will be given to the 5 agents." So a listener is one Tendy's
  own, as a Worker's monitor is in the old tree
  (`examples/stations/brian/docs/worker-monitors.md`): it adds a clock
  and no reach, runs as its Tendy, is judged as its Tendy's own call,
  and what it finds goes to that Tendy alone. "If it fails, it reports
  to that agent": told once when a listener starts failing, and not
  again until it has worked and fails again (that last rule is the
  builder's lean, not his words). Each run is told which Tendy it is
  for; nothing is shared or deduplicated between Tendies. Built on 15
  November.
- **Who proposes a board change.** "a Tendy proposes for its own board
  through a tool action, and you lock." Built on 16 November (see "A
  Tendy proposes a change to its own board" under step 3).
- **Delete leaves the commits a Tendy archived on the remote.** "leave
  them." As built.
- **An ended Tendy is kept until the person deletes it**, with Restore
  and no window. "agreed." As built.

## Step 1 as it stands

Updated 14 November. Each module was decided in a brief, built test-first by
an Opus builder, then reviewed, run for real and fixed before its commit.

| Module | State | Run for real |
|---|---|---|
| `state` | Landed | The real lock and files, in its tests |
| `registry`, `loader` | Landed | A real daemon reloads an edited tool without a restart (`next/tests/tracer/reload.test.ts`) |
| `admission` | Landed, as one rule in the SDK that the fake garden and the daemon share | |
| `gate` | Landed | |
| `worktrees`, the git adapter of `repo` | Landed | Real git in its tests; a real clone over https |
| Tools: `push`, `tunnels`, `tickets`, `safety-rules` | Landed | Made-up fixtures only, except `push`: `bun next/tests/by-hand/push-pr.ts` ran `push.push` and `push.squash` against a scratch branch on this repository's GitHub remote over ssh on 18 November: pushed and read back, squashed to one commit, a push with no lease refused in the remote's words, a push under the lease accepted, the stale lease accepted with the remote unchanged |
| Tool: `github` | Landed | Read this repository's open pull requests from GitHub twice: 7 requests, then 2 |
| `runtime` | Landed: every call goes admit, gate, tool; stores on the state document | A real daemon is stopped and started again and a new Builder reads what the last one stored; a second daemon on the folder is refused (`next/tests/tracer/restart.test.ts`) |
| `turns` | Landed, and the daemon runs on it: the thin slice is gone | Real Claude Code: words said during a running turn waited and went in as the next turn, shown once; a second daemon on the same folder read the transcript back from disk |
| `link` | Landed | Both ends over the fake pipe only: the real ssh pipe is step 2 |
| Tools: `messages`, `board`, `tendy` | Landed | Made-up fixtures only |
| Tool: `pr` (find, view, diff, logs, owes, gates) | Landed | Read this repository's pull requests and a public repository's from GitHub: facts, gates, debts, a 50-page diff and a failing check's log |
| Tool: `pr` (writes, the progress comment, claims) | Landed | `bun next/tests/by-hand/push-pr.ts` on 18 November, on two scratch draft pull requests of this repository that it opened and closed: `open`, `view`, `reply`, `progress` (one POST, then a PATCH of the same comment, then ended), `edit` of the title, `draft` sending nothing on a draft, `close` with a comment. Not sent to a real pull request: `attach`, a reply to a review thread, a claim. The thread facts they build on were read from GitHub |
| Tool: `pr` (merge rules, gates a Tendy sets, the presses that land) | Landed | Scripted HTTP only: no merge, ready, review or request for review was sent to a real pull request. The rules, the gate check and the plan a keep would write were run over three real pull requests' facts, read from GitHub, and the facts read back strictly as themselves |
| Tool: `databases` | Landed 18 November in two slices: `lease`, `held`, `release`, a `build` listener (which also removes what a Tendy that is gone still holds) and a `take-back` listener, one lease per Tendy in the tool's store. `supabase.ts` knows the CLI and Docker (every argument list and parse, each program under a time limit, the moved config checked as TOML, no path read through a link), `checkout.ts` the project's recipe and the env file's block (pure text), `lease.ts` the lease and its states, `index.ts` declares the tool. R-540 is the refusal at `lease` when the seed's path is missing | `bun next/tools/databases/check.ts <folder> [recipe.json]` on this Mac, Docker through Kiri and Supabase CLI 2.109.1: built, one migration applied, the env block written, the seed run against the real database, a row written, stopped, started again with the row there, removed with nothing left and the env file as before; a broken migration failed in the database's own words. Only `db` was built for real, one at a time |
| The gate's hook for a program's own commands | Landed | Real Claude Code 2.1.322 on a real daemon: with no supervisor picked a command was refused, saying so; with a supervisor picked, an allowed command ran and made its file, a refused one did not run and its reason reached the model, and one of Tend's own tools was not judged twice. A supervisor that rules only on Tend's tools left a command refused, saying nobody judged it. In a folder whose own settings switch hooks off, the hook still ran and refused the command |
| `models` (routing: ladders, fences, spent marks, retries, pins, landing, the one timer) | Landed, and the daemon starts and moves Tendies through it | Manual clock and the stand-in program. Real Claude Code: a Tendy started through it and ran its turn; a conversation resumed on another model while its first process was still alive, and kept what it was told. No real move between routes: `main.ts` names no ladders, and Claude Code here has one sign-in |
| `pi` adapter, with its gate add-on | Landed, composed nowhere | The six recordings of pi 1.4.0 replay into their expected events with no difference, and the add-on Tend writes was run under Bun: it blocks on a refusal, a failing helper and its own timer. Never run against a real pi: that needs a key the rules do not allow here |
| `claude-code` recordings on a clean setup | The lane and the check a recording must pass are landed; no recording is kept. With the person's settings off, Claude Code on this machine is not signed in, so the lane refuses every run | The lane ran once against real Claude Code 2.1.322 and refused it for the sign-in alone |
| `codex` and `opencode` adapters | Not started: the repository holds no recording of either, and the cards forbid a hand-written event fixture. They need one recording run each | |
| `models` (sign-in, Pi's catalog, trying a spent account again every 15 minutes) | Not started | |

Limits each module is known to have. None blocks step 2; each is fixed by
the module named, or put to Brian.

| Module | Limit |
|---|---|
| `state` | A revision number can repeat after a set-aside. `restore` can overwrite a kept generation that is itself broken. A watcher that throws rejects a commit that already landed. |
| `worktrees` | With no network, a checkout answers "unreachable" even when the clone holds the branch. `archive` refuses an owner whose id is not a valid ref part. |
| `gate` | The journal and the standing passes live in memory and are lost on a restart. The limits (warn at 3 refusals, stop at 5) are fixed numbers. Late-read mail is the runtime's to send. |
| `loader` | Bun never unloads a module, so each reload keeps the old code in memory. Symlinked folders are not walked. The loader's state is not on the wire yet. |
| git adapter | A Tendy's own `git config` in its worktree is wiped on Tend's next call. Tend's own checkouts ignore `.gitattributes`, so line-ending and LFS attributes do not apply to them. On git older than 2.40 that switch is ignored and a worktree's attributes are live again; `real.lane.test.ts` fails there. One call at a time per adapter. An ssh remote is not yet checked. |
| git adapter, by design | A process that already writes inside the clone's own git folder, timed to Tend's calls, can still plant `info/attributes` and a filter together. Git has no switch for that file. The planting is itself a call the gate judges. Not chased further. |
| `tickets` | Fixtures are hand-written, not recorded. Whether Linear takes a ticket's identifier as `relatedIssueId` needs one real call. |
| `tunnels` | Fixed 17 November: a tunnel is closed when the Tendy that opened it ends. With the link to the root's machine down it stays up and is reported. |
| `github` | Reads the first 100 labels, comments and threads of a pull request. Its request budget is not shared with `pr`: `pr` builds on this tool's client and facts by import and reads fresh, counting its requests in its own store. |
| `pr` | A Tendy may record a preview or test rule as met with any link into the pull request, and a gate lifts on a passed check of the right name, which a pull request's own workflow can supply: both trust the Tendy, and a supervisor ruling on `pr.ruleMet` and `pr.setGate` is where to tighten them. A gate waits for a check only: a gate that waits for a file needs a shared state folder Tend does not have yet. Facts Tend's own code passes to `pr.keepRules` travel as JSON text, because an action's input has no free-form shape yet. A rule change that also drafts posts two comments. A keep turns a gated pull request's auto-merge off and never back on. Nothing calls `pr.keepRules` by itself yet: the listener that keeps every open pull request comes with the roles in step 2. A write goes to whichever repository the call names: only the gate stands between a Tendy and a repository the token reaches, until projects name the repositories Tend manages (step 2). No write has been sent to real GitHub. Not carried: pending reviews, unresolving a thread, reopening, the description edited as a file (R-531, R-532, R-627), the progress comment's 30-second edit throttle. Only the first 100 threads are read, so a thread past them is refused as foreign. A diff covers the first 3,000 files and a log read the first 100 checks at the head. A check that is not a GitHub Actions job has no log to read. A change request from someone with no standing in the repository still holds the land gate until a person dismisses it. Threads carry no severity, and not who opened or last answered them. |
| `runtime` | A write to the state document that fails ends the call as unreachable; it is not kept and tried again. A start made once can start twice if the daemon dies between the start and keeping its key. A tool's `ended` runs only for tools some role picks. A supervisor's ruling is allow or refuse: nothing asks the person. A request that hangs up does not cancel its call yet. |
| `turns` | A run whose conversation stops reading its program early stays marked live until the daemon stops. A Tendy's last words, shown on its roster line, are kept in memory only, so they are empty after a restart until it speaks. Paging reads the whole rows file once per Tendy, because the files port has no ranged read. The cache of read transcripts is never trimmed. No program switch or compaction on request (they come with `models`). |
| Routing of Tendies | A refused launch on a move marks the target as rate limited for five minutes, whatever refused it. The count of retries in a turn is kept in memory. `forget` has no caller, because no Tendy ends yet. No door pins a Tendy to a ladder: `tendies.pin` and `tendies.unpin` come with `tendies` in step 2. The new run is launched before the old one is ended, so both are alive for a moment. |
| `link` | No slow, busy or updating state. A large request is not sent again after a reconnect. A line that does not decode is dropped without a trace. After it has proved itself a lane may send a line of any size. The near end says whether the person asked, and the far end believes it: both machines are the person's. |
| `safety-rules` | It reads no git config, hooks or submodules on disk, so read-only git passes only under a saved decision. A wrapper it does not know (`bash -c`, `sudo`, `ssh`) is judged as the command itself, never by what it runs. No starter rules are written: with none chosen the rules are empty and every call goes to the reviewer. Push branch checks and GitHub write detection are not carried. A command bash and sh read differently (`&>` or `>&` aimed at a file) can turn a deny into a review; it is never allowed. |
| The gate's hook | Supervisor picks are kept on each Tendy's record since step 2, and a refused pick is a refusal like any other. A program's call the gate has not decided within its wait is refused: a program cannot wait on a queue. The helper does not dial again while a daemon restarts: the command is blocked. A program's own call runs only when a picked supervisor ruled on it and allowed it, or the garden is set to yolo; the settings Tend passes say hooks stay on, which holds against a repository's own settings but not against a policy an organisation manages. |
| `pi` adapter | Whether a real Pi waits on the add-on's handler and loads its `node:child_process` import is shown only by the old recordings, made with the same add-on shape. Nothing composes Pi yet; whoever does must pass a hook, or every launch is refused. Pi turns the dot in a Tend tool's name into an underscore (`files.give` arrives as `files_give`), which the daemon does not match yet. No models from Pi's catalog. |
| `claude-code` adapter | Its nine recordings are not in `next/`: the ones in `backlog/rust-rewrite/recordings/claude-code` (moved there on 20 November, when `dioxus/` left `main`) carry the recording machine's own Claude Code setup (its MCP servers, skills, plugins, and in one a summary of private instructions), so they wait for a recording on a clean setup, and that waits for a sign-in the clean setup can use. Whether `/compact` works with slash commands off is not tried. |
| SDK | The person is a caller (`tend.caller.kind === "person"`), admitted to every call and never judged by the gate; nothing in the app presses yet, and the test garden shares the person's start-once keys across gardens. A tool's test cannot script what `push` and `squash` answer. Inside `defineTool`, an input written `{ type: "string", description }` types as `never` in its call; tools write the bare `"string"` and say what it means in `says`. |

## Step 2 as it stands

Updated 15 November. Built the same way as step 1. Settings, templates,
mail and machines are composed into the daemon.

| Module | State | Run for real |
|---|---|---|
| `templates` | Landed and served: four shipped templates, the person's own kept one part each, where a save came from, `templates.list` and `templates.write` | A real daemon answered `templates.list` with the four shipped ones |
| `settings` | Landed and served: declarations checked across the loaded set and again on a reload, a garden reads upward, one write path, Tend's own `gate.safety` for one garden alone, secrets behind a store port with a store on disk, `settings.list`, `tendies.settings` and `settings.write` | Real Claude Code on a real daemon: with no supervisor picked a command was refused and made no file; after `gate.safety` was set to `yolo` for its garden the same kind of command ran and made its file; after the choice was cleared it was refused again |
| `tendies` kept on disk | Landed: each Tendy is a record in its own part beside an index, a restart keeps the roster, words launch a Tendy with no run again resuming its conversation, a Tendy is ended, supervisors and pins are on the record | Real Claude Code on a real daemon: a Builder was told a word, the daemon was stopped and started on the same folder, the Builder was listed under the same name and answered with the word. It was then ended: Home's Tendy was refused, a second end and words to it answered gone, and no program was left running |
| `mail` | Landed and carried: an address read at the edge, delivery through the receiver's conversation, once per key, long text as a file, a Tendy with no run woken or its mail parked, and between machines through Home's courier. A tool's `tend.mail` reaches it in the caller's hand | The real `turns` and the real `link` over the fake pipe, in its tests. A real daemon with the stand-in program: a Builder mailed a Builder that had no run since a restart, which was launched again and heard the mail once (`next/tests/tracer/wiring.test.ts`) |
| The garden shell: kit, face, regions, board, shell, the board filler, the conversation region, the spawn dialog, the mount | Landed and mounted: the page opens on Home's board, drawn from the daemon's data, and the tracer's test page is gone | A real daemon with the stand-in program and the page in a browser: Home opened first, a Builder was started from the page, words were said to it and its answer showed in the conversation region. Screenshots of Home and the Builder's board in light and dark. Compared side by side with the approved shell at 1440×900 in light and dark, measured region by region: sizes, spacing, type, the floating Tendy and its seat matched. One defect was found and fixed: the page never switched on the garden shell's colour set, so the background, the lines and the dark appearance were the old product's; the colours are now the sheet's own tokens, measured equal to the approved shell's on a real daemon. Not compared: the settings tab, the spawn dialog, the Builder's header (the starter garden board has none in either shell) |
| The ssh pipe (`next/packages/pipe/src/ssh.ts`, `far.ts`, the helper's `lane` job) | Landed, composed nowhere: one ssh per lane and per script, a failed ssh read once into signed-out, unreachable or refused, and the far end that hands each lane's connection to the daemon there | A stand-in `ssh` on this Mac (a script that runs the far command locally) with the real helper and a real socket: the pipe and shell contracts pass, and the installed OpenSSH accepts the exact options. No real host was reached |
| The runtime's `end`, `setting` and `mail`, and who started a Tendy | Landed: a tool ends a Tendy, reads a setting for its caller's garden and sends mail, each in the caller's hand; a start records the person when the person pressed | The composed daemon, in its tests |
| The first roles: the Gardener and Safety by code alone (`next/roles`) | Landed: `--code next` is the real code folder. A role names the roles that supervise its Tendies from their start (`supervisedBy`), so Home picks Safety at first boot and Tend's code spells no supervisor's name. Home's Tendy rests until words or mail reach it and then runs as the Gardener. A launch wears its role's skills as loaded then; a Tendy's record no longer carries them. A supervising role is picked, never worn. Safety has three rules that never overlap: a program's own ask is refused, a reviewer request by command or by `pr.requestReview` is refused, and every other call goes to the shared rules, where a call left to judgment is refused unless a listener made it. A skill carries one line that says when to read it, and Claude Code is handed a role's skills as a plugin in the run's folder | Real Claude Code on `--code next`: Home was supervised by Safety from the start, launched on its first words, listed `tend:gardening` and its three tools; with no rules file its Skill call was refused naming the setting; with a made-up rules file it read the skill, an allowed command ran, an unmatched one was refused and `tendy.peers` answered |
| The real transcript and composer (`next/apps/app/src/transcript`, `composer`) | Landed: a person's bubble, an agent's words as markdown with web links, tool rows, mail, notes, each turn under its time; the working leaf; the composer box, where Enter sends and a refusal sits under a kept draft; words sent while a Tendy works wait as queued rows; a draft is kept per Tendy while the page is open. Pin pins a Tendy to a ladder its role may take and unpins it; Stop (the red square, or Escape) stops the turn and puts the words taken back into the box; the model press names the model and effort a Tendy runs on. Attach and choosing a model are drawn and say they are not in this version yet. The daemon serves what they call: `tendies.hosting` (the ladder a Tendy is pinned to, the ladders its role may take, the model and effort it runs on), `tendies.stop` (it hands back the person's words that were taken back) and `tendies.resume`; a read about a Tendy that is unknown or has ended is refused in an error frame. | A real daemon with the stand-in program and the page in a browser at 1440×900, light and dark: a Builder with 18 rows scrolled inside its region with the box in view at the foot, and words typed in the box were sent, answered and kept at the foot. Then a Builder was told to wait, a second line was queued, and the red square was pressed: the press read "Stopping…", the Tendy went idle, the transcript ended with "Stopped.", the queued row went and both lines were back in the box |
| The machines module (`next/apps/daemon/src/machines`, the helper's `start` job) | Landed and composed: Home's `machines.linked` setting (a machine's name to the ssh host that reaches it), checked before it is written and followed after; a linked machine's daemon is started apart from ssh with the link's credential on its input only, and started again when a start does not connect within 60 s or a link that was up stays down past 10 s; a daemon started with a handed credential takes its folder over from the one left there, so the link comes back after Home restarts; `machines.links` and `machines.press` are served (Reconnect and Restart; Reload and Sync refused in words); mail runs over the links. The daemon is told which machine it is (`--machine` with `--link-credential-on-input`), and Home how a linked machine runs Tend (`--far <file>`) | Two real daemons on this Mac through a stand-in `ssh`, the stand-in program: Home linked `devbox` when the setting named it and no command line showed the credential; the far daemon was killed and Home started it again; Home was stopped and started and the far daemon was replaced and linked on the new credential; Reconnect answered and Reload and Sync were refused; taken out of the setting it was unlinked and nothing was started there again |
| The settings page (`next/apps/app/src/settings`) | Landed: the old page's frame and row; a gear beside Jump opens it; Appearance is Light, Dark or System, kept by the page so System survives a reload; Home's settings are drawn as declared, grouped by the first part of their id, and written per control (a choice, a switch, text, JSON), with "Use the default", a refusal's words under its row, and an edit shown until the list read back agrees. Every Tendy under Home has a section too, in the order the gardens list draws them, read when it opens: each row says "chosen here", "from" the garden that chose it, or "default", and a row chosen here offers "Use what is above" or "Use the default", whichever clearing gives. A secret says given or not given, and is entered, replaced or cleared in a password field the page empties as it sends | A real daemon on the real code folder with the stand-in program, and the page in a browser: Safety's rules file was typed, kept across a reload and cleared; Dark was kept across a reload; System followed the machine again. A garden's section and the secret row were run by their builder on a real daemon over a made-up code folder (the real roles and tools plus the acceptance Builder), because the real folder has no role to start and declares no secret: the rules file read "from Home" in the Builder's section, "chosen here" once chosen there with Home's unchanged, and Home's again after "Use what is above"; a secret was given, shown as given, found in no page, log or answer, and cleared. Repeated on the real code folder once it had a Builder: a Builder was started from Home in the spawn dialog and had a section; Home-only settings and both tokens were listed at Home alone; the rules file read "from Home" in the Builder's section with Home's path, "chosen here" once chosen there with Home's unchanged, and Home's again after "Use what is above"; the GitHub token was entered in a password field, read "given" after a reload, was in no page and no log, was held only in one file its owner alone reads, and was gone after Clear |
| The Builder role (`next/roles/builder`) | Landed with no worktree: it picks push and squash, the pull request calls, `github.pulls`, tunnels, mail, starting and listing Tendies, and ticket rows; its skills are where work on a pull request ends, how findings are acted on, and how work is handed to another Tendy; it declares `builder.repository`, a text left empty, which nothing reads yet | A real daemon on the real code folder with the stand-in program (`next/tests/tracer/roles.test.ts`): the Builder is the one role a started Tendy can wear; started from Home it is listed under Home's Tendy and launched with its three skills where its program reads them; its push is refused "has no worktree"; a pull request read is refused naming `github.token` |
| A Tendy on another machine (`next/apps/daemon/src/machines`: `listings`, `joined`, `forward`) | Landed: a start naming a linked machine is forwarded there with the supervisors Home sees, and kept there under the Home Tendy that started it; the far daemon ticks when its roster moves and Home reads its Tendies on each tick and every 5 s after a failed read, keeps the last listing in its own state, and joins it into the one roster that `tendies.list`, the data stream, mail and the gate read; every verb on a Tendy (say, transcript, state, end, stop, resume, pin, unpin, supervise, hosting, its settings) runs on the machine that hosts it, in the person's hand; a machine that does not answer gives the `machine` refusal (503 on a read), an ended Tendy reads gone, and a Tendy with Tendies under it on another machine is not ended | Two real daemons on this Mac through a stand-in `ssh` (`next/tests/tracer/machines.test.ts`): a Builder is started on `devbox` through Home and listed there under Home's Tendy; the stand-in program runs in the far daemon's folder only; words said through Home are answered and read back through Home; mail from a Builder on Home reaches it; ended through Home, a later say reads gone; with the far daemon killed a say answers the machine refusal naming `devbox` and Home still lists the Tendy |
| The Builder's worktree (`worksIn` on a role, `tendies`, `runs`, `worktrees`) | Landed: a role says its Tendies work in a folder or in a worktree of the repository one of its own settings names; a Tendy of a worktree role is checked out when it is started, on a branch named for its id from the remote's default branch, with the repository read in the garden it is started in; a start with none chosen, or one git cannot fetch, is refused saying where to choose it, and the setting is checked when it is written; the Tendy launches in its worktree every time, after a restart too; ending it archives unpushed commits and removes the worktree, or keeps it and says why on the ended record; a sweep at start and every hour gives up worktrees no live Tendy owns | Real git on repositories in a temporary folder, no network. Through the daemon's socket: a commit made in the worktree is pushed to the bare remote with `push.push`; ended with an unpushed commit, the archive ref holds it and the folder is gone; a worktree left by a daemon that died is swept. On the real code folder with the stand-in program (`next/tests/tracer/worktree.test.ts`): a Builder started from Home with the repository chosen at Home runs on the branch named for it, pushes to the local remote, runs in the same folder after the daemon is stopped and started, and its worktree is gone when it ends. And on a real page over the real code folder: with no repository chosen the spawn dialog says "builder.repository is not chosen… choose it in Settings, under Home"; a value git cannot fetch is refused under its row; with a repository in a temporary folder chosen, a Builder is started, its command ran on the branch named for its id inside its worktree, again in the same folder after the daemon was stopped and started, and after Archive from its row the folder was gone and the remote held its unpushed commit under `refs/tend/archive` |
| The Safety reviewer (`next/roles/safety-reviewer`, `next/tools/safety-rules/review.ts`, a supervisor's helpers in `runtime` and `tendies`) | Landed: a supervisor starts the roles its own role lists as helpers, and nobody else starts them; a helper stands in the garden that picked the supervisor, is started and ended by Tend's hand, says on the roster which role it helps, and is ended first when the Tendy it stands under ends; no Tendy is started under a helper; `tend.told` answers a Tendy's brief and the lines the person typed to it. Safety hands a call the shared rules leave to judgment, and `pr.requestReview`, to the reviewer of the Tendy that made it: one reviewer for each checked Tendy, replaced after 50 checks or when it has gone, ended when its Tendy ends. A check is mail from Tend, each part in a fence no line inside can close, holding the call, why the rules left it open, and what the Tendy and each Tendy above it were told. The reviewer answers with `safety-rules.verdict`, the only call it may make; an allow that cites the person's words is confirmed in code against a line they typed to that Tendy or one above it, and a reviewer request passes only on such an allow. No verdict within 40 s, or a reviewer that leaves, refuses the call in the review's own words, before the gate's 45 s wait ends | The SDK's bench with a scripted reviewer and the manual clock. Through the daemon's socket: a supervisor's helper is started under the picker, named on the roster, refused to a Tendy and to the person, ended by its supervisor, and ended with the Tendy it stands under. A real daemon on the real code folder with the stand-in program (`next/tests/tracer/reviewer.test.ts`): a Builder's command the rules leave open starts a reviewer under Home that is no peer of the Builder; the check reaches it as mail from Tend; its allow lets the command run; after the daemon is stopped and started the next check's mail launches the reviewer again and its refuse refuses the command in its reason; the reviewer's own command is refused; ending the Builder ends its reviewer. And on a real page over the real code folder with the stand-in program: a Builder's command ran after its reviewer's allow; the reviewer showed in Home's gardens list and its board showed each check as mail from Tend with its verdict call under it; after the daemon was stopped and started the next command was refused in the reviewer's reason; the spawn dialog offered only the Builder, and a start under the reviewer was refused in the dialog; Archive on the Builder's row ended its reviewer too |
| Asks (`next/apps/daemon/src/asks`, the ask card in `next/apps/app/src/regions`) | Landed: a Tendy asks the person through `messages.ask`. The daemon mints the ask's id, names the asker from the calling hand whatever the ask says, and keeps each ask as one part of the state document, written before any answer returns. `asks.list` and the data stream carry the open asks, oldest first. The person answers from the card in "Needs you" in one press of a lettered option, or by its letter; the values are checked against the ask, and a label that is not one is refused as invalid with the ask left open. The asker is told once by mail from Tend, under a key made of the ask's id: the ask and when it was raised, its context, each question with the value chosen, and for an ask raised on an assumption that the work resting on it should be checked. A letter that had not gone when the daemon stopped is handed over when it opens. The raiser withdraws its own ask and nobody is mailed; another Tendy's close needs a why and tells the asker in that Tendy's own hand. A settled ask stays settled and says how; the newest 100 settled asks are kept. When the asker ends its open asks close. An idle Tendy with an open ask that blocks it reads as waiting on you. The Builder picks `messages.ask` and `messages.withdraw` | The asks module on the state writer's fake and the manual clock; the bench; through the daemon's socket (raise, list, a data frame, answer, a second answer, a wrong label, a Tendy's credential refused, withdraw, close, the asker ending, a restart with an open ask and with an answer whose letter had not gone). A tracer on the real code folder with the stand-in program. And on a real page over the real code folder with the stand-in program: a Builder asked, its card showed in Home's "Needs you" with the Builder as asker and its row read "needs you"; the daemon was stopped and started and the ask was still listed; one press of "Yes" emptied the region, and the Builder's conversation showed one mail row from Tend and then its words naming the answer |
| Rename and start over (`tendies.rename`, `tendies.startOver`, the Rename Tendy dialog in `next/apps/app/src/rename`) | Landed: only the person renames a Tendy or starts one over, from its row's menu. A Tendy has one name, the one the roster, mail and every lookup read; a rename tidies its white space and is refused when it is empty, longer than 64 characters, or finds another Tendy of this daemon, live or ended, by name or id. Home keeps its name. A newly minted name skips any name a record holds. The program is not told of a rename. A start over stops a running turn, ends the run and forgets the conversation in one write; the transcript stays, with a "Started over." note, and nothing is launched until the next words or mail, which launch a fresh program given its brief. The Tendy's id, name, role, parent, brief, folder or worktree, routes, pins, supervisors, parked mail and open asks stay. Both verbs go to the machine that hosts the Tendy. Grows in sends `tendies.adopt` too, which the daemon does not serve yet. A Tendy's line says which role it helps, and a helper's row offers no Role and no Grows in, and is nobody's Grows in choice | The Tendies module on the fakes and the manual clock; through the daemon's socket (the new name in the list, a data frame, hosting and mail; a taken name, an empty name and Home refused; the name after a restart and the next mint skipping it; a start over's note, a fresh launch with the brief, then a launch that continues the new conversation). A tracer on the real code folder with the stand-in program. And on a real page over the real code folder with the stand-in program: a Builder renamed to a taken name was refused inside the dialog; renamed to "shelf fitter" its row and tab read the new name, and the name stood after the daemon was stopped and started, with the next Builder minted "builder 3"; started over from its row, its conversation showed "Started over." and its next words were answered by a fresh launch |
| Changing role and a new parent (`tendies.takeRole`, `tendies.adopt`) | Landed: only the person changes a Tendy's role or gives it a new parent, from its row's menu. A role taken is one a started Tendy can wear; Home's Tendy and a supervisor's helper keep theirs. It is the same Tendy: id, name, parent, brief, conversation, the Tendies it started, parked mail, open asks and folder or worktree stay. Its routes are resolved again for the new role, the new role's `supervisedBy` are added to its supervisors, and a pin the new role may not take is dropped with a note in the transcript. From the write on its calls are judged by the new role's tools. A run that rests is ended at once and a running turn finishes first; the next words launch the new role's program continuing the conversation, told once at the head of its turn that the person changed its role. A new parent writes only the parent: never itself, a Tendy inside its own garden, a helper, an ended or unknown Tendy, or one on another machine; Home's Tendy and a helper are not moved. The Tendies it started come with it, it reads its settings from its new garden, and the supervisors picked over that garden judge its next call. A Tendy's record writes now take turns, so a new parent or role is not lost to a conversation token written at the same moment | The Tendies and turns modules on the fakes and the manual clock; through the daemon's socket on a code folder with two roles whose tools differ (a Builder becomes a Fixer: the list, a data frame, a call of each role, the next launch resuming and told once, the Tendies under it, each refusal, a restart; a new parent: the moved Tendy and those under it, a setting read at the new garden, a supervisor picked over it, each refusal, a restart). A tracer on the real code folder for a new parent. And on a real page with the stand-in program over the test code folder, which has more than one role to take: a Builder with a conversation was made a Fixer from its row and its row read Fixer, its next words were answered by a launch that was told of the change, a second Builder was given the first as its parent and showed under it, then Home again, and after the daemon was stopped and started the role and the parent stood |
| The archive kept (`tendies.archived`, the ended record in `tendies`) | Landed: every end says why, in words, and an end with no why is refused. The person's why is kept as typed; a supervisor's end names the supervisor; a helper ended with the Tendy it stood under says so. An ended Tendy keeps the whole record it had (brief, conversation, routes, supervisors, who started it, what it helped, its machine) with when it ended, who ended it, why, and what became of its worktree, in the one write that ends it. A record ended before this reads as one whose earlier life was not kept. `tendies.archived` answers the app the Tendies that ended on this daemon, newest first, a supervisor's helpers left out. An ended Tendy's transcript still reads | The Tendies module on the fakes and the manual clock; the runtime's end; through the daemon's socket (an end with a why is listed with the app as ender, a Tendy's credential is refused the list, the transcript reads, the list is the same after a restart). A tracer on the real code folder with the stand-in program: a Builder said words and ended with a why is listed with it after the daemon is stopped and started, and its transcript reads |
| The archive page (`apps/app/src/archive`, `packages/view/src/archive.ts`, the `archive` subject) | Landed: the Archive is a tab of its own, opened by the press in a tab whose Tendy is no longer there. It lists the ended Tendies newest first, each with its name, why it ended, its role, when and by whom; the search box matches the way the old page did (copied `search-match`); Restore sends `tendies.restore` and opens the Tendy's tab on done; Delete asks first and sends `tendies.forget`; a row whose earlier life was not kept offers no Restore and says so; a refusal stays on screen over the rows until it is dismissed, and a read that fails offers Retry. The rows are read again whenever the daemon's data changes. Not copied from the old page: grouping under a heading, the machine on a row (an archived line names none), the notice for a machine that did not answer, the phone layout, and Clear all (the daemon has no call for it). Not built: reading an ended Tendy's conversation from its row, and how a restore that waits is shown (it reads as a refusal today) | The view model and the copied matching on their own; the page through its rendered rows on the fake client (order, search, empty, a failed read, one call per press, the confirmation, each refusal, the keys); `garden-app.test.tsx` from the gone tab to the rows and from Restore to the Tendy's tab; screenshots in light and dark on the page's fake data. On a real daemon: see the restore row |
| Restore and forget (`tendies.restore`, `tendies.forget`) | Landed: only the person restores or forgets. A restored Tendy is the same Tendy (id, name, role, brief, conversation, supervisors, who started it) under the parent it had, or under Home when that parent was forgotten; it rests, and its next words launch its program continuing its conversation. Its routes are resolved again as a start resolves them. Its worktree is checked out again on its own branch, which the daemon's clone keeps, so its commits are its head again whatever the end left (removed, archived to a ref, or kept on disk, which is taken back as it is). Refused in words: a Tendy that has not ended, one ended before Tend kept its record, a supervisor's helper, a role no Tendy can wear any more, a parent that has ended ("restore X first"), a worktree that cannot be checked out. Forgetting removes the record and its id from the index in one write, then the transcript and held words, then a worktree kept on disk; its name is free again and its transcript reads as unknown. Restore and forget of one Tendy run one at a time | The Tendies module on the fakes, each refusal in its words and each case of what the end left; through the daemon's socket (a Tendy with a conversation is ended, restored and resumed; a child is refused until its parent is restored; a Tendy's credential is refused both; a forgotten Tendy leaves the archive and its name can be taken; both stand after a restart). A tracer on the real code folder: a Builder commits a file, is ended, the daemon is stopped and started, and after the restore the file is in its worktree and its conversation continues; a second Builder is forgotten. On a real page with a throwaway daemon: a Builder with a commit was archived from its row, found in the Archive tab opened from its gone tab, restored (its tab opened under its name with its conversation, its worktree held the commit, its program resumed the same conversation), a second was deleted after the confirmation (gone from the list, its transcript unknown, its folders removed), and a child whose parent had ended was refused in words that stayed on screen until dismissed |
| The palette (`apps/app/src/palette`, `packages/view/src/palette.ts`) | Landed: ⌘K, Ctrl+K and the jump box open the palette, copied from the approved shell: Home and every Tendy with its role and the garden it grows in, the two actions (Spawn a Tendy in the garden on screen, and Archive, which opens the Archive tab), and an ended Tendy found by what is typed, restored and opened in place. The order is the old one: what was run before leads as Recent and lifts the ranking, a Tendy's exact name lists only that Tendy, `>` lists actions only, the closest match's section leads, Archived comes last with at most five. ⌘K does nothing while another dialog is open. The archive page and the palette restore through one function, and a restored Tendy's tab reads its name at once. Meant differences from the old palette: no "matched in subtitle" or "matched in keywords" note on a row (an archived row shows its role instead, so what matched is on screen; a match on why it ended or on an id is not shown); Home's own Tendy is found as the Home row, not a row of its own. What was run before is kept only while the page is open: keeping it across a reload needs a daemon call that does not exist. Not copied, because no row here uses them: the phone layout, open beside, previews, printed shortcuts and disabled rows. Ctrl+K also opens it inside a text box, as the old shell had it | The view model on its own (each rule of the order, a line not kept left out, the action rows' words); the dialog through its rendered rows (typing, arrows, Enter, Escape, a press outside, focus, input-method composing); `garden-app.test.tsx` on the fake client (both ways in, ⌘K ignored under a dialog, each kind of row, a refused restore in the strip, Recent after the daemon is lost and back). On a real page with a throwaway daemon: ⌘K listed the two Builders, a typed name opened its tab, that row led as Recent on the next open, `>` listed the actions and Spawn a Tendy opened the dialog for the garden on screen, an archived Builder was found and restored in place into a tab under its name, and Archive opened the Archive tab |
| The first prompt and `roles.words` | Landed: what a Tendy is for is its first prompt, as the approved shell rules: a start sends the brief as the Tendy's first words in the hand that started it, so its first turn runs with nobody typing. The person's start shows as the person's words in its transcript; a Tendy's start shows as words from that Tendy, not through the mail module. An empty brief sends nothing (Home), and a supervisor's helper is kept as it was: its first turn is the check it is mailed. The brief stays in the guidance. A restore, a start over, a change of role and a relaunch after a restart send nothing. A brief the program does not take leaves a note in the transcript and the Tendy rests. `roles.words` answers the app a role's tools, what it listens to and what it supervises, from the registry as it stands. Limits: a daemon stopped between a start's write and the send comes back with the Tendy resting and the brief never sent as a prompt (it is still in the guidance); a delivery that throws rejects the start's answer though the Tendy started (no test could make it happen, so it is not caught); the person's brief is now also the first typed line in what a Tendy was told, so the Safety reviewer's check shows it twice | The Tendies module on the fakes, each rule with a test that fails without it; through the daemon's socket (the app starts a Builder and its transcript holds the brief and the answer with no words said; a Tendy started by a tool gets its first turn; `roles.words` answers, changes after a reload, refuses an unknown role and a Tendy's credential). A tracer on the real code folder. On a real page with a throwaway daemon: a Builder spawned with what it is for opened its tab showing those words as the person's and the program's answer under them, with nothing typed |
| The acceptance harness (`next/tests/acceptance`) | Landed: the harness composes the real daemon on the fake world (fake program, fake repo, the manual clock), with a build that imports role and tool code from the fake world's files so an edit is seen after a reload. A call goes through the daemon's socket with its hand's credential: the person's is the app's, a Tendy's is the token of its latest run. A scenario fails at its end when a turn it queued was never taken, or a prompt was taken that it gave no turn for. Four scenarios are armed and pass: builder-in-a-garden, reviewer-beside-it, role-code-reloads, builder-becomes-fixer. Changed in the scenarios: the machine is `local`; three no longer name kept boards in what they need, because they read only the starter board on a Tendy's line; in builder-becomes-fixer the Fixer's two tool calls come after its next words, because a Tendy's credential lives as long as its run; each scenario can name what it waits on beyond a module id. Limits: one daemon only (two refuse in words); what the daemon reports is not read; a launch the scenario did not expect is not caught | The harness's own tests (a call as the person and as a Tendy, a Tendy with no run refused in words, a non-200 in the daemon's words, the data after a change, a role written into the code folder served after the loader's beat, an unplayed script fails, two scenarios share nothing) and the four armed scenarios, three runs in a row |

| Module | Limit |
|---|---|
| `templates` | The `agent` template has no desk and `code-tendy` is thin: both wait for the regions of step 3. A kept template this version cannot read is left as it is and its name refused, never repaired. A garden does not name its template yet: a Tendy's board is still its role's starter board (step 3). |
| `tendies` | Not carried yet: a window for ended records, clearing the whole archive in one call, and the storage line. A restore does not bring back what an end forgets elsewhere: the Tendy's pin, the settings chosen in its garden, its routing timer and its asks, which close when it ends. A restore never reads the archive ref: it relies on the branch the daemon's clone keeps, so if a clone were ever lost the Tendy would come back on the default branch without saying so. A Tendy stopped before it ended is still stopped after a restore. After a forget these stay: its run folders, its mail folder and sent receipts, the asks it raised, its branch in the daemon's clone, and the commits it archived on the remote (the repo port has no verb that removes a ref; the daemon reports that they stay). The ended helpers of a forgotten Tendy are not forgotten with it. Not guarded, because no test could make it fail: a forget and a start at the same instant each rewriting the index (the same race two starts have). A worktree refusal that names another Tendy holding the branch still shows that Tendy's id. Ended Tendies are kept until the person deletes them: each is about 0.8 KB in a part of its own, and the roster's index, which only a start rewrites, is about 41 KB with 1,000 of them (R-359 asked for under 20 KB). The archive of a linked machine is not read from Home. A change of role checks no worktree out and gives none up, so a Tendy keeps the folder its first role gave it. The pin dropped at a change of role is a second write after the record's. Two changes of role before the program is launched tell it only of the last. Not guarded, because no test could make them happen: a change of role while a relaunch is under way, words said between a run being retired and its end, a parent that is ending as a Tendy is given it. A Tendy cannot be given a parent on another machine. A new Tendy is named by one plant word picked from its id (Clover), two once every word is taken, then a number; Tendies named before keep their names. Each daemon names from its own records, so two machines can mint the same word. A rename is checked against one daemon's records only, so two machines can each hold the same name. The last rename sent stands: nothing guards two renames made at once. An open ask keeps the name its asker had when it asked, and parked mail keeps the sender's name as it was. A start over keeps words the old conversation held and never delivered, and a "resumable" word from the old run that arrived after the start over would bring the old conversation back (not seen, and no test could make it happen). Every launch takes a new run folder and none is removed. Who started a Tendy is on its record and on no wire shape yet. A relaunch says it left its home route, not the route it was last on. `tendies.end` takes a reason and keeps none. A Tendy still starting cannot be ended until it has started. An end whose record cannot be written leaves a Tendy with no run that words would launch again. |
| `mail` | The courier skips a machine whose link is not connected, and collects on its next pass after it is back. Not carried: telling a sender its mail has waited ten minutes, or that the receiver ended while it waited; mail to a role in a garden on another machine. Receipt files are never trimmed. Mail forwarded over a link is not sent again after a deadline fault. The sender's name is in the words and on the row, so a transcript shows it twice. Mail in the person's hand is refused: the person's words are a prompt. |
| The garden shell | Meant differences from the approved shell: Home's Tendy always exists, so the floating Tendy never offers to choose one; the spawn dialog asks for a role and what the Tendy is for, and the daemon mints the name. The layout presses are drawn and answer "not in this version yet" in the strip under the board. Needs you, the canvas, ask cards, proposals and layout changes are step 3. A drawing shows only its text. The press has no busy state and the menu no phone sheet. The refusal strip's countdown ignores reduced motion. Pages, threads and supervisors in the data are not read by the filler, and a published value fills only a list region. |
| The real transcript and composer | Meant difference from the approved shell: a long conversation scrolls inside its region. In the approved shell the region grows with its transcript and the whole board scrolls, which pushes the box off the board; that was a fault there, not a design. A tool row is its name and done, failed or blocked, with nothing to open: failed is a call that ran and reported an error, blocked one the gate or the person kept from running, and the why of either is carried by the program's event but not by the row. What cannot be told apart: Claude Code's call is blocked only when its result carries a rejected permission decision, so an error that names no decision reads failed; Pi's is blocked only when its error starts with the gate's own words, so a Pi tool whose own error starts with "Tend's gate" would read blocked. Neither was seen in a recording. An agent's words arrive whole: no thinking, no live tail. Only the last 50 rows are shown. No attachments, no steering a queued row, no slash or @ menus, no history recall. A draft does not survive a reload. Never run with real Claude Code in this composer. Words that started a turn and are taken back by a Stop stay in the transcript as said, above "Stopped.", and are in the box again to change and send. Pin and the model press were only run on a daemon with no ladders, where Pin says no ladder fits and the press reads "Model"; with ladders they are covered by tests alone. After a Stop a Tendy's mail waits until the person speaks to it or `tendies.resume` is called, and nothing on the wire says a Tendy is stopped, so the page cannot show it. A Tendy's hosting always says it has no worktree and revision 0, until worktrees and renames are carried. The stop tracer runs on the stand-in program; its Builder has no model because the daemon is started with no ladders. |
| The settings page | Meant differences from the old page: its other sections (updates, agents and models, credentials, connections, machines, keyboard) have nothing behind them in `next/` and are left out; the gear beside Jump is new, because the approved garden shell had no way to its settings. Not built: templates, the phone layout, a shortcut. The list of sections is flat, one line per Tendy with no tree and no search. A section named for a Tendy sets that Tendy's garden, which is what the Tendies it starts read: the Tendy itself reads the garden it was started in (`standsIn`, `next/packages/tend/src/ports.ts`). The page does not say so, so choosing "yolo" under "builder 1" reads as if it changed builder 1 and does not. A Tendy that has started nothing has a section that changes nothing until it starts one. A secret's presses use the glyphs the kit has (plus, retry, check, x, undo). The appearance choice is kept per browser, not per person. A choice with more than four options is a menu with no mark on the one chosen. |
| The Builder's worktree | The branch is the Tendy's id, unreadable on a pull request, and a Tendy cannot rename it. A Builder started by a Builder starts from the remote's default branch, not its starter's. Every checkout fetches first, so with no network a start is refused. The repository is read at start only. Git is handed `PATH` and `HOME` and its stored https sign-in is switched off, so a push works to an ssh address the machine's own keys reach (run against this repository's remote on 18 November) and cannot work to an https address; nothing says so where the address is typed. An end whose record cannot be written after the worktree was given up leaves a Tendy whose next words would launch in a folder that is gone. An ended record that says "kept" is not changed when the sweep later removes the worktree, and a worktree with uncommitted changes is reported every hour. The worktrees root is `worktrees` under the daemon's folder; the installed app's is the install step's choice. A start on a linked machine checks out from that daemon's own settings, and was not run. The app shows no branch, and nothing in it tells the person where the archived commits of an ended Tendy went. The worktree tracer sets Safety to yolo at Home, because Safety refuses the redirection its check uses. |
| The Builder role | A tool reads a token the person gave, but no call has been run with a real one: with none given the pull request calls answer "github.token is not given yet" in the GitHub tool's own words. It picks `github.pulls` only so that `github.token` is listed, because the `pr` tool reads that token without declaring it. Not picked, because the runtime does not carry them yet: asking and withdrawing, listening, and the board calls. The old guidance about Fixers, filing a fix round and the callsign line is left out until those roles and calls exist. |
| The first roles | Under Safety a Tendy's every call needs a rule: the shared rules file has to allow Claude Code's own `Skill` call for a Tendy to read its role's skills, and each of Tend's tools a role picks. With no rules file chosen Safety refuses everything, naming the setting. A call the rules leave to judgment waits on a reviewer, which is a model: with none answering it is refused after 40 s. A line the rules cannot read plainly (a subshell, `eval`, `bash -c`, `sudo`) is refused in code, and no saved decision covers it. A reviewer request through a program's own GitHub tools, a `gh` alias or a GraphQL call read from a file is not caught: the rule is a courtesy, and the token's reach is the boundary. The Gardener picks only `tendy.start`, `tendy.peers` and `messages.mail`, and no role exists for it to start until the Builder lands. Pi is handed skill files with the same opening lines; whether a real Pi lists them is not checked. A program's own call that is not a command (a Skill read) shows in the transcript as "command". A state document written before this change is refused: its Tendy records carry skills. |
| The Safety reviewer | Never run with a real model: the stand-in program answers by a fixed rule. A reviewer is routed as any Tendy is, so the keeper's rules (never the base account, never a model with no price) are not built, and nothing ends a reviewer when its garden goes to yolo. A reviewer holds one check at a time: a newer check of the same Tendy refuses the older one still waiting. The wait reads the tool's store every 250 ms, because a store has no watch. A check waiting when the daemon stops is refused, and its place in the store stays until that reviewer's next check. The reviewer replaced at 50 checks is ended while a late check may still wait on it. The verdict's `words` is a list of none or one, because an action's input cannot say "or nothing". A quote is confirmed inside one typed line, of any length; it does not run across lines. A Tendy on another machine is checked by a reviewer there, and what a Tendy above it on Home was told reads as "cannot be read". The app lists a reviewer as any Tendy under the garden that picked Safety, named "safety-reviewer 2", with a settings section of its own, and no wire shape says it is a helper; a check's mail row shows closed, as mail does. Not carried: telling a Tendy once about an outage, off-hours sends, proposals and the decisions board, asking another Tendy's reviewer. |
| Asks | A supervisor cannot ask the person: its ruling is allow or refuse. `asks.undo` is served and always refused: an answer goes at once. `answerBy` informs only; nothing lapses. Asks of a Tendy on another machine are not shown on Home. Nothing on the person's words to a Tendy names its open asks. Long labels are not clipped into `whole`. No secret or sign-in ask. The card answers an ask of one choice question; an ask with more questions, or one that is not a choice, shows its question and opens its asker. The approved card's read states are not copied. The stand-in program names only the first value it heard. |
| The machines module | Never run against a real machine. Home started without `--far` links nothing and refuses a `machines.linked` that names a machine. A Tendy on another machine: its supervisors are fixed when it is started, so a later pick on Home does not reach it. Each daemon reads its own settings: under Safety a far Tendy has every gated call refused until a rules file is chosen for its garden through Home (a path on that machine), and its `gate.safety` is read at a garden the far daemon never holds, so it is always "reviewing" and cannot be made yolo from Home (read from the code, not run). A Tendy's own tool calls reach only its own daemon. With the test code folder a far Tendy cannot mail a Home Tendy by name, because that folder's mail tool looks the name up on its own daemon first. A role the far code folder has and Home's does not would break the view. Every change of a far Tendy, its working state included, writes Home's state document. Tendies that ended on another machine are remembered only until Home restarts. No worktree, starter rules file or copied settings there. Taking a folder over stops the daemon there and its running turns, which resume on their next words: a live take-over waits for step 4. Unlinking a machine leaves its daemon running there. A start that fails is reported each time, so a machine that is off is reported once a minute. Not carried: provision, update, downgrade, update holds, files, downloads, the memory floor; slow, busy and updating link states. Where Bun and Tend live on a linked machine is in the `--far` file, and decided with the install in step 4. The two-daemon tracer takes about 34 s, because it waits the real ten seconds. |
| The ssh pipe | Never run against a real machine or gcloud: the sign-in phrases are the Rust adapter's list, matched on text gcloud prints. Who is on the other end of the lane socket is not checked, because Bun cannot read it: the owner-only folder and socket keep others out. The contract's quiet spell is lived through only by the fake. A gcloud still writing after ssh exits could lose its last words, and a sign-in fault would read as unreachable. The link sends its credential and the far daemon checks it, so the pipe carries none. |
| `settings` | Any tool's action may read any declared secret: the pull request tool reads the token the GitHub tool declares. Given secrets are read from the store when the daemon opens and held in memory, so a file changed behind the daemon is not seen until it restarts, and a given secret that cannot be read stops the daemon at start, saying which. A Tendy on a linked machine reads that machine's own store, which nothing fills from the app, so its GitHub and Linear calls say the token is not given even when Home has it. The store on disk is a file per secret that only its owner reads, not the keychain. Which settings are Home-alone or garden-alone is passed in as two lists, because a declaration has no field for it yet. A tool no role picks has its settings unseen, because the registry lists roles, not tools. A secret is kept in the store before Tend records that it was given, so a failed record leaves a secret that works and shows as not given until it is kept again. A listed setting says where its value comes from (`from`), where it would come from without the garden's own choice (`above`), and its declared default; a setting only Home may hold, secrets among them, is listed at Home alone. A secret is given through `settings.secret`, the person's own; its words are in no answer, report or state file, only in the store. A reload whose settings are refused keeps the ones before it and reports the refusal. |

## Step 3 as it stands

| Landed | What it is | Proof |
|---|---|---|
| Kept boards (`next/apps/daemon/src/boards`) | The daemon keeps one board per Tendy, a part of the state document of its own (`boards/<tendy>`), and serves `boards.propose`, `boards.drop`, `boards.discard` and `boards.lock` to the app. Until a board is first written it is its role's starter; once written it is what the data carries, whatever the starter becomes. Home's board is Home's Tendy's board. A region may bind to a core `garden.*` source or to what a tool some loaded role picks publishes. One write per change, and the data stream brings it to the page. A board outlives a change of role and an end, comes back with a restore, and goes with a forget. On the wire `boards.keep` is gone: Keep is a mark on the page only, as the approved shell rules | The module's tests on the fakes, the daemon's tests through its socket (a data frame follows a lock with no new request; the board stands after a stop and a start), and `board-changed-by-proposal` armed |
| The page's layout presses (`next/apps/app/src/board`, from `packages/gardens/src/board.tsx`) | A region with waiting proposals shows one row each (who proposed it, what it changes, Keep and Drop); a board with changes shows a strip counting them beside Discard and Lock layout. A refused change shows the daemon's reasons in the page's strip | The board's and the app's tests; walked on a real page against a throwaway daemon: a proposed region drawn in place, Keep, Drop, Discard, Lock layout, and the board unchanged after a daemon restart |
| Dropping an added region (`next/packages/protocol/src/garden-board.ts`) | Found on the real page: dropping the proposal that adds a region left a later move of it waiting with no row to drop it from, and Lock layout refused naming a proposal id. Dropping a proposal now drops the later ones that move or remove a region nothing shows any more, and a refusal names a proposal by what it does ("The proposal that moves "extra" no longer applies") | The rule's tests, and the same walk again on the fixed code |
| Tool listeners and published values (`next/apps/daemon/src/listeners`) | On Home's daemon, the listeners and published values of every tool some loaded role picks run on the world's clock: a listener looks at each due time in Tend's tool hand standing in Home, once, over the tool's own store, and `then` runs while `when` holds. The next due time comes from the schedule, periods missed while the daemon was down are skipped, a look that falls due while `then` still runs is skipped, and the last look (or, before the first, when the listener was first seen) is kept on the state document, so a restart does not put a look off. A published value is read at start, after a reload and on its period; `tools.published` and the data carry the latest, and only a changed value sends a data frame. A reload runs the new code at the next look; a listener or tool no longer there goes quiet. A throw, a late `when` or `read`, and a look the state document cannot take are reported naming the tool and the listener, and the listener looks again at its next due time. Which tools are held is one rule in the registry, shared by endings, the boards' sources and the schedule | The module's tests on the fakes and the manual clock, the SDK's published-values contract run against it, the daemon's tests through its socket (a data frame follows a restock with no new request and no Tendy started; a linked machine's daemon runs none), `home-tool-on-a-schedule` armed, and a walk on a real page: a pantry region proposed and locked, jars taken by a Tendy's call, and the region restocked on the page by itself; the pantry and its timing unchanged after a daemon restart |
| Comments, the daemon's and the Tendy's side (`next/apps/daemon/src/comments`, `next/packages/protocol/src/comments.ts`, `next/tools/board`) | Landed: a comment is on a page as a whole or on an element with its quote. The person's letter of comments mints a thread per comment in one write and reaches the page's Tendy as one letter, once under the key the page mints; the letter names each thread, what it is on and the page, and says to answer with `board.reply` and close with `board.resolve`. The person's reply is mailed once; a Tendy's reply mails nobody. The person and the page's own Tendy resolve and reopen. `board.threads` reads a Tendy's open threads and `board.reopen` reopens one; the Builder and the Gardener pick them. The data frame carries the threads of the pages a Tendy holds now, with replies and who resolved. Threads go with the forget; a pruned page's threads come back when it is drawn again. An html page takes comments on the page as a whole only | The module on its fakes; the SDK's `comments` contract on both benches (5 cases); through the daemon's socket in `compose.test.ts`: two comments in one letter, the Tendy's reply and resolve by its tool, the data frame; a comment never becomes a line the person typed (`told`) |
| Comments, the page's side (`next/apps/app/src/comments`, `next/packages/view` a page drawing names its Tendy) | Landed: a region that shows a page has a Comment mode (the press, N and Esc). On a markdown page each top-level block and "The page as a whole" are controls reached by Tab and the arrow keys; an html page offers the page as a whole only, so its Comment press opens the composer at once. A comment is on the block's place among blocks of its tag (`p:nth-of-type(2)`) with the selected words, else the block's words, as its quote. The composer and the threads open in the flow under their block. A committed comment is a draft, marked "Not sent", reworded or deleted; one line counts the drafts and one Send puts every draft of that page's Tendy in one letter under a key from the id source the app is handed; a refused Send keeps the drafts and "Try again" sends them as they are now under the same key. A thread shows on the block its selector names while that block holds the quote, else on the first block that holds it, else at the page level saying the words it was on have changed. Reply, Resolve and Reopen call the procedures and show a refusal with "Try again". Numbered pins sit inside their block; the heading counts open threads; resolved ones are in one "Resolved" fold | The rendered region on the view's fake data, the fake client and controlled ids and clock (49 new cases across the app, the view and the client; the builder reports each guard broken once, and the two try-again cases were broken again in review); walked on a real page against a throwaway daemon with a stand-in program: two drafts sent as one letter, the Tendy's reply and resolve by its tool shown on the page, the person's reply reaching the Tendy, a thread re-placed after blocks were added above, moved to the page level when its words were removed, Resolve and Reopen from the page, and an html page taking the page as a whole only |
| A supervisor's listeners (`next/apps/daemon/src/listeners`, `tend.covered`) | Landed: for each Tendy that picks a supervisor role, each listener that role declares runs as one unit on Home's daemon. It looks as that supervisor, over the store the role's `then` is handed when it judges a call, first one period after the pick, and `tend.covered()` reads the Tendy that picked it and those below, a helper not among them; a hand whose pick was dropped reads nothing. A pick by a Tendy on a linked machine runs at Home. A crash, a late look and a refused call are reported naming the role, the listener and the Tendy that picked it, and nobody is mailed. A role that only listens can be picked; one that neither supervises nor listens is refused in those words. The runtime opens a supervisor's hand in one place for the gate and the listeners | The module on its fakes (a unit per pick, two pickers, a dropped and a changed pick, the picker ended, across a reopen, the failures, a far picker); the contract's last case on the daemon's bench, which now runs every suite but `taughtListeners` (35 cases); `tendy.handOff` through the daemon's socket in `compose.test.ts` |
| The page comes back by itself (`next/apps/app/src/garden-app.tsx`) | Landed: when the data stream is over the page dials again after 1, 2 and then every 3 s (since 19 November; it was 1, 2, 4, 8 and then every 15 s), on the clock it is handed; data arriving starts the ladder over. Once a board has been shown it stays on screen with its tabs, drafts and open conversation, and one line under it says since when Tend has not been reachable and that the page is trying again, with a "Try now" press that dials at once. Before any data the not-reachable page says it is trying again too. A page's markdown headings take three sizes by level on a canvas page (22, 18 and 15 px; the 18 px size is new) and one size in a transcript row | The fake client and a controlled clock: the ladder, the reset, the press, the unmount, the first dial that fails, the draft and the tab kept. Walked on a real page against a throwaway daemon: the daemon stopped and started twice, once with the board shown and once before any data, and the page came back each time with no press, the draft still in its box |
| The SDK's contract on the daemon (`next/apps/daemon/src/runtime/contract.test.ts`, `runtime/test-support/bench.ts`) | Landed: one bench runs the SDK's contract suites on the daemon's real runtime with its real modules (the roster, the gate, admission, the hand-offs, the boards, the asks, mail, the stores on the state writer) and fakes only at the world. It runs `calls`, `stores`, `supervisors`, `handOffs`, `briefs`, `tendies`, `asks` and `proposals`; `listeners` and `published` stay on the listeners module's own bench. Three places the daemon broke a promise are fixed: a start whose brief names a call the receiving role does not pick is refused, as a hand-off's brief already was; a supervisor's mail to a Tendy it covers is refused, so a Tendy never hears from its supervisor (its own helper still does, which the reviewer tracers and the acceptance run hold); and a Tendy's roster leaves out supervisors' helpers. The refusal names the Tendy, not its id, in one sentence both benches share | 28 contract cases on the daemon's bench; each daemon fix broken on purpose fails its case; the hand-off and proposal benches the runtime had are gone, their cases run here |
| The Fixer role (`next/roles/fixer`) | Landed: the Fixer is an agent role for one fix round on a pull request it is handed: it picks the `pr` reads, `pr.reply`, `pr.progress`, `pr.edit`, `pr.attach`, push and squash, the tunnels, mail, asks and `tendy.peers`, and nothing that merges, gates, reviews or resolves a thread. Since 16 November it picks `tendy.start` too, with the Builder's words on where a start goes. Its skill `fixing` is the old fix brief trimmed (from `examples/stations/brian/lib/pr-station/briefs.ts`): every finding a hypothesis checked first; each answered where it was made; a round with nothing to change leaves the head alone; a rebase or force-push only for a conflict or a refused rebase; a conflicting draft gets the rebase-only pass and stays a draft; on the adr label every push waits for "Push it.". It names no Tendy, no role to send work back to and no flow after the fix. `fixer.repository` is declared empty | The action on the SDK's bench; the role's picks, its setting and each kept line as an assertion on the skill's words; the roles tracer on the real code folder with the stand-in program (the five roles load, a Fixer started from Home is launched in its worktree with its skill where its program reads it) |
| A Tendy proposes a change to its own board (`tend.propose`, `next/tools/board`, `next/apps/daemon/src/boards`) | Landed: the `board` tool has `add`, `move` and `remove`, each one edit on the caller's own board; no action names a board, so a Tendy cannot propose for another's, Home's included, and Home's Tendy proposes for Home's. A source's parameters are written as name=value pairs joined by `&`. The proposal is stamped as the Tendy's and the page reads "Proposed by <its name>"; the person keeps, drops, discards and locks it as their own. The person's hand, a supervisor and a tool's own hand are refused in words, as is an edit that does not read. The same rule and limits as the person's proposal, and one new refusal for both: a proposal that would leave the board as it already is with what waits is refused naming the region (in the protocol's rule, so the bench and the daemon share it). A Tendy on another machine is refused as not built. The Builder and the Gardener pick the three actions | The SDK's contract on the bench and on the daemon's runtime with the real boards module; the tool, the boards module and the protocol's rule on their own; through the daemon's socket with a Builder's credential (a data frame carries the proposal by the Builder, the person locks it onto the template). And on a real page against a throwaway daemon with the stand-in program: a Builder's `board.add` showed "1 change to this layout" and "Proposed by Willow · adds this" with no reload, Lock layout put the region on the board, its `board.remove` showed "removes this" and the lock took it off; an overlapping move and a region that is not there were refused in the rule's words. The first build refused every removal as changing nothing; found in review, fixed test-first |
| What a Tendy puts on its board (`next/apps/daemon/src/draws`) | A Tendy fills a region of its own board with a page: the `board` tool's `page` action keeps the body and makes that region's draw a page. Only a Tendy fills, only its own board, and only a region its kept board binds to `garden.canvas` or `garden.drawing`; anything else is refused naming the regions it can fill. One draw per region, and a page nothing shows any more is dropped in the same write. A page holds at most 131,072 characters and a Tendy keeps at most 2 MiB (the old tree's limits), refused in words that say to split the page. Kept on the state document, one part per Tendy (`draws/<tendy>`), one write per call, none when nothing changed. It outlives a restart, a change of role and an end, is back with a restore and goes with a forget. The data carries the draws and pages of every live Tendy whose region is still one it fills. The Builder and the Gardener pick `board.page` | The module's tests on the fakes (each guard fails a test when it is taken out), the daemon's tests through its socket with a Tendy's credential (a data frame follows a page with no new request; the page stands after a stop and a start and after the Builder becomes a Fixer; an ended Tendy's page leaves the data, a restore brings it back, a forget removes its part) |
| The canvas shows the page (`next/apps/app/src/regions`, frame from `packages/gardens/src/regions.tsx`) | A canvas or drawing region shows what its own Tendy put there. A markdown page is drawn by the transcript's markdown, so no raw HTML reaches the page. An html page is the Tendy's own document in a frame with no script and no network (`sandbox=""`, a content policy before the body). A page whose body has not arrived says so; a view keeps its words and who drew it; an empty canvas still says it is empty. The app hands links and the clipboard to a page's markdown at its root | The view's and the regions' tests, the view contract's three new rules, and a walk on a real page against a throwaway daemon: a Builder paged markdown onto its canvas (headings, a list, a code block, a table; a `<script>` shown as text), replaced it with an html page with no reload (its script and its image request both blocked by the frame), a region that is not its own refused naming `canvas`, and the page still there after a daemon restart, in light and dark |
| A Tendy's listeners (`next/apps/daemon/src/listeners`) | A listener is one Tendy's own, as a Worker's monitor was. Each Tendy of Home's daemon has one unit per listener its role declares and one per listener of each tool its role picks. A look runs as that Tendy: its own caller, in its garden, so its calls are admitted to what its role picks and judged by the supervisors over it. A role's listener looks over the role's store; a tool's looks over the tool's one store, shared by every Tendy that uses the tool, so a tool keeps one cache while its listeners stay independent. Two Tendies picking one tool have two units on their own timing and neither knows of the other. The units follow the roster: a start is first seen at its start, a role change drops the old units and starts the new ones in one write, an end drops them, a restore starts them again, and a forget leaves no part. The schedule is the published values' own (one look per due time, missed periods skipped, a look skipped while `then` runs), kept under the Tendy on the state document, so a restart does not put a look off. A failure (a throw, a late `when`, a look the state cannot take, a refused call of its `then`) is reported naming the Tendy and mailed to that Tendy from Tend, once when it starts failing and not again until it has worked. Nothing listens in Home's name: the pantry looks as Home's Tendy because the Gardener picks it. Published values are still one read per tool on Home's daemon, in Tend's tool hand, unjudged | The module's tests on the fakes and the manual clock (each guard fails a test when taken out), the SDK's listener contract run against the daemon's module, the daemon's tests through its socket (Home's Tendy and a second Tendy picking one tool each get their own looks over the one store; a Tendy wearing a listening role looks with no words sent to it, is quiet after it takes another role, and keeps its timing across a stop and a start), `home-tool-on-a-schedule` and `builder-becomes-fixer`, whose Fixer now listens |
| The link carries calls both ways (`next/apps/daemon/src/link`) | The daemon on the linked machine can call a named procedure Home serves, on the link Home dialled: an id, an answer or a failure, a cancel that reaches the running procedure, and the bulk lane for what is large (Home opens it, since the far side opens no lanes). Home gives every procedure the machine it linked under that name, never anything from the frame or the input. Home keeps its answers per link, so a call resent after a redial is answered from what Home kept and never runs twice. While Home has been gone longer than a ping's wait, a far call answers at once that Home is unreachable and when it tries again; a call Home was sent before it was lost answers as unanswered, since Home may have run it | The link's tests on the fake pipe and the manual clock, every earlier link test unchanged; two guards (the resend, the down check) each fail a test when taken out |
| A second daemon in the acceptance harness (`next/tests/acceptance`) | A scenario that asks for two daemons gets Home and a second machine linked the way a person links one: the `machines.linked` setting, Home starting the far daemon through the fake pipe, the credential on its input. Two state documents, two fake programs, one manual clock that drives the redials. The harness can cut and restore the link. `on-a-second-machine` is rewritten to the ruling and waits only on the far daemon passing a Tendy's call to Home | The harness's own tests (a Builder started from Home runs on the second machine, its words come back through Home, each daemon is reached as itself; the link is cut and restored), which fail in words and do not hang when the far daemon never starts |
| Home runs a far Tendy's calls (`next/apps/daemon/src/machines/calls.ts`, `compose.ts`) | Landed: a linked daemon checks a Tendy's credential as before and then passes its `tools.call` (the wire and the program's own bridge), its program's list of tools and `gate.judge` to Home; it runs none itself, and refuses to start without a link to Home. Home runs them as that Tendy only when its listing places the Tendy on the machine the link names; Home's own Tendy, another machine's and an unknown one are refused by name. Then it is Home's admission, gate, supervisors, settings, secrets and tool stores, as for a Tendy on Home's machine: the supervisors and the chain of gardens Home holds cover far Tendies. Home never takes the forward path. While Home is unreachable a call and a program's command say so and when Home tries again, never as a supervisor's refusal, and the program keeps the last tool list Home sent. A call Home was sent and never answered says it may have run. What needs the Tendy's own machine from Home is refused as not built for a Tendy on another machine, naming it and its machine: starting a Tendy under it, ending it from a tool, reading what it was told, drawing or paging on its board, pushing and squashing | The module on the fake pipe and the manual clock; two composed daemons over the fake pipe in `compose.test.ts` (the call lands in Home's store and not the far state, a supervisor and a setting chosen at Home apply, each refusal); the harness's two daemons with the link cut and restored; `on-a-second-machine` armed, eight of eight. Broken on purpose, each failing tests: the far daemon running the call itself, Home skipping the machine check, Home forwarding, the sent-or-not mark |
| A page's words are fetched, not sent in every frame (`next/apps/daemon/src/draws`, `boards.page`, `next/apps/app/src/pages`) | Landed: a data frame names a Tendy's page by its format and a revision and never carries its words. Each Tendy's draws keep one counter that only goes up: a page written with other words takes the next number, the same words keep theirs, and a page dropped and drawn again is higher than it ever was. `boards.page` answers one page's words and revision, and refuses in words a Tendy not listed, a page not held, an ended Tendy and a Tendy on another machine. The page asks when a region that shows the page is on screen, once for any number of regions and tabs, and again when the revision moves; the words on screen stay until the new ones arrive, a late older answer is dropped, a page the data stops naming is let go. With nothing to show, the region says the page is loading by name, or the refusal's words with "Try again"; a page refused because nothing answered is asked again by itself when data next arrives. `boards.pages` is gone. The dev page's proxy answers a refusal a person can read when the daemon is down, so the page reads "nothing answers at the daemon's address" | The draws' tests case by case, the daemon's through its socket (the frame's bytes hold no word of the page; each refusal by its words), the app's through the rendered region on controlled time. Walked on a real page against a throwaway daemon: a frame naming a 108,000-character page is 2,207 bytes; one call on opening a board, one per new revision, none for the same words; with the daemon stopped the page keeps its words, and a page not yet read shows the line and comes back by itself, on a markdown and an html page. Mutations checked |
| Gauges and diagnostics, not wired (`next/packages/world` gauges, `next/apps/daemon/src/diagnostics`, from `apps/daemon/src/runtime/main-thread-watch.ts`, `heap-bytes.ts`, `main-thread-cpu.ts`, `diagnostics/log-groups.ts`) | Landed: the world offers the heap in use and the main thread's CPU time as readings that answer nothing instead of throwing (R-675). `diagnostics` takes the clock, the gauges and a sink: entries with one kind, reason and subject are one group with a count, written at first and then at most once a minute with how often they came, 200 groups kept; a `report` any module can be handed; named phases with how long each took; a beat every 250 ms that reports a main thread blocked for more than a second with what was running and what garbage collection freed; a line for each minute the main thread used more than half a core, naming who held it. The heap is read at beats only (R-630). An unreadable gauge is said once an hour. Nothing in `compose.ts` or `main.ts` calls it yet | The world's contract on the real and the fake world; the module on the fake world and the manual clock, every guard broken once on purpose. Found in review and fixed: a repeat that never came again was never written |
| A folder no daemon made is refused (`next/apps/daemon/src/compose.ts`) | Landed: the daemon marks the folder it is given (`tend-daemon-folder`) before it writes anything else there, and refuses a folder that holds files and no mark, and a path that is a file, writing nothing. A missing or an empty folder is taken and made the owner's only. The two named folders (`~/.config/tend` and this build's own support folder) are still refused first. This replaces relying on the app's name: the guard named `dev.tend`, and the installed app keeps its files under another name | The daemon's tests on real folders (refused with nothing written; a file; a missing and an empty folder taken, and again on the next start), each guard broken once on purpose |
| A Tendy cut off by a restart carries on (`next/apps/daemon/src/boot`, `tendies`, `turns`, from `apps/daemon/src/bootstrap/boot-revive.ts`) | Landed: a live Tendy's record keeps whether a turn of its own was running, set at the turn's start and cleared at its end or a stop by a hand. The daemon's own stop no longer reads as the turn ending, so a turn cut off by a stop or a crash is still known after the restart. After the socket listens, each Tendy this daemon runs whose turn was running is launched again on its own conversation and told once, from Tend, "Continue the interrupted work.", one at a time in the order the turns started, the next after the one before is up or after 2 s; the start never waits for it. A resting Tendy is left resting. Until it is back a cut Tendy shows as stopped by the daemon. One that cannot be launched (its role gone, its launch refused) stays cut, is reported by name with the reason, and is told when it next wakes. Words that reach a cut Tendy first wake it as before and the revive tells it nothing | The tendies' and the revive's tests on fakes and the manual clock, the daemon's through its socket on one folder, every guard broken once on purpose. Walked on a throwaway daemon with the stand-in program: a Builder cut mid-turn by a clean stop was told once and answered, a resting one was not launched, a third start told nobody; two Builders mid-turn when the daemon was killed outright both came back, each told once, in the order their turns started |
| The start in phases, a stop with a deadline, diagnostics wired (`next/apps/daemon/src/scope/stop.ts`, `main.ts`, `compose.ts`, from `apps/daemon/src/bootstrap/daemon-sidecar-lifecycle.ts`, `runtime/shutdown-budget.ts`) | Landed: `main.ts` makes one diagnostics first, with its watch running until the stop begins, and its `report` is the one every module is handed. The start is stamped phase by phase (the folder, the state document, the code, the Tendies, the modules, the socket, the revive) and writes one line once the socket listens: `started in N ms: the folder N ms, …`; a refused or interrupted start writes none. A procedure's dispatch, a tool's action and a listener's look run as held work, so a blocked beat names them. The stop is one promise for every caller: programs the daemon started are told to end at once with serving and drained after it; a stop that ends within 5 s exits 0, during the start too; one that does not names what had not stopped (the start, serving, the programs it started, its background work) and exits 1. A start step that never settles does not hold the stop past the deadline, and the state document is let go at once so a second daemon on the folder starts straight after | The stop on the manual clock case by case; the daemon's tests through its socket (phases in order, the line once after the socket, a start refused while the roster opens stamped as far as the Tendies, a blocked beat naming a procedure and a listener's look, a hung code build stopped by the deadline and a second daemon then running); the runtime's test that an action runs held under its call's name; guards broken on purpose. Read on throwaway daemons: the start line (about 70 ms, 60 of them the code); a stop with a Builder mid-turn exits 0 in 46 ms with no program left; a program that ignores the signal is still ended and the stop exits 0 in 49 ms; after a clean stop and after a kill the cut-off Builder is told once to continue |
| A daemon says which build it runs (`next/packages/protocol/src/health.ts`, `main.ts`, `serve`, `machines/linking.ts`) | Landed: `main.ts` takes a required `--build <name>` (letters, digits, `.`, `-`, `_`, at most 64), told by whoever launches it and never guessed. `GET /v1/health` answers the build and when the socket began to listen. `daemon.report`, for the person's credential, answers the build, the start's phases with their lengths and the grouped log, newest seen first. Each time a link connects Home asks the far daemon its build over the link; `machines.links` carries it while connected, and a build that differs from Home's is logged once per connection: `devbox runs build X, and Home runs Y`. Nothing is refused on a difference | The protocol's tests and fixtures, serve's, the daemon's through its socket, the link on its fakes (heard on connect and after a redial, a difference logged once per connection, a match not), the flags through real launches, and two real daemons on this Mac given different builds: Home's `machines.links` names devbox's build and Home's report holds the difference once. Read on a throwaway daemon: health, the report, and a launch without `--build` ending on the usage line |

| Module | Limit |
|---|---|
| A page's words are fetched, not sent in every frame | Nothing is kept across a reload: every open page is read again. A refusal other than "nothing answered" waits for "Try again". A page refused as unreachable is asked again on new data even when no region shows it any more. A far Tendy's page is refused, naming it and its machine. With a long page the whole board scrolls, the conversation with it |
| Gauges and diagnostics, not wired | Wired on 16 November (see "The start in phases"). The grouped log is not on the wire or on any page yet. Not carried: the sampler that names hot frames (R-620, R-626), sliced parses (R-603), page reads counted by reader |
| A daemon says which build it runs | A build is whatever its launcher says: nothing checks it against the code. A link reads connected for one round trip before Home has heard its build. A linked daemon's own report cannot be read through Home. A log group keeps its latest words, not its first. No page shows any of it |
| The start in phases, a stop with a deadline, diagnostics wired | A call is named only for the time it holds the main thread before its first wait; what blocks later in it has no name until the sampler is carried (R-620, R-626). A late stop names phases, not single owners, and there is one grace for the whole stop. The late-stop line is proven on the manual clock only: no real daemon was made to run past it. A signal in the first 85 ms or so, while the modules load, ends the process by the signal (exit 143) with nothing written. A stop during the start leaves the folder's mark, the state document's lock file and `builds/` |
| A Tendy cut off by a restart carries on | A turn that finishes by itself in the instant the daemon is stopping is not recorded as finished, so that Tendy is told to continue once after the restart. Why a Tendy was not revived is in the daemon's report only: the page shows "interrupted by a restart" and no reason. A launch that hangs while the daemon stops holds the stop, until the stop has a deadline. Two state writes per turn. The linked daemon runs the same call over its own Tendies; no test crosses a real link. Not built: program groups left behind by a crash, a program that dies while the daemon lives |
| A folder no daemon made is refused | A folder holding only the mark's name is taken as a daemon's whoever made it. An empty folder open to others is made the owner's only without asking |
| The link carries calls both ways | The far side notices a lost link only when its lane ends, so a dead connection that never closes leaves a call waiting until its caller gives up. The wait in the "Home is unreachable" answer is an estimate. Home trusts whoever holds the link credential on a lane Home opened to say what it asks; it does not check which Tendy is behind a call (the slice that forwards calls does) |
| Home runs a far Tendy's calls | Home authorises a far Tendy on what its machine's daemon lists: the Tendy's role, its parent and its supervisor picks come from that listing, so a daemon holding the link credential can list a Tendy of its own with any role and no supervisor and have Home run calls as it, with Home's secrets (flagged by the commit's security review; to settle with where a far Tendy's record is kept). Every tool call a program makes through its bridge asks Home for the tool list first, so it is two trips. The far daemon still keeps what nothing reads now: its gate journal, tool stores (its own `ended` hooks still run there, by the builder's report, not checked), asks, boards, draws, settings parts and its own Gardener. By the builder's report, with no test of its own: a supervisor's helper for a far Tendy starts at Home when the supervisor was picked in a Home garden, and its reading of what the far Tendy was told is refused; picked on the far Tendy's own garden its start is refused. So Safety's reviewer cannot yet check a far Tendy's call. A far Tendy has no listeners. "Lands once across a redial" is proved with a call held at Home in the module's tests and with a call made while down on the harness; the harness cannot hold a call in flight across a cut. The tool list while down is proved in the module's tests only. Not proved on two real machines |
| A Tendy's listeners | Home's daemon runs the listeners of a Tendy on another machine. Who was told of a failing listener is kept in memory, so a listener still failing after a restart tells its Tendy once more. A tool's author keys what is one Tendy's by that Tendy in the tool's shared store; nothing does it for them. The `pr` tool trusts a pull request's facts only from Tend's own tool hand, and a listener no longer runs in that hand, so its keep-rules listener, when built, reads GitHub again unless that trust is redrawn. Not built: a supervisor's own listeners, a Tendy's own listener sent as source (`tend.listen`), `tend.handOff` |
| The page comes back by itself | A press made while Tend is away is not kept or sent again: it shows the client's own refusal. The board is not greyed while it is stale; the line is what says so. The walk's stop was a clean stop of the daemon, not a dropped network |
| Comments, the daemon's and the Tendy's side | The letters come from Tend ("The person left…"), not in the person's hand: mail refuses the person's hand. The person's same words twice in a row on a thread are one reply, so a reply sent again after its letter failed is not added twice. A reply on an ended Tendy's thread is refused. Not built: marks, a comment that answers an ask, Safety reading comments, comments on a far Tendy's page (refused, naming it and its machine). Under Safety the `board` actions need rules in the person's rules file like any other call |
| Comments, the page's side | Drafts live in the page only: a reload loses them, and the Mac and the phone do not share one. A refused Send sent again goes under the same key with the drafts as they are now; if the first try was kept by the daemon and only its mail failed, the daemon delivers what it kept and a rewording made in between is lost. No WebKit proof that opening a composer never scrolls the page (every focus call asks not to; R-546's scrolling is not carried). An html page is drawn on its own white ground in dark mode. A region shows one page, so a thread on a page the Tendy has drawn over is out of sight until that page is drawn again. Not built: marks on a page, comments on a structured view, a phone layout |
| A supervisor's listeners | No real role listens as a supervisor yet. A call a supervisor's listener makes is admitted only if its role picks it, and no supervisor judges it: it runs and is recorded. A failing one is on no page. A linked daemon runs no listeners at all, so a role's own listeners for a Tendy on another machine still run nowhere |
| The SDK's contract on the daemon | Three supervisor cases compare the refusal's first paragraph only, because the daemon's gate adds its count of refusals after it. The wrong-label case asks only that the labels are named: the daemon names the question, the SDK's bench names the ask. |
| The Fixer role | A Tendy started as a Fixer gets a worktree on a branch of its own, so it cannot commit on the pull request's branch as its skill says; the Fixer is a role the Builder takes (decided 16 November), which nothing does yet. Not carried from the old brief: the lines written per pull request (conflicting, promoted, failing checks, changes requested), a rebase after a parent merged, the fix report, the database a test run needs (no tool yet), and every line that said who gets the result. The old brief said to resolve no thread, so the Fixer does not pick `pr.resolve` |
| A Tendy proposes a change to its own board | Lock layout applies every waiting proposal, so one a Tendy makes between the person reading the board and pressing Lock is locked unseen (flagged by the commit's security review; the fix is a lock that names what the person saw, which changes the wire). A Tendy cannot drop its own proposal. A role's code does not propose in its own hand. Under Safety the three actions need a rule in the person's rules file like any other call. The walk ran with the garden set to yolo for that reason |
| What a Tendy puts on its board | Under Safety a Tendy's `board.page` needs a rule in the person's rules file like any other call; with no rules file chosen it is refused. Only an agent's page is built: no role or tool draws a view yet, a view's presses do nothing, and `tend.reply`, `tend.resolve` and comments on a page are step 4. A Tendy on another machine keeps its board there and Home does not show it. A kept part this version cannot read is left alone, refused in words and reported once per daemon run |
| The canvas shows the page | The markdown is the conversation's: every heading is drawn at one small size, so a page's title is no larger than its text. A markdown page under the floating Tendy's bottom seat is given room at its foot the height of the Tendy (less when it is tucked away), so its last lines and a thread's Reply and Resolve scroll clear; an html page's frame, a region the Tendy was carried to the top of, and regions that show no page get none. A drawn view is shown as its words only |
| Tool listeners and published values | Listeners moved to each Tendy on 15 November (see "A Tendy's listeners"); what is left here is published values. A linked machine's daemon runs no schedule. Published values are held in memory and read again at start. At stop a `then` still running is not cut: its calls answer that the daemon is stopping, and a store write after the state is let go fails and is reported. No tool in `next/tools` listens or publishes yet: the proof runs on the acceptance code's pantry |
| Kept boards | Only the person changes a board, and only over the wire: the page has no way to make a proposal, and a Tendy or a role cannot propose yet. A board on another machine is refused, naming the machine. A board kept in a shape this version cannot read shows its role's starter, every change to it is refused in words, and nothing reports it. A lock is still refused while a proposal on a shown region no longer applies (the person drops it by its row). A garden cannot name a kept template as its board |
| The page's layout presses | Keep marks are the page's own and are gone when the board is drawn afresh. Every act the view names now has a call; a new act added later falls through to the lock call until the chain names it |

## The app, slice by slice

The page in `next/apps/app` today (`page.tsx`, `talk.tsx`, `tendies.tsx`) is
the tracer's test page. It is not the design. The design is the garden shell
Brian approved on the patched version: `packages/gardens`, mounted by
`packages/renderer/src/app/GardenApp.tsx`. It is copied whole, one commit
per piece with its tests, and the test page is deleted in the commit that
mounts the shell.

The view model is already in `next/packages/view` (step 0), so each slice
below is components over it.

| Slice | What it is | From | Home | Step |
|---|---|---|---|---|
| Tokens | Colours, text voices, fonts, light and dark | `packages/kit/src/design-system.css` | `next/apps/app/src/design-system.css` (begun) | 2 |
| Face | The drawn Tendy: poses, the seven colour sheets, sizes | `packages/gardens/src/sprite.tsx`, `sprite-poses.ts`, `assets/` | `next/apps/app/src/face/` | 2 |
| Shell | Tabs, the sidebar, Home as the first board | `shell.tsx`, `tabs.ts` | `next/apps/app/src/shell/` | 2 |
| Board | Regions placed from a template; the floating Tendy, its tray and corner seats; a region's own error | `board.tsx` | `next/apps/app/src/board/` | 2 |
| Regions | Tendy header, Tendies, Tendies started, gardens, bound list, always running, drawn | `regions.tsx` | `next/apps/app/src/regions/` | 2 |
| Transcript, composer | The conversation region: rows, mail rows, who said it, the composer | `packages/renderer/src` (chat, composer) | `next/apps/app/src/transcript/`, `composer/` | 2 |
| Settings | The settings page, with the theme switch | `packages/renderer/src` | `next/apps/app/src/settings/` | 2 |
| Asks | The needs-you region and its cards; answering from the board | `regions.tsx` (`NeedsYou`, `AskCard`) | `next/apps/app/src/regions/` | 2 (landed with the daemon's asks) |
| Canvas | The canvas region, asks pinned on it | `regions.tsx` (`Canvas`) | `next/apps/app/src/regions/` | 3 |
| Layout changes | Proposed regions, keep, drop, discard, lock | `board.tsx` (`Proposed`, `LayoutChanges`) | `next/apps/app/src/board/` | 3 |
| Palette, archive | ⌘K, the archive page | `packages/renderer/src` | `next/apps/app/src/palette/` | 3 |
| Comments | Comment mode, drafts and one Send, pins, threads in the flow | `packages/renderer/src` (read for the behaviour) | `next/apps/app/src/comments/` | 4 (landed) |

The "From" of settings, palette, archive and comments is read when each is
briefed; the rest was read on 14 November.

How each slice is checked against what Brian saw:

1. Its tests come with it (`board.test.tsx`, `shell.test.tsx`,
   `views.test.tsx`, the sprite tests), changed only where a name changed.
2. One made-up garden is drawn by both shells, the old one through
   `GardenApp.tsx` and the new one through `next/apps/app`, at the same
   window size, in light and in dark. The agent compares the screenshots
   region by region and puts them in the pull request.
3. A difference is a defect in the slice unless this file names it as
   meant.

## The port, where it changed a decided model

Each port slice starts from the old code and is recorded in
`status.md`. These changed something this file had decided:

- **A program's own question is an ask** (slice 22, 19 November).
  The asks keeper holds it in the same record as a Tendy's own,
  with `askedBy: "tendy" | "program"`. It is answered to the
  program through the turn (`Running.answer`), never by mail, and
  the person may dismiss it (`asks.dismiss`); a Tendy's own ask is
  still not dismissed. The programs contract gains the events
  `asked` and `ask-taken-back`. A reply the question marks hidden
  is never written: `asks.answer` carrying one is refused while its
  machine's link is down (`neverWritten` on the kept-call route)
  where any other answer waits in the list.
- **Files are kept per Tendy** (slice 4, 19 November). `tendies.say`
  carries `files: FileId[]`, required. `files.begin`, `append`,
  `complete` and `discard` are addressed to the daemon that runs
  the Tendy and are not kept while a link is down. The daemon keeps
  a file under that Tendy's conversation folder with a side file
  saying what it is and whether it is unsent, sent or handed back;
  the bounds are the old store's (2 GiB for the machine, 1 GiB left
  free). A person row carries its files. The programs contract's
  `Delivery` carries `attachments`, and each program says its
  `limits()`; the daemon refuses a send over them before it queues,
  since queued messages are not joined into one turn.
- **A Tendy is served with what its program says about itself**
  (slice 6, 19 November). The programs contract gains the events
  `facts` (an ordered list of `{ id, label, value }`) and
  `limit-warning`, and `context-reset` carries `summary: string |
  null`, never optional. The turns module keeps a Tendy's last
  facts in memory (an empty set keeps the last; a start over and
  the Tendy's end clear them) and a warning until the second settle
  after it. The models module hands out the spent mark for the
  account and window a Tendy runs on. `tendies.hosting` gains
  `facts: readonly Fact[]` and `limit: LimitShown | null`, answered
  by the daemon that runs the Tendy. `WorkState`'s verb is
  `compacting` while the program compacts. Nothing of this is
  written to disk: after a daemon restart the line is empty until
  the program speaks again.
- **The person can ask a program to compact, and a program lists
  its commands** (slice 9, 19 November). The programs contract
  gains `Running.compact()`, `compact` in a program's capabilities
  and the event `commands`. `tendies.compact` is the person's hand
  alone, addressed to the daemon that runs the Tendy, refused
  unless the Tendy is idle with no ask open, and not kept while a
  link is down. `tendies.hosting` gains `can: { steer, compact }`
  and `commands`, from what the turns module keeps. A compaction
  is over at `context-reset`, at `compaction-failed`, when the
  program's turn ends, or when the program exits: words held for
  it then go. `/reload` is not a call: it is a `tendies.say` of
  the program's own command, sent to go after the run.
- **A conversation can go back to an earlier message** (slice
  10, 19 November). The transcript stays append-only and gains
  the row `wentBack { before }`: the rows from `before` up to the
  marker no longer stand, and the transcript store is the one
  owner of that; no reader filters for itself. `tendies.goBack {
  tendy, row }` is the person's hand alone, addressed to the
  daemon that runs the Tendy, refused unless the Tendy is idle
  with no ask open and nothing queued or held, and not kept while
  a link is down. It follows start over's steps (the run ends,
  the resume token is dropped) and launches the same program
  fresh; the hand-off gains the reason `wentBack`, whose headline
  is "Returned to an earlier message. Workspace files are
  unchanged." No program is asked to go back or to fork. The
  marker is written last, as start over's is: the conversation
  rests, the run ends, the token is dropped, then the marker is
  written (`conversations.goBack` takes what must end first as a
  function and writes nothing if it is refused).
- **A Tendy gives the person a file, and a file link opens on its
  machine** (slice 11, 19 November). The SDK gains
  `tend.give(path, label)`, a Tendy's own call alone; the tool is
  `files.give`. The giving daemon keeps a private copy under the
  Tendy's conversation folder until the Tendy is forgotten, and
  answers `files.given` (a waiting read of its listing) and
  `files.read` (pieces) over the link in Tend's hand alone. Only
  the daemon that dials downloads, into
  `~/Downloads/Tend/<the Tendy's name when it gave>/`, and serves
  `downloads.list`, `.retry` and `.again` to the app. The world
  gains a ranged read, a bounded private copy and a placing that
  never overwrites. `machines.links` answers each machine's ssh
  host. The window gains two commands: `reveal_download`, which
  shows only a folder inside `~/Downloads/Tend`, and
  `open_machine_file`, which opens a file in the editor (through
  the machine's ssh host for a linked machine) and never through
  the system opener, so nothing a Tendy names is launched.
- **A program's widgets, its skills, and carrying an interrupted
  turn on** (slice 13, 19 November). The programs contract gains
  the event `widget` (a key, above or below, its lines, or none
  for removed) and a turn event `interrupted`, told before
  `ended` when the person's Stop settles a turn of work or the
  program ends mid-turn; never for Tend's own stop or a
  shutdown. A command carries its kind (`tendSkill`, `ownSkill`,
  `command`, `unsaid`). The conversations module keeps a Tendy's
  widgets in memory beside its facts and clears them where it
  clears those. A live Tendy's record gains `interrupted`,
  cleared when a turn starts, by start over and by going back.
  `tendies.continue` hands "Continue the interrupted work." to
  the conversation as Tend's words and counts as one turn. Words
  sent now to a Tendy that is still being revived drop the owed
  continue words.
- **A tool's file edits, and what a letter is about** (slices 12
  and 14, 19 November). The programs contract gains the event
  `tool-edits`: the edits of one call, each `numbered` (a diff
  with line numbers) or `unnumbered` (old and new text), with
  its path. Each adapter hands over its own program's edits and
  the page never asks which program it was. A tool's row keeps
  `edits`, bounded, with whether they were cut; `edits` is a
  part the page can ask for whole. A mail row gains `about`:
  `nothing`, `comments` on a page's threads, or a `reply` on
  one. A delivery carries `letter`, the letter's own words and
  its `about`, or none for words that are not a letter; the row
  keeps those words while the program is handed the framed
  text. A queued say carries who it is from, and a queued letter
  has an id, so the person can steer it. `mail.send` takes
  `about`. A recording of a program reads `tool-edits` back.
- **Notices, the archive's machine, and the palette's history**
  (slices 18 and 20, 19 November). The page takes a notifier and
  the window's focus as ports; only the main window is given a
  real one, and the window's own `notify` command is the only
  way to the system (the notification plugin's commands are not
  opened to the page). The command checks its title and body and
  keeps the answer to the permission question for the life of
  the window. An archived line carries `machine`. The palette's
  history is its own module of the daemon, kept as the part
  `palette/runs` through the state writer, read and written by
  two calls that are the person's alone and never forwarded; a
  part that does not decode is refused in words and left as it
  is. `tendies.transcript` joins restore and forget as a call
  sent to the machine that keeps an ended Tendy.
- **A machine's report is asked of that machine** (slice 21, 19
  November). `daemon.report` takes the machine it is about and
  is addressed to it, so Home's routing carries it across the
  link as it carries a tool's run; the page asks each machine
  that is here or connected and draws a machine that is not
  from its link's state. A tab's subject gains `health`; like
  settings and the archive it has no board, and the boards
  module refuses a change to it in words.
- **What a program's list says of a model, the person's recent
  picks, and appearance** (slice 15 and part of 16, 19
  November). `ModelOffer` gains `route`, `price`, `context`,
  `output`, `reasoning` and `images`, each filled by the adapter
  from its own program's list and null when the list does not
  say; Tend invents none. Recent picks are their own module of
  the daemon (`models/recents`), a kept part of at most 5
  entries of a program and a model, behind two calls that are
  the person's alone and never forwarded; the page records a
  pick without waiting for it. Appearance is a declared machine
  setting; the page reads it before it draws anything and no
  longer keeps it in its own storage.
- **A ladder's rules, a held Tendy, and a rested one** (part of
  slice 16, 19 November). `Ladder` gains `onWarning` and
  `OnRefusal` gains `back`, required unions; nothing fills them
  in for the person. `decide` hears `warned` and may answer a
  move for it, never to the account it was warned off; on the
  refusal route it goes back on the next idle or stays, as the
  ladder says. A move carries a `Handover`: the conversation, or
  the words of a handoff turn the same program wrote first.
  `WorkState` gains `held` with `until`; the routing module sets
  it when its decision is a hold and drops it on any other. A
  new module, `tendies/release`, stops a rested Tendy's program
  after the minutes `models.release` names, on the clock passed
  in, reading the setting again when its timer fires.
- **Proxied servers, and a pick with a target** (part of slice
  16, 19 November). A new module of the daemon, `proxied`, owns
  a machine's sign-ins to MCP servers: the OAuth flow of the
  installed MCP client over the world's `http`, the tokens in
  the secret store under a name made of the machine and the
  server, and one client per call. The tool `proxied` reaches it
  through `Tend.proxied`; nothing else does. In the SDK
  `Role.tools` holds `ToolPick`s, and admission by role is the
  one place a target is checked. The daemon lists a targeted or
  pinned tool to its Tendy under its own name with the server's
  own input, and wraps the input back into the tool's shape at
  the door. Servers are the machine setting `proxied.servers`;
  the four calls are addressed to a machine as its other calls
  are.
- **A machine's standing, and leaving** (slices 25 and 26, 19
  November). The module that hears a link (`machines/heard`)
  keeps each machine's standing from the link's states and its
  ten-minute away watcher, and touches the pulse only when the
  machine's entry changes; the entry carries it to the page as
  `reach` and `redials`. A link says its cause in words where it
  decides it failed. Nothing of it is written down: only when a
  machine was last connected is kept. The page hides an
  archived Tendy and its helpers in one place (`shell/leaving`)
  over the data it is given, until the daemon's list no longer
  holds them or the daemon refuses.
- **Accounts** (part of slice 16, 19 November). A new module of
  the daemon, `models/accounts`, lists, adds, removes and
  schedules a machine's accounts over what `models` already
  kept; it reads a home's state from the files the adapter
  names and runs nothing. Which accounts a program takes is the
  adapter's to say (`takes`), so the page never names a program.
  A pick carries its credential, required; a start whose first
  rung names an account the machine lacks is refused naming it,
  and never falls back to the machine's own sign-in. A linked
  machine's settings are read and written by two calls
  addressed to it (`settings.listOn`, `settings.writeOn`), as
  its accounts and proxied servers are.
- **Updates are the old swap, carried** (ruled 19 November:
  "we just build locally and then switch with the same system
  as the old TS version. The swap works great, no need to
  reinvent it. Eventually they will be built on CD once the
  repo goes public, but not yet."). So: a local channel on this
  machine, the updater inside the window, and a hold on the
  daemon, as in `tooling/release/local-channel.ts`,
  `native/tend-shell/src/desktop/updat*.rs` and the old
  daemon's update hold. A build is named `<version>+<digest>`
  and is newer by its version alone. This replaces "Not built:
  updates" above and "stop then start is enough" for a swap.
  What differs from the old system is listed in `status.md`
  under "Calls I made".
- **Base tools, and the MCP proxy** (ruled 19 November: "All
  roles should have it, should be a base tool… there are going
  to be base tools just shared by all roles."). A tool declares
  `base`, required: `true` for a tool every role holds, `false`
  for one a role picks. The registry (and the SDK's test garden)
  hands out each role with every action of every base tool after
  its own picks, so admission, the list a program sees,
  listeners and settings all read one resolved list. A role that
  picks a base tool's action does not load. The tool `proxied`
  is `mcp_proxy`; its module, its calls (`mcpProxy.list`, …),
  its setting (`mcpProxy.servers`) and `Tend.mcpProxy` follow.
  This replaces "a pick with a target" above: `Role.tools` holds
  `CallName`s again and the `@` form is gone.
- **The launch environment** (ruled 19 November: "exactly the
  same as the old TS version"). One function,
  `next/packages/programs/src/environment.ts`, layers every
  variable of the daemon's environment, then the account's, then
  Tend's own, and all four adapters use it for everything they
  start. A program's entry has no `passes`; one that carries it
  does not read.
- **Conversations are kept once** (the old `threads` of
  `packages/tend/src/program-accounts.ts`, and `reconcileHome`
  of `apps/daemon/src/conversations/agent-accounts.ts`). A home
  kind names `threads`, the folders of its conversations, and
  `merged`, a key of the primary's own file that an account's
  file takes. Preparing an account's home makes each thread
  folder in the primary home, moves in what the account held,
  and links it; Claude Code names `projects` and `session-env`
  and merges `mcpServers` of `.claude.json`, Codex names
  `sessions` and `archived_sessions`, Pi names none.
- **A Tendy's terminal** (ruled 19 November: "a terminal on the
  same directory the agent runs."). The world's processes gain
  `terminal(cmd, size, heard)`, a PTY. The daemon's
  `terminals/` holds the leases, ported from the old
  `terminal-attachments.ts`; five procedures
  (`terminals.open`, `read`, `write`, `resize`, `close`) are
  addressed to the Tendy, so a far one is relayed, and take the
  app's credential alone. The page's `terminal/` is the old
  panel, controller and sanitizer. A tab's subject may be
  `{kind: "terminal", tendy}`.
- **The swap, daemon and command side** (the brief is
  `.cache/port-swap-daemon.md`; the old sources are named in
  each test's describe). `next/packages/protocol/src/update.ts`
  holds the wire: the hold routes and their lines,
  `updates.commit`, the manifest, the poke. The hold's owner is
  `next/apps/daemon/src/update/`; it reads its counts from the
  roster (`atWork`), the far requests (`applied.running`) and
  the links, and keeps no second bookkeeping. The dry run is
  `next/apps/daemon/src/prepare/`. The source digest is
  `next/apps/pack/src/digest.ts`. The channel (versions, the
  release commit and tag, signing, the server, both install
  cases) is its own app, `next/apps/channel/`, because `pack`
  only builds a folder. One version pin, `VERSION_PIN` in
  `next/packages/world/src/install.ts`.
  - Checked: 4,645 pass outside the app and 1,272 in the app, the
    checks pass.

### The local build and swap, the window's side (19 November)

`0c5704f80`, with two join fixes before it (`0ae3ffff2`,
`a56428a57`). The old updater carried from
`native/tend-shell/src/desktop/` into `next/native/shell/src/`:
`updater.rs` (the states), `update_stager.rs` (download, unpack,
the kept previous build, the dry run), `update_hold.rs` (the hold
and the commit), `update_checks.rs` (the ten-minute check, wake,
the poke socket, owner-only), `updates.rs` (the plugin's side) and
`builds.rs` (window and daemon of one build). The page's side is
`next/apps/app/src/updates/`.

Calls made while joining:

- The hold is the app's: `serve` tells the hold door whether the
  app's credential came with the request, and the door refuses
  anyone else. The old daemon took a request with no credential as
  the person; the rebuild has an app credential, so a Tendy's
  program must not be able to take the hold.
- The poke socket is in the daemon's data folder
  (`daemonPlace("macos").data`), where the window listens.
- The window's version is the Cargo pin. `tauri.conf.json` holds
  no version, so the three pins the command bumps stay the whole
  list.
- Left out, as the builder reported: the cutover floor, the
  `native_update_download` command (the window downloads by
  itself), the shell starting or restarting the daemon (launchd
  does), and pushing update state to the daemon.
- Not built: the press that goes back to the kept build.

Run for real on 19 November in a scratch folder (two packed
builds, a throwaway key, a scratch home): the window found,
verified, downloaded, unpacked and dry-ran the newer build. What
that run changed:

- `artifactOf` passes `--no-mac-metadata` to tar (`f31b63f6c`).
  bsdtar writes an AppleDouble `._Tend Gardens.app` beside the app
  whenever macOS keeps an attribute on it (`com.apple.provenance`
  is on everything a build makes), `tar -t` hides it, and the
  window's Rust tar reads it as a second entry and refuses the
  download. The real test now marks the app with an attribute and
  reads raw tar headers.
- `next/native/shell/tests/swap.rs` (`cc4e65e91`) starts a daemon
  from source and puts the window's `hold_when_idle`, `commit` and
  `running_build_id` against it. The daemon stops when the
  committed hold's connection closes, not at the commit: the
  window installs between the two.
- A daemon's data folder cannot sit under a dot-folder (the
  worktree root refuses it) and its socket path must stay under
  104 bytes, so a scratch run belongs under `/tmp`.

### Stop and start a linked machine's daemon (19 November)

Landed as `d89d4cf8c`.

- The helper gains `tend-daemon helper stop --state <folder>
  (--ask | --kill <pid>)` (`next/apps/helper/src/stop.ts`). It
  reads who holds the folder's lock, signals that pid (SIGTERM,
  or SIGKILL to its process group), waits `TAKE_OVER_MS`, and
  prints `stopped`, `nothing-running` or `still-held <pid>`
  (exit 3).
- Home runs it through the pipe's `run`
  (`next/apps/daemon/src/machines/stop.ts`), so a stop does not
  need the far daemon to answer. The state folder is read from
  the `--under` of the command that starts the far daemon.
- The mark is a state part, `machines/stopped`, a list of
  `{machine, at}`. Three things read it: linking (a link begins
  stopped), the start loop (`keepStarted` waits while parked),
  and the machine's entry (`reach: {kind: "stopped", at}`,
  `redials: false`). While it stands, lane openings are refused
  at once in words.
- The wire: `MachineStart` gains `stopping` and `stillHeld`,
  `MachineReach` gains `stopped`, `MachineVerb` gains `stop`,
  `start` and `forceStop`.
- `takeOver` is generic over what an open returns, so the
  helper's stop and a daemon's own start share the wait.
- The kit's `Confirm` takes its button's `icon`.

### The data stream sends what changed (20 November)

Landed as `3e27082b0`.

- The wire: `next/packages/protocol/src/data-line.ts`. A line is
  `{kind: "whole", sequence, data}` (the first on a stream) or
  `{kind: "changed", sequence, parts}`, a part change being
  `{part, length, items: [{at, item}]}`. A part is one top-level
  list of the document; an item is named by its index.
- `textsOf` gives each item's JSON text; `lineBetween(sent, now,
  sequence)` writes the line from those texts; `appliedTo(held,
  line, decoders)` gives the document after a line, keeping the
  objects and arrays a line does not name, and refuses in words
  what cannot apply.
- The daemon (`serve/data-lines.ts`) encodes once per sequence
  for every open stream and remembers what each stream last
  sent. A touch that changes nothing still sends a line.
- The client (`dataReader`) holds the document between lines and
  decodes each part from one table, `PARTS`; adding a list to
  the document is one line there.
- Not done: the daemon builds the whole document once per
  change. Building only what changed would need every module to
  say what it touched.

### Going back to the build before the last (20 November)

Landed as `97b99568e`, a port of `apps/cli/src/rollback.ts`.

- The state index names the build that wrote it (`build`, absent
  or null reads as "written by no build"; the format stays
  version 1). `openBuildWriter` is the daemon's door;
  `openWriter` opens as no build and keeps nothing (`--prepare`,
  readers, tests).
- A newer build opening an older build's document copies the
  booted index and every part it names to
  `state/before-<build>/`, once, and the daemon says so at
  start.
- `bun run rollback:next [--yes]` (`next/apps/install/src/
  rollback.ts`): the plan, then with `--yes` the window is
  asked to quit, the agent booted out and waited for, the apps
  trade places (the newer one to `installs/rolled-back/`), the
  kept document comes back and the newer one goes to
  `state/rolled-back-<from>/`, the agent is booted in and the
  app opened. Nothing is deleted.
- Linked machines: nothing built. `linking.ts` already replaces
  any other build on a machine when it connects.

### Every Tendy tends its own garden (20 November)

Landed as `d3132e07f`.

- A base tool `next/tools/garden/`: `start`, `startOnce` and
  `peers` moved from `tendy`; `end`, `rename`, `archived` and
  `proposeDeletion` are new. `of` is resolved among the caller's
  own Tendies one level down; helpers never count.
- The SDK gains `rename`, `archived` and `proposeDeletion`; the
  roster enforces the level, and the shared contract suite runs
  against the daemon and the fake garden.
- An ended record keeps a proposal (who, why, when) and what
  stays of the Tendy. `Data` gains the list `deletions`; the
  person-only `tendies.dropDeletion` keeps a Tendy.
- The Gardener is pickable; the refusal to start a second one is
  gone. It is listed last among roles and keeps colour slot 0.
- Known limit: a daemon of an older build sends archived
  listings without `deletion` and `leaves`, which do not decode.
  Home replaces the other build when it connects.

### Main's commits of 18 and 19 November, carried (20 November)

Landed as `6616b6d97`. Cmd K's number rule
(`next/packages/view/src/search-match.ts`) and `pr.attach`
through `gh attach` (`next/tools/pr/writes.ts`) are ports. R-716,
R-724 and R-729 are pinned by main's tests and needed no change.
The rebuild has no preview round runner, no fake-GCS storage
kind, no Safety-outage detector, and its palette has no PR rows.

### The cleanup, first slices (19 and 20 November)

Six reviewers read `next/` (reports in `.cache/simplify/`); the
fixes keep behaviour and leave the existing tests unedited.

- `54be11d52`: the program adapters share `listModels`,
  `eventQueue`, `rpcOver`, `lineWriter` and one entry decoder;
  `pipe` has one `prefixed` stream.
- `8fa643ee8`: the window's phase machine is
  `next/native/shell/src/update_state.rs`; `open_detached` is the
  one hand-off to `/usr/bin/open` for a link and a folder.
- `6c631f8ce`: `world` owns `stampOf`, `nowAt`, `thrownWords`,
  `hexOf`, `tokenOf`, `handedOn`, `outputWords`, `nameOf`,
  `folderOf` and `realLoopback`; `protocol` owns `HEALTH_PATH`;
  `pack` exports `filesUnder`. Copies remain in the composition
  root, the page and the program adapters, for a later sweep.
- `033cf1004`: `history` keeps its sorted rows and navigation
  until the held map is replaced; `fillBoard` builds its lookups
  once and the page fills a board once per render; `view` gains
  `machines.ts` and `set-up.ts`; `AddableRows` in the settings;
  `grownInto` and `REST` live in `protocol`; `paletteOf` takes a
  slot, with 0 the home palette.
- `73a2fc8fb`: out of `compose.ts`: `boot/folder.ts`
  (`refusedUnder`, `madeHere`), `diagnostics/start-phases.ts`
  (`START_PHASES`, `stepsOf`, `reportOf`),
  `terminals/login-shell.ts`, `terminals/verbs.ts`,
  `machines/shown.ts` (`shown(...)`: the roster, lines and data
  this daemon shows, with the far ones joined once),
  `settings/tend.ts` (Tend's own setting ids and the checked
  garden write), `serve/answers.ts`, and `eachChange` in
  `serve/pulse.ts`. `runtime` gains `asTendy`, `tendies` gains
  `withRun`, `boards` gains `shownBoardOr`, and `Transcript` gains
  `last(count)`.
- `faabf9853`, `2a57c5183`, `b25163f3e`: the sweep; every copy of
  the edge helpers outside `pack` and `client` is gone.

### A message said as a turn closes (20 November)

`ef1baf480`. The Pi adapter sends every delivery as `prompt`; a
`steer` or `followUp` delivery carries `streamingBehavior`, and Pi
decides whether it starts a turn, joins the running one or is
refused as busy. The adapter's `busy` changes only in its line
reader: on a prompt's answer, `turn-started`, `turn-ended` and
exit. `eventQueue.events()` takes no `taken` callback. Claude
Code's `busy` clears when the turn's end is heard. Pi's stand-in
and the tracers' busy Pi answer as Pi 1.0.0 does.

### The MCP proxy provides its own tool (20 November)

`31790e920`. `loadRegistry(files, load, code, provided)` and
`loadCode(world, build, code, provided, signal)` take the tools a
daemon module provides; a tool in the code folder with a provided
id refuses the load ("<path> is the tool <id>, and the daemon
provides a tool <id> of its own: rename the one in <path>").
`next/apps/daemon/src/mcp-proxy/tool.ts` is `mcpProxyTool(proxying)`,
the old tool's id, words and inputs with its actions calling
`McpProxy` directly; `McpProxy.listedFor(held)` owns which pinned
tools a role is listed. Gone: `next/tools/mcp_proxy/`,
`tend.mcpProxy`, `Host.mcpProxy`, `McpProxyAsk`, the test garden's
`proxy()`.

### Tests without casts, first slice (20 November)

`7c8f57526`. `next/packages/protocol/test-support/decoded.ts` is
`decoded(decoder, value)`: the decoded value, or the test fails
with why it does not decode.

### Tests that wait for the thing (20 November)

`52d51d71b`, `43520a729`. `next/tests/tracer/daemon.ts` gains
`waiting(socket, app, cut)`, which holds one data stream and
offers `until(what, look, holds)` (look now, and again after each
line; throw with the words and the last seen value when `cut`
fires or the stream ends), and `hearing(cut)` for lines handed to
a callback.

### The page's hooks (20 November)

`f21bce666`. Each read or subscription of the page is a `use-….ts`
file beside its component: `use-daemon`, `use-now`, `use-set-up`,
`use-accounts`, `use-machine-link`, `use-mcp-proxy-rows`,
`use-route-picks`, `use-recent-models`, `use-archived-line`,
`use-shell-commands`, `use-box-commands`, `use-declared`,
`use-downloads-feed`, `use-health`, `use-machine-away`,
`use-update-snapshot`, `use-build-standing`, `use-overlay-focus`
and the rest. The names the tests import are re-exported from the
old files.

## Open

- **The edges of a run.** Ruled: the name, for what a restart replaces.
  Taking that as one launch, these are leaned and not yet put to Brian: a
  model switch the program makes in place stays in the run,
  and one that needs a relaunch is a new run that continues the last; a
  program's own subagents are not runs (they are refused and pointed at
  delegate, R-615); a Tendy on another machine has runs of the same type.
  Not leaned: whether a shell is a run of a program that is a shell.
- **How a supervisor's helper reports.** Settled in step 2: through a tool,
  never through its words. The reviewer answers `safety-rules.verdict`, the
  tool that mailed the check keeps the verdict, and the supervisor's `then`
  waits on it. A reviewer that ends without a verdict refuses the call and
  the next check starts another (R-571, R-640). Its spend limit waits on
  the reviewer's model rules.
- **Whose listeners run.** Settled in step 3: a tool's listeners and
  published values run when some loaded role picks the tool, once, on
  Home's daemon; a tool no role picks stays quiet (the SDK's bench still
  runs every loaded tool's).
- **Which daemon runs a tool call made by a Tendy on another machine.**
  Today the Tendy's own machine runs it, over that machine's own copy of
  every tool's state and its own settings, and Home refuses a call made
  with that Tendy's credential. So a Tendy on the devbox has its own
  pantry, its own pull request claims and its own GitHub cache, is not
  judged under Home's settings (it cannot be made yolo from Home, and
  under Safety it needs a rules file chosen on that machine), and the
  second-machine scenario, which makes the same call at both daemons,
  cannot pass. Put to Brian on 15 November, who asked what the question
  means; restated to him as two options. Leaned: the far daemon checks
  the Tendy's credential and passes the call to Home over the link, and
  Home runs it (one state, one set of settings and supervisors); what
  must touch the Tendy's files still runs on its machine. The cost: a far
  Tendy's tools stop while the link to Home is down.
  Brian on 15 November, asking for a worked example of both: "I think
  home should be aware of everytendy, every garden, regardless of where
  it runs", and Home "should also be able to run on the devbox, that's
  important to note". So Home is a daemon, not the Mac: whichever machine
  runs it, the Tendies on the other machine are the far ones. Verified:
  a daemon is Home when it is started without being named a linked
  machine (`next/apps/daemon/src/main.ts`), and Home's data already
  lists the Tendies of a linked machine. Not checked: how the app on the
  Mac reaches a Home that runs on the devbox.
- **What a Tendy on another machine still cannot do.** Mapped on 16
  November (read-only). Checked on two linked daemons: a Tendy whose
  role works in a worktree cannot start on a linked machine, because
  that daemon reads the role's repository setting in its own settings
  and settings are Home's. The real Builder is such a role; no test
  role was. Read from the code and not yet proved: what Safety's
  reviewer answers for a far Tendy's call, and that a far daemon's git
  has no credential but a key file. The slices, in the order a Builder
  on the devbox needs them:
  1. The start carries where the Tendy works (Home resolves the
     repository and sends it); each daemon of a two-daemon test gets
     its own repository. **Landed 16 November**
     (`tendies/place.ts`, `machines/forward.ts`): the linked daemon
     refuses a place its own code disagrees with. Limit: a role
     changed to one that works in a worktree keeps no worktree.
  2. What a far Tendy was told, read by Home over the link (Safety's
     reviewer runs at Home). **Landed 16 November**
     (`machines/told.ts`). The link has no limit on one answer: 8,000
     lines, about 16 MB, cross whole. Found and pinned: a start Home
     sends copies the supervisors of the gardens above onto the far
     Tendy as its own picks, so with Safety picked before the start
     the reviewer is started under the far Tendy and refused. Being
     fixed: a start carries no supervisors, and Home says who
     supervises.
  3. Push and squash as their own module, run by the daemon that hosts
     the worktree, called from Home over the link. **Landed 16
     November** (`worktrees/acts.ts`, `machines/worktree-calls.ts`,
     `machines/forwarded.ts`), with slice 1 proved on two real daemon
     processes and the real Builder role
     (`next/tests/tracer/far-worktree.test.ts`). Checked: a call resent
     after a redial runs once, since the link joins or replays by id.
     Limits: that record is in memory, so a squash resent after the
     linked daemon restarted can make a second commit; the Tendy's
     hand does not cross the link (the linked side sees Home's machine
     hand, and the call names the Tendy); no git credentials on the
     linked machine.
  4. A far Tendy's board, pages and comments kept at Home. **Landed
     16 November**: `Place` has no `away` case, `boards`, `draws` and
     `comments` know no machine, and a linked daemon lists no board.
     Walked on two real daemons with Home's app in a browser. Limits:
     a linked daemon still composes its own boards, which nobody
     reads; Home keeps a far Tendy's board, draws and comments parts
     after it ends or is forgotten there; after Home restarts, an
     ended far Tendy reads "no Tendy" where it read "has ended".
  4a. A garden's supervisor picks are read at Home. **Landed 16
     November**: `FarStart` is `{start, place}`, a Tendy started from
     Home has its role's own picks only, and `tendies.hosting`'s
     `supervised` is Home's for every Tendy on its list. A linked
     daemon asked on its own socket still answers from its own picks.
  5. A far Tendy starts one under itself, on its own machine, and ends
     one from a tool. **Landed 16 November**: Home runs the start and
     sends it to the machine the starter runs on, with the starter's
     hand in the call (`startAway`, `endAway`, `tendies.endFromHome`);
     a supervisor's helper starts at Home also under a far Tendy, and
     Home ends it when that Tendy ends. Limits: a keyed start resent
     after the link was cut is tested on the person's path only; a
     refusal naming a far garden may call it Home; helpers left from
     before a restart are not swept.
  6. Home's own note of what it placed (machine, role, garden,
     supervisors), so it judges a far call by what it wrote and not by
     the far listing. **Landed 16 November** (`machines/placed.ts`,
     noted by the router in `machines/forward.ts`): the listing
     carries no role, parent, picks or helper's role; a listed Tendy
     Home never placed is off Home's roster, refused and reported
     once; a start answered with the id of a Tendy Home already holds
     is refused. Leaned over moving the whole record to Home, which is
     six to eight slices in `tendies`; Brian's to rule. Limits: no
     note is dropped yet; a start whose answer is lost leaves a Tendy
     on the far machine that Home lists nowhere and only reports; the
     far machine still names its Tendies and says their state.
  6b. Home's gate hears the person speak to a far Tendy and stops its
     turn. Found by slice 6: the gate heard only Home's own
     conversations, so a far Tendy's refusals never reset and the stop
     at the limit reached nothing. **Landed 16 November**
     (`machines/turns.ts`): `tools.call` and `gate.judge` from a
     linked machine carry `spoken`, the count of `person-said` events
     of that Tendy's conversation; Home turns a count that differs
     into the event, heard before the call is judged; `turns.stop`
     crosses with the hand. A stop that fails at the limit is tried
     again. Limit: a restart of either daemon resets the refusals.
  7. Listeners for a far Tendy. **Landed 16 November**: the machine
     filter is gone from `listeners`; Home runs them. Limits: a look
     that fails while the link is down is reported once and not told
     later; an ended far Tendy keeps being looked at until the link
     carries its end.
  8. The archive across machines. **Landed 16 November**: a linked
     machine lists `{ live, archived }` and Home keeps it, so an end
     is read, not guessed; Home's archive is every machine's, with
     role and garden from Home's note; `tendies.restoreFromHome`
     carries the place Home resolved and the far record keeps its
     parent; `tendies.forgetFromHome`, answered done, drops Home's
     note with the parts `keptFor` names, in one commit. Limits: a
     far Tendy whose garden was forgotten at Home is not restored;
     the whole archive travels with every listing; `hostOf` still
     answers "has ended" for a Tendy the other machine started and
     ended on its own.
  9. The far daemon's leftovers. Mapped 16 November
     (`.cache/step4-far-leftovers-map.md`, not committed), in three:
     9a. A far garden's settings are Home's. **Landed 16 November.**
     `tendies.settings` and `settings.write` were routed to the
     Tendy's machine, so a choice on a far Tendy's own garden was
     written there, where Home's gate and tool calls do not read it
     (shown by a test before the change). Home now answers both over
     its joined roster and sends neither over a link; it drops a far
     garden's part when an end it sent is answered done and when a
     forget is. Limit: a Tendy the other machine ended on its own
     keeps its part at Home until it is forgotten from Home.
     9b. A linked daemon builds only what it uses (not the call
     runtime, boards, draws, comments, asks, hand-offs, templates,
     listings, notes) and serves only its own Tendies' procedures.
     The kind of daemon is resolved once into one of two sides
     (`homeSide`, `linkedSide`); no module is nullable because of it.
     Guards first: the served list of each daemon, and the part
     prefixes a linked daemon may keep. Running.
     9c. A linked daemon opens without a root Tendy and without its
     own settings.
  Found on the way, 16 November, by 20 loaded runs of
  `compose.test.ts`: a relaunch read a Tendy's record before the
  conversation its program named had been written to it, and launched
  with nothing to continue. Fixed in `tendies` (a relaunch waits for
  the record writes in flight), pinned by a test that holds the write.
  Not sized: a request Home sends a linked daemon may run twice after
  a redial; two machines mint plant names apart, so two Tendies on
  Home's list can share one. (`tunnels` opening on the wrong
  machine is fixed: see step 6 of the one interface.)
- **The PR roles.** Decided on 16 November ("Decided on 2026-11-16").
  Not built: the Reviewer role, the Builder's listener that starts a
  Reviewer and takes the Fixer role, and the setting under which a
  review of someone else's pull request posts.
- **Boot, handover and diagnostics.** Mapped on 16 November
  (`.cache/step4-boot-map.md`, not committed). Built that day: the
  guard on `--under` (a folder no daemon made is refused), gauges and
  diagnostics, the record of a turn cut off with the revive after a
  restart, and the start in phases with a stop that ends by a deadline
  and diagnostics wired, and the build on health with the grouped log
  on the wire. Left: Home's take-over after the acceptance run. Leaned, put to
  Brian that day: what a cut-off Tendy is told ("Continue the
  interrupted work." from Tend); stop then start is enough for the
  acceptance run. Nothing in step 4 installs over, replaces or restarts
  the installed app. Not carried yet: the sampler that names hot frames
  (R-620, R-626), sliced parses (R-603), launchd and the install file.
- **Comments on a board's pages.** Mapped on 16 November from the old
  tree and built on both sides that day. Five things are Brian's and
  were put to him, with the lean that was built in brackets: whether an html page takes comments on
  its elements when its frame runs no script (no: the page as a whole;
  a markdown page takes both); where an unsent comment lives (the page
  only); whether a comment on a question answers it (not built); whether
  his comment counts as his own typed line for Safety's reviewer (built
  as no until he rules); whether a Tendy may resolve his threads (yes,
  the page's own Tendy).
- **What a Tendy is told after repeated refusals.** After three and five
  refusals the gate tells the Tendy to "ask the person how to proceed".
  A supervisor never asks the person (ruled 15 November), and this line
  sends the Tendy to him instead. Leaned, put to Brian on 15 November:
  it says to stop and say why in its answer.
- **Whether a refusal may name Safety.** Goal 4 says the calling Tendy
  never hears from Safety, and a refused call answers "safety refused
  shelf.put: <reason>". Leaned, put to Brian on 15 November: "never
  hears" means no mail from it, and the refusal keeps naming the role.
- **The `Checker` port.** Hearing the supervisors over a call and weighing
  their rulings is one rule the bench and the daemon share (`hear`,
  `weigh`); the runtime builds the port from it and the gate takes it.
  Settled with the ask's removal: the review waits 40 s, less than the
  gate's 45 s, so a reviewer that never answers refuses the call in the
  review's own words.
- A bug found later in code both trees hold: fixed in `next/` only, unless
  it blocks Brian's daily app.
