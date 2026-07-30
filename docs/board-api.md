# The board API — handwriting + references

> **SUPERSEDED — 2026-07-29/30. The teardown is complete.** Brian's call,
> reversing the twice-closed freeform decision below (§1 "No x/y, no raw
> strokes" and `agent-boards-plan.md` Decision 1) knowingly: **every agent- or
> context-authored surface now speaks one of two things — drawings or typed
> controls — and the 26-type semantic vocabulary is deleted.** Meaning lives
> in the perceiver, not the protocol.
>
> **The perceiver rule (what decided each mount):** a surface read by a
> perceiver (human or agent) draws — it is a `canvas` of elements, and what a
> mark means is decided by whoever looks at it. A control consumed by *code*
> (a context handler reading bound values) stays typed — code cannot
> perceive. The surviving compiled vocabulary is therefore exactly:
> `canvas`, `text-input`, `select`, `checkbox`, `button`, `stack`, `row`.
> Deleted everywhere (compiler, renderer, examples, fixtures): note, plan,
> pin, sketch, ask, session-ref, context-ref, group, heading, prose,
> markdown, callout, code, table, list, metric, chart, diagram, image,
> divider. Boards stored in the retired vocabulary degrade to fallback boxes
> naming each type; the next draw replaces them — that is the migration.
>
> **Recorded losses, accepted with the decision:** live session-ref chips
> (fleet boards draw session names as text; liveness and click-to-open died
> with the reference types), `ask`-driven board attention (the agent-status
> channel carries "I need you"; the question itself is drawn), and
> user-checkable plan items (ticks are drawn and perceived, not dispatched).
> The body of this document below the shipped-list describes the retired
> design and stays as history.
>
> What shipped first (the session-board replacement):
>
> - **The element grammar** (`src/board.ts`, canvas section): five kinds —
>   stroke, text, rect, ellipse, arrow — with integer geometry, `color`,
>   `author: user|agent` provenance, and `mono` on text (the machine voice: a
>   pinned receipt prints, a note is handwritten — a typeface is an attribute
>   like color, never a semantic type). One validator serves compile time and
>   the marks rail; grammar bounds: ≤256 elements, ≤512 points per stroke,
>   ≤300 chars per text, coordinates 0–4000.
> - **The board document is one `canvas` component** (root stack + canvas)
>   wearing the fixed action id `canvas.hand-back`. Legacy component documents
>   still render through the old walk (compat for stored boards); the next
>   draw replaces them wholesale — that is the whole migration story.
> - **The user draws back** in the board column (pen/text/erase, four inks):
>   marks post to `POST /v1/sessions/:id/artifacts/marks`, merge into the
>   document daemon-side stamped `author:"user"` (forged authorship is
>   overwritten), erasures travel as indexes valid only at the revision the
>   user was looking at (the optimistic-revision gate makes stale indexes fail
>   safe, never land on the wrong element). Erasing an agent's mark is speech.
> - **The notice is counts, the document is the message.** The declared action
>   fires through the ordinary bounded interaction rail with
>   `{added, removed}` only; the marks themselves live in the document, which
>   is where the author reads them. The 3 KiB interaction cap is never fought.
> - **The agent rail is delta-only for token economy** (the working agent must
>   not carry a board meta-task): pi `board_update` takes
>   `{add?, removeIndexes?, clear?, label?, width?, height?}` and the
>   extension shoulders the read-merge-write; `board_look` answers "what
>   changed since I last looked" from an extension-side cursor. The pi
>   profile's duplicated 26-type compiler and the old parity battery are
>   retired — `board-parity.test.ts` now ratchets the element grammar, which
>   is all that is duplicated.
> - **`ask` is gone from session boards, so board-driven attention is too**:
>   the agent signals "I need you" through the agent-status channel it already
>   has, and the question itself is drawn on the board.
>
> Alignment note: the landing's hero board vignette (handwritten checklist,
> boxes-and-arrows with margin annotations, red ink, pinned mono receipt) is
> a *drawing* — the canvas renders it natively, including the free-form margin
> marks composition-only layout could never express. The `mono` text attribute
> exists precisely for the pinned-receipt voice.

2026-07-17. Companion to `agent-boards-plan.md` (substrate audit + attention
model). This doc answers two questions Brian raised after the landing demo:

