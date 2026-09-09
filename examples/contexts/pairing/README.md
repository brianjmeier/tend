# pairing — files and an editor beside the board and the chat

An authored example context (§9 deal: copy it, own it) for SS-01 / SS-04: one
session's files and a real editor standing beside that session's board and
chat, all three at once. It composes the public `tend/kit` and the public
`Desk` slots (`DeskProps.Conversation`, `DeskProps.Boards`) and dispatches
five plain authored actions. It adds no SDK verb and no workflow model.

| File | Role |
| --- | --- |
| `types.ts` | The draw (`PairingDraw`), the card, and every action's input/answer shape — imported type-only by both halves. |
| `tend.view.tsx` | The region (default export) and the `Desk` export. |
| `tend.view.test.tsx` | Behaviour tests: happy-dom, the kit's real CodeMirror editor, a `dispatch` answered by hand, plain components in the two slots. |
| `tend.context.ts` | Rooted file access and completion transport: `filesList`, `filesRead`, `filesSave` (user-only), `filesComplete`, `filesReveal`. The action contract lives in `types.ts`. |

## What it does

**Region.** Every session of the context as the kit's own `Row` — the one
list grammar in Tend (`rows.tsx`), composed, never restated: state dot · name ·
running/resting · the agent's note in the hand · machine chip · a `reveal ·
file · lines` chip when the draw carries the agent's cue for that session (the
background cue — a chip, never a jump) · the hover verbs, where **Pair** rides
before *Open beside* and ⋯. The row itself pairs — press it, or Enter/Space on
it — so touch, where the hover verbs do not print, loses nothing; the phone's
four tracks are the kit's, and the cue follows on a quiet line of its own
rather than in a track that would eat the name. The roots the draw labels and
the LSP word sit above the rows.

**Presentation.** `present` gives the shell one navigation row per session,
targeting that session's desk and titled with the session's own name — so a
desk tab, a sidebar row and ⌘K print the name and land on the desk, never the
raw session id the desk key is made of.

**Desk.** One kit `PageHeader` at every width (50px on the desk, the phone's
48px screen bar under its own `phone` prop — the rule is handed to the
component, never forked into a second tree in JavaScript): the session's name
over `Pairing · machine`, then the state, **Layout** and the fold, over three
regions that are always mounted. On the phone the shell's screen bar already
carries the name, so the title block hides by a class and the verbs take the
row, with the state as its dot and its word read out. The language server's
word is not restated here: the kit editor prints it where completion happens
and the shell's status strip carries the draw's.

- **Files** — a 36px path bar (file glyph · the open file's path in mono,
  ellipsised at its *start* — an RTL box around a `bdi`, the drawing's own
  rule — so the file name survives every width and touch never needs the
  tooltip · the desk's own word for it, `read` or `unread` · find · the tree's
  fold · the cue's reveal, which outlives the cue row's dismissal), a quiet status line
  under it while it has words, a collapsible tree listed folder by folder
  through `filesList` (the root as an uppercase eyebrow with any second word
  muted, or the kit's choice press when there are several; 28px rows, 14px per
  depth; links inert; failures printed with *Retry*; a cut-short folder says
  so; a quiet filter under the eyebrow that says how far it looked), and the
  kit's `FileEditor` over `filesRead` / `filesSave` / `filesComplete`. The tree
  follows the open file: whichever way it was opened, the folders it lives in
  unfold, each listed once — once per newly opened file, so a fold the human
  closed afterwards stays closed whatever else lands. Find hides behind its glyph and opens as a small
  inline field with its count ("2 of 7"): Enter takes the next match, Esc
  closes it and hands the focus back to the glyph, never to the document.
- **Board** — the shell's whiteboard for the session (`Boards`).
- **Chat** — the shell's conversation for the session (`Conversation`), with
  the shared selection standing as a card above it (see *Ask / Edit*) and the
  desk's `attach` getter accompanying the human's messages.

Beside (from 1000px of desk width) the three stand in a row with hairlines
between them and floors that belong to the layout, not to the surface: *Even*
holds 500 · 300 · 200, and the surface a layout gives the room to keeps a floor
its own chrome can live in while the two that gave it the room fall back to a
plain minimum (*Board* is 320 · 480 · 200). Pinning all three at one set of
floors is what left the board a 240px stub its 500px tools bar could not stand
in. Each row adds up to at most the 1000px the beside row begins at, so no
layout overflows it. Stacked, Board and Chat each wear a thin eyebrow so the
surface says its name once.

**Layout** is a bounded radio choice — Even · Files · Board · Chat — that
gives one surface most of the room; nothing is unmounted or hidden behind a
tab. *Even* is 6 · 4 · 3: the files pane carries a tree and a code column, so
it takes the largest share, and the board takes a third rather than the
leftovers. The shell's tools bar is a fixed 500px island — wider than a third
of the desk a 1440 window leaves — so at that width *Even* prints the diagram
and most of the bar, and *Board* (676px of desk there) prints the whole of it. Geometry is the stylesheet's: from 1000px of container width the
surfaces stand in a row, below that they stack and the desk scrolls; inside
Files the tree stands beside the editor from 480px of pane width (196px wide,
220 past 760) and above it below that; the desk's own rows and fields wear
`phone:` variants. A container never queries itself, so `@container/files`
sits on the Files section and the row rule on the box inside it. JavaScript reads the
phone rule only for kit pieces that take their size as a prop (Press,
Segmented, IconButton) and to start the tree folded on the phone.

**Human code.** Typing, ⌘S, drafts, CRLF, conflicts and *Reload saved* are the
kit editor's own. Saves are `filesSave` calls with the expected revision; a
conflict never overwrites. Drafts are kept in web storage keyed by session +
machine + root + path, so a switched file or a reload keeps them.

**Two truths about the file.** The desk asks the editor for a file
(`requested`) and follows what the editor answered for (`shown`, from the
kit's `onOpened`). A refused switch — a dirty buffer the store would not
keep — leaves the previous file open with its selection and focus; the tree
keeps marking it, the attachment stands, and the files status says why in
amber. Once the draft is stored or dropped, the same press opens the file.

**Ask / Edit.** *Share* on the editor's selection line attaches the exact
selected text with honest provenance; the attachment then stands as a card at
the top of the Chat region, where the message is written — `focus.ts · lines
132–140 · saved abcdef1` over `rides with your next message`, two lines so that
what the card *does* is never the half a narrow chat truncates away — with the **Intent**
radio (Ask · Edit) and *Remove* beside it. The `attach` slot is a **pure
getter**: the shell reads it before each send, and
the desk never claims a send happened. The block (`[tend file]` header,
identity line, range and provenance, intent, fenced text) accompanies every
message until *Remove*, until the editor actually opens another file, or
until another session is staged. Neither Ask nor Edit writes anything.

**Agent reveal.** `draw.reveal[sessionId]` is shown as a quiet accent-wash row:
pointer glyph · "The agent points at `focus.ts` · lines a–b — *note*" (the note
in the hand, the agent's own voice; the whole path is its tooltip) · the
revision it read · **Reveal** · *Dismiss*. Pressing Reveal opens the file here
and selects the lines without taking focus. A range the file no longer has is
said in amber. The cue on its own opens nothing and moves nothing; dismissed,
the path bar's reveal glyph still offers it.

## Kit capability added for this slice

`FileEditor` gained three explicit props, each with tests in
`file-editor.test.tsx`: `reveal={{ resource, range, nonce }}` + `onRevealed`,
`find={{ query, nonce }}` + `onFound` (both select and scroll without
focusing; a reveal for another file waits until that file is open), and
`onOpened` (the outcome of each open for the resource asked, so a caller
never mislabels a refused switch). The editor and its pure model are exported through the public kit catalogue.

## Against the references (`references/`, `qa/`)

Read after authoring on 2026-09-06 and drawn against rendered captures on
2026-09-09 (`visual.html?state=desk-pairing&layout=x1files`, 1440 · 1180 · 390,
light and dark, beside the X1 Files artboards). Kept from X1 Files: the 50px
session header with its name over a crumb line, the 36px path bar (path ·
state word · quiet glyphs), the 196px tree column on paper beside the code on
surface, the uppercase root eyebrow with its muted second word, chevron
folders and 28px file rows with the open file washed, line numbers, the
agent's note in the hand, and the chat-side card "file · lines · … rides with
your next message".

Superseded by approved behaviour and therefore not built: the exclusive
board/file tab strip (the three surfaces coexist; **Layout** is proportions),
the editor exploration's Accept/Reject (SS-04 is real editing), the board
cards' moving file range (WB-04 pins are frozen with explicit refresh). *Pin
to board* and *Copy link* from the selection island are absent: the first is
WB-04, the second has no link scheme to claim.

Two places where the kit draws it and this example does not restate it: the
drawing's floating selection island ("9 lines · 132–140 · Ask · Edit") is the
kit `FileEditor`'s own selection line with *Share*, which the desk leaves
alone — carrying the island's words there would need a kit change, so the
intent lives on the chat-side card instead; and the editor's own 40px header
(name · machine/root · saved word · completion word · *Save*) stands under the
path bar, because Save, Discard and the conflict verbs belong to the editor,
not to the desk.

## What it does not claim

- The view tests answer `dispatch` by hand. The separate
  `tests/acceptance/pairing.test.ts` exercises the daemon RPC and completion
  transport with isolated local fixtures. `tests/acceptance/pairing-remote.test.ts`
  hosts these same sources on a second owned daemon reached through its Unix
  socket and proves that daemon's file custody — the backend authorizes
  against the activation's canonical machine (`ctx.machine`), never a local
  literal. SSH transport itself remains unproven.
- `useScreen` is not in the served `tend/kit` catalogue; the view reads the
  phone media query itself for the kit size props and the tree's fold.
- Phone/iPad keyboard, IME and native behaviour are unproven here (D-07).

## Running the tests

```
bun test examples/contexts/pairing/tend.view.test.tsx
bun test packages/kit/src/file-editor.test.tsx
```

The view imports `tend/kit`; the examples TypeScript project must map that
specifier the way the other authored examples already rely on.
