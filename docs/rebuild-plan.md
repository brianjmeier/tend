# Tend rebuild plan

*This file is the whole plan. The rebuild session follows it exactly.
§13 lists the points still open for Brian's review; everything else is
decided.*

## 1. Goal

Brian uses Tend for everyday work. Tend is small, simple, and direct: a
UI that shows a workflow in action, and an SDK through which the user and
their agents control it.

## 2. The tree today

- **`ui/`** — the renderer: `tend-ui.tsx` and every component (the shadcn
  source, §8), styles, client decoders, tauri client, visual fixtures +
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
  (§12) live at `claude/two-props-daily-driver` @ `da96f33b`; the
  installed 0.1.7 app was built from that commit and stays untouched
  (`~/.config/tend/` is out of bounds) until M5 ships.
- **Gates:** `bun test` (0 fail) · `bun run check-types` ·
  `bun run build:sidecar && bun run build` · `cargo test` from
  `src-tauri/` (0 fail). Judge by 0 fail, never by totals.

## 3. Architecture

**Tend is a framework and a library.**

*Framework: Tend calls you.* A context exports functions; Tend owns all
machinery around them — `setup` (optional, once per activation), `loop`
(Tend owns cadence, supervision, backoff, the "which loop failed and why"
display, and the graying of a failing loop's output), commands, arrivals.
Authors write plain `async`/`await` TypeScript; Effect stays inside the
daemon.

*Library: one SDK.* The `tend` handle is passed into every framework
call. It is the same SDK for the user's context code and for agents: an
agent's toolset is mechanically derived from the SDK — one list read
twice — and callers differ only in scope, enforced by identity. Every
write carries its author; agent-authored draws wear the hand, everything
else prints.

**The five verbs — all Tend can do:**

- draw to the context
- move sessions to another context
- spawn a session
- kill a session
- update a session's card ui

**Draws are opaque.** Tend carries them unread, end to end; the meaning
of what a context knows is expressed by calling verbs from its own logic,
and rendered by components (§7–8). A capability joins Tend only as a new
verb on this list.

**Everything is explicit.** A context states every choice in its file;
an omitted field never means something. The flagship case: `machine` is
always written — `local()` or `ssh(...)` (§9).

**The context is a component, one level up.** Facts in, UI derived: the
loop looks at the world and restates what it sees each pass. A fact born
elsewhere (a command, an arrival) uses the same verbs — the pen is in
every hand by construction.

## 4. The SDK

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

/** Opaque to Tend. Rendered by your view or the default components (§8). */
export type Draw = unknown
```

- **Reads are props.** The five verbs are all writes. What the loop needs
  to know — the context's current sessions — arrives as an argument:
  `loop(tend, ctx)` with `ctx.sessions` as `{id, displayName, alive}[]`.
  State comes in as props, effects go out as verbs.
- `spawn` belongs to the calling context; sessions live where their
  context lives (§9). Moving is its own verb.
- Errors are plain thrown `Error`s with speakable messages.

## 5. The framework contract

```ts
// ~/.config/tend/contexts/<dir>/tend.context.ts — the whole authoring surface
import { local, ssh, type Tend, type ContextState } from "tend"

export const context = {
  id: "pr-babysitters",          // identity is declared, not located (§10)
  title: "PR Babysitters",
  machine: local(),              // or ssh({ host: "dev-brian" }) — always written
  loop: { every: "30s" },        // present exactly when a loop export exists
}

export async function setup(tend: Tend) { /* optional, once per activation */ }

export async function loop(tend: Tend, ctx: ContextState) {
  const prs = await watchedPullRequests()                  // userland, daemon-side
  const stacks = placeInStacks(prs)                        // userland
  for (const pr of prs) {
    tend.sessions.draw(pr.sessionId, cardFor(pr, stacks))
  }
  await tend.draw(regionFor(prs, ctx.sessions))
}

export const commands = {
  "babysit-pr": {
    description: "Watch a PR in a new session.",
    async run(tend: Tend, input: { url: string }) {
      const session = await tend.sessions.spawn({
        displayName: prName(input.url),
        launch: launchFor(input.url),
      })
      return { sessionId: session.id }
    },
  },
}
```

Framework behavior — Tend's, never authored:

- **Discovery + reload.** Contexts live under `~/.config/tend/contexts/`,
  fingerprinted; a change rebuilds and validates before activating; a
  failed reload keeps the last working version running and shows the
  error on the region. Dot-dirs and `.bak` names are skipped.
- **Loop ownership.** Tend schedules `loop` on its `every`, supervises
  it, backs off on repeated failure (doubling, capped), prints the
  labeled failure on the region, and grays the context's output while its
  loop is failing.
- **Commands** are invocable by agents through the derived tools; same
  `tend` handle, same verbs, invocation-stable results.
- **Arrivals.** A session moved into a context triggers its arrival
  export (signature settled when first needed).

## 6. The wire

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

- `region` and `cards` are carried, never read. `frame` is the framework
  speaking about its own machinery (loop failure, machine provisioning) —
  the one voice that is Tend's.
- The renderer's client layer (`ui/src/client.ts` / `canvas-stream.ts` /
  `tauri-client.ts`) is re-cut to this shape — the one place the rebuild
  edits `ui/`. Components stay; App's data wiring adapts.
- Decoders name every key they accept and refuse the rest.
- Every daemon route gets its `src-tauri/src/uds.rs` allowlist arm (§11).

## 7. Views

Context code runs in the daemon (Bun); pixels render in the app
(browser). Draws carry data across; components turn it into pixels. Per
context: `tend.view.tsx` beside the entry, default-exporting a React
component that owns the region interior; absent → default view; crash →
error boundary → default view with the labeled failure. Pipeline:
fingerprint tick → browser-target bundle (react/tend-ui as externals) →
served by the daemon → blob import.

## 8. Components are shadcn

`tend/ui` is the base library for a quick start, and the default view and
cards are droppable source the user owns: import the defaults, or take
the source into your config and edit it freely. What you copy, you own;
updates flow only into unedited copies' replacements. Copying is the act
— no scaffolds. Default-component conventions (the `Draw` shape the
default card renders: a title line, quiet chips, a tone) are documented
by those components and belong to whoever holds the file.

## 9. Machines

A context writes where it runs: `machine: local()` or
`machine: ssh({ host })`. The machine is framework configuration — it
says where the verbs execute, and the author's code is identical either
way.

**One daemon binary, one wire protocol, one implementation of every
verb.** Polymorphism lives only at the edge:

```ts
interface Machine {
  readonly id: string                        // dedupes daemons & tunnels
  daemon(): Promise<DaemonChannel>           // reach it, making it exist first — idempotent
  attach(sessionId: string): AttachCommand   // how the app takes over a session there
}
interface DaemonChannel { readonly socketPath: string }  // local socket or tunnel's local end
```

`ssh()` is fully Tend-managed; the user installs nothing by hand:
open/reuse the connection (auth from `~/.ssh/config` — Tend manages the
connection, never the credentials) → probe the remote socket → provision
if absent (upload the daemon binary Tend carries, start it) →
retire-and-replace on build mismatch (the upgrade handshake, reused) →
tunnel the remote socket to a local path (that path is the channel) →
sync the fingerprinted context dir so it compiles and runs there → merge
the satellite's stream into the one snapshot the UI reads. Provisioning
narrates on the region while it works. The satellite keeps looping with
the laptop closed; reconnect reads the current snapshot. v1:
machine-per-context; sessions live where their context lives; take-over
rides the ssh session-attach.

## 10. Doctrine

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

## 11. Operational rules

- Tend's Zellij universe is private:
  `ZELLIJ_SOCKET_DIR=/tmp/tend-zellij-<uid>`. A bare `zellij` addresses
  the default namespace and will swear a tend session doesn't exist.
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

## 12. Build order — milestones, each landing green

Salvage rule: `claude/two-props-daily-driver` holds working
implementations — Zellij pane addressing, corpse clearing, revive, the
discovery/fingerprint walk, the view bundler. Salvage deliberately: copy,
trim to this plan, own it.

- **M0 — walking skeleton.** The stub grows into the real daemon:
  discovery reads one context dir, runs `loop(tend, ctx)` on its cadence,
  `tend.draw` lands in a real snapshot, the re-cut client renders it.
  One context file on disk renders on the canvas. Gates from §2, plus:
  edit the context → hot reload; kill its loop → labeled frame.
- **M1 — sessions.** `spawn` / `kill` / `move` over salvaged Zellij
  transport; cards appear; take-over works; revive returns. Manual smoke:
  spawn from a command, attach, type, kill.
- **M2 — cards + views.** `sessions.draw`, the default card's documented
  convention, the `tend.view.tsx` pipeline, the types installer,
  droppable default source. A workers demo context is the proof.
- **M3 — agents hold the SDK.** Tools derived from the `Tend` interface,
  capability identity, `cardAuthor: "agent"` wearing the hand.
- **M4 — machines.** `ssh()` end to end against the devbox: provision,
  tunnel, narrate, merge.
- **M5 — daily driver.** babysitters / reviewers / workers written as
  five-verb contexts; version 0.2.0; the install ritual returns (quit →
  swap → open → health check); Brian drives daily.

Operating model: Opus subagents implement milestone tickets, Fable
orchestrates and reviews, Brian vetoes decisions and user-facing copy.
The rebuild session charters its own tickets from this file.

## 13. Open for Brian's review

1. §4 signatures — especially reads-as-props (`loop(tend, ctx)`).
2. §6 snapshot shape — the `region` / `cards` / `frame` split and names.
3. §8 — the default card's documented `Draw` convention (shape lands at M2).
4. §12 — version restart at 0.2.0 at M5.
5. One-file authoring (context + view in one file with a compiler split) —
   parked until after M5.
