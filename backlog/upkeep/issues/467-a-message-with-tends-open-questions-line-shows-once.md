# UPK-467 — A message Tend tells the agent about its open questions shows once in the chat

ID: UPK-467
Status: done
Type: bug
Created: 2026-11-13
Project: upkeep

## Why

R-664 (report 332). Brian steered the Upkeep keeper (Claude Code) while its turn ran, and the chat drew his message twice (17:13 and 17:14). Claude Code read it once. While the session has an open ask, the daemon appends "[tend] Your open questions: …" to the person's words (`session-asks.ts`). The program's queue entry and its recorded row carry that line, while the chat's own send holds only the words. So the chat never claimed its send against either one: the send stayed drawn as a waiting steer beside the program's row. A red test showed this notice path. A steer dequeued at the next turn with no notice was already drawn once.

## What

- The open-questions line is Tend's own framing, built and read in one place (`withOpenQuestions` in `packages/protocol/src/conversation-pages.ts`). The agent still gets it unchanged.
- `recordedTurnKey`, `submittedWords`, `recordedTurnOf` and the row witness (`spokenFingerprint`, the daemon's preview `fingerprint`, the chat's `witnessOf`) read a row as the person's words without that line. The daemon keeps a sent turn under `recordedTurnKey`, so its key is the person's words.
- The chat claims its send against a queue entry or row that carries the line. A claimed queue row steers by the daemon's text.
- Guards: the same words sent twice still draw two bubbles, and a message with no open ask still draws once.

## Comments

- Landed in the commit that carries this ticket (`R-664 · UPK-467`).
