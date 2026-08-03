# The five verbs

*The architecture Tend is being rebuilt to. Settled with Brian on 2026-08-02
across one long alignment conversation; every sentence here survived his veto.
This document is the law the rebuild is graded against — a fresh session
building from a clean tree should need nothing but this file and the code.*

## The goal

> "To simplify and get to value faster, so I can use Tend for everyday work."

Tend got too big. The rebuild is a subtraction: the demolition map
(`.scratch/fresh-canvas/`) strips the tree to bedrock first, then the SDK
below is built on what remains — in a fresh session, so the rebuild is not
distracted by the deleted stuff. Git keeps everything
(`claude/two-props-daily-driver` @ `da96f33b` is the full pre-demolition
tree, and the installed 0.1.7 app was built from it).

## Tend is a framework and a library

**Framework: Tend calls you.** A context exports functions; Tend owns the
machinery around them. `setup` (optional, once per activation), `loop`
(Tend owns the cadence, the supervision, the backoff, the "which loop failed
and why" display, and the graying of a dead loop's output — none of that is
authored), commands, arrivals — and maybe others in the future. Tend
internals are never exposed to the user and never duplicated across
contexts. Concretely: **Effect does not appear in the authoring surface.**
Authors write plain `async`/`await` TypeScript; Effect stays inside.

**Library: one SDK.** The `tend` handle is passed to every framework call —
`loop(tend)`, a command's `run(tend, input)` — never captured once in setup.

## One SDK, held by everyone

The same SDK, the same primitives, for the user's context code and for
agents. An agent's toolset is *mechanically derived* from the SDK — one list
read twice — and what differs by caller is **scope, enforced by identity**,
never vocabulary.

> "Having a boundary there means an arbitrary gap in what humans or agents
> can do. If something is possible in Tend, everyone should be able to do
> it." — Brian

Consequence: the agent's parallel vocabulary (set-status, activity reports,
board tools) is deleted. An agent updating its own card is the same verb as
a loop updating any card. Writes carry authorship, which is how the voice
doctrine generalizes: **agent-authored draws wear the hand; everything else
prints.** (Already the board's rule; now the only rule.)

## The verbs

All Tend can do — verbatim, Brian's list:

- **draw to the context**
- **move sessions to another context**
- **spawn a session**
- **kill a session**
- **update a session's card ui**

Sketch of the surface (shape, not signature law):

```ts
tend.draw(...)                     // the context region
tend.sessions.spawn(...)
tend.sessions.kill(id)
tend.sessions.move(id, contextId)
tend.sessions.draw(id, ...)        // one card, addressed by id
```

The card as a first-class, per-session drawing surface is the new primitive:
today a card can only be composed by the region view; nothing can point at
one card. Under the five verbs, everything points at cards.

## Tend interprets nothing

No declared keys. No `attention`. No status semantics. What a context
publishes is opaque paint; what a context *means* is expressed by calling
verbs from its own logic.

> "Attention should not be something Tend can do. Attention is something we
> need in this particular use case and other users might not want. …
> Attention is too high level." — Brian

"Needs you", red CI stamps, stack lanes, groupings — all of it is user code
drawing with the verbs. A concept earns a place in Tend only by becoming a
new verb Brian adds to the list, never by Tend reading meaning into data.

## Components are shadcn

`tend/ui` is a base library so a user picks up quickly — and the default
view and cards are **droppable source the user owns**. Import the defaults,
or take the source into your config and do whatever you want; no slot API to
beg, because you own the file. The deal is shadcn's deal: what you copy, you
own; library updates don't flow into your edited copies. (Same doctrine as
contexts since ticket 11: copying is the act.)

Default-component conventions (e.g. the default card drawing "needs you")
are conventions of those components only — keep, edit, or delete them.

## Authoring model

The context is a component, one level up: facts in, UI derived. The loop
looks at the world and restates what it sees each pass; there is nothing to
hand-carry between publishes because every pass derives from fresh facts.
A fact born elsewhere (a command, an arrival) uses the same verbs — the pen
is in every hand by construction.

```ts
// pr-babysitters under the five verbs — illustrative
export const context = { id: "pr-babysitters", title: "PR Babysitters", machine: local(), loop: { every: "30s" } }

export async function loop(tend: Tend) {
  const prs = await watchedPullRequests()          // gh, userland, daemon-side
  const stacks = placeInStacks(prs)                // userland
  for (const pr of prs) {
    tend.sessions.draw(pr.sessionId, cardFor(pr, stacks))   // incl. red checks
  }
  tend.draw(regionFor(prs))                        // lanes, counts, notes
}

export const commands = {
  "babysit-pr": {
    description: "Watch a PR in a new session.",
    async run(tend: Tend, input: { url: string }) {
      const session = await tend.sessions.spawn({ displayName: prName(input.url), launch: launchFor(input.url) })
      return { sessionId: session.id }
    },
  },
}
```

Rendering physics still hold: context code runs in the daemon (Bun), pixels
render in the app (browser). The draw verbs carry data across that boundary;
`tend.view.tsx` (or the default components) turns it into pixels. Whether
authoring later folds into one file with a compiler split is a rebuild-time
question, not law.

## Machines (the remote re-add, settled 2026-08-02)

A context declares the machine it runs on — **explicitly, always**. There
is no default and no omit-means-local: the SDK provides `local()` and the
author writes it. (Brian, 2026-08-02: "let's don't have optionality where
is not necessary … default params are in a lot of cases a smell." An
omitted field that silently means something is interpretation by another
name.) The machine is **framework configuration, not a sixth verb** — it
says *where* the verbs execute, and the author's code is identical either
way.

