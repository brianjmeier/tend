# BD-53 — Every Mermaid diagram type renders on the board as one diagram shape

ID: BD-53
Status: done
Type: task
Priority: P1
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: [ST-08](../../stations/issues/08-board-authoring-is-tends.md) (the kit action only); soft: #303 (HTML shapes), [BD-04](04-opens-in-select.md), [BD-11](11-double-tap-edits.md), [BD-12](12-text-editor-keys.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: [decisions](../../decisions.md), "2026-09-23 — Brian: the board supports all of Mermaid (hybrid)"
Difficulty: M–L
Model: Opus 5.5 (part A, the canvas, editor and phone, may go to Fable 5.1)
Effort: high

> **Historical shipping record.** BD-53's renderer, stored shape and hybrid
> `boardMermaid` action landed on main. The outcome and acceptance below describe
> that 2026-09-23 implementation. Brian's newer 2026-09-26 rule is
> [BD-60](60-mermaid-native-only.md): every **new** Mermaid write becomes native
> editable elements or refuses before mutation, including raw `board.patch`,
> clipboard and the authored action. `as: "diagram"` and fallback insertion are
> retired. Existing BD-53 shapes still decode, render and permit source edits;
> [BD-61](61-convert-existing-mermaid-shapes.md) handles explicit conversion.

## Problem

Agents write Mermaid of every kind: sequence, ER, class, state, gantt, pie and more. Only flowcharts
reach the board ([WB-03](../../whiteboard/issues/03-mermaid-to-shapes.md), [BD-30](30-lenient-mermaid.md)).
Every other type is refused. The guidance forbids Mermaid in chat
(`packages/tend/src/agent-guidance.ts:240-244`), so a sequence diagram has nowhere to go. The agent
either places boxes by hand with `board.patch` or breaks the rule.

Brian ruled on 2026-09-23 ([decisions](../../decisions.md)):

- Every type renders on the board through Mermaid's own renderer, as one diagram shape that keeps its
  source.
- Opening the shape edits the source, and the drawing re-renders from it.
- Flowcharts keep converting to native shapes.
- The box-and-line types get native conversion later, one ticket per type
  ([BD-54](54-mermaid-er-native.md)–[BD-57](57-mermaid-mindmap-native.md)).

## Where the rendering runs

**Recommendation: in the renderer.** That is `packages/renderer/src/boards/`, the code that the desktop
window and Safari on the iPad and the phone all run. The daemon, `packages/boards` and `tend/kit` carry
the source as opaque, bounded text and never load Mermaid. The reasons:

- **It keeps the law.** Mermaid source is a content format, like a text shape's words or the markup
  in #303's HTML shape. The board stores the bytes and a renderer turns them into pixels. Core stores
  `{kind: "mermaid", source}` and decodes only that it is bounded text. It never parses the source and
  never branches on the diagram type. The only code that knows what a sequence diagram is belongs to
  Mermaid. No workflow concept is involved, because a diagram is geometry and words like every other
  shape. The spec says "Tend renders the board and interprets nothing drawn on it", and the rebuild plan
  says "Tend itself never reads a draw" (§5).
- **Mermaid needs a browser.** It lays out text with the DOM's own measurement (`getBBox`), and Bun has
  no layout DOM. Rendering in the daemon would need a headless browser. That means a process for every
  render, which AGENTS.md forbids for SDK calls. It also means a package of several MB inside the daemon
  bundle, which Tend carries to every remote machine under an 8 MiB ceiling (rebuild plan, provisioning).
- **The kit cannot render either.** Station code in `tend/kit` runs in the daemon. The kit action builds
  the shape and nothing more.
- **Lazy loading fits there.** One dynamic `import("mermaid")` runs when the first diagram shape comes
  on screen.

**The cost.** The daemon never draws a diagram itself, so the agent's image shows a diagram shape as a
labelled box, and the agent reads the diagram as its source text through `board.read`. Brian ruled this
on 2026-09-23 ([decisions](../../decisions.md), "Mermaid follow-up rulings"): no screen sends a drawing
back to the daemon.

**Rejected options:**

