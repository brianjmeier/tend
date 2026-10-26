# UPK-107 — Nothing in an ask, its answer or a mail is refused for length: long text is attached the way a long message is

ID: UPK-107
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

R-165 (report 71). Brian, 2026-10-26: "I would say no limit… it should work just like a message, same seam, if too large it gets attached." UPK-97 (R-160) raised the ask caps but kept them, and three places still refused long text:
- The keeper's own ask was refused at 943 characters of context.
- A Workers ask on THE-6172 was refused at 346 characters.
- Mail refused any body over 16 KiB (`session-mail.ts`), and the `[tend answer]` is mail.

Each refusal made the agent cut its reasoning, so Brian lost part of what he needed to decide.

## What

- **One owner of "long".** `packages/protocol/src/long-message.ts` holds both thresholds:
  - `isLongMessage`: words past 16 KiB on the wire, as before.
  - `isLongField`: a page field over 2,000 characters.
  - `longPreviewOf`: a text's first 600 characters.
  - A long message's notice now ends with "It begins:" and that preview.
- **Mail takes long bodies.**
  - Removed the 16 KiB refusals on `sessions.send`, on board comment batches and on comment replies. The 1 MiB mailbox budget stays.
  - `conversation-host.ts` `foldedOf` (split out of `joinedOf`) folds mail spoken into an idle conversation: the agent gets the notice with the preview, and the whole body attached as a file.
  - A long steer is held and folded when the turn ends.
- **Asks keep long text whole.**
  - The ask decode keeps only the count limits: 5 questions, 6 options, 10 `reliesOn` entries. No field has a length cap, and no `maxLength` is left in the `sessions.ask` schema.
  - A long context, assumption, question, consequence or answer value is stored as its preview. The full text goes in a text file on the session's machine, claimed by the session, under `SessionAsk.files` (keyed `context`, `assumption`, `q1.question`, `q1.o2.consequence`, `answer.1`). The state document decodes it.
  - Labels and `reliesOn` entries stay as written.
  - The port is `AskTexts` (`ask-texts.ts` uses the machine file store). It is wired late with `sessions.wireMachineFiles`; before that, fields stay whole inline.
- **Answers reach the agent whole.**
  - Handlers get the ask with every file read back, and the answer values in full, so the `[tend answer]` echoes the full context, assumption and answers.
  - The mail fold above attaches it when it is long. The "answer too long to send" refusal is gone.
- **The full text opens.**
  - On the board widget, a long field shows its preview (still `pre-wrap`) and an "Open the full text" button with id `open-<ask>~<field>`. This extends `askOpenElementOf` as `askTextElementOf`.
  - `askOpeningOf` resolves the button to `{ask, field}`. `sessions.askOpen` takes an optional `field` and answers `{file: {machine, path}}`.
  - The renderer opens that path with the shell's machine-file link (`openMachineFileLink`). The Questions page offers the same control.
- **Own-words answers are not capped.**
  - The widget textarea and the Questions page input no longer carry `maxlength`.
  - The page bridge now takes form values up to 64,000 characters (was 4,000). Its pinned hash is updated in `page-policy.ts` and `tauri.conf.json`.

## Comments

- Commit: see the commit that carries this ticket.
- **Decided while building:**
  - The spec says "long by the same threshold". The mail threshold (16 KiB) would leave the spec's own test, a 5,000-character consequence, unfolded. So long-message.ts owns a second threshold for page fields (2,000 characters, R-160's largest cap).
  - A 10,000-character answer is under 16 KiB, so its mail stays inline and whole. Past 16 KiB, it is attached.
- **Still bounded, by transport rather than by asks or mail:**
  - One RPC request is at most 64 KiB, so one `sessions.ask` or `sessions.answerAsk` call over the wire is too. Past that, the request is refused with a visible error.
  - Station code calling in-process has no such bound.
  - The page bridge drops a form value over 64,000 characters.
- **Stations** see previews in stored asks: a station that reads a long answer value from a session record gets its preview. The handler that delivers an answer gets the full values. No station code changed.
- **Tests:**
  - `session-asks.test.ts`: a 5,000-character consequence with 3,000 characters of context is asked, stored as previews, and its files read back whole. A 10,000-character own-words answer reaches the agent whole, is stored as a preview and a file, and a retry is idempotent. A long field's open control gives its file. An answer over 16 KiB is delivered. Short asks keep no `files`.
  - `asks-widget.test.ts` (preview plus control), `asks-answer.test.ts`, `BoardCanvas.askSignIn.test.tsx` (pressing the control opens the file through the shell; a 10,000-character textarea answer goes through the real bridge whole), `QuestionsPage.test.tsx`.
  - `session-mail.test.ts`: a 20 KiB body is taken and read back whole.
  - `conversation-host-surface.test.ts`: 20 KiB of mail reaches an idle agent as preview plus attachment.
  - `board-comments.test.ts`: a batch over 16 KiB is sent.
  - `long-message.test.ts`, `page-bridge.test.ts`.
- **Racing answers:** when another answer lands between the read and the write, the two count as the same words only when every value is short and identical. Two long answers that share their first 600 characters are refused, and the retry compares the full texts (`session-asks.test.ts`, the racing case).
