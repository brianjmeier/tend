# Tend rebuild plan

*This file is the whole plan. The rebuild session follows it exactly.
§14 lists the points still open for Brian's review; everything else is
decided.*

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
  rendered by the context's view or the default components.
- **Session** — a terminal program Tend spawned inside its context's
  terminal, shown as a card, owned by exactly one context,
  take-over-able.
- **Terminal** — the adapter that runs and holds sessions on a machine.
  Tend defines only the interface (§10); implementations are user-side
  code, written for whatever terminal the user lives in. zellij and tmux
  ship as free defaults (`tend/terminals`). Written explicitly in the
  machine config; take-over attaches through it.
- **Card** — a session's tile on its context's region: Tend-owned facts
  (display name, alive) plus whatever card draw it carries.
- **Draw** — data a context or agent publishes via `tend.draw` (region)
  or `tend.sessions.draw` (card), in whatever shape the author chooses.
  Tend transports it to the author's own components and never reads it:
  the shape is a private contract between the code that draws and the
  React that renders.
- **Verb** — one of the five SDK operations (§4). The only things Tend
  can do.
- **SDK / the `tend` handle** — the object holding the verbs, passed
  into every closure Tend calls, and the single source agents' tools are
  derived from.
- **Command** — a named closure a context defines under `commands`: a
  typed input, a `run(tend, input)` body, a JSON result. It is how an
  agent (through the derived tools) asks a context to do something the
  context knows how to do — "babysit this PR" — with the same `tend`
  handle and the same verbs as everything else.
- **Loop** — the closure Tend schedules on its `every`: looks at the
  world, restates the context's UI with verbs.
- **Arrival** — the closure invoked when a session is moved into the
  context.
- **Machine** — where a context runs: `local()` or `ssh({ host })`.
  Hosting configuration, written explicitly in every context.
- **Daemon** — the background Tend process that hosts contexts and
  serves the canvas over a unix socket. One per machine, same binary and
  wire everywhere — there are no kinds of daemon. The daemon on the
  user's computer is simply the one the app talks to; because the
  configuration lives there, it also distributes contexts to their
  declared machines and merges every machine's stream into the one
  snapshot the app reads.
- **Snapshot** — one complete, immutable state document with a
  monotonically increasing revision; the wire's only payload.
- **Frame** — Tend's own line on a region about its machinery (a failing
  loop, machine provisioning). The one voice that is Tend's.
- **Take-over** — attaching the app's terminal to a session to work in
  it directly.
- **Agent** — the program running inside a session. It holds the same
  SDK as tools, scoped by its identity.
- **Capability** — the session-scoped credential (daemon socket path +
  token) Tend injects into a spawned session's environment. Every agent
  call carries it; identity and scope are enforced daemon-side from it.
- **Program adapter** — per-program glue that reads the capability and
  registers the derived tools inside the agent. Tend ships one for pi;
  any program can speak the same wire with the capability directly.
- **The hand / print** — the two rendering voices: agent-authored draws
  render in the handwritten face; everything else prints firm.
- **Component / `tend/ui`** — the React base library that renders draws;
  its defaults are droppable source the user owns (§9).
- **View** — `tend.view.tsx` beside a context's entry: an optional React
  component owning the region's interior.
- **Hosting** — the daemon discovering, running, supervising, and
  hot-reloading context files.

## 3. The tree today

- **`ui/`** — the renderer: `tend-ui.tsx` and every component (the shadcn
  source, §9), styles, client decoders, tauri client, visual fixtures +
  harness (`bun run dev`, then `visual.html?state=<name>`), tests.
- **`src-tauri/`** — the native shell: window, attachment terminal (PTY /
  zellij attach — take-over), settings, daemon ensure/probe/retirement
  (the upgrade handshake), wire-vocabulary ratchets. 67 cargo tests.
- **`src/`** — four files: `wire-vocabulary.ts` and
  `context-view-surface.ts` (vocabulary ui imports and Rust reads at
  compile time), `build-identity-cases.json`, and `daemon-sidecar.ts` — a
  stub daemon (`// fresh-canvas shim`) answering `/v1/health` with the
  real build id and `/v1/canvas/stream` with one empty snapshot. The
  rebuild replaces the stub from the inside out.
- Branch `claude/fresh-canvas`. Reference implementations for salvage
  (§13) live at `claude/two-props-daily-driver` @ `da96f33b`; the
  installed 0.1.7 app was built from that commit and stays untouched
  (`~/.config/tend/` is out of bounds) until M5 ships.