- Rendering in the daemon, for the reasons above.
- Rendering in the kit at insertion. The kit has no DOM, and the drawing would go stale when the source
  changed.
- Storing only a rendered SVG. That loses the source, which the ruling keeps.

## Outcome

### The shape

A new shape kind goes in `packages/boards/src/board-geometry.ts`, beside #303's `html`:
`{id, kind: "mermaid", x, y, w, h, source, link?}`.

- `source` holds the Mermaid text exactly as it was given, up to 50,000 characters (Mermaid's own
  `maxTextSize`).
- `color` is refused, because Mermaid draws its own colours.
- It is decoded, cloned and bounded (`boardShapeBounds`) like a box. Arrows route around it and bind to
  it the same way.
- `board.patch` accepts it in `add`, `set` and `replace`. `set {id, fields: {source}}` changes only the
  source.

### Part A: the canvas

- **Where it is drawn.** `MermaidShape.tsx` draws the shape. Mermaid is pinned exactly in the root
  `package.json` at 12.0.0 (see the type table). Only one lazy module, `mermaid-render.ts`, imports it,
  so a board with no diagram shape on screen never loads it. `check-deps` refuses any import of
  `mermaid` from `apps/daemon`, `packages/boards`, `packages/tend`, `packages/protocol` or the
  controller half of the kit.
- **Configuration.** Set once at load, never from the source:
  - `securityLevel: "strict"`, `startOnLoad: false` and `suppressErrorRendering: true`;
  - `deterministicIds: true` and `htmlLabels: false`;
  - `theme: "base"` with Tend's `themeVariables`, `look: "classic"`, and the board's text face as
    `fontFamily`.

  Tend adds `theme`, `themeVariables`, `darkMode`, `look`, `fontFamily`, `htmlLabels` and
  `deterministicIds` to Mermaid's `secure` list. A source's front matter or `%%{init}%%` directive then
  cannot change them. It can still set layout, direction and spacing.
- **No click, link or script ever runs.** `bindFunctions` is never called. Before the SVG reaches the
  page, one shared pure function (`packages/boards/src/board-mermaid.ts`) cleans it:
  - removes `<script>` and event attributes;
  - replaces `<foreignObject>` with SVG text;
  - removes any `href` or `src` that is not a `#fragment` or `data:image/`.
- **Fit and speed.**
  - The drawing is contained in the box: centred, aspect kept, with a 12 px inset. It is never cropped
    or stretched, and resizing scales the vector drawing.
  - A drag or a pinch never re-renders. Renders are cached by source digest and appearance, and a moving
    shape reuses its cached SVG, as [BD-05](05-drag-renders-what-moved.md) requires.
  - Mermaid's `<style>` is scoped to a per-render id (`tend-mmd-<shape>-<digest8>`), so it cannot
    restyle the board.
- **Input.** The drawing takes no pointer events. A press anywhere on the shape reaches the sheet, so
  the shape picks, moves, resizes and takes arrows like a box. This holds for a mouse, a finger and the
  pen, under the spec's input model.

### Part A: theme tokens

Tend builds `themeVariables` from `packages/kit/src/design-system.css` at render time. They are resolved
through `getComputedStyle` to concrete colours, because Mermaid's colour maths cannot read
`color-mix()`.

| Mermaid role | Token |
| --- | --- |
| Background | transparent, over the board paper |
| Primary fill | `--color-surface` |
| Text, lines and borders | `--color-ink`, at the board's stroke |
| Secondary and tertiary fills | `--color-paper-deep` and `--color-accent-wash` |
| Categorical scales (`pie1…`, `cScale0…`, `git0…`) | the board colours: accent, green, amber, brick, muted, with [BD-40](40-distinct-board-colours.md)'s dark hues |

`darkMode` is true in dark. When the appearance changes, each diagram is drawn from the cache, or
rendered once if the cache has no drawing for that appearance.

### Part A: phone and iPad

These use the same renderer in Safari.

- **Loading.** The mobile build (`apps/mobile/web/vite.config.ts`) emits Mermaid as separate chunks. The
  daemon serves them like the rest of the page, and the page fetches them only when a diagram comes on
  screen.
