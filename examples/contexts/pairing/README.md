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

**Region.** Every session of the context as a row: name · running/resting ·
machine · a `reveal · file · lines` chip when the draw carries the agent's
cue for that session (the background cue — a chip, never a jump) · **Pair**
(puts the session on the stage; the stage key is the session id) · *Pair
beside*. The roots the draw labels and the LSP word sit above the rows.

**Desk.** A header (name · machine · state · **Layout** · fold) over three
labelled regions that are always mounted:

- **Files** — a collapsible tree listed folder by folder through `filesList`
  (the root as an eyebrow, or the kit's choice press when there are several;
  links inert; failures printed with *Retry*; a cut-short folder says so), a
  filter over the listed folders that says how far it looked, the kit's
  `FileEditor` over `filesRead` / `filesSave` / `filesComplete`, a find field
  ("2 of 7"), and the attachment line under the editor.
- **Board** — the shell's whiteboard for the session (`Boards`).
- **Chat** — the shell's conversation for the session (`Conversation`), with
  the desk's `attach` getter accompanying the human's messages.

**Layout** is a bounded radio choice — Even · Files · Board · Chat — that
gives one surface most of the room; nothing is unmounted or hidden behind a
tab. Geometry is the stylesheet's: from 1000px of container width the
surfaces stand in a row, below that they stack and the desk scrolls; inside
Files the tree stands beside the editor from 640px and above it below that;
the desk's own rows and fields wear `phone:` variants. JavaScript reads the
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
selected text with honest provenance (`saved abcdef1` or `unsaved v4 over
abcdef1 · draft stored`); the **Intent** radio says Ask or Edit. The
`attach` slot is a **pure getter**: the shell reads it before each send, and
the desk never claims a send happened. The block (`[tend file]` header,
identity line, range and provenance, intent, fenced text) accompanies every
message until *Remove*, until the editor actually opens another file, or
until another session is staged. Neither Ask nor Edit writes anything.

**Agent reveal.** `draw.reveal[sessionId]` is shown as a row: "The agent
points at `path` · lines a–b — *note*" (the note in the hand, the agent's own
voice) with **Reveal** and *Dismiss*. Pressing Reveal opens the file here and
selects the lines without taking focus. A range the file no longer has is
said in amber. The cue on its own opens nothing and moves nothing.

## Kit capability added for this slice

`FileEditor` gained three explicit props, each with tests in
`file-editor.test.tsx`: `reveal={{ resource, range, nonce }}` + `onRevealed`,
`find={{ query, nonce }}` + `onFound` (both select and scroll without
focusing; a reveal for another file waits until that file is open), and
`onOpened` (the outcome of each open for the resource asked, so a caller
never mislabels a refused switch). The editor and its pure model are exported through the public kit catalogue.

## Against the references (`references/`, `qa/`)

Read after authoring, on 2026-09-06. Kept from X1 Files: the tree's uppercase
root eyebrow, chevron folders and file rows, the path-and-state header the
kit editor already prints, line numbers, the human selection with its
`file · lines a–b` line, the chat-side card "file · lines · … accompanies your
messages", the agent's note in the hand. Superseded by approved behaviour
and therefore not built: the exclusive board/file tab strip (the three
surfaces coexist; Layout is proportions), the editor exploration's
Accept/Reject (SS-04 is real editing), the board cards' moving file range
(WB-04 pins are frozen with explicit refresh). *Pin to board* and *Copy link*
from the selection island are absent: the first is WB-04, the second has no
link scheme to claim. **Pixel fidelity is still pending rendered QA**: these
are class-level adaptations read against the images, not measured captures
of this desk.

## What it does not claim

- The view tests answer `dispatch` by hand. The separate
  `tests/acceptance/pairing.test.ts` exercises the daemon RPC and completion
  transport with isolated local fixtures; remote machines remain unproven.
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