- **Gates:** `bun test` (0 fail) · `bun run check-types` ·
  `bun run build:sidecar && bun run build` · `cargo test` from
  `src-tauri/` (0 fail). Judge by 0 fail, never by totals.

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

*One SDK.* The `tend` handle is passed into every closure Tend calls. It
is the same SDK for the user's context code and for agents: an agent's
toolset is mechanically derived from the SDK — one list read twice — and
callers differ only in scope, enforced by identity. Every write carries
its author; agent-authored draws wear the hand, everything else prints.

**The five verbs — all Tend can do:**

- draw to the context
- move sessions to another context
- spawn a session
- kill a session
- update a session's card ui

**A draw is yours end to end.** Rendering is user code: your
`tend.view.tsx` is plain React with full liberty over the region — any
component, any layout, `tend/ui` optional (§8–9). A draw's shape is
whatever your components expect; Tend transports it and constrains
nothing. The split into code and data exists only because context code
runs in the daemon and pixels render in the app — your code crosses that
boundary as the compiled view, your data crosses as draws, and both
halves are yours. A capability joins Tend only as a new verb on this
list.

**Everything is explicit.** A context states every choice in its file;
an omitted field never means something. The flagship case: `machine` is
always written — `local()` or `ssh(...)` (§10).

**The context is a component, one level up.** Facts in, UI derived: the
loop looks at the world and restates what it sees each pass. A fact born
elsewhere (a command, an arrival) uses the same verbs — the pen is in
every hand by construction.

## 5. The SDK

```ts
/** The one handle. Same shape for context code and (as tools) for agents. */
export interface Tend {
  /** Verb: draw to the context — the region's interior. Opaque paint. */
  draw(view: Draw): Promise<void>

  sessions: {
    /** Verb: spawn a session. */
    spawn(input: {
      displayName: string
      launch: { executable: string; args?: string[]; cwd?: string; env?: Record<string, string> }
    }): Promise<{ id: string }>
    /** Verb: kill a session. */
    kill(id: string): Promise<void>
    /** Verb: move a session to another context. */
    move(id: string, contextId: string): Promise<void>
    /** Verb: update a session's card UI. Opaque paint, addressed by id. */
    draw(id: string, card: Draw): Promise<void>
  }
}

/** Any JSON-serializable value. The shape is a contract between your
 *  drawing code and your components — Tend transports it, nothing more. */
export type Draw = unknown
```

- **Reads are props.** The five verbs are all writes. What the loop needs
  to know — the context's current sessions — arrives as an argument:
  `loop.run(tend, ctx)` with `ctx.sessions` as `{id, displayName, alive}[]`.
  State comes in as props, effects go out as verbs.
- `spawn` belongs to the calling context; sessions live where their
  context lives (§10). Moving is its own verb.
- Errors are plain thrown `Error`s with speakable messages.

**How agents hold it.** At spawn, Tend injects a capability into the
session's environment: the daemon's socket path and a session-scoped
token. The daemon serves the derived tool surface against it — the five
verbs plus the owning context's commands, one tool per entry, schemas
generated from the `Tend` interface (one list read twice). A program
adapter registers those tools inside the agent; Tend ships the pi
adapter, which reads the capability on startup. The adapter is
convenience, not privilege: any program in any session can speak the same
wire with the capability directly. Identity rides the token — the daemon
stamps each write's author from it (`cardAuthor` in §7) and enforces
scope from it.

## 6. The context file

