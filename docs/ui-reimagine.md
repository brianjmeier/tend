# Reimagining Tend's UI layer — critique and plan

*2026-08-13, branch `claude/ui-reimagine`. Written against the 0.1.8 tree
plus the uncommitted workers-collaboration build (snapshotted as this
branch's baseline). The first two layers of the plan are implemented on
this branch; the rest is proposal. Brian vetoes everything.*

## 0. The brief, and the principles it stands on

Brian's charge: the UI is not working — it is too hard to make pretty with
this level of freedom, and removing the freedom is not an option. Keep the
spirit, reimagine the rest. Three stated principles, joined by the ones
already written into the law:

1. **One SDK, equally held.** The UI, contexts, and agents use the same
   SDK; there are no privileged features (rebuild-plan §4: projections
   never fork).
2. **Contexts are user configuration with a view layer.** Much of the UI
   is deliberately on the user's plate, shadcn-style: imported code that
   becomes theirs (§9: what you copy, you own).
3. **The canvas behind the contexts should feel as alive as the contexts.**
   Eventually contexts draw there, the way they draw on cards — and the
   canvas is where "Tend solves visualizing AI loops/workflows" becomes
   visible: transitions and states drawn as sessions move across contexts.

Standing principles the reimagining must not break: the two voices, redrawn
at authorship (dynamic means the agent's live voice, nothing else —
design-qa.md, 2026-08-02); observation is not execution; roles are
userland; frames are Tend's one voice; templates are proofs of visual
claims the SDK must express (§13).

## 1. Diagnosis: the freedom was priced wrong

The rebuild made the *data* contract firm to a degree few codebases reach:
the descriptor catalogue pinned by four compile-time assertions, the view
import surface ratcheted in both directions, exact-key decoders, a
512 KiB bundle cap. And the *visual* contract was left as folklore. The
result is a canvas where an author is safe to compute anything and unsafe
to render anything:

- **The kit stops where views begin.** `tend/ui` shipped 17 names, of
  which only four are compositional (`Chip`, `Stamp`, `EmptyState`,
  `SessionCard`). Everything between "a card" and "a region" was the
  author's problem. The evidence is arithmetic: the same 35-line
  pending/refusal dispatch button appeared **four times verbatim** across
  the shipped views (shells, planner, pr-babysitters, pr-reviewers); the
  same 9-property eyebrow style object appeared four times; chip rows,
  external links, and tree indents were all reinvented per view, each
  slightly differently.
- **The real design system is a private stylesheet.** `styles.css` is
  2,868 lines and is the actual API views reach for — `session-card`,
  `artifact-stack`, `icon-action`, `context-region__frame--critical` —
  none of it declared, documented, or ratcheted. Four of five templates
  depended on `.artifact-action`, a class **no renderer code path renders
  anymore**: views were already leaning on dead app CSS, and nothing could
  tell. Roughly 800 stylesheet lines are orphaned from the renderer with
  no way to distinguish "0.1.7 residue" from "load-bearing for view
  authors".
- **Tokens exist but never reached views as API.** `--space-1..8` and the
  color/radius/motion tokens are real and theme-aware, but a view could
  only reach them by spelling `var(--paper-deep)` correctly inside a
  string. No type scale exists at all; the shell itself lays out in raw
  px. Two views side by side could not share a rhythm by construction.
- **The default view ignored the SDK's flagship verb.** `tend.draw` — the
  first verb of the law — rendered *nothing* unless the author also wrote
  a React file. The entry fee for having a face was a view; so every
  context paid it, and every view re-solved layout from zero. This is the
  deepest cause of "hard to make pretty": the freedom was mandatory.
- **The W3 folder view is the freedom problem in miniature.** 692 lines in
  Brian's tree, of which the good part (the pure view-model) is the
  pattern to keep — and the rest is what the kit forced: a disclosure
  widget invented from scratch because the pinned icon set had no chevron
  (the spec's §3 records "designed around"), a fake card hand-built from
  private BEM classes, a refusal line reimplementing `SessionCard`
  internals it cannot reach, and Tend's own frame chrome impersonated via
  `context-region__frame--critical`.
- **Behavioral coherence drifted from visual coherence.** A hand-rolled
  `<article className="session-card">` looks like a card but is invisible
  to drag, to the move-ghost layer (which measures `data-session-id`),
  and inert for take-over/rename/mail, because `SessionAffordances` is
  deliberately unreachable outside `SessionCard`. Views also joined
  sessions to domain objects by **regexing the display name** — a rename
  silently orphaned the pairing.

The shadcn comparison sharpens it: Tend took shadcn's ownership model
without shadcn's coverage. shadcn works because you rarely need to edit
the code you own — the default is already right, and the registry covers
the whole middle. Ownership is the escape hatch, not the workflow. In
Tend, editing was the workflow, because the defaults stopped at the card.

**The fix is not less freedom; it is a cheaper coherent path.** Every
proposal below inverts the cost gradient: the fastest way to build a
region becomes the one that looks native, and freedom remains exactly
where it was — the whole interior is still arbitrary React.

## 2. What landed on this branch

### 2.1 The authored middle (`7b6751c4`)

`tend/ui` now carries, as published droppable source:

- **`tokens`** — the stylesheet's custom properties as typed strings
  (`tokens.color.muted === "var(--muted)"`, `tokens.space[4]`,
  `tokens.font.hand`). On-palette in both appearances by construction; a
  typo is now a compile error.
- **`ActionButton`** — dispatch + `aria-busy` + the daemon's refusal
  printed beside it, persisting until that control's next success (the W3
  rule). Kills all four hand-rolled copies. Reads the runtime's
  dispatcher or takes `props.dispatch`.
- **`SectionLabel`**, **`ChipRow`**, **`ExternalLink`** — the eyebrow,
  the chip row, the leaving link (with the `ArrowUpRight` mark).
- **`CardShell`** — the card's skin for an object with no session: a PR
  nobody is babysitting, a pending delegation. Real cards and object rows
  are now the same species; `sessionId` lets a shell be measured by the
  move layer.
- **`Disclosure`** — the folder: chevron spine, count, `aria-expanded` /
  `aria-controls`, inset interior. What W3 built by hand, as one
  component. The lucide pin grew `ChevronDown`, `ChevronRight`,
  `ArrowUpRight` — both ratchet directions moved consciously.
- **`DefaultCardDraw.key`** — a correlation handle: the context draws its
  own id for the object a session serves; views join on it instead of
  parsing display names.
- **`TendViewRuntime.dispatch` / `useDispatch`** — the shell lends the
  default interior the same dispatcher `RegionProps` carries.

### 2.2 The default region draw (`7b6751c4` + planner commit)

`DefaultRegionDraw` is `DefaultCardDraw` one level up — the pinned shape
the **default view now renders** when a context draws it:

```ts
type DefaultRegionDraw = {
  note?: string
  sections?: Array<{
    label?: string
    items?: Array<{
      key?: string; title: string; chips?: string[]
      tone?: "neutral" | "active" | "warning" | "critical"
      href?: string
      action?: { label: string; name: string; input?: object }
      sessionId?: string   // the live session's card stands in
    }>
  }>
}
```

A loop-only context now has a complete workflow surface: sections of
labeled items with facts, links out, CTAs into the context's own actions,
and live session cards standing in their object's place. Like the card
shape, it is a convention of the default components, not core schema: the
draw stays opaque on the wire, a foreign shape renders as it always did,
and a copied default view may change it. Two invariants ride it:

- **Nothing hidden.** Sessions the draw did not place render below the
  sections regardless — the W3 reachability rule, generalized to every
  region.
- **The note is the author's empty state**; the generic "No active
  sessions." appears only when the author said nothing at all.

**Proof: the planner ships no view.** Its 110-line view is deleted; the
loop restates the region in the default shape, Linear's grouping intact,
Plan CTA on unstarted tickets, live cards standing in for started ones.
The pr-babysitters view stayed (stacks are genuinely custom rendering)
but collapsed onto the kit — no style objects, no private classes, no
hand-rolled button, and the session↔PR join reads `card.context.key`
with the display-name parse demoted to a fallback. Its behavior tests
passed against the rewrite nearly untouched, which is the kit contract
holding.

This changes §13's arithmetic: a template's visual claim can now be
proven by a *draw* rather than a view. The plan should be amended — the
planner's proof shifts from "view dispatch alongside grouping" to
"the default region draw carries grouping and dispatch with no view".

### 2.3 The calm pass (`b78ecc9b`, `de3c3fbd`) — Brian's direction, 2026-08-13

Directive: the landing is cleaner than the app; match it, keep the
sketch; dark becomes the default; the child-workers treatment is too
big — think in UI elements, transitions, things inside other things.
Executed against screenshots of both surfaces:

- **Layer by value.** Dark now separates with a three-step warm ramp
  (ground → region → card) behind new `--region-border` /
  `--card-border` / `--region-shadow` tokens: light keeps its ink
  lines, dark drops them to a whisper and one soft shadow — the
  landing's ramp. Grain up a notch.
- **Calm cards.** Tone is a leading-edge tick, never a ring; active
  adds nothing (the RUNNING stamp already says it — a living state gets
  the stamp, resting prints). Neutral chips sit back as soft tokens.
  Machine affordances (icons, an empty mailbox) reveal on hover/focus;
  news (unread, refusals) stays visible on its own. Section labels
  close with the landing's short rule.
- **The deck.** `Disclosure` reimagined: closed, the holder's card sits
  on two peeking sheets with a count badge — containment visible,
  contents not; one click unfolds `SessionRow` miniatures (liveness
  dot · name · the agent's latest word in the hand) inside the holder's
  footprint. Nothing inside renders until asked for. `SessionRow`
  joined the published surface.
- **Dark default** across shell settings default, serde default,
  bootstrap pin, and renderer fallback; light is the choice.
- Harness defaults dark; its Workers region demonstrates the deck and
  its fixtures speak in the agent's hand. Evidence: `before-dark.png` /
  `round2-dark.png` / `round2-light.png` / `after-dark-deck-open.png`
  at the worktree root (untracked).

### 2.4 One vocabulary, one source, enforced — Brian's direction, 2026-08-13

Directive: users create components and share them among their contexts'
UIs; templates work the same way; never repeat a visual decision. Both
open decisions were made: the copy affordance targets the shared layer,
and the alias is first-class core surface from the start.

- **The visual law, stated once.** Three dresses, one meaning each:
  *act* (accent-outlined `ActionButton`, at most one per row), *look*
  (quiet `ExternalLink` with the leaving mark), *machine edge*
  (`IconActionButton` ghosts, clustered right). The bug was never that
  they differ — it is the same meaning in two dresses, which is exactly
  what the two holdout templates did.
- **The kit closed its gaps** (`CardShell` grew `title`/`chips`; `Stack`
  joined) and **all five templates now build only from `tend/ui`** —
  shells and pr-reviewers rebuilt, the bordered `artifact-action`
  dialect gone. A templates ratchet fails any template source reaching
  for a class name instead of a component, private and kit classes
  alike: views compose, only the design system touches pixels.
- **The shared component layer, first-class** (core amendment): imports
  beginning **`@ui/`** resolve into the `ui` directory beside the
  contexts root (`~/.config/tend/ui/`). One derivation everywhere
  (`sharedUiRootFor`); the view bundler and the discovery graph resolve
  the alias identically, so the fingerprint follows shared bytes — edit
  a shared component and every dependent view rebundles. The transfer
  snapshot carries reached shared files *inside* the tree under
  `.tend-ui/` (the node_modules-projection idiom), and resolution
  probes the carried copy first — so a promoted remote tree answers the
  alias from itself and ssh contexts work end-to-end. The alias accepts
  plain descending paths only; a missing component refuses with the
  speakable sentence. Editor types ride along (`@ui/*` in the installed
  tsconfig), and `copyDefaultSourceToSharedUi` retargets the §9 copy:
  what you copy lands in the shared layer, owned once, imported
  everywhere — instead of forked per context.
- The generic half of the PR-stack graph (tree walking, fork folding,
  the session join) moved into the kit's high middle — `TreeStack`,
  `treeOf`, `GroupedSections`, `useSessionIndex` — leaving each PR
  template a single thin component. What still appears twice is domain
  only (branch-name parenting, CI tone words, chips): shipped templates
  stand alone when copied, and lifting *domain* into the kit would make
  it GitHub-aware. A user who wants the twins to share their domain half
  writes their own `@ui/stacks` — still the canonical case.

## 3. The rest of the plan (proposal, in order)

### 3.1 Publish the visual contract; split the stylesheet

The one structural debt left: components are published, their classes are
not. Move `tend/ui`'s component styles out of the app stylesheet into a
layer the library itself owns and injects (one `<style>` element, once —
the library is a singleton by design, so it has exactly one safe place to
do this). The app keeps chrome (`app-bar`, `context-canvas`,
`context-region`, windows, drag layers); the token block stays shared and
becomes the *documented* contract, pinned by a test that walks light and
dark and refuses a token defined in one and not the other. Then audit the
~800 orphaned lines against the split and delete what neither side owns.
The immediate wins: a copied component carries its skin; the visual
harness stops lying (it currently hand-duplicates region chrome); and
`.artifact-action` and friends stop being load-bearing ghosts.

### 3.2 Affordances become API

`SessionAffordances` stays shell-wired, but views get a sanctioned read:
`useSessionAffordances()` (or affordances on `RegionProps`), so an
author-drawn row can legitimately offer take-over, rename, drag, and the
mail drawer instead of being inert next to a live card. This is principle
1 applied to the renderer: the view is the user's hand too, and today it
is the only holder of the SDK that cannot reach the shipped affordances.
`CardShell` grows an optional `session` prop that wires them the way
`SessionCard` does.

### 3.3 The living ground (principle 3)

Today the canvas is a grid that holds regions; the goal says it should be
the *ground the workflow moves across*. The seed already exists: the
move-ghost layer animates the one transition Tend witnesses. Generalize
in three steps, cheapest first:

1. **Tend-owned flow traces, no new verbs.** Every spawn, move, archive,
   restore, revive, and death is a fact the renderer already sees as
   snapshot deltas (the ghost layer proves the diffing works). Draw them
   on the ground: a brief ink trace arcing from source region to
   destination on a move, a quiet condensation on spawn, a slide toward
   the drawer on archive, fading over a few seconds. Reduced motion
   degrades to the current instant swap. The Intake → Inspect → Prove →
   Done demonstration becomes *visible* with zero authored code — the
   workflow announces itself.
2. **The canvas view: user configuration, one level up.** An optional
   `tend.canvas.tsx` beside the contexts root, droppable-default like
   everything else: a React component owning the ground layer behind and
   between regions. `CanvasProps`: every context with its draw, sessions,
   frame, and measured region rect, plus a bounded recent-transition
   feed, plus the user-scoped dispatcher. The shipped default renders the
   step-1 traces; a copied one draws whatever the user wants — the free
   canvas is this file. "The context is a component, one level up"
   gains its closing line: the canvas is a component, two levels up.
3. **Contexts drawing on the ground — through the SDK, later.** The
   canvas view already receives every context's region draw, so a context
   that wants ground marks can publish them inside its own draw and let
   the (user-owned) canvas view lift them — no new power, principle 1
   intact. If daily driving proves contexts need a *dedicated* ground
   slot, the honest seam is a `ground` slot beside the region draw on the
   existing `draw` verb — an amendment to name then, not now. The board
   lessons carry: vocabulary-based marks, composition-only layout, no
   area hints.

One open taxonomy question for Brian: transition traces are motion, not
typography — the two-voices law governs faces, so the traces should wear
the ground's quiet ink rather than the hand, but the call is his.

### 3.4 Motion vocabulary

W3 banned animation because there was no safe way to animate. Give the
kit one: `tokens.motion` exists; add two or three blessed, reduced-motion-
safe transition recipes (enter, settle, attention) as components or
classes in the published layer. The alive canvas needs motion; centralize
it so views never hand-roll a keyframe.

### 3.5 Guidelines, registry, and the Context Builder

The authoring guide (`docs/view-authoring.md`): the token contract, the
kit catalogue, the two voices and where the hand may appear, the
required-states checklist generalized from workers-ui-spec §8 (empty ·
loading · refusal · failure · nothing-hidden), and the join convention
(`card.context.key`). Beside it a machine-readable registry
(`tend/ui/registry.json`): each primitive and each template block with
"when to copy" notes — what the Context Builder agent composes from
instead of freestyling, and what the copy affordance lists. The visual
harness (`template-visual`) grows into the view workbench: render *your*
view against real styles in both appearances.

### 3.6 Canvas layout honesty

Small, real fixes in the shell: the odd-count wide-region rule keys off
the *filtered* list, so typing in search reflows the canvas — key it off
the whole list. The `56px` app-bar height lives in four places — one
token. A region has no height budget — offer per-region interior scroll
past a soft cap so one long view stops triples its column. Region order
gains a "manual" option beside recent/directory. Layout intelligence
stays app-owned; contexts still never request area.

## 4. What deliberately does not change

The wire, the snapshot, the verbs, and the props contract — everything on
this branch is renderer- and userland-side except the pin lists, which
moved by their own ratchet discipline. Views remain arbitrary React with
full liberty; the chrome/interior split stands; draws stay opaque to
core; the two-voices taxonomy stands exactly as redrawn on 2026-08-02;
`RegionProps` is unchanged (the runtime grew an optional `dispatch`).
Nothing here needs the daemon restarted mid-arc, and none of it blocks
the sdk-firmness testing session — the branch baselines its snapshot.

## 5. Decisions for Brian

1. **`DefaultRegionDraw` shape** — is this the right pinned vocabulary
   (note/sections/items with key·title·chips·tone·href·action·sessionId),
   before templates and the Builder standardize on it?
2. **Plan amendment** — planner's §13 proof restated as "the default
   region draw carries grouping and dispatch with no view"?
3. **Stylesheet split (3.1)** — approve the library-owned injected layer?
   It is the one structural move; everything else rides it.
4. **Affordances as API (3.2)** — comfortable exposing the shipped
   affordances to authored rows, or should inert rows stay a forcing
   function toward `SessionCard`?
5. **The ground (3.3)** — step 1 (Tend-owned traces) is uncontroversial;
   step 2's `tend.canvas.tsx` makes the canvas itself user configuration.
   Yes to both? And the trace-voice call in 3.3.
6. **Icon pin policy** — three icons joined for the kit's own needs.
   Keep "exactly what tend/ui imports", or widen toward a curated set so
   view authors stop designing around missing glyphs?