- **Gestures.** A render never runs during a gesture. A render that finishes mid-pinch waits for the
  pinch to end.
- **Touch and pen.** A finger tap picks the shape, a drag moves it, and a double-tap opens the source
  ([BD-11](11-double-tap-edits.md)). The pen in an ink tool inks over the shape and never opens it,
  under the input model.
- **Where the editor opens.** On a phone, the source opens in a bottom sheet that stays above the
  keyboard (`visualViewport`). The camera keeps the shape in the half above the sheet. On the iPad and
  the desktop, the editor opens in a panel beside the shape.

### Part A: the source editor

- **Opening.** A double-click, or Enter with the shape selected, opens the editor
  ([BD-04](04-opens-in-select.md), [BD-12](12-text-editor-keys.md)). It holds the source exactly as
  stored, in the monospace face.
- **Draft.** The drawing in the shape follows the draft, debounced by 300 ms, so the person sees what
  they are writing.
- **Commit and cancel.**
  - ⌘Enter commits, and so does clicking or tapping away. Esc cancels and restores the drawing.
  - A commit is one `board.patch set {id, fields: {source}}` and one undo step (`history.ts`). An
    unchanged source commits nothing.
- **Broken drafts.** While the draft is broken, the editor shows Mermaid's parse error at its line. The
  person can still commit a broken source, and the shape then shows the error.

### Part A: errors where they happened

When Mermaid cannot parse or draw a source, the shape itself shows the failure:

- its box keeps its size, with a `brick` frame;
- it reads "Mermaid could not draw this", with the error's line number and message;
- the message is clipped to the box, and shown whole in the editor and the tooltip.

The rest of the board is untouched, and no Mermaid error graphic appears anywhere else. The same face
covers:

