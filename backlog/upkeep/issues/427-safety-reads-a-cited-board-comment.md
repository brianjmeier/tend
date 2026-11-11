# UPK-427 — Safety reads a board comment the asker cites, so Brian's own comment counts as his line

ID: UPK-427
Status: done
Type: bug
Created: 2026-11-11
Project: upkeep

## Why

R-570 (report 257). Brian approved the #4429 redesign in a board comment on the Lead console (`bc-ea2aecce-…`). The PR owner and the Lead cited the comment by id, and Safety refused both: "a relay is not Brian's line". Its reviewer judged from a conversation history cut to Brian's newest lines (77 older ones left out) and from saved decisions, and had no way to read a board comment, so a cited comment was only a claim in an agent's words.

## What

- `examples/stations/brian/stations/safety/cited-comments.ts`: finds comment ids (`bc-…`, a full id or a prefix of at least eight characters) in the checked call and the asker's last 20 messages, and looks each up read-only through `board.comments.list` (all states) on the caller's boards, the gated sessions' boards and their stations' boards.
- `station.ts` resolves the cited comments before the review; `brief.ts` puts them in the check as a `>>> COMMENTS` frame: a comment Brian wrote is "Brian's comment, verbatim", with its board, owner session and time; one written by an agent or station is "not Brian, so not his words"; an id no board holds is marked not found; a Tend without the read marks it unreadable. Whether the comment covers the call stays the reviewer's judgment. The frame cannot be forged from the conversation.
- Size reload: a station reads any session's board comments, and the author (`"user"` for Brian) is in the answer.

## Comments

- Landed in the commit carrying `R-570 · UPK-427` (`fix(safety): a board comment the asker cites reaches the reviewer, verbatim, marked as Brian's or not`).