1. **What is the "handwriting API", technically?** How does an agent (or a
   context) actually author a board, and does the result live up to what the
   landing page promises?
2. **How do boards reference the app itself?** Boards should be able to embed
   sessions as UI elements — "the UI becomes whatever the user wants, agent or
   context driven" — without Tend ever growing workflow-specific features.

## 0. The anti-coupling rule (spirit of Tend, binding)

The motivating example — jj-stacked PRs, sessions grouped per PR, links to
each PR's sessions — is **a workflow we must enable and must not encode**.
Concretely:

- The component vocabulary is **domain-free**. No component, property, or enum
  may name a workflow concept (`pr`, `branch`, `stack`, `ticket`, `review`).
  If a proposed component only makes sense for one workflow, it's userland.
- **References point at Tend entities only** (sessions, contexts), by id.
  What a reference *means* ("the three sessions working PR #141") lives in the
  author's code, expressed through composition and handwritten labels.
- **Grouping is composition, not schema.** "Group by PR" is the author nesting
  refs under a heading — the document tree already does this. Tend never grows
  a group-by anything.
- Domain workflows ship as **example contexts** (like pr-medics), never as
  product surface.

The test for any future addition: could two unrelated workflows both want it,
and does neither appear in its name? If not, reject it.

## 1. The handwriting API is three layers, two of which exist

**Layer 1 — the wire (exists, unchanged).** `ArtifactDocument {version:1,
rootComponentId, components[{id, type, properties?, children?}], data}` over
`POST /v1/agent/artifacts` with optimistic revisions, authenticated by the
per-session capability file. Component `type` is deliberately open daemon-side
(kebab-case regex) — the daemon is a dumb, durable document store. Nothing
about boards touches the daemon beyond reserving `artifactId: "board"`.
On a remote home the same call works natively (daemon and agent share the
machine) — no relay, no special remote path.

**Layer 2 — the vocabulary (the actual work).** "Handwriting" is not stroke
data; it is a **renderer voice**. Board components are structured semantics;
`ArtifactPanel` renders them in the hand voice (Caveat, tints, stamp chips,
canned SVG sketch idioms) per the two-voices rule. The agent writes *what it
means*; the renderer makes it look thought-on-paper. Vocabulary:

| type | semantics | voice |
| --- | --- | --- |
| `note` | multi-line handwriting; size/tint | hand |
| `plan` | items `open \| done \| crossed`, optional `why`, optional per-item `actionId` (user-checkable) | hand + drawn ticks/strikes |
| `pin` | code/log/diff receipt pinned into context | mono print (the contrast IS the design) |
| `sketch` | canned idioms: boxes+arrows chain, ring, underline, margin arrow | hand SVG |
| `ask` | question to the human, optional structured reply | hand + needs-you stamp |
| `session-ref` / `context-ref` | live reference to a Tend entity (§2) | print chip, hand annotation |
| `group` | titled composition sugar (title + children), collapsible | hand title, transparent frame |

Existing print components (`table`, `code`, `metric`, `diagram`, `stack`,
`row`, interactive inputs…) remain valid inside boards — a board is an
artifact; authors mix voices freely.

