# Fix board-attached prompts: overflow, stranded messages, false authorship, and interrupted live output

Status: ready-for-agent
Type: task

## Report and expected behavior

Brian reported these four related symptoms on 2026-09-10 in a desktop session
with several boards open beside the chat:

1. A long user message and its attached board summary overflow beneath the board.
2. The original message remains below the agent's response, including after settlement.
3. Its correct chronological position contains a user bubble saying
   “Content deferred. Open full content to read this entry.” Brian did not write it.
4. While the agent is still working, the transcript says
   “Live output was interrupted. Waiting for the completed message.”

Expected: one user message in chronological position, readable inside the chat
pane, with board attachments folded separately. Tend's preview notices must not
masquerade as user prose. Large attachments should not disable otherwise healthy
live output. Full content must remain recoverable within the existing budgets.

Reported message:

> I think we should list the tickets that I have in progress and go from there. We should probably focus on the harness updated to the latest version of OpenCode since the code has been sitting there for a long time and that kind of stuff. But first, list the tickets that I have in progress, map them to PRs that are closed or in draft, and we probably can move the needle on the harness while we wait for reviews

Screenshots were supplied in the reporting task at 5:15:57 PM and 5:19:24 PM.
They are temporary macOS capture files and are not durable ticket dependencies.
The second shows the placeholder above the response and the original message
below it after the session settles.

## Evidence and shared failure chain

Source inspection and an isolated in-memory reproduction using the real daemon
pager and renderer controller reproduced bugs 2–4 together. No installed session
or daemon data was accessed. The exact production interruption trigger has not
been established from logs; the deterministic path below matches the symptoms.

- `packages/renderer/src/boards/board-delta.ts`: `speakWithBoards` appends board
  changes to the user's text. A fresh renderer sends every board's shapes once.
  The full payload can be large even when the user's own prose is short.
- `packages/protocol/src/conversation-pages.ts` sets
  `CONVERSATION_MESSAGE_PREVIEW_BYTES` to 8 KiB.
- `apps/daemon/src/conversations/conversation-pages.ts` replaces messages larger
  than that threshold. String content gets its first 1,024 characters; array
  content gets the literal deferred sentence, even for ordinary text blocks.
- The same pager's `progress` replaces any event over 8 KiB with
  `tend_progress_interrupted`, including a large user `message_end` event.
- `packages/renderer/src/chat/chat-session.ts` confirms outgoing messages using
  exact text equality. A deferred preview no longer matches the outgoing payload.
  `publishNow` appends unconfirmed outgoing entries after confirmed history.
- `interruptPaint` clears live state; `applyEvent` ignores subsequent events
  except `agent_settled` while interrupted. Running snapshots preserve that flag;
  an idle snapshot clears it but does not release the stranded outgoing message.

## Bug 1: user bubble and attached summary overflow

The screenshot shows the bubble extending left of the transcript column under
the board. The split already has `min-w-0`; the nested user bubble was an
unbounded child of an `items-end` flex column. Board trace summaries are long,
single-line flex content and can contribute intrinsic width despite prose wrapping.

Existing uncommitted changes from the earlier overflow attempt:

- `packages/kit/src/chat.tsx`: `UserTurn` outer column gains `min-w-0`; bubble
  gains `max-w-full` and `[overflow-wrap:anywhere]`.
- `packages/renderer/src/sheet/SheetSplit.tsx`: chat side gains `overflow-hidden`.
- `packages/renderer/src/sheet/SheetSplit.test.tsx`: a class assertion for that clip.

These passed 61 existing targeted tests and `bun run check-types`, but were not
verified in a browser. The class assertion is not proof of correct layout.
Inspect the current diff before editing; preserve or refine these changes.

Direction: constrain the bubble and trace summary at their actual flex sizing
boundaries. Verify that all prose remains readable and wrapped, not merely
clipped. Preserve horizontal scrolling inside code/table containers. Check
whether pane clipping affects menus or other overlays before keeping it.

## Bug 2: original message stranded below the response

The outgoing copy is not a second confirmed send: it is renderer-local custody
that text-based confirmation failed to release. Replacing a message with either
the generic placeholder or a truncated prefix breaks matching. Simply counting
new user rows or clearing outgoing state on idle would lose legitimate pending
messages and mishandle identical submissions.

Direction: preserve a bounded, full-payload confirmation identity across preview
projection and use it for reconciliation. Investigate existing entry identity,
message version/hash, and outgoing matching before adding a new wire field.
Any fingerprint must use matching canonicalization on both sides and preserve
occurrence accounting for two intentional identical sends. Durable entry IDs
may be adopted later and are not necessarily known when the user sends.
Keep the same rendered row key when authority replaces the optimistic copy.
Do not describe display matching as transport idempotency.

