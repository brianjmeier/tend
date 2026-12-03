# BA-11 — Your message shows only your words

ID: BA-11
Status: in-review
Status was: built — evidence below
Type: feature
Created: 2026-10-09
Spec: none (this ticket is the spec)
Blocked by: none
Related: BA-06

## Outcome

When Brian sends a message in a worker conversation, his bubble shows what he
typed and nothing else. Anything Tend sends along for the agent — the Board
state file, the Board changes, files he dropped in — shows as a chip under
his words. The agent still gets the Board state exactly as it does today.

## Today

The composer adds Tend's words to Brian's:

- `boardDeltaDelivery` (`packages/renderer/src/boards/board-delta.ts:136-144`)
  appends a sentence to the message when the Board changes are too large to
  send inline: "The Board state snapshot is attached in tend-board-state.txt.
  Read the complete file before acting on the Board." (or "The Board changes
  …" after the first send), and uploads `tend-board-state.txt` as an
  attachment. `SessionSurface.send` (`packages/renderer/src/sessions/SessionSurface.tsx:694-760`)
  submits that whole text as the message.
- When the changes fit, `withBoardDelta` appends the `[tend board]` block
  itself to the message.
- Each transport (`packages/tend/src/pi-transport.ts:150-170`,
  `claude-code-transport.ts:220-236`, `codex-transport.ts:195-212`) then appends
  a `[tend attachments]` manifest — one `[Attached file "<name>" (<type>,
  <bytes> bytes) is saved at: <path>]` line per file — after the message.
  OpenCode sends files as separate `resource_link` parts instead
  (`opencode-transport.ts:93-114`).

The transcript shows all of it as Brian's:

- A pending message's text is the submitted message, sentence included, and
  its file names render as a plain `a · b` line
  (`packages/renderer/src/chat/outgoing-messages.ts:150-155`,
  `packages/renderer/src/sessions/Transcript.tsx:187-206`).
- A settled message's text is the agent's own record of the prompt
  (`chat-session.ts:243-261`): Brian's words, the Board sentence, and the
  manifest. `UserWords` splits `[tend <name>]` blocks off with
  `splitPromptBlocks`, so the manifest renders as an expandable
  "attachments · N lines" row and an inline Board block as a "board" row, but
  the Board sentence stays in his words.

## Settled scope

### What the agent receives

- The Board sentence stops travelling as message text. It becomes a note on
  the attachment it describes: an uploaded file carries an agent-facing note,
  `note: string | null`, set when it is uploaded
  (`MachineFileUploadInput` → `UploadedFile`, `packages/tend/src/handle.ts`).
  The Board upload sets it to the sentence it sends today; files Brian drops
  in carry `null`.
- The transports write the note on that file's manifest line, after the
  path: `[Attached file "tend-board-state.txt" (text/plain, 8000 bytes) is
  saved at: <path>] The Board state snapshot. Read the complete file before
  acting on the Board.` OpenCode sends the note as a text part directly after
  the file's `resource_link`.
- The message Tend submits is Brian's words (plus any `[tend <name>]` block
  the composer adds, such as an inline `[tend board]` block). The agent sees
  the same information as today, in the same turn.
- Decoding a persisted or queued file without `note` reads it as `null`, at
  the protocol decoder, so files saved before this change keep working.
- The note is for the agent. No transcript, chip, toast or menu shows it.

### What the bubble shows

- The words are the text before the first `[tend <name>]` block, after the
  manifest is taken off. One protocol-owned function next to
  `ATTACHMENT_MANIFEST_HEADER` (`packages/protocol/src/conversation-pages.ts`)
  splits a user message into `{ words, files: { name }[] }`, reading file
  names from the manifest lines and ignoring the notes. Pending and settled
  messages render through it, so a message looks the same before and after
  the agent records it.
- Each file is a kit `Chip` under the words: the file name, with the Board
  file named "Board state" (or "Board changes") instead of
  `tend-board-state.txt`. Images keep their image count.
- Each `[tend <name>]` block — the inline Board block and the composer's
  other blocks — is a chip too, not a row inside the bubble. The Board chip
  reads like today's row summary (`Current plan @9 · 3 changes`); pressing it
  opens the block text, as the row does today.
- Forking, recall (↑ to edit the last message) and the fork list keep using
  Brian's words only, as `recall` and `splitPromptBlocks` do today.

### Messages already in transcripts

- Messages sent before this change carry the Board sentence in their text.
  When a message's last paragraph before the manifest is exactly one of the
  two sentences Tend has sent ("The Board state snapshot is attached in
  tend-board-state.txt. Read the complete file before acting on the Board."
  or "The Board changes are attached …" with the same ending, as
  `boardDeltaDelivery` writes it), the split function drops it from the
  words. Nothing else Brian wrote is matched or dropped.
- Their manifests and `[tend board]` blocks render as chips by the same rules
  as new messages. No transcript is rewritten; only the display changes.

### Not in scope

- The long-message fold (a message over the inline limit is sent as
  `message.txt` with a notice in its place, `protocol/src/long-message.ts`).
  It keeps its notice as the bubble text.
