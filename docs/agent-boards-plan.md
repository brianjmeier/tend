# Agent boards — substrate assessment + make-it-real plan

2026-07-17. Companion to the landing-demo prototype in `site/index.html` (§03 · The board,
previews `site/preview-board-*.png`, `preview-hero-board-*.png`, `preview-vignettes-*.png`).
The hero mock demonstrates the attention model (quiet `board` chips only on rows whose
agent keeps a board; one brick pulsing chip calling for attention). §03 carries the
babysitter-479 centerpiece plus a use-case vignette strip — explain a diff, plan the work,
review a PR, diagram the infra, sketch the schema — framed as examples of a limitless
surface, not a feature list. The vignettes double as the acceptance set for the initial
renderer vocabulary (`pin`+`note`; `plan`; verdict `note` + ring `sketch`; box-arrow
`sketch`; schema `sketch`).

## 1. What exists today (verified, with file pointers)

Two separate subsystems share the word "canvas". They are asymmetric by design:
**agents get artifacts, contexts get presentations.**

### Artifacts — per-session rich documents, agent-authored. ~70% of the board substrate, already live.

- **Data model** `ArtifactDocument {version:1, rootComponentId, components[], data}`
  (`src/artifact.ts:21-61`). Component `type` is only regex-validated daemon-side
  (lowercase-kebab ≤64 chars, `src/artifact.ts:155`) — the *effective* vocabulary is
  whatever the UI renderer speaks. Limits: ≤512 components/doc, ≤256 KiB/doc,
  ≤512 artifacts/session, JSON depth ≤32.
- **Persistence** — sibling file `<registry>.artifacts.json`, atomic rename + fsync, 0600
  (`src/artifact.ts:484-583`, `src/daemon.ts:51-52`). Revisions start at 1, updates
  require `expectedRevision` (optimistic concurrency), archive is terminal.
- **Agent-facing API** — the daemon writes a per-session capability file
  (`TEND_AGENT_CAPABILITY_FILE` → `{socketPath, token}`, `src/agent-bridge.ts`); the agent
  POSTs full JSON documents to `/v1/agent/artifacts` (create/update/archive,
  `src/daemon-host.ts:958-981`). Token → sessionId; an agent can only write its own
  namespace (`src/runtime.ts:1683-1719`). **No CLI verb, no stdout-marker sugar.** The only
  producer client in the repo is the pi profile tool
  (`examples/profiles/pi-personal-subscription/wire-client.ts:262`, `pi-extension.ts:379-414`).
- **UI** — session cards carry artifact badges with unseen counts (`ui/src/App.tsx:321-325`);
  `ui/src/ArtifactPanel.tsx` renders 16 component types: `stack row heading prose/markdown
  callout code table list metric chart diagram image divider` + interactive
  `text-input select checkbox button`. Unknown types degrade to a visible fallback
  (forward-compatible — the `future-surface` fixture exists to prove exactly this).
- **Interaction round-trip** — button click → `POST /v1/sessions/:id/artifacts/interactions`
  → daemon validates (revision + actionId match) and injects
  `[Tend artifact interaction] {json}` **into the agent's stdin**
  (`src/runtime.ts:1576-1589`). Works end-to-end; delivery is untyped text the agent must parse.
- **Test coverage** — strong (`src/artifact.test.ts`, `src/runtime.test.ts:326`,
  `ui/src/ArtifactPanel.test.tsx`, `ui/src/tauri-client.test.ts`).
- **The catch: nothing uses it.** No shipped example context or agent creates an artifact.
  It is wired, tested, and dormant.

### Canvas presentation — context-level, trusted code, not agents