**Layout is composition — no Tend-imposed zones (Brian, 2026-07-17).** An
earlier draft had coarse `area: left | right | full` hints; that was rejected
as a static template ("the board is 100% customizable and free, user-driven —
if it's user config it's fine, if it's static it's not"). The document tree
alone drives layout: authors nest `row`/`stack`/`group` arbitrarily and the
renderer honors the nesting at any depth (rows wrap on narrow widths).
Author-driven structured knobs (e.g. row child weights) are fine; renderer
templates are not. User-driven state (collapse toggles now, drag overrides
later if wanted) always wins over author hints for that user. No x/y, no raw
strokes (revisit only if boards feel uniform in practice — same stance as the
plan's decision 1, which Brian's session-links direction confirms as
**structured. Decision 1 closed.**)

**Layer 3 — authoring ergonomics (new, thin).** Nobody should hand-assemble
JSON trees mid-task:

- **Agents:** a `board_update` pi tool (and later a `tend board` CLI verb)
  that takes the semantic component list, compiles the document, and owns the
  revision-retry loop. Marker-line sugar is dead (it existed only for the
  now-retired ssh relay gap).
- **Contexts:** `toolkit.setBoard(components)` — see §3.

**The compiler validates properties, not just types (2026-07-25).** A real
agent asked to keep a board wrote `prompt` for `question`, `bind` for
`binding`, a `button` with no `actionId`, and nested the inputs under the
`ask`. Every guess was a near miss, every one was stored verbatim, and the
board rendered a silent dashed box — the agent never learned it had failed.
So the board compiler (`src/board.ts`, mirrored in the pi profile) now owns the
per-type property contract, and a rejected board comes back naming the
component, the problem, and the fix:

```
Tend board rejected — nothing was written. Fix these and call again:
- ask at components[2]: missing required property `question` (did you mean `question`? got `prompt`).
- ask at components[2]: an `ask` takes no children — it renders its `actions` only. Put the
  text-input/select/checkbox components beside the ask as siblings in the same list; their bound
  values ride along with the answer.
- text-input at components[2].children[0]: missing required property `binding` (did you mean `binding`? got `bind`).
- button at components[2].children[1]: missing required property `actionId` (…).
```

Rules that fall out of this, all binding:

- A board is rejected **whole** — nothing is written until every component is
  valid, so a board is never half-authored.
- **Unknown properties are errors**, not ignored: `bind` slipping past silently
  is exactly the failure. Near misses get a `did you mean` from an alias table
  plus a spelling neighbour.
- **Children only nest under `stack`, `row`, `group`, `prose`, `markdown`,
  `callout`** — the types the renderer actually descends into. Children
  anywhere else were silently dropped, so they are refused.
- **`ask` takes no children (decision).** Inputs are *siblings* of the ask.
  There is one answer scope per surface — every bound value on the board rides
  along with whichever action the user presses — so nesting would invent a
  second, narrower scope for no expressive gain, and the renderer would have to
  grow a nested layout the vocabulary already covers with `group`/`stack`.
- The error reaches the author on both rails: `board_update` returns it as tool
  output (a correctable result, not a thrown tool failure), and `setBoard`
  fails with it in the message.
- The renderer's fallback box states the same reason for anything already
  stored (`plan: needs \`items\` as 1–64 entries of …`), in machine print — it
  names properties only, never authored values.

**User-checkable plan items (Brian, 2026-07-25).** A `plan` item may carry an
`actionId`; that item — and only that item — renders as a real checkbox wearing
the drawn box, and ticking it dispatches `actionId` with
`{ item: <the item's text>, checked: true | false }` plus every bound input, on
the rail that surface already uses (session-artifact interaction or context
action). It is **agent-declared, never automatic**: an item with no `actionId`
stays exactly as it rendered before (authored state, drawn ticks), a `crossed`
item is never checkable, and a surface with no rail to answer on renders the
plan static. The tick is optimistic — the user's mark shows at once — but the
authored document is the source of truth: it wins on the next revision, and a
tick is dropped the moment the author moves that item's state.

### Does this live up to the landing page?

The landing promises, exactly: boards exist only where an agent keeps one
(chip), attention calls that never steal focus, and the five vignettes —
explain a diff, plan the work, review a PR, diagram infra, sketch a schema.
Every vignette compiles to this vocabulary (the plan already treats them as
the renderer's acceptance set): diff-explain = `note` + `pin`; plan = `plan`;
review = `note` + ring `sketch` + `pin`; infra/schema = `sketch` idioms +
labels. "Agents handwrite a LOT" is delivered by *density and voice*, not
freeform ink — the same trade the demo itself makes (its boards are HTML, not
canvas strokes, and they read as handwriting). The one place the landing
under-promises is references: §2 makes boards *more* alive than the demo
shows. Verdict: expectations met, with one honest caveat to carry — if real
boards start feeling templated, the pressure valve is more sketch idioms and
layout hints, not freeform.

## 2. Reference components — boards that point back into Tend

The new primitive. A `session-ref` is a component whose meaning is resolved
**at render time** against the live canvas snapshot:

```
{ id: "s1", type: "session-ref",
  properties: { sessionId: "…", label?: "fix the flaky suite", note?: "waiting on CI" } }
```

- **Live**: the renderer resolves `sessionId` → current session (display name,
  activity, needs-you) and renders the existing session-chip visual with its
  live stamp. The board author never re-emits to keep status fresh — liveness
  is the renderer's job. (`label`/`note` are author handwriting *about* the
  session, rendered in hand voice beside the live chip.)
- **Navigational**: click opens that session's floating window — same code
  path as clicking the session row on the canvas.
- **Degrading**: an archived/missing session renders as a ghosted chip
  ("archived" / "gone" in quiet mono) — never an error, never dropped, because
  the handwriting around it still carries meaning.
- **Scoped**: resolution is within the board's own home (session ids are
  home-scoped in the UI). Cross-home refs render as ghosts for now — a
  deliberate non-feature until a real need shows up.