```ts
export const context = {
  id: "pr-medics",
  machine: ssh({ host: "dev-brian" }),   // or local() — never omitted
  loop: { every: "60s" },
}
```

- **One daemon binary, one wire protocol, one implementation of every
  verb.** The polymorphism lives only at the edge: a `Machine` provides
  `daemon()` (reach this machine's Tend daemon, making it exist first —
  idempotent) and `attach(sessionId)` (how the app takes over a session
  living there). No branch above that edge may mention ssh.
- **`ssh()` is fully Tend-managed; the user never installs anything by
  hand.** On first run: open/reuse the connection (auth comes from
  `~/.ssh/config` — Tend manages the connection, never the credentials),
  probe the remote socket, provision if absent (Tend uploads the daemon
  binary it carries and starts it), retire-and-replace on build mismatch
  (the local upgrade handshake, reused), tunnel the remote socket to a
  local path (that path is the `DaemonChannel`), sync the fingerprinted
  context dir so it compiles and runs *there*, and subscribe the home
  daemon to the satellite's stream, merged into the one snapshot the UI
  reads. How the binary travels (bundled, cross-compiled on demand,
  downloaded) is an implementation detail inside `ssh()`.
- **Provisioning narrates.** While `ssh()` works, the framework says what
  it is doing on the region ("connecting → checking daemon → installing →
  opening tunnel → running") — framework-about-itself, the same rail as
  loop supervision. Failures land there too, labeled.
- **Autonomy for free.** The satellite daemon keeps looping when the
  laptop closes; because the snapshot is plain state and Tend interprets
  nothing, reconnect is just reading the current snapshot — no diffing,
  no away notes, none of the skew vocabulary the old homes model needed.
- **v1 scope:** machine-per-context; sessions live where their context
  lives. Take-over rides the bedrock ssh session-attach.

## Inherited doctrine

*Folded out of `docs/core-direction.md` on 2026-08-02, when demolition deleted
that file. These are the lines of the old contract the five verbs do not
already say and the rebuild would otherwise have to relitigate. Everything
else in it was either restated above or described machinery that is gone.*

- **Trust.** Context code is installed and trusted by the user. There is no
  sandbox, no marketplace permission system, no capability policy. RPC input is
  still validated and local transport is still hardened against accidental
  non-local access — that is not a sandbox for trusted code, and must not be
  mistaken for one.
- **The product guardrail.** No feature gets a special Tend code path merely
  because it appears in Brian's personal setup. Personal configurations are
  examples built with the same SDK anyone else has.
- **Where Effect lives.** Inside the daemon, where concurrency, typed failure,
  resources, cancellation, schedules, or streams are real. Ordinary TypeScript
  for plain data and pure transformations. This is the inside half of the rule
  already stated above; together they say Effect is an implementation choice
  the authoring surface never sees.
- **Context identity is declared, not located.** The entry file declares a
  stable identity; the directory path is for discovery and organization only,
  so moving or renaming a directory does not change the context. Changing the
  declared identity removes one context and adds another.
- **A failed reload keeps the last working version.** A changed context is
  built and validated before it activates; a failure leaves the previous
  version running and shows the error on that context's region. Removing a
  context stops its code and never its sessions — those stay on the canvas
  under an unavailable region until someone moves them.
- **Snapshots carry revisions.** Every change produces a complete immutable
  snapshot with a monotonically increasing revision, and clients ignore stale
  ones. Patch or delta transport may be added later without changing that.
- **Never spawn a process per SDK call.**

## Bedrock (survives demolition, carries the rebuild)

- Session service, registry, transport (Zellij pane addressing, corpse
  clearing), **revive**, create-time displayName.
- Daemon host + uds allowlist + upgrade handshake (build-id retirement
  through the pid lock) + settings.
- Renderer shell, canvas stream/snapshot push, the visual harness.
- `tend/ui` components (they become the shadcn source) and the view
  compile/serve pipeline (fingerprint tick → bundle → blob import) — the
  wire the draw verbs will ride.
- ~~`scripts/install-context-types.ts`~~ — deleted in 07 after all: its
  whole input (the `tend` surface) went with the daemon. The rebuild
  rewrites it when there is a surface to read — same principle, one list
  read twice. The rebuild also re-adds the bun-side "this module imports
  nothing" ratchet on `wire-vocabulary.ts` (lost with `src/**` tests; the
  Rust mirror still pins the cross-language contract).

## Deleted (Brian: "delete all four" + the layer the verbs replace)

- **Remote daemon homes** — and with them the away-note chain
  (`attentionWhileAway`, `AwayNote`). **Deleted knowing it returns** (Brian,
  2026-08-02: "that's something we need and we will re add as we continue,
  but is ok to delete for now"): a daemon on a remote computer comes back
  post-rebuild as a bedrock extension — **the shape of the return is
  settled: see Machines below.** Session-level SSH execution — a *local*
  daemon running a session's program on a remote box — is bedrock and
  survives demolition; only the multi-daemon topology goes.
- **Companion service.**
- **The shared board** (tools, compile, chips, column, flag).
- **The intake panel.**
- The `setPresentation` authoring blob (status/components/actions
  semantics), `supervisedLoop` as a userland export, the agent tool
  vocabulary, the Effect-flavored toolkit surface.

Anything deleted may earn its way back later as user-space code over the
verbs, or as a new verb — never as smuggled machinery.

## Not decided (rebuild-time, with Brian)

- Exact SDK signatures and the card-draw payload shape.
- One-file authoring (compiler split) vs. the two-file seam.
- Which default components ship as droppable source first, and the drop
  mechanism (`cp -R` precedent).
- Whether a while-you-were-away affordance returns as a default-component
  convention.
