# Tend rebuild — the five verbs, every layer, one file

*This file is all there is. It absorbs the five-verbs law, the demolition
map's decisions, and the handoff's operational rules; the rebuild session
needs this file and the tree, nothing else. Sections marked **LAW** were
settled with Brian on 2026-08-02/03 — every sentence survived his veto.
Sections marked **PROPOSED** are the implementation detail added for his
review and are not law until he says so.*

---

## 1. The goal — LAW

> "To simplify and get to value faster, so I can use Tend for everyday work."

Tend got too big and kept growing abstractions Brian didn't mean
("we keep building things that are not my idea"). The answer was
subtraction: demolition first (done — 457 files, −72,683 lines, tracked
files 554 → 144), then a rebuild from this file. The full pre-demolition
tree is branch `claude/two-props-daily-driver` @ `da96f33b`; the installed
0.1.7 app was built from it and keeps daily-driving untouched until the
rebuild ships something worth installing. Git is the archive — salvage
deliberately (§13), never accidentally.

## 2. What the tree is now

- **`ui/` — whole.** The renderer, `tend-ui.tsx` and every component (the
  shadcn source, §8), styles, client decoders, tauri client, visual
  fixtures + harness (`bun run dev`, `visual.html?state=<name>`), tests.
- **`src-tauri/` — whole, untouched by demolition.** Window shell,
  attachment terminal (PTY / zellij attach — take-over), settings, daemon
  ensure/probe/retirement (the upgrade handshake), wire-vocabulary
  ratchets. 67 cargo tests.
- **`src/` — four files.** `wire-vocabulary.ts` and
  `context-view-surface.ts` (vocabulary ui imports and Rust reads at
  compile time), `build-identity-cases.json`, and `daemon-sidecar.ts` —
  a **stub daemon** (`// fresh-canvas shim`, 110 code lines) answering
  `/v1/health` with the real build id and `/v1/canvas/stream` with one
  empty snapshot. The app builds, opens to an empty canvas, does nothing
  else. The rebuild replaces the stub from the inside out.
- **Gates today:** `bun test` 332 pass / 0 fail · `bun run check-types`
  (root + ui) · `bun run build:sidecar && bun run build` · `cargo test`
  67 / 0 from `src-tauri/`. **Judge by 0 fail, never by totals.**

## 3. The architecture — LAW

**Tend is a framework and a library.**