`toolkit.setPresentation({status, text ≤8 blocks, actions ≤8})` (`src/context.ts:89-131`,
`src/runtime.ts:710-727`) → rendered inline on the context card; action buttons run
daemon-side handlers (`src/runtime.ts:1416-1451`). Actively used by pr-medics, pr-fleet,
pr-babysitters, workers. This is *not* board material (agents can't touch it) — leave as-is.

### Remote wrinkle — closed by daemon homes

This said `kind:"ssh"` execution strips the agent capability from remote
sessions, so pr-medics had to bridge its status through stdout markers relayed
locally, and any board API would hit the same wall: the flagship fleet use case
could not POST to the socket at all.

A daemon home removes the wall rather than working around it. The daemon and the
session share a machine, so the capability is native and a remote agent posts
directly. pr-medics is now a plain local-execution context with no relay, and
its fleet board is written by the context itself through `toolkit.setBoard`.
`kind:"ssh"` is retired for new contexts.

## 2. The gap between artifacts and "boards"

1. **Vocabulary, not plumbing.** The doc model already accepts arbitrary component types;
   the renderer only speaks tidy print components. No handwriting voice, no hand ticks,
   cross-outs, margin arrows, stamps, sketches. Today's artifact reads as a generated
   report; a board reads as an agent thinking on paper.
2. **Placement.** Artifacts hide behind a per-session panel (chooser → document). A board
   is *one* prominent, always-there surface per agent.
3. **Authoring ergonomics.** Re-sending a full JSON tree per update, plus manual revision
   bookkeeping, is heavy mid-task. There is no `tend board` verb and no marker-line sugar.
4. **Salience.** Unseen-count badges exist, but a board should be glanceable from the
   canvas without opening anything.

## 3. Make-it-real plan

**Core call: don't build a second substrate.** Boards = one distinguished artifact per
session + a hand-voice component vocabulary. Everything below rides existing, tested rails.

- **Data model** — reserve `artifactId: "board"` per session (or a `kind` flag). New
  component types, all structured, rendered in the hand voice (Caveat, tints, hand SVG
  idioms — exactly what the landing demo §03 shows):
  - `note` — multi-line handwriting, size/weight/tint
  - `plan` — items with `state: open | done | crossed` + optional handwritten `why`;
    hand-drawn boxes/ticks/strikes are renderer-side idioms
  - `pin` — mono print card (code / log / diff): the two-voices contrast, machine receipts
    pinned inside handwritten context
  - `sketch` — canned hand-drawn idioms only (boxes+arrows chain, ring, underline, margin
    arrow), *not* free stroke paths — agents pick idioms, the renderer draws them well
  - `ask` — a question to the human + needs-you stamp; optional structured reply riding
    the existing interaction round-trip
  - Placement stays flow-based with coarse hints (`area: left | right | full`), not x/y.
- **Agent API sugar** — a `board_update` pi tool (and optionally a `tend board` CLI verb)
  that takes the semantic list and compiles document + revision retry loop. Old builds
  degrade gracefully (unknown types → fallback), so no version dance.
- **Remote path** — bless the pr-medics relay as protocol: `@tend-board {json-patch}`
  marker lines bridged by the local relay to `POST /v1/agent/artifacts`.
- **Visibility / attention model (Brian, 2026-07-17 — product semantics, not decoration):**
  - Boards are **not always visible**. A board exists only if the agent made one — which
    maps 1:1 onto the reserved-artifact model: the board affordance renders iff the
    session's `board` artifact exists. Rows without boards show nothing.
  - The user **browses on demand**: a quiet mono `board` chip on rows that have one; the
    user opens any of them whenever they want (chip → board surface).
  - The agent can **call for attention**, but only when the user isn't already actively
    working with that agent (its session window or board open/focused). Attention renders
    as the chip going brick + a subtle pulse alongside the needs-you stamp — it never
    steals focus. Implementation implication: the UI (not daemon) tracks per-session
    engagement client-side and suppresses the call state for the engaged session;
    the daemon just carries "attention requested" (e.g. an `ask` component present /
    a board-level flag), and the UI decides whether to surface it.
  - Auto-opening a board window is therefore reserved for attention calls at most, and
    only when the user isn't engaged with that agent — never on ordinary board updates.
  - When an attention call fires, the session row's compact board peek auto-surfaces
    in place (the hero mock shows exactly this on babysitter-479); quiet boards stay
    collapsed behind their chip until the user opens them.
- **UI placement** — (a) quiet `board` chip on session rows whose agent keeps one (the
  browse-on-demand entry point; brick + pulse when calling), (b) full board as a tab in
  the per-session floating window next to the terminal, (c) optional small tile preview,
  shown on demand or while attention is called — not permanently expanded (the hero mock
  reflects exactly this model).
- **Human → agent** — ticking a plan item or answering an `ask` dispatches through the
  existing interaction endpoint (already reaches agent stdin). Consider typed delivery later.
- **Sequencing** — (1) renderer vocabulary + fixtures (pure UI, testable in the visual
  harness), (2) pi `board_update` tool, (3) tile preview + window tab, (4) remote relay,
  (5) retire/keep generic artifact panel for non-board documents.

## 4. Decisions Brian must make first

1. **Freeform vs structured-hand.** ~~True freeform (x/y positions, raw stroke paths) is a
   much bigger model + renderer and invites mess; structured hand-voice components with
   coarse placement reproduce the demo faithfully on today's substrate.~~ **Resolved
   2026-07-17 by direction:** Brian asked for boards that embed *sessions as UI elements*
   ("just like any other component they can add a session link… the UI becomes whatever
   the user wants, agent or context driven") — reference-typed components presuppose the
   structured model. Structured wins; sketch idioms carry the hand feel; freeform stays a
   pressure valve only if boards feel templated. Full API design: `board-api.md` (adds
   `session-ref`/`context-ref`, `group`, context-authored boards, and the anti-coupling
   rule that keeps the vocabulary domain-free).
2. **Where boards live.** Tile face on the canvas, tab in the session window, or both.
   Constrained by the attention model above: nothing is permanently expanded; the chip is
   the always-cheap affordance. *Recommendation: chip everywhere a board exists + full
   board in the session window; add the on-demand/attention tile preview second.*
3. **Remote authoring.** ~~Bless `@tend-board` relay markers as a first-class protocol vs
   extending ssh execution to forward the agent capability.~~ **Resolved 2026-07-17 by
   direction, not by choosing either option:** Brian locked full remote daemon residency
   (see `remote-daemon-plan.md`). On a remote home the daemon and agent share a machine,
   so the existing capability file works unmodified and remote agents get the full board
   API natively. No relay, no forwarding.

(Also worth a nod, lower stakes: one reserved board vs many; whether interaction delivery
stays stdin-text or grows a typed channel.)
