# UPK-134 — Questions page: open the asking agent and its board, group or filter by session, and sort

ID: UPK-134
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

R-209 (report 105). On the Questions page each card named its session and station as plain text, so Brian could not get from a question to the agent that asked it, or to its board, for more context. Every question sat in one list sorted oldest first (`use-open-asks.ts` hard-coded the order), with no way to group, filter or reorder.

## What

- Each card's session name is a press that opens the asking session's desk in the Questions tab's pane (`openSessionNow(id, "replace", path)`); an `Open board` press beside it opens the same desk with the board in front through Shell's `requestBoard`, the request the session row's Board menu item already makes.
- A toolbar under the header: a `Group by session` switch (a heading per session with its count, its questions under it), a `Sort` choice (oldest first by default, newest first, waiting first, by session) and a `Session` filter listing the sessions with open questions, with `All` to reset. The choices are ephemeral React state. Questions kept from a machine that is out of reach stay under its note, filtered and sorted the same way; the session filter lists their sessions too. The header's `N open · M waiting` still counts the whole list.
- Sorting, filtering and grouping are pure functions in `use-open-asks.ts` (`sortAsks`, `filterAsks`, `groupAsksBySession`, `askSessionsOf`).
- Tests: `packages/renderer/src/shell/use-open-asks.test.ts` (each sort order, the filter, the session list, grouping) and `QuestionsPage.test.tsx` (the session press and Open board, grouping headings with counts, the filter and All with full header counts, the sort choice).

## Comments