*Framework: Tend calls you.* A context exports functions; Tend owns the
machinery around them — `setup` (optional, once per activation), `loop`
(Tend owns cadence, supervision, backoff, the "which loop failed and why"
display, and the graying of a dead loop's output), commands, arrivals.
Tend internals never leak into contexts: **Effect does not appear on the
authoring surface.** Authors write plain `async`/`await` TypeScript.

*Library: one SDK.* The `tend` handle is passed to every framework call —
never captured once in setup. And it is held by **everyone**:

> "Having a boundary there means an arbitrary gap in what humans or agents
> can do. If something is possible in Tend, everyone should be able to do
> it." — Brian

An agent's toolset is *mechanically derived* from the SDK — one list read
twice. What differs by caller is **scope, enforced by identity**, never
vocabulary. Writes carry authorship, which is the whole voice doctrine:
**agent-authored draws wear the hand; everything else prints.**

**The five verbs — all Tend can do, verbatim Brian's list:**

- draw to the context
- move sessions to another context
- spawn a session
- kill a session
- update a session's card ui

**Tend interprets nothing.** No declared keys. No `attention` ("attention
is too high level" — it is this use case's word, drawn by user code). No
status semantics. What a context publishes is opaque paint; what it
*means* is expressed by calling verbs from its own logic. A concept earns
a place in Tend only by becoming a new verb on Brian's list, never by
Tend reading meaning into data.

**No optionality where it isn't necessary.** "Default params are in a lot
of cases a smell" — an omitted field that silently means something is
interpretation by another name. The flagship case: `machine` is always
written, `local()` or `ssh(...)`, never omitted (§9).

**The authoring model: the context is a component, one level up.** Facts
in, UI derived. The loop looks at the world and restates what it sees each
pass; nothing is hand-carried between publishes because every pass derives
from fresh facts. A fact born elsewhere (a command, an arrival) uses the
same verbs — the pen is in every hand by construction.

## 4. The SDK — PROPOSED signatures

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

Notes for review:

- **Reads are props, not verbs.** The five verbs are all writes. What the
  loop needs to *know* — the context's current sessions — arrives as an
  argument, because the framework calls you: `loop(tend, ctx)` where
  `ctx.sessions` is the current list `{id, displayName, alive}`. That is
  the component model literally: state in as props, verbs out. No read
  API to grow sideways.
- **`spawn` takes no machine and no context id** — sessions live where
  their context lives (§9), and a spawn belongs to the calling context.
  Moving is its own verb.
- Errors are plain thrown `Error`s with speakable messages. No error
  vocabulary for authors to learn.

## 5. The framework contract — PROPOSED

```ts
// ~/.config/tend/contexts/<dir>/tend.context.ts — the whole authoring surface
import { local, ssh, type Tend, type ContextState } from "tend"

export const context = {
  id: "pr-babysitters",          // identity is declared, not located (§10)
  title: "PR Babysitters",
  machine: local(),              // or ssh({ host: "dev-brian" }) — never omitted
  loop: { every: "30s" },        // omit `loop` only if there is no loop export
}

export async function setup(tend: Tend) { /* optional, once per activation */ }

export async function loop(tend: Tend, ctx: ContextState) {
  const prs = await watchedPullRequests()               // userland, daemon-side
  const stacks = placeInStacks(prs)                      // userland
  for (const pr of prs) {
    tend.sessions.draw(pr.sessionId, cardFor(pr, stacks))  // red checks included
  }
  await tend.draw(regionFor(prs, ctx.sessions))            // lanes, counts, notes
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

Framework behavior (Tend's, never authored):

- **Discovery + reload:** contexts live under `~/.config/tend/contexts/`,
  fingerprinted; a change rebuilds and validates before activating; **a
  failed reload keeps the last working version running** and shows the
  error on the region (§10). Dot-dirs and `.bak` names are skipped.
- **Loop ownership:** Tend schedules `loop` on its `every`, supervises it,
  backs off on repeated failure (doubling, capped), prints "which loop
  failed and why" on the region, and **grays the context's output while
  its loop is failing** — staleness honesty is structural, not authored.
- **Commands** are invocable by agents (and later, UI affordances); same
  `tend` handle, same verbs, invocation-stable results.
- **Arrivals:** a session moved into a context triggers its arrival
  export (name and signature to settle when first needed — not before).

## 6. The wire — PROPOSED (the stub already speaks its skeleton)

One snapshot document, complete and immutable, revision-monotonic (§10):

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

- `region` and `cards` are **carried, never read** by Tend. `frame` is the
  framework speaking about its own machinery (loop failure, machine
  provisioning) — the one voice that is Tend's.
- The renderer's client layer (`ui/src/client.ts` / `canvas-stream.ts` /
  `tauri-client.ts`) is re-cut to this shape — **the one place the rebuild
  edits `ui/`**. Components are untouched; App's data wiring adapts.
- Exact-keys discipline stays: decoders refuse unknown keys; the wire
  names everything it carries.
- Every daemon route needs its `src-tauri/src/uds.rs` allowlist arm — the
  webview reaches the daemon only through that bridge (§12).

## 7. Views — LAW, mechanics PROPOSED

Rendering physics: context code runs in the daemon (Bun); pixels render in
the app (browser). Draws carry data across; components turn it into
pixels. Per context: `tend.view.tsx` beside the entry, default-exporting a
React component that owns the region interior; absent → default view;
crash → error boundary → default view with the labeled failure. Compile
pipeline as ticket 18 proved it: fingerprint tick → browser-target bundle
(react/tend-ui as externals) → served by the daemon → blob import.
Whether authoring later folds into one file with a compiler split stays a
post-rebuild question.

## 8. Components are shadcn — LAW

`tend/ui` is the base library so a user picks up quickly — and the default
view and cards are **droppable source the user owns**. Import the
defaults, or take the source into your config and do whatever you want; no
slot API to beg, because you own the file. What you copy, you own; updates
don't flow into edited copies. Copying is the act — no scaffolds.

Default-component conventions are conventions of those components only:
the default card documents the `Draw` shape it renders (title line, quiet
chips, a tone) — a convention you keep, edit, or delete, never Tend
semantics. Whether a while-you-were-away affordance returns lives here, as
a component convention, if ever.

## 9. Machines — LAW

A context declares where it runs — **explicitly, always**: `local()` or
`ssh(...)`, never omitted. The machine is framework configuration, not a
sixth verb; the author's code is identical either way.

**One daemon binary, one wire protocol, one implementation of every
verb.** Polymorphism lives only at the edge:

```ts
interface Machine {
  readonly id: string                    // dedupes daemons & tunnels
  daemon(): Promise<DaemonChannel>       // reach it, making it exist first — idempotent
  attach(sessionId: string): AttachCommand   // how the app takes over a session there
}
interface DaemonChannel { readonly socketPath: string }  // local socket or tunnel's local end
```

`ssh()` is fully Tend-managed; **the user never installs anything by
hand**: open/reuse the connection (auth from `~/.ssh/config` — Tend
manages the connection, never the credentials) → probe the remote socket →
provision if absent (upload the daemon binary Tend carries, start it) →
retire-and-replace on build mismatch (the local upgrade handshake,
reused) → tunnel the remote socket to a local path (that path *is* the
channel) → sync the fingerprinted context dir so it compiles and runs
there → merge the satellite's stream into the one snapshot the UI reads.
**Provisioning narrates** on the region while it works. **Autonomy for
free:** the satellite keeps looping with the laptop closed; because the
snapshot is plain state, reconnect is just reading the current snapshot —
no diffing, no away notes, no skew vocabulary. v1: machine-per-context;
sessions live where their context lives. How the binary travels is an
implementation detail inside `ssh()`.

## 10. Inherited doctrine — LAW (folded from the deleted core-direction)

- **Trust.** Context code is installed and trusted by the user. No
  sandbox, no marketplace permissions. RPC input is still validated and
  the local transport hardened — that is not a sandbox and must not be
  mistaken for one.
- **The product guardrail.** No feature gets a special Tend code path
  because it appears in Brian's personal setup. Personal configurations
  are examples built with the same SDK anyone else has.
- **Where Effect lives.** Inside the daemon, where concurrency, typed
  failure, resources and streams are real; plain TypeScript for plain
  data. The authoring surface never sees it.
- **Context identity is declared, not located.** Moving or renaming a
  directory changes nothing; changing the declared id removes one context
  and adds another.
- **A failed reload keeps the last working version.** Removing a context
  stops its code, never its sessions — they stay on the canvas under an
  unavailable region until someone moves them.
- **Snapshots carry revisions**, complete and immutable; clients ignore
  stale ones. Deltas may come later without changing that.
- **Never spawn a process per SDK call.**

## 11. Decisions log — LAW (what was closed, with Brian's words)

- Demolition: "go, delete all four" → "demolish everything just keep the
  ui" → done (tickets 01 + 07 of the retired fresh-canvas map).
- Historical docs: "delete old historical docs that might confuse us in
  the future" → purged; git is the archive; this file is the only plan.
- Remote daemons: "something we need and we will re add as we continue,
  but is ok to delete for now" → §9 is the settled shape of the return.
- Attention: "too high level" — deleted as a concept; user code draws it.
- One SDK: "if something is possible in Tend, everyone should be able to
  do it."
- Explicit machine: "default params are in a lot of cases a smell."
- The old two-props arc closed complete: view library proven live
  (ticket 19), 12 installs to 0.1.7 all auto-retiring.

## 12. Rules that outlived the code they were learned on

- **Tend's Zellij universe is private:** `ZELLIJ_SOCKET_DIR=/tmp/tend-zellij-<uid>`.
  A bare `zellij` addresses the default namespace and will swear a tend
  session doesn't exist.
- **The wire vocabulary is pinned across two languages:** `TEND_BUILD_ID`
  in `src/wire-vocabulary.ts`, the versions in `src-tauri/Cargo.toml` and
  `tauri.conf.json` must agree; Rust reads the TypeScript at compile time
  to say so. Bump together. Same-version builds are indistinguishable to
  the handshake — always bump before an install.
- **Every daemon route needs its `uds.rs` allowlist arm** — a route
  without one is refused as `bridge-invalid-request` and wears the
  symptoms of a dead daemon. POST bodies cap at 64 KiB, responses 1 MiB.
- **A new daemon must let the next one retire it:** write the pid lock,
  exit on SIGTERM cleaning socket and lock (the stub already does).
- Worktree `/Users/brianmeier/dev/tend-wt-canvas/tend`, branch
  `claude/fresh-canvas`. Absolute paths (a zoxide shim resets cwd). Never
  push. `rm -rf` is hook-blocked — `git rm -r` is how a directory goes.
  Conventional hand-voice commits ending
  `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`.
- Coverage debts to repay: the "wire-vocabulary imports nothing" bun
  ratchet; a rewritten `install-context-types` once there is a surface to
  read (one list read twice).

## 13. Build order — PROPOSED milestones, each landing green

Salvage rule: the archive branch holds paid-for implementations — Zellij
pane addressing, corpse clearing, revive, the discovery/fingerprint walk,
the ticket-18 view bundler. **Salvage deliberately** (copy, trim to the
law, own it); never re-wrap deleted architecture wholesale.

- **M0 — walking skeleton.** The stub grows into the real daemon skeleton:
  discovery reads one context dir, runs `loop(tend, ctx)` on its cadence,
  `tend.draw` lands in a real snapshot, renderer's re-cut client shows it.
  One context file on disk renders on the canvas. *(Gates from §2, plus:
  edit the context → hot reload; kill its loop → labeled frame.)*
- **M1 — sessions.** `spawn` / `kill` / `move` over salvaged Zellij
  transport; cards appear; take-over works; revive returns. *(Manual
  smoke: spawn from a command, attach, type, kill.)*
- **M2 — cards + views.** `sessions.draw`, the default card's documented
  convention, `tend.view.tsx` pipeline, types installer rewritten,
  droppable default source. *(The workers demo rewritten as the proof.)*
- **M3 — agents hold the SDK.** Tools derived from the `Tend` interface,
  capability identity, `cardAuthor: "agent"` wearing the hand.
- **M4 — machines.** `ssh()` end to end against the devbox: provision,
  tunnel, narrate, merge. *(The pr-medics story, reborn.)*
- **M5 — daily driver.** babysitters / reviewers / workers rewritten as
  five-verb contexts; version bumps to **0.2.0**; the install ritual
  returns (quit → swap → open → health check); Brian drives daily.

Operating model unchanged: Opus subagents implement milestone tickets,
Fable orchestrates and reviews, Brian vetoes decisions and user-facing
copy. The rebuild session charters its own tickets from this file.

## 14. Open for Brian's review (the PROPOSED sections above, plus)

1. §4 signatures — especially **reads-as-props** (`loop(tend, ctx)`).
2. §6 snapshot shape — `region`/`cards`/`frame` split and names.
3. The default card's documented `Draw` convention (§8) — shape TBD at M2.
4. Version restart at 0.2.0 (§13, M5).
5. One-file authoring (compiler split) — parked, post-rebuild.
