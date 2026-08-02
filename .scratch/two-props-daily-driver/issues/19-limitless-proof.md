# 19 — Prove "truly limitless": three outside-world scenarios on the installed contexts

Status: resolved
Owner: Fable subagent (session be3b439a, 2026-08-02)
Chartered: 2026-08-02, by Brian's daily-use instruction, same day the view
library went live at 0.1.7.

## Why this ticket exists

Ticket 17 was chartered from three concrete examples; ticket 18 answered with
the general machine — `tend.view.tsx`, `tend/ui`, `setPresentation({ data })`
uncapped. The machine is installed and running. What has never been done is to
walk the original examples *through* it and see whether they come out the other
side whole. Brian's instruction (2026-08-02, verbatim):

> let's test having the examples I listed before on my contexts: If there's a
> planner context that triggers a planning session everytime a ticket is
> assigned to you on linear, the project grouping on linear should be
> transferable to Tend visually gruping the sessions. In the reviewers or
> babysitters contexts, if there are stacked prs, that should also be visually
> clear on the list of sessions. If a PR has CI issues, same, etc etc. I want a
> Fable subagent to look for gaps with this and make sure we have this level of
> flexibility on the contexts configuration so the ui is trully limitless.

## The standing constraint (Brian, ticket 17, verbatim — still the law)

> This suggests you are thinking of an interface that couples to the examples I
> gave. That should not be the case. The context just allows the user to render
> whatever and the Tend SDK provides the primities.

A gap found here is a **machinery** gap — something a context author cannot
express through the library — never a missing integration. "Tend should know
about Linear/stacks/CI" is not a finding; "a view cannot X" is.

## The three scenarios

1. **Outside-world grouping (the planner).** A context knows a grouping Tend
   does not (Linear projects over its sessions). The region must show the
   sessions visually grouped by it, group names and order the context's own.
2. **Stacked PRs (reviewers / babysitters).** A dependency *relationship
   between sessions* — PR B stacks on PR A — must be visually legible in the
   list: which stack a session belongs to, and its position in it.
3. **CI state (reviewers / babysitters).** Per-session outside-world *urgency* —
   a red check must be visible at a glance and read as urgent, not decoration.

## What resolving this ticket means

- **Per scenario, a real proof**: a compiling `tend.context.ts` +
  `tend.view.tsx` pair that expresses it through the shipped surface, gates
  green. Scenarios 2 and 3 belong on the contexts Brian actually runs
  (`~/.config/tend/contexts/pr-babysitters`, `reviewers`) — end state is views
  *installed there*, proven live against the running daemon. Scenario 1 has no
  installed planner; it lands as a repo example with an honestly-labeled
  simulated feed (do not build a Linear integration — the ticket tests the UI's
  reach, not a product).
- **A gap ledger**, each entry classed:
  - **(a) expressible today** — proven by the code above; say where it strains.
  - **(b) small mechanical gap** — fixed inline with tests, listed for Brian's
    veto (additive only; no reshaping of the library's public surface).
  - **(c) design-shaping gap** — *not built*; a written proposal with the exact
    seam it would touch. Brian decides.
- `## Answer` here, `Status: resolved`, one Decisions-so-far entry on the map.

## Probes the audit must at least touch

Not a cap — a floor. What does a view actually receive, and is it enough?
Grouping/ordering liberty over sessions; joining published `data` to sessions
by id; whether a *relationship* between sessions can be drawn (nesting,
indent, connective chrome); whether data-driven urgency can reach the places
built-in urgency reaches (card affect, region attention, the window's
attention dot) or stops at the region's edge; actions from custom UI (with
arguments?); what happens to a view when its data and sessions disagree;
update latency along the whole poll → `setPresentation` → render path;
authoring ergonomics in `~/.config/tend` (do the vendored types cover
everything the proofs needed?).

## Answer

**Verdict: all three scenarios are expressible through the shipped surface,
and two of them are installed and live on the daily driver.** Every word
that means anything — project, stack, position, CI failing — stayed in
userland; Tend carried opaque JSON and generic furniture, exactly as the law
demands. Two design-shaping seams were found and written up, not built.

### The proofs