- `context-ref` is the same shape for contexts (chip → scrolls-to/focuses the
  region). Ship `session-ref` first; `context-ref` when something wants it.

**Why this is the general feature.** The friend's workflow decomposes with
nothing left over: a context's watcher runs `jj log`, computes the stack
(userland), then emits `group("PR #141 — stacked on #140", [session-ref,
session-ref], note("rebase after #140 lands"))`. Grouping-by-PR is the
author's loop; the stack visual is `sketch` boxes+arrows; the links are refs.
Swap jj for anything — a test-shard fleet, a migration checklist, a paper's
experiments — and the same three primitives (refs, composition, handwriting)
carry it. That's the expressivity target: **Tend renders; authors mean.**

Renderer contract change (the only structural one): `ArtifactPanel` gains two
injected capabilities — `resolveSessionRef(sessionId) → live view | undefined`
and `onOpenSession(sessionId)` — provided by App from the snapshot it already
holds, mocked in the visual harness. The panel stays a pure component.

## 3. Who authors boards: agents AND contexts

Brian: "agent or context driven." Today agents get artifacts and contexts get
`setPresentation` (≤8 text blocks + actions — status, not a surface). The
friend's workflow is context-level: the *context* watches the repo and lays
out the board; sessions come and go under it.

Add **context boards**: `toolkit.setBoard(components)` for context code —
same document model, same renderer, same vocabulary, stored per-context
alongside presentations (contexts are trusted code; no capability dance).
Session boards live behind the session-row chip; a context board gets the
same quiet chip on the context region header. The attention model from the
plan applies unchanged to both (chip goes brick + pulse; peek auto-surfaces
only on an attention call while the user isn't engaged).

Interactions on context boards (ticking a plan item, answering an `ask`)
dispatch through the existing context-action rails rather than agent stdin —
both already exist; the board just names which handler.

## 4. Sequencing (updates the plan's step list)

1. **Renderer vocabulary** — hand-voice types + `session-ref` + `group`,
   fixtures for every vignette plus a grouped-refs fixture, visual-harness QC
   against the demo. Pure UI; no daemon changes.
2. **Agent sugar** — pi `board_update` tool; reserved `artifactId: "board"`;
   chip + session-window tab placement (plan decision 2's recommendation).
3. **Context boards** — `toolkit.setBoard` + context chip + action-rail
   interactions.
4. **First real producer** — pr-medics keeps a fleet board: grouped
   session-refs per PR + handwritten triage notes, authored by a pure function
   in the context and written through `toolkit.setBoard`. This is the dogfood
   proof that the primitives carry a real workflow with zero domain features:
   every workflow word on it — the group titles, the plan items, the ask — is a
   string the context wrote, and the vocabulary it used is the same closed one
   `board_update` accepts. Shipped; the remaining proof is a live render from a
   devbox home.
5. `tend board` CLI verb + `context-ref` when pulled by need.

## 5. Open decisions (small, for Brian)

1. **Context boards in step 3 — confirm.** They're implied by "agent or
   context driven" and required by the motivating workflow, but they're new
   surface. *Rec: yes, exactly as §3 — same model, no second substrate.*
2. **`group` component vs plain `stack`+`note`.** Sugar vs purity. *Rec: ship
   `group` — a titled, collapsible cluster is what every fleet-shaped board
   reaches for, and it stays domain-free.*
3. **Ref annotations in hand voice always, or author-choosable voice?** *Rec:
   always hand — annotations are authored meaning; the chip itself is machine
   print. Keeps two-voices crisp with zero API surface.*
