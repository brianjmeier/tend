# UPK-24 — A refused input names the shape the action takes now

ID: UPK-24
Status: done
Type: bug
Created: 2026-10-22
Project: upkeep

## Why

After an update, a running session kept calling `sessions.send` and
`actions.workers.archive` with the inputs its cached tool schemas described
(R-23, report 18). The daemon refused them with sentences such as
`The input carries an unknown key "by".` and
`sessions.send needs when: "now" or "running"; there is no default.`, which
never said what shape it expects now. Tend already sends
`tools/list_changed` but cannot force a client to refresh its cache, so the
refusal is the one place the session learns the current shape. The cause was
`packages/tend/src/action-schema.ts`: the unknown-key, missing-field and
wrong-type refusals of station action inputs and the tool-input refusals
carried no schema in their text.

## What

- `shapeHintOf(schema)` renders the input an action takes now as one line
  (`{workers: [{by: 'slot'|'sessionId'|'workerId', id: string, reach?: 'one'|'tree'}], confirmed?: boolean}`),
  cut at 600 characters.
- Every refusal from `validateActionInput` closes with
  `This action now takes <hint>.`; every refusal from `decodeToolInput` with
  `This tool now takes <hint>.`
- An unknown-key refusal adds
  `Your tool list may be older than this daemon; re-read it.`
- These refusals carry the code `input-shape`, which crosses the wire with
  the session refusal codes, so the MCP server returns it as
  `structuredContent`.

## Comments

Fixed by the commit containing this ticket,
`fix(tend): a refused input names the shape the action takes now` (install).

Red first: four new tests in `packages/tend/src/action-schema.test.ts`
(workers-array unknown key, missing field and wrong type, `sessions.send`
without `when`/`delivery`/`requestId`, the 600-character cut) failed. The
established-copy test keeps pinning each sentence before its closing.
