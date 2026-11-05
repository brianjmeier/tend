# UPK-356 — actions.workers.logs shows each tool call's input and output, the mail a Worker got, and only what is new since the last beat

ID: UPK-356
Status: done
Type: bug
Created: 2026-11-05
Project: upkeep

## Why

R-485 (report 205), with R-486 folded in. A supervisor watching its builders on a timer (THE-7140) called actions.workers.logs on a child and got every tool item as "[bash]" or "[codemode]", with no command and no output. `logLineOf` (`examples/stations/brian/lib/worker-recovery.ts`) rendered items with `partsTextOf` from `lib/conversation-naming.ts`, a helper for naming conversations that reduces a tool part to its name, although `logsOf` already held the whole transcript. sessions.transcript refuses the child as not a peer, so the supervisor had no native way to read what its Worker did and scripted over `session.jsonl` instead. Its cursor carried the transcript revision, so a beat could never resume from where it stopped: every append expired it, and the newest page answered `nextCursor: null`.

## What

- `lib/worker-log-lines.ts` renders a logs item from a table keyed by part kind (text, note, tool). Each item carries `index`, `role`, `at` (null without one), `text`, `tools` and `mail`.
- `tools`: per call, `tool`, `input` (bash's command, a codemode program's code, otherwise the arguments as JSON), `output` and `error`.
- `mail`: per letter in a `[tend mail]` delivery, `from` (`session x`, `station y`, `the user`) and `text`; the item's text reads `[mail from …]`. Notices stay as before.
- Inputs, outputs and mail are redacted like diagnostic text (`redactedText`, split out of `diagnosticText`) and cut to 4,000 characters, head and tail kept around "… N characters cut …". `full: true` lifts the cut for that page; `limit` still bounds it.
- The cursor is `epoch:index:anchor`, the anchor naming the item before it. `nextCursor` is always set; a cursor at the end answers `items: []` and the same cursor, then exactly what was added. A new epoch, or items rewritten before the cursor, answers `cursor_expired` as before.
- Action description and `stations/workers/README.md` say what an item carries, the cut, `full`, and "pass the last nextCursor on your next beat to read only what is new".

Tests: `lib/worker-delegation.test.ts` — tool input and output, the cut and `full`, the error flag, redaction, paging and the tree refusal, timestamps, mail senders, the cursor at the end, and a rewritten transcript.

Size: reload.

## Comments

- Landed in the commit that adds this ticket. The daemon's sessions.transcript peer rule is out of scope.