- Mail deliveries (`[tend mail]`) keep their own rendering.
- Changing what the Board delta says or when it is sent inline versus as a
  file.

## Acceptance criteria

- [x] Sending "review this" with a Board too large to inline: the agent's
  prompt contains "review this", the manifest line for
  `tend-board-state.txt` with the snapshot note, and no Board sentence in the
  message; the bubble shows "review this" and a "Board state" chip, pending
  and after the agent records it.
- [x] Sending with a dropped file and the Board file: both chips show, in
  the order sent; the dropped file's manifest line has no note.
- [x] Sending with a Board that fits inline: the agent's prompt still carries
  the `[tend board]` block; the bubble shows the words and a Board chip that
  opens the block.
- [x] OpenCode: the note arrives as a text part right after the Board file's
  `resource_link`.
- [x] A settled message recorded before this change, ending in either legacy
  Board sentence and a manifest, renders as the words plus chips with no
  sentence; a message whose own words merely mention the Board renders
  unchanged.
- [x] A queued message persisted before this change (files without `note`)
  still decodes, sends and renders.
- [x] The pending-to-settled match in `outgoing-messages.ts` still pairs a
  sent message with its echo when it carries the Board file (no duplicate
  bubble, no "restarted" failure).
- [x] Behaviour-first plain `bun test` through `boardDeltaDelivery`, the
  transports' `encode`, the protocol split function and the rendered
  transcript; renderer and core typechecks; `bun run check-deps`.

## Owned paths

`packages/renderer/src/boards/board-delta.ts`,
`packages/renderer/src/sessions/SessionSurface.tsx` (send only),
`packages/renderer/src/sessions/Transcript.tsx` (`UserWords`,
`AttachedBlock`), `packages/renderer/src/chat/outgoing-messages.ts`,
`packages/renderer/src/chat/prompt-blocks.ts`,
`packages/protocol/src/conversation-pages.ts`,
`packages/protocol/src/conversation-wire.ts` (file decoding),
`packages/tend/src/handle.ts` (`UploadedFile`, `MachineFileUploadInput`),
the prompt encoders in `packages/tend/src/{pi,claude-code,codex,opencode}-transport.ts`,
`apps/daemon/src/machines/machine-files.ts` (where `UploadedFile` is built),
and their tests.

## Comments

2026-10-09 — Brian's ruling: keep giving the agent the snapshot, but his
bubble shows only what he typed, with the attachment shown as a chip.

2026-10-09 — Built on `claude/worker-board-artifact-view-3d0767` in five
commits: the protocol split `sentMessageOf` with `attachedFileLine` and
`withAttachmentManifest` beside `ATTACHMENT_MANIFEST_HEADER` (302a67412); the
upload note through the machine file store and all four transports (ab8e7f929);
the Board file's note in place of the sentence (9518e26a4); the
runtime-resources tooling caller of `claim` (12d40a7a9); and the bubble's chips
with `splitPromptBlocks` folded into the protocol split (748a276cb).

Decisions taken while building, open for Brian:

- The note is set at upload (`MachineFileUploadInput.note`) and kept by the
  machine file store beside the file; `claim` answers it and the daemon writes
  it into the prompt. `UploadedFile` itself does not carry it. A station action
  schema has no null type and refuses unknown keys, so a file reference that
  carried `note` would be refused by the Workers desk's `reply` action, which
  routes the composer's attachments. Files uploaded before this change read
  `note: null` at the store; `machines.upload` without `note` reads `null`.
- The Board file's chip reads "Board state" for both the snapshot and the
  changes: the split reads names only, so a recorded message cannot tell the
  two apart, and pending and recorded bubbles stay the same.
- The legacy sentence matched is the one `boardDeltaDelivery` wrote for
  changes: "The Board changes is attached in …".
- OpenCode echoes a user message's text parts; if it replays the note's text
  part, the recorded bubble would show it after the words. Not checked against
  a live OpenCode.

Gates, all green: `env -u CLAUDECODE PATH="/opt/homebrew/bin:$PATH" bun test
apps/daemon packages/renderer packages/kit packages/protocol packages/tend`,
`npx tsc --noEmit -p packages/renderer`, `npx tsc --project tsconfig.json
--noEmit`, `PATH="/opt/homebrew/bin:$PATH" bun run check-deps`.
`tooling/station-vocabulary.test.ts` fails on three `context` lines in
`examples/stations/brian/stations/prs/` and `tooling/visual/src/visual-fixtures.ts`,
none touched here.

2026-10-09 — Group K of the quality pass: a settled message no longer depends
on reading its parts back out of the agent's text. When the person sends a
turn, the daemon keeps its parts (words, Tend's blocks, the Board reference,
the files) as a session file beside the state document, with the same write
that records the recall, keyed by the message (`sentTurnKey`). Every row the
daemon serves for that message carries the turn, live, after a restart and at
rest, and the chat renders it as sent; words that merely look like a
`[tend <name>]` block stay words. `recordedTurnOf` now reads only messages
recorded before this change. The file is removed with its session. See
`docs/adr/2026-10-09-session-files-follow-the-state-document.md`.