```ts
// ~/.config/tend/contexts/<dir>/tend.context.ts — the whole authoring surface
import { defineContext, local } from "tend"
import { zellij } from "tend/terminals"    // free default — or your own Terminal

export default defineContext({
  id: "pr-babysitters",          // identity is declared, not located (§11)
  title: "PR Babysitters",
  machine: local({ terminal: zellij() }),   // or ssh({ host, terminal })

  loop: {
    every: "30s",                // the cadence sits beside the code it schedules
    async run(tend, ctx) {
      const prs = await watchedPullRequests()              // userland, daemon-side
      const stacks = placeInStacks(prs)                    // userland
      for (const pr of prs) {
        tend.sessions.draw(pr.sessionId, cardFor(pr, stacks))
      }
      await tend.draw(regionFor(prs, ctx.sessions))
    },
  },

  commands: {
    "babysit-pr": {
      description: "Watch a PR in a new session.",
      async run(tend, input: { url: string }) {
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

- **The file's top level runs once per activation.** That is all the
  setup there is; there is no setup hook.
- **Discovery + reload.** Contexts live under `~/.config/tend/contexts/`,
  fingerprinted; a change rebuilds and validates before activating; a
  failed reload keeps the last working version running and shows the
  error on the region. Dot-dirs and `.bak` names are skipped.
- **Loop ownership.** Tend schedules `loop.run` on its `every`,
  supervises it, backs off on repeated failure (doubling, capped), prints
  the labeled failure on the region, and grays the context's output while
  its loop is failing.
- **Commands** are invocable by agents through the derived tools; same
  `tend` handle, same verbs, invocation-stable results.
- **Arrivals.** A session moved into a context triggers its `arrival`
  entry (signature settled when first needed).

## 7. The wire

One snapshot document, complete and immutable, revision-monotonic:

```jsonc
// GET /v1/canvas/stream — NDJSON: hello, status, then snapshots
{
  "revision": 41,
  "contexts": [
    {
      "id": "pr-babysitters",
      "title": "PR Babysitters",
      "region": { /* Draw — opaque */ },
      "cards": { "sess-a1": { /* Draw — opaque */ } },
      "sessions": [
        { "id": "sess-a1", "displayName": "PR #15", "alive": true,
          "cardAuthor": "context" }   // "agent" → the card draw wears the hand
      ],
      "frame": null                    // or {"kind":"loop-failing","detail":"poll: gh timeout"}
    }
  ]
}
```

- `region` and `cards` are carried, never read. `frame` is Tend speaking
  about its own machinery (loop failure, machine provisioning) — the one
  voice that is Tend's.
- The renderer's client layer (`ui/src/client.ts` / `canvas-stream.ts` /
  `tauri-client.ts`) is re-cut to this shape — the one place the rebuild
  edits `ui/`. Components stay; App's data wiring adapts.
- Decoders name every key they accept and refuse the rest.
- Every daemon route gets its `src-tauri/src/uds.rs` allowlist arm (§12).

## 8. Views

Context code runs in the daemon (Bun); pixels render in the app
(browser). Draws carry data across; the context's own React turns it
into pixels. Per context: `tend.view.tsx` beside the entry,
default-exporting a React component that owns the region interior —
plain React, full liberty: any component, any layout, `tend/ui` is
convenience, not a vocabulary. Absent → default view; crash → error
boundary → default view with the labeled failure. Pipeline: fingerprint
tick → browser-target bundle (react/tend-ui as externals) → served by
the daemon → blob import.

## 9. Components are shadcn

`tend/ui` is the base library for a quick start, and the default view and
cards are droppable source the user owns: import the defaults, or take
the source into your config and edit it freely. What you copy, you own.
Copying is the act — no scaffolds. Default-component conventions (the
`Draw` shape the default card renders: a title line, quiet chips, a tone)
are documented by those components and belong to whoever holds the file.

The same deal covers every adapter Tend ships: the zellij and tmux
terminals (`tend/terminals`) are free defaults implemented purely against
the public `Terminal` interface — import them, or copy and edit them into
whatever terminal you actually use. Tend's own code holds no privileged
implementation of anything a user could implement.

## 10. Machines and terminals

A context writes where it runs and how its sessions live there:
`machine: local({ terminal: zellij() })` or
`machine: ssh({ host, terminal: tmux() })` — both parts always written.
The machine is hosting configuration — it says where the verbs execute —
and the terminal is a user-side adapter implementing Tend's `Terminal`
interface: use a shipped default, or implement it for any terminal. The
author's code is identical in every combination.

**One daemon binary, one wire protocol, one implementation of every
verb.** Polymorphism lives only at two edges:

```ts
interface Machine {
  readonly id: string                        // dedupes daemons & tunnels
  daemon(): Promise<DaemonChannel>           // reach it, making it exist first — idempotent
  attach(sessionId: string): AttachCommand   // take-over — delegates to its terminal
}
interface DaemonChannel { readonly socketPath: string }  // local socket or tunnel's local end