1. **Outside-world grouping** — `examples/contexts/planner/`: a context
   whose feed is an honestly-labeled SIMULATED Linear assignment stream (a
   JSON file behind the one `AssignmentFeed.read` seam a real integration
   would fill; the region's status says "simulated" out loud). One planning
   session per ticket, identity hashed from the ticket id so polls are
   idempotent and an archived session stays done. The view groups sessions
   by the tracker's projects **in the tracker's order** (first-appearance
   feed order — proven Registro-before-Tend against the alphabet). Tests:
   `planner.test.ts` (creation + data contract), `tend.view.test.tsx` (real
   render through `tend/ui`), `tend.context.test.ts`.

2. **Stacked PRs** — installed live on `~/.config/tend/contexts/
   pr-babysitters` (mirrored in `examples/contexts/pr-babysitters/`). The
   same `gh pr view` that watched comments now also reads
   `baseRefName,headRefName,statusCheckRollup`; `placeInStacks` (pure,
   exported, cycle-proof) reads the stack relationship off branches; the
   published row carries `{ root, position, size, onNumber }`. The view
   draws each stack as a named lane ("stack on #10 · 2 PRs"), members
   indented 22px per position with a printed `└ on #10` connective line —
   which stack and which position read at a glance.

3. **CI state** — same context, same poll. A red check wears
   `Stamp tone="critical"` — byte-identical class to the built-in "needs
   you" stamp (`session-card__state--error`), so authored urgency has the
   exact geometry Tend's own urgency has — with the failing check's name
   chipped critical beside it, and the region's margin note goes critical
   ("1 of 3 PRs red") while anything is red. Pending prints quietly;
   green says nothing (success is silent).

   Reviewers also publishes now — the one fact it honestly has (which PR
   each session was asked to review, recorded where the assignment is born:
   `create-review` and the intake door) — and its installed view chips it
   onto each card, leaving unknown sessions unlabeled rather than guessed.

### Live verification (daemon 0.1.7, 2026-08-02)

Both installed views compiled on the fingerprint tick without a restart and
serve over `GET /v1/contexts/:id/view` (babysitters fingerprint
7346898458733814169, 7260 bytes, markers "stack on #", "CI failing",
"└ on #", "PRs red"; reviewers 5644287085861961961, 3145 bytes). The live
snapshot shows both contexts healthy (no issue) and publishing their new
data channels: babysitters `{ status: Watching, data: { pullRequests: [] } }`,
reviewers `{ data: { reviews: [] } }` — empty because the one current
babysitter session has no worker-manifest workspace and the existing
reviewer session predates assignment publishing; both render as
unplaced/unlabeled cards, which is the documented honest degradation. The
stack/CI rendering itself is pinned by real render tests; it lights up the
next time the fleet watches real PRs. Gates: 941 bun tests pass / 0 fail,
three tsc projects clean, and `tsc -p ~/.config/tend` shows zero errors in
the touched contexts against the vendored types.

### Gap ledger

**(a) Expressible today — proven, with where it strains**

- a1. Grouping, ordering, nesting, omission: `SessionList` children are
  unconstrained JSX; the canvas order is only the default. Strain: layout
  idioms (a lane owning its 16px gap, connective print) are conventions an
  author must learn from the examples — nothing enforces legibility.
- a2. Relationships *between* sessions: fully drawable (lanes, indent,
  connective chrome) — nothing in the machinery resists it.
- a3. Card-level data urgency: `Stamp tone="critical"` is the same class as
  built-in "needs you"; parity of affect is exact.
- a4. Region-edge data urgency: `StatusNote` with authored text/tone
  outranks the published status by author's choice.
- a5. Actions from custom UI carry arguments (`useActions().dispatch(id,
  data)`, `ActionButton data`, bound inputs). Strain: ≤8 actions per
  presentation and ids fixed at publish time — a per-session action must be
  one id taking the session in `data`.
- a6. Sessions/data disagreement renders honestly both directions
  (unplaced-leads idiom; orphan rows draw nothing), proven in render tests.
- a7. Latency: author's poll cadence dominates; publish→snapshot→render is
  push-immediate; view recompile rides the ~50ms fingerprint tick (verified
  live, no restart).
- a8. **Strain worth naming**: `setPresentation` replaces wholesale, so a
  context publishing status from its loop report and data from its poll
  must hand-carry both or a failure report blanks the data. Both touched
  contexts now keep that carry (pinned by "a failing poll keeps the last
  good view data beside its warning"), and the pattern is written in the
  examples — but every future author must rediscover it. See c2.

**(b) Small mechanical gaps — fixed inline, for Brian's veto**

- b1. `AwayNote` (commit 8c60d1de): the while-you-were-away reconnect note
  was rendered by `DefaultContextView` off `runtime.attentionWhileAway`,
  which `useContextView()` does not expose — every custom view silently
  lost the affordance. Fixed additively: exported component, default view
  composes it (parity by construction), name admitted to
  `CONTEXT_VIEW_MODULES`, test pins both silence and the critical note.
  Note: the installed 0.1.7 app predates the export, so the installed
  views deliberately do not import it; it ships with the next build.
- b2. Root `tsconfig.json` maps `tend/ui` (commit 96442c3c): bun resolves
  runtime paths from the root config, and rendering an example's
  `tend.view.tsx` for real in a test follows its import there. Same
  rationale the file already stated for mapping `tend`.

**(c) Design-shaping gaps — NOT built; Brian decides**

- c1. **Context data cannot reach Tend's attention model.** The only
  cross-session attention surface, `attentionWhileAway` (the remote
  reconnect diff), listens solely to `session.activity ===
  "requires-attention"`, which only the agent/terminal derivation sets; and
  the shell has no window-level attention surface at all (no badge, tray,
  or dock code). So a red-CI card glows because the author drew a red
  stamp, but it cannot ring any bell beyond the region: not the reconnect
  note, not any future window-level dot. Exact seam, if wanted: a
  per-session channel on the presentation — e.g. `setPresentation({ data,
  attention: readonly sessionId[] })` — folded daemon-side into the same
  set the reconnect diff (tauri-client.ts `attentionSessionIds`) and any
  future window indicator read. The alternative is doctrine: attention is
  the agent's voice alone, and a context may only print. Today's behavior
  is the doctrine by accident; it should be one of these on purpose.
- c2. **`setPresentation` is unreachable where facts are born.** Commands
  and arrival handlers get `ContextRuntimeToolkit` (sessions + companion);
  only `setup` gets `setPresentation`. Reviewers had to stash setup's
  publisher in a module variable — the exact pattern `src/session.ts`
  (467–470) says `companion` was promoted into the runtime toolkit to end.
  Exact seam: add `setPresentation` to `ContextRuntimeToolkit`; the wiring
  is why this is (c) not (b) — the command/arrival toolkits are built
  context-agnostic at three sites in `src/runtime.ts` (≈1859, 2550, 2710)
  and would need per-context construction closing over the owning
  context's presentation state, as `activateContext` already does. If
  taken up, fold a8 into the same decision (should `setPresentation({
  data })` merge over the prior status instead of replacing wholesale?).

### Observed, pre-existing, out of charter

- `scratch-shell` does not appear in the live canvas snapshot (4 contexts
  shown); its files are untouched since Jul 30.
- `tsc -p ~/.config/tend` reports 19 errors, all in `scratch-shell` and
  `context-builder` *test* files whose `../../../src/...` imports never
  exist in the installed layout — the install flow copies repo tests it
  cannot satisfy.

### Changed on the daily driver (every byte auditable)

- `~/.config/tend/contexts/pr-babysitters/`: `pr-babysitters.ts` replaced
  (byte-identical to the repo example), `babysitter-view-data.ts` and
  `tend.view.tsx` new. `tend.context.ts` untouched.
- `~/.config/tend/contexts/reviewers/`: `reviewer-context.ts` replaced
  (byte-identical to the repo example), `reviewer-view-data.ts` and
  `tend.view.tsx` new. `tend.context.ts`, `review-workspaces.ts`, README
  untouched.
- Nothing else under `~/.config/tend` touched; `workers/tend.view.tsx`
  remains Brian's.

Commits: 8c60d1de (AwayNote), 96442c3c (babysitter stacks + CI),
dbd0f622 (reviewer assignments), d305d156 (planner example).