- an unknown diagram type (Mermaid's "No diagram type detected");
- a source over the size limit;
- Mermaid failing to load, with a Retry;
- a ZenUML source, which reads "ZenUML is not supported on the board". ZenUML ships as a separate
  package, and Brian ruled to leave it out.

A broken draft never shows an earlier drawing as if it were current.

### Part B: the agent's image, and `board.read`

**The agent's image shows a placeholder.** The image is `boardToSvg`, rasterized by the daemon. For each
diagram shape it draws a labelled box:

- the shape's own box, so arrows and neighbours sit where they do on the canvas;
- "Mermaid" and the diagram type, such as "Mermaid sequenceDiagram";
- the diagram's title, when the source has one;
- "read its source with board.read".

The type and the title come from one pure function in `packages/boards/src/board-mermaid.ts`,
`mermaidLabel(source)`. It reads only two things:

- the header keyword, on the first line after any front matter, directive or comment;
- the title, from the front matter's `title:` or from a `title` statement on the diagram's own lines.

It names what it finds and interprets nothing else. When it finds no keyword it answers "Mermaid
diagram". The placeholder is the same whether or not any screen has drawn the shape.

**The agent reads the source.** `board.read` returns each diagram shape whole, `source` included,
exactly as stored. That text is how an agent knows what the diagram says.

**No new write.** There is no `board.render` verb, no rendition field, and no screen sending a drawing
back to the daemon. The daemon never learns whether a source rendered. So a render error is shown to the
person on the shape, and an agent hears about it only if the person tells it.

### Part B: how an agent inserts one (the kit action)

Under ST-08 and B10, `boardActions` in `tend/kit` gains `boardMermaid`. Its input is
`{board, session?, source, namespace, x, y | anchor, relation, gap, alignment?, w?, h?, as?}`.

It reads the diagram type from the first line after any front matter, directive or comment, using
Mermaid's own detector patterns:

- **Flowcharts** (`flowchart`, `graph`) become native shapes, exactly as `boardFlowchart` draws them, and
  BD-24–38 apply. So does any type whose native conversion has landed (BD-54–57).
- **Every other type** becomes one diagram shape with the id `namespace`. It is placed the way
  `boardFlowchart` places a block: at absolute coordinates, or beside an anchor by `relativePlacement`.
  `w` and `h` default to 640×400.
- **A refused source.** When a native converter refuses a source because of a construct it cannot keep,
  the whole source goes in as a diagram shape instead. The answer says why:
  `{kept: "diagram", because: "<the converter's refusal>"}`. Nothing is converted halfway.
- **`as: "diagram"`** keeps any source as one diagram shape, a flowchart included.

The kit never imports Mermaid, so it cannot tell a valid sequence diagram from a broken one. Its answer
says so: the drawing appears on the person's screen, where any error shows on the shape.
`board.patch` also accepts a `mermaid` shape directly.

### Part B: the agent guidance

Brian's ruling changes what agents are told. The changes go in `packages/tend/src/agent-guidance.ts`,
and in the Workers copy
(`examples/contexts/brian/contexts/workers/board-guidance.ts`) unless ST-08 has made Tend's copy the
only one.

- **"Visual requests go to the board"** (around line 240): any Mermaid diagram goes on the board with
  `boardMermaid`. Flowcharts become native editable shapes, and every other type becomes one diagram
  shape that keeps its source. The line "Mermaid source may be input to an available board-authoring
  action that creates editable shapes" is replaced. The rule against Mermaid fences in chat stays: Mermaid
  goes on the board, never in chat.
- **"The tools, and what each is good at"** names `boardMermaid` beside `boardFlowchart`. It says three
  things about a diagram shape:
  - the agent reads it as source through `board.read`;
  - it edits it by rewriting that source (`board.patch set {id, fields: {source}}`);
  - the image shows only a labelled box, because the drawing is made on the person's screen.
- **`board.patch`'s description** lists the `mermaid` kind.

[BD-36](36-guidance-checks-content.md) rewrites "After you draw" later and keeps these lines.

## Diagram types in Mermaid 12.0.0

Mermaid 12.0.0 is the current release (npm, 2026-09-10). The table lists the diagram types in the docs at
the tag `mermaid@12.0.0`: the "Diagram Syntax" list in `packages/mermaid/src/docs/.vitepress/config.ts`,
and the pages under `docs/syntax/`. It was checked against the detectors the package registers
(`dist/mermaid.core.mjs`, `addDiagrams`). If the implementer pins a later version, they re-derive the
table the same way and update this ticket in the PR.

| # | Type (docs page) | Header keyword(s) | Mermaid id(s) | On the board |
| --- | --- | --- | --- | --- |
| 1 | Flowchart | `flowchart`, `graph` (`flowchart-elk` still accepted) | `flowchart-v2`, `flowchart-elk` | Native shapes (WB-03, BD-30); a diagram shape with `as: "diagram"` or when the reader refuses |
| 2 | Swimlanes | `swimlane-beta` | `swimlane` | Diagram shape |
| 3 | Sequence | `sequenceDiagram` | `sequence` | Diagram shape |
| 4 | Class | `classDiagram` | `classDiagram` | Diagram shape; native in [BD-55](55-mermaid-class-native.md) |
| 5 | State | `stateDiagram-v2`, `stateDiagram` | `stateDiagram` | Diagram shape; native in [BD-56](56-mermaid-state-native.md) |
| 6 | Entity Relationship | `erDiagram` | `er` | Diagram shape; native in [BD-54](54-mermaid-er-native.md) |
| 7 | User Journey | `journey` | `journey` | Diagram shape |
| 8 | Gantt | `gantt` | `gantt` | Diagram shape |
| 9 | Pie | `pie` | `pie` | Diagram shape |
| 10 | Quadrant Chart | `quadrantChart` | `quadrantChart` | Diagram shape |
| 11 | Requirement | `requirementDiagram` | `requirement` | Diagram shape |
| 12 | Use Case (new in 12.0.0) | `usecase-beta` | `usecase` | Diagram shape |
| 13 | GitGraph | `gitGraph` | `gitGraph` | Diagram shape |
| 14 | C4 | `C4Context`, `C4Container`, `C4Component`, `C4Dynamic`, `C4Deployment` | `c4` | Diagram shape |
| 15 | Mindmap | `mindmap` | `mindmap` | Diagram shape; native in [BD-57](57-mermaid-mindmap-native.md) |
| 16 | Timeline | `timeline` | `timeline` | Diagram shape |
| 17 | ZenUML | `zenuml` | none (a separate package, `@mermaid-js/mermaid-zenuml`) | Left out by Brian's ruling: the error face "ZenUML is not supported on the board" |
| 18 | Sankey | `sankey` (`sankey-beta`) | `sankey` | Diagram shape |
| 19 | XY Chart | `xychart` (`xychart-beta`) | `xychart` | Diagram shape |
| 20 | Block | `block` (`block-beta`) | `block` | Diagram shape |
| 21 | Packet | `packet` (`packet-beta`) | `packet` | Diagram shape |
| 22 | Kanban | `kanban` | `kanban` | Diagram shape |
| 23 | Architecture | `architecture-beta` | `architecture` | Diagram shape |
| 24 | Radar | `radar-beta` | `radar` | Diagram shape |
| 25 | Event Modeling | `eventmodeling` | `eventmodeling` | Diagram shape |
| 26 | Treemap | `treemap-beta` | `treemap` | Diagram shape |
| 27 | Venn | `venn-beta` | `venn` | Diagram shape |
| 28 | Ishikawa | `ishikawa-beta` | `ishikawa` | Diagram shape |
| 29 | Wardley | `wardley-beta` | `wardley` | Diagram shape |
| 30 | Cynefin | `cynefin-beta` | `cynefin` | Diagram shape |
| 31 | TreeView | `treeView-beta` | `treeView` | Diagram shape |
| 32 | Agentflow (a page at the tag, left out of the list while it is beta) | `agentflow-beta` | `agentflow` | Diagram shape |
| 33 | Railroad (a page at the tag, not in the list) | `railroad-ebnf-beta`, `railroad-abnf-beta`, `railroad-peg-beta`, `railroad-beta` | `railroadEbnf`, `railroadAbnf`, `railroadPeg`, `railroad` | Diagram shape |
| 34 | Info (registered, with no docs page; it prints Mermaid's version) | `info` | `info` | Diagram shape |

Rows 1–16 and 18–34 render through the package. That is 37 registered ids, not counting Mermaid's
internal `error` and `---`.

## Acceptance criteria

- [ ] **Decode.** A `mermaid` shape survives decode, clone and bounds. It refuses an empty or oversized
  source, `color`, a non-positive size and unknown keys. Proof: `board-mermaid.test.ts` in
  `packages/boards` (like #303's `board-html.test.ts`), and a `session-boards` patch test.
- [ ] **Round trip.** For every fixture in the type table, the source that `board.read` returns is
  byte-identical to the source inserted by `boardMermaid` or `board.patch`. This covers CRLF, tabs,
  trailing spaces, front matter and `%%` comments. Opening and closing the editor without a change
  sends no patch. Proof: a `session-boards` test and `BoardCanvas.test.tsx`.
- [ ] **Every type renders.** Each row of the table renders to an SVG with no error in the canvas
  harness, in light and in dark. The source for each row is the first example on its docs page at the
  tag, committed as a fixture file with one source per type. ZenUML is the exception (next criterion).
  Proof: a renderer test that runs Mermaid in the visual harness's Chromium
  (Playwright), because Bun has no layout DOM. The test names each type in the table.
- [ ] **ZenUML is not supported.** A `zenuml` source shows the error face reading "ZenUML is not
  supported on the board", and the renderer never requests a ZenUML package. The shape still decodes,
  keeps its source and opens in the editor. Proof: `BoardCanvas.test.tsx` and the harness test.
- [ ] **The type list matches the pinned version.** Mermaid's `getRegisteredDiagramsMetadata()`, without
  `error` and `---`, equals the table's 37 ids. A version bump then fails until the table and the proofs
  follow. Proof: the same harness test.
- [ ] **Security.** A source can contain any of these:
  - `click`, `callback` or `href`, or a `javascript:` link;
  - `%%{init: {"securityLevel": "loose"}}%%`;
  - a front-matter `theme` or `htmlLabels`;
  - a `<script>` or an `<img onerror>` in a label.

  Under Tend's config, such a source draws with none of them active: no script runs, no handler
  attaches, nothing navigates, and the config keys are unchanged. `board-mermaid.ts` strips each hostile
  SVG fixture. Proof: a harness test and `board-mermaid.test.ts`.
- [ ] **Lazy loading.**
  - A board with no diagram shape on screen never requests the Mermaid chunk.
  - The desktop and mobile entry chunks contain no Mermaid code.
  - The compiled Linux daemon may grow by the measured 1.652 % on the final
    combined board branch (87,537,120 → 88,983,008 B), an accepted exception
    to the original 1 % limit. Its embedded, same-origin phone assets remain
    available when the Mac is off; the daemon source bundle stays under its
    separate 8 MiB cap, and daemon code does not import Mermaid.

  Proof: a network check in the harness, a build-output check, and `check-deps` failing on a daemon
  import of `mermaid`.
- [ ] **No re-render on move.** Moving, resizing and panning a diagram shape re-render nothing: Mermaid's
  render runs once per digest and appearance. Proof: a render-count test in `BoardCanvas.test.tsx`, with
  the loader stubbed.
- [ ] **Fit.** The drawing sits inside the box, with its aspect kept and a 12 px inset, through one pure
  function. Proof: a unit test of the fit function.
- [ ] **Errors.** A broken source shows the error face, with its line, on the shape and nowhere else. The
  board's other shapes still draw. Proof: `BoardCanvas.test.tsx`.
- [ ] **Editing.**
  - A double-click and Enter both open the editor holding the source, and the drawing follows the draft.
  - ⌘Enter commits one patch, which is one undo step, and Esc restores the drawing.
  - On touch, a double-tap opens the editor. The pen in an ink tool never does.

  Proof: `BoardCanvas.test.tsx`, `BoardTouch.test.tsx` and `history.test.ts`.
- [ ] **Theme.** In light and in dark, the diagram palette passes the design-system contrast rule for text
  on its fill. A change of appearance redraws the diagram in the new tokens. Proof:
  `design-system.test.ts` and a harness test.
- [ ] **The agent's image shows a labelled placeholder.** In the image, each diagram shape is a box of the
  shape's size. It names the diagram type and, when the source has one, the title, and says "read its
  source with board.read". The image is the same for a source that renders, one that is broken, and one
  no screen has drawn. `mermaidLabel` returns the right type for every fixture in the type table
  (ZenUML included), finds a front-matter title and a `title` statement, and answers "Mermaid diagram"
  for an unknown keyword. Proof: `board-mermaid.test.ts` and `board-svg.test.ts`.
- [ ] **The agent reads the source.** `board.read` returns each diagram shape with its `source` whole.
  No procedure, verb or stored field carries a rendered drawing to the daemon. Proof: a
  `session-boards` test and the catalogue test (no new entry).
- [ ] **The kit action.**
  - A flowchart source becomes native shapes identical to `boardFlowchart`'s output.
  - A sequence source becomes one `mermaid` shape, at the given origin or beside an anchor.
  - A flowchart that the native reader refuses comes back as a diagram shape with `because`.
  - `as: "diagram"` keeps a flowchart whole, and collisions refuse.

  Proof: `board-actions.test.ts` in `tend/kit`.
- [ ] **Guidance.** Both copies (or the only copy) say that any Mermaid goes on the board, that flowcharts
  become native shapes, and name `boardMermaid`. Neither says Mermaid source is only an input for
  flowchart conversion. Proof: the guidance text test.
- [ ] **Try-it.** A real agent is asked for a sequence diagram of the board's own patch flow. It draws
  the diagram on the board with `boardMermaid`, not in chat, and reads it back through `board.read`. Proof: the
  transcript and the image, under `backlog/board/evidence/BD-53/`.
- [ ] **Visual proof.**
  - One screenshot for each row of the type table, on the desktop (1440×1000) and on a phone (390×844),
    in light and in dark: four for each type. They come from a [BD-02](02-board-proof-script.md)
    scenario (`--scenario mermaid-types`).
  - The error face, the ZenUML face, and the editor on the desktop and as the phone's bottom sheet.
  - The agent's image of a board holding three diagram shapes, showing their placeholders.
  - One iPad video: tap, move, double-tap to edit, and commit.

  The files are copied to `backlog/board/evidence/BD-53/`.

## Scope and non-goals

- No native conversion beyond flowcharts. BD-54–57 take the next types.
- Not filed, until Brian asks:
  - a person inserting a diagram from the tool strip, or by pasting Mermaid text;
  - interaction inside a diagram (hover, collapse, links);
  - Mermaid's hand-drawn look.
- No new write of any kind: no verb, no stored rendition, no drawing sent back to the daemon (Brian's
  ruling).
- The agent never sees a diagram's pixels or its render errors. It reads the source, and the person
  sees errors on the shape.

## Existing tickets

- **#303, HTML shapes** (the linear copy of #289). This is the nearest precedent: a content shape stored
  as opaque text, rendered by the renderer, with a placeholder in the agent's image. BD-53's placeholder
  also names the diagram type and title. The two share the
  `foreignObject` path in `BoardCanvas.tsx` and `boardShapeBounds`. Whichever lands second rebases.
- **WB-03, WB-06 and BD-30** keep the flowcharts. `boardMermaid` calls the same reader.
- **[BD-36](36-guidance-checks-content.md)** edits the same guidance section later and keeps these lines.
- **[BD-16](16-clipboard.md)** copies the shape whole. **[BD-39](39-one-file-card-face.md)**'s rule (one
  face on the canvas and in the image) does not apply: by Brian's ruling the image shows a placeholder.
- **BD-54–57** plug their converters into `boardMermaid`.

## Needs Brian

None. Brian answered both questions on 2026-09-23 ([decisions](../../decisions.md), "Mermaid follow-up
rulings"):

- The agent's image shows a placeholder only, and the agent reads the source through `board.read`.
- ZenUML is left out, and the shape says it is not supported.

## Defaults taken

Each default is isolated and easy to reverse.

- **Mermaid version.** 12.0.0, pinned exactly: one version string.
- **The shape.** The kind is `mermaid` and its field is `source`; `color` is refused. Renaming is one
  decoder case.
- **Theme.** Tend's theme and font override the source's own, through the `secure` list, while the
  source keeps its layout and spacing. One list.
- **Look.** `look: "classic"`, in the print voice. One key.
- **Refusals.** A native converter's refusal falls back to a diagram shape with `because`, instead of
  refusing. One branch.
- **Size.** The box is 640×400 when the caller gives no size, and the drawing is contained with a 12 px
  inset. Constants.
- **Draft.** The drawing follows the draft after 300 ms. A constant.
- **Loading.** Mermaid loads only when a diagram shape is on screen, as Brian's ruling says.
- **Placeholder wording.** "Mermaid <type>", the title, and "read its source with board.read". One
  string.

## Comments

2026-09-23 — Filed from Brian's ruling ([decisions](../../decisions.md), "the board supports all of
Mermaid (hybrid)"). The type list was read on 2026-09-23 from the `mermaid@12.0.0` package and from the
docs at its tag.

2026-09-23 — Brian answered the two questions ([decisions](../../decisions.md), "Mermaid follow-up
rulings"). Part B now draws a labelled placeholder in the agent's image, with no rendition and no new
write. ZenUML is left out and gets its own criterion.

2026-09-26 — The renderer and hybrid action are on main. This ticket is closed as the historical
implementation; BD-60 supersedes its new-write fallback and BD-61 preserves a conversion path for
existing blocks. Do not implement the fallback acceptance above as current policy.

2026-09-25 — Brian accepted the measured Linux daemon-size exception and
retained the embedded phone assets for same-origin, Mac-off use. The final
combined board replay grew 87,537,120 → 88,983,008 B (+1.652 %, 570,517 B
above the original 1 % ceiling). An earlier branch comparison measured 1.658 %;
the final combined-branch measurement governs this criterion. The separate
8 MiB daemon source-bundle cap remains in force.