Read the related [send-feedback contract](../../chat-send-feedback/issues/01-immediate-send-handoff.md).
Preserve snapshot-before-event, event-before-snapshot, late error, epoch fencing,
queued-send, and reconnect behavior from that work.

## Bug 3: Tend's placeholder presented as user-authored text

The pager fabricates a text block while preserving `role: "user"`. `Entry` renders
it through `UserTurn`, so system narration looks like something Brian wrote.
Array content is the ordinary shape of Pi text messages, not an exceptional case.

Direction: produce useful bounded previews for text-block arrays and retain
explicit deferred metadata separate from authored words. Show any truncation or
content availability notice as Tend-owned UI. Preserve a working full-content
reference. Avoid splitting UI rendering in a way that treats partial board
attachment syntax as complete content; core must remain opaque to board or
workflow semantics. Image-heavy messages, tool results, and unknown content must
also remain bounded and accurately represented.

## Bug 4: oversized events disable live output for the entire run

A large user `message_end` alone can trigger the interruption flag before any
assistant output. The generic whole-event cap also applies to assistant events
and tool events; inspect actual event envelopes for redundant cumulative content.
Other supported interruption paths are dropped progress under backpressure,
revision-gap repair, and the renderer's 512 KiB paint budget. Do not remove those
protections or assume every warning has the same trigger.

Direction: distinguish lifecycle/confirmation information from expendable live
paint. Project large events into bounded useful events or recover through an
authoritative snapshot without losing confirmation. Preserve small text deltas
when their envelope includes redundant large content. Define safe resumption at
an authoritative message boundary after genuine lost paint, so one affected
message need not disable every later message in a multi-step run. Never append
partial text as though it were complete after a gap; keep real-loss feedback honest.
Keep existing page, content, index, and renderer memory bounds rather than
raising limits to conceal the bug.

## Deterministic reproduction to turn into regression coverage

Use `createConversationPager`, `initialConversationState`, and
`createChatController` together (see existing
`apps/daemon/src/conversations/conversation-pages-renderer.test.ts`).

1. Subscribe a fake `TendChatPort` to an empty real paged snapshot, epoch 1,
   revision 1. Use synchronous scheduling and a successful no-op prompt transport.
2. Call `controller.prompt(spoken)`, where `spoken` is ordinary user prose plus
   `\n\n[tend board]\nboard planning @1\n` and 250 repetitions of
   `shape rect 0,0 100×100 long board context\n`.
3. Make the authoritative user message
   `{ role: "user", content: [{ type: "text", text: spoken }] }`.
4. Emit revision 2 progress using
   `pager.progress({ type: "message_end", message: user })`.
5. Emit a real paged snapshot at revision 3 with `status: "running"`, the user
   message and an assistant response, plus their message entry IDs.
6. Emit revision 4 with the same messages and `status: "idle"`.

Observed with an 11,167-byte synthetic user message:

```text
projected event: tend_progress_interrupted
running: interrupted=true
  user local=false: Content deferred. Open full content to read this entry.
  assistant: Pulling your tickets.
  user local=true: I think we should list the tickets ... [board attachment]
settled: interrupted=false, same three entries and incorrect order
```

## Acceptance and verification

- Reproduce the three data bugs with the real pager/controller regression before
  fixing them; assert one confirmed user entry before its assistant response,
  correct authored preview, and continued healthy progress after the large prompt.
- Cover both text-block arrays and long strings, repeated identical sends,
  snapshot/event arrival in both orders, reconnect, settlement, and epoch changes.
- Test oversized assistant/tool envelopes separately from actual lost progress;
  prove that recovery neither duplicates nor silently completes missing output.
- Keep full-content retrieval byte-exact and bounded, including multibyte text,
  and retain existing pagination/resource-limit tests.
- In an isolated browser fixture, verify long prose plus multiple long board
  summaries in wide and narrow splits, resize, board hidden, and phone drawer.
  Measure overflow and capture evidence; check menus and code/table scrolling.
- Run relevant pager, stream, controller, outgoing, transcript and layout tests;
  run `bun run check-types`. Run dependency/runtime gates if those boundaries
  change. Report any remaining verification limits accurately.

## Ownership and handoff

Read `docs/rebuild-plan.md` and applicable repo instructions. Implementation scope
is the conversation pager/stream, shared conversation protocol if needed, renderer
chat/outgoing reconciliation and transcript components, kit chat sizing and sheet
split, their directly related tests, and this ticket/evidence. Avoid unrelated
changes. Preserve the pre-existing `docs/reviews/2026-09-10-safe-to-install.md` edit.
Never access or modify `~/.config/tend/`; use synthetic or isolated fixtures.
No install, publication, push, or external mutation is part of this ticket.

## Comments

2026-09-10: Created at Brian's request for another agent. Bugs 2–4 reproduced
together in memory; bug 1 has an initial CSS patch awaiting browser verification.
No fixes to pagination, confirmation, or progress handling have been implemented
in the reporting task.