interface Terminal {
  spawn(launch: Launch): Promise<TerminalSessionId>   // detached, running the launch
  alive(id: TerminalSessionId): Promise<boolean>
  kill(id: TerminalSessionId): Promise<void>
  attach(id: TerminalSessionId): AttachCommand
}
```

Tend's code never names zellij or tmux — they exist only as the free
default adapters in `tend/terminals` (§9), implemented against this same
public interface with no private hooks. A failing adapter call lands on
the region's frame, labeled, like any hosting failure — including a
declared terminal that is missing on an `ssh()` machine.

`ssh()` is fully Tend-managed; the user installs nothing by hand:
open/reuse the connection (auth from `~/.ssh/config` — Tend manages the
connection, never the credentials) → probe the remote socket → provision
if absent (upload the daemon binary Tend carries, start it) →
retire-and-replace on build mismatch (the upgrade handshake, reused) →
tunnel the remote socket to a local path (that path is the channel) →
sync the fingerprinted context dir so it compiles and runs there → merge
that machine's stream into the one snapshot the UI reads. Provisioning
narrates on the region while it works. The remote machine's daemon keeps
looping with the laptop closed; reconnect reads the current snapshot. v1:
machine-per-context; sessions live where their context lives; take-over
rides the ssh session-attach.

## 11. Doctrine

- **Trust.** Context code is installed and trusted by the user. RPC input
  is validated and the local transport hardened.
- **The product guardrail.** Every feature ships through the same SDK
  every user has; personal configurations are examples.
- **Where Effect lives.** Inside the daemon, where concurrency, typed
  failure, resources and streams are real; plain TypeScript for plain
  data. The authoring surface never sees it.
- **Context identity is declared, not located.** Moving or renaming a
  directory changes nothing; changing the declared id removes one context
  and adds another.
- **A failed reload keeps the last working version.** Removing a context
  stops its code and keeps its sessions on the canvas under an
  unavailable region until someone moves them.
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
  `src/wire-vocabulary.ts` and the versions in `src-tauri/Cargo.toml` and
  `tauri.conf.json` agree; Rust reads the TypeScript at compile time to
  say so. Bump all three together, and always before an install —
  same-version builds are indistinguishable to the handshake.
- Every daemon route gets its `uds.rs` allowlist arm; a route without one
  is refused as `bridge-invalid-request` and wears the symptoms of a dead
  daemon. POST bodies cap at 64 KiB, responses 1 MiB.
- A daemon lets the next one retire it: write the pid lock, exit on
  SIGTERM cleaning socket and lock.
- Worktree `/Users/brianmeier/dev/tend-wt-canvas/tend`, branch
  `claude/fresh-canvas`. Absolute paths (a zoxide shim resets cwd). Never
  push. `git rm -r` is how a directory goes. Conventional hand-voice
  commits ending
  `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`.
- Tests to add early: a "wire-vocabulary imports nothing" ratchet; a
  rewritten `install-context-types` once the `tend` surface exists (the
  names an author may import and the names the daemon injects are one
  list read twice).

## 13. Build order — milestones, each landing green

Salvage rule: `claude/two-props-daily-driver` holds working
implementations — Zellij pane addressing, corpse clearing, revive, the
discovery/fingerprint walk, the view bundler. Salvage deliberately: copy,
trim to this plan, own it.

- **M0 — walking skeleton.** The stub grows into the real daemon:
  discovery reads one context dir, runs `loop.run(tend, ctx)` on its
  cadence, `tend.draw` lands in a real snapshot, the re-cut client
  renders it. One context file on disk renders on the canvas. Gates from
  §3, plus: edit the context → hot reload; kill its loop → labeled frame.
- **M1 — sessions.** `spawn` / `kill` / `move` over the `Terminal` seam,
  the daemon knowing only the interface; the two free default adapters
  land in `tend/terminals` — zellij salvaged from the archive, tmux
  written fresh — against the public interface alone; cards appear;
  take-over works through both; revive returns. Manual smoke per
  adapter: spawn from a command, attach, type, kill.
- **M2 — cards + views.** `sessions.draw`, the default card's documented
  convention, the `tend.view.tsx` pipeline, the types installer,
  droppable default source. A workers demo context is the proof.
- **M3 — agents hold the SDK.** Capability injection at spawn, the tool
  surface derived from the `Tend` interface, the pi program adapter,
  `cardAuthor: "agent"` wearing the hand.
- **M4 — machines.** `ssh()` end to end against the devbox: provision,
  tunnel, narrate, merge.
- **M5 — daily driver.** babysitters / reviewers / workers written as
  five-verb contexts; version 0.2.0; the install ritual returns (quit →
  swap → open → health check); Brian drives daily.

Operating model: Opus subagents implement milestone tickets, Fable
orchestrates and reviews, Brian vetoes decisions and user-facing copy.
The rebuild session charters its own tickets from this file.

## 14. Open for Brian's review

1. §5 signatures — especially reads-as-props (`loop.run(tend, ctx)`).
2. §7 snapshot shape — the `region` / `cards` / `frame` split and names.
3. §9 — the default card's documented `Draw` convention (shape lands at M2).
4. §10 — the terminal's home in the machine config
   (`local({ terminal: zellij() })`, both parts always written).
5. §13 — version restart at 0.2.0 at M5.
6. One-file authoring (context + view in one file with a compiler split) —
   parked until after M5.
