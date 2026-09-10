# Fix board-attached prompts: overflow, stranded messages, false authorship, and interrupted live output

Status: in-review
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

2026-09-10 — All four bugs fixed. What changed, and how each was proved.

**Bug 3 (Tend's words in Brian's mouth) and the shape of a preview.** The
pager no longer replaces an oversized entry; it shapes it. Identity fields
survive whole, text survives head-first up to the new
`CONVERSATION_MESSAGE_PREVIEW_HEAD_BYTES` (4 KiB) cut at a whole line, the
structured `details` and image blocks step aside, and what was left behind is
counted once as `omitted: { bytes, lines }` — measured as the weight the
original carried that the shaped entry does not. A user or assistant entry
with no words at all now carries an EMPTY text rather than a sentence Tend
wrote: the count, rendered under the row by `InlineRemainder`, is the only
narration, and it is Tend-owned UI outside the bubble. Only a non-authored
role (a tool result, an unknown entry) still reads the deferred sentence.

**Bug 2 (the stranded original).** Confirmation matched whole payloads, so a
head-first projection could never release custody. `outgoing-messages.ts` now
exposes `identityOf` — the first `CONFIRMATION_IDENTITY_CHARS` (512) of the
payload — and matches a candidate when the observed text is at least that long
and shares that identity; whole-payload equality and the attachment-manifest
rules are unchanged and still tried first. `chat-session.ts` keys its
confirmation bookkeeping (`countTexts`, the folded-user claim, `confirmedAhead`,
`countUser`) by the same identity, so the event side and the snapshot side name
the same message even when one carries the full text and the other its head.
Occurrence accounting is per identity, so two intentional identical sends stay
two rows, each releasing its own custody; the rendered row key still passes
from the optimistic copy to the authoritative one. This is display
reconciliation, not transport idempotency.

**Bug 4 (live output disabled for the run).** An oversized progress event is
now shaped rather than dropped whenever it carries a message, so a long user
prompt or tool result costs the paint nothing. A small delta riding beside a
redundant accumulated message keeps the delta (the message shapes to nothing
first). Only an event with nothing shapeable — a single oversized delta — still
interrupts. And an interruption is no longer the rest of the turn: the paint
stays dark until a message starts whole, and resumes from its first delta, so
partial text is never appended across a gap. The renderer's 512 KiB paint
budget, the dropped-progress path under backpressure and revision-gap repair
are all unchanged; what changed is that a routine resync with nothing in flight
is no longer reported as an interruption at all.

**Bug 1 (the bubble under the board).** Root cause: a flex item's
`min-width: auto`. The trace row's `truncate` arg makes the whole nowrap string
the row's min-content width, and every flex link above it — the row, the turn's
column, the turn itself — refused to shrink below that, so the bubble grew and,
under `justify-end`, painted out to the left. Fixed at the source in
`packages/kit/src/chat.tsx`: `min-w-0` on the trace row and its truncating
span, on the turn row and its column, plus `max-w-full` and
`[overflow-wrap:anywhere]` on the bubble. No pane clipping was added, so menus
and overlays are untouched, and code/table containers keep their own
`overflow-x`.

Verification.

- The ticket's deterministic reproduction is now a test:
  `conversation-pages-renderer.test.ts` — "a board-attached prompt lands once,
  in its own words, without stopping the live paint" builds the real pager and
  the real controller, submits the board-attached prompt, projects the
  `message_end` through `pager.progress`, and asserts one user row above the
  answer, in Brian's words, with no interruption, an omitted count, and the
  full payload byte-exact through the entry's content read. It FAILS against
  the old progress projection (asserted by reverting that one line) and passes
  with it. A sibling test covers two identical oversized sends.
- `conversation-pages.test.ts` covers the tool-result shape (role, toolCallId,
  head, dropped details, counts, ≤8 KiB, exact remainder), the shaped progress
  event, the unshapeable delta that still interrupts, the small delta beside a
  redundant message, and the untouched small event.
- `chat-pages.test.ts` covers the fold under the call, the remainder read as
  text, and resumption at the next whole message. `Transcript.test.tsx` covers
  the row's notice, the in-place expansion and a failed remainder.
  `kit.test.tsx` guards the five layout bounds. `conversation-pages-fixture`
  gained the board-attached prompt and a test for it.
- Bug 1 was measured in Chromium (the pre-installed browser, Playwright) on
  `visual.html?state=conversation-pages` at 1440, 1040 and 390 px: before the
  fix the bubble stood 759 px (1440/1040) and 1201 px (390) left of the 800/358
  px transcript column, 13 elements escaping; after, zero elements escape at
  all three widths and the scroller reports no horizontal overflow. The same
  run clicked "+1 KB — show the rest" and confirmed the remainder loads into
  the row (a scrollable `pre`, no dialog). Prose wraps rather than being
  clipped; the trace arg still ellipsises.
- `bun run check-types:core`, `check-deps`, `check-runtime` pass.

Limits, honestly. The production interruption trigger is still not established
from logs — the fix addresses every path source inspection found, and the
shaped-progress path is the one the reproduction exercises. The browser
measurement uses the synthetic fixture, not a real session with real boards
beside the chat; the resize, board-hidden and phone-drawer cases were not
measured, only the three widths above. Nothing under `~/.config/tend/` was
read or written.

2026-09-10 (review round 1) — Brian reviewed 64c2ba50 against this ticket in an
isolated checkout and found four issues. All four are fixed.

**[P1] A 512-character prefix is not an identity.** Correct, and the
reproduction is exact: two prompts sharing that opening claimed each other's
custody even when the observed text was complete. The prefix rule is gone. A
shaped entry now carries the daemon's `fingerprint` — `textFingerprint` in
`protocol/conversation-pages.ts`, a bounded witness (exact length plus two
independent 32-bit rolls) over the WHOLE text the entry was cut from, computed
by the same function on both sides. `matches` accepts a witness or exact
equality, never a head; the session names each user turn by
`fingerprint ?? text`, so occurrence accounting is unchanged and two identical
sends still release one custody each. `outgoing-messages.test.ts` is Brian's
reproduction as three cases, and they fail against the prefix rule (checked by
restoring it).

**[P1] Image payloads spent the preview budget.** Also correct. `shapeBlocks`
returned every non-text block unchanged, so a short prompt with a 12 KB image
fell through both shaping attempts to the bare fallback, producing an empty
user preview that could match nothing. An image block now keeps its `type` (so
the bubble still counts it) and its `mimeType`, and drops its bytes; any other
unknown block has its own long strings trimmed, so one stranger cannot spend
the entry's budget. The new pager test asserts the words survive whole, the
data is gone, the entry is under 8 KiB, and the witness names the words.

**[P2] The full-content read broke at its limit and returned a piece as the
whole.** Correct: `break` with `nextOffset` non-null handed incomplete JSON
through the catch as a successful string, and the row then replaced its button
with it. `readContentText` now refuses whole rather than truncating — an entry
past `CONVERSATION_RENDERER_DETAIL_BYTES` returns `{ complete: false }` before
any segment is read (byte length from the reference, not string length), and
the row routes the reader to the bounded viewer, which pages the original
exactly. Covered on both sides: the controller asks for no segments, and the
row shows no partial text and opens the viewer.

**[P2] `check-types:ui` failed.** True, and my miss: I ran `check-types:core`
only. The two `ToolCallView` fixtures carry the new fields, and the full
`bun run check-types` (core, ui, examples) passes.

Verification for this round: `bun run check-types` (all three projects),
`check-deps`, `check-runtime`. `bun test packages/renderer packages/kit
apps/daemon/src/conversations tooling/visual` — 1349 pass, 1 skip, 3 fail; the
named failures are the two `mobile-conversation-performance` cases, which fail
identically in a clean `origin/main` worktree under the same grouping (a
module-init cycle reached only in that combination) and pass when the file runs
alone.

2026-09-10 (review round 2) — Brian re-reviewed 9a58b76a against the real pager
output and found two confirmation cases still failing. Both are real, and both
are fixed.

**[P1] Equality was tried before the witness.** A head can BE another pending
message's whole text: project `"x".repeat(9000)` and its 4096-character head is
exactly a pending `"x".repeat(4096)`, so equality claimed the wrong send before
the witness was ever consulted. A witness is now authoritative and stands
alone — when one is present, `matches` decides by it and by nothing else;
equality and the manifest rules are the path for an entry the page carried
whole, which is exactly when no witness is sent.

**[P1] An enriched prompt could never be claimed.** The daemon appends
`[tend attachments]` to a prompt that carried files, so its witness covers
words this side cannot reconstruct, and the head is far too short to reach the
manifest header. A shaped entry now also carries `submittedFingerprint`: the
witness for the words before Tend's own manifest, split on the same header the
enrichment writes. `ATTACHMENT_MANIFEST_HEADER` and `submittedWords` live in
`protocol/conversation-pages.ts` so `conversation-host` writes and the pager
reads one definition, and the renderer matches either witness — whole, or
submitted against the prompt it would have sent (Tend's own sentence included,
for an image-only send).

Covered as Brian asked: `outgoing-messages.test.ts` gains the head-is-another's-
whole-text case, the enriched-prompt case and the image-only case; and
`conversation-pages-renderer.test.ts` gains a real pager/controller test that
submits a long prompt with a file, publishes the enriched authoritative message
through the pager, and asserts one confirmed row with no local copy left in
hand. All three fail against the round-1 behaviour (checked by restoring it).

`bun run check-types` (all three), `check-deps`, `check-runtime` pass. The area
suite is 1353 pass / 1 skip / 3 fail, the same two environment-bound
`mobile-conversation-performance` cases as before.

2026-09-10 (review round 3) — Brian found two more custody failures against
real pager output. Both are real, both in code from round 2, both fixed.

**[P1] One message, two names.** An entry can fit the snapshot's byte budget
while its own progress envelope does not: the snapshot then carries the words
whole (no witness) and the event carries a head plus a witness. `nameOf` read
`fingerprint ?? text`, so the same message was booked under two names — the
folded-user claim missed, and the snapshot released a second identical pending
send. Bookkeeping now normalizes into ONE namespace: `fingerprint ?? witnessOf(text)`,
and the `message_end` path does the same. The witness the daemon sends and the
witness of the words it sent whole are the same value by construction, so the
two projections can no longer disagree.

**[P1] The submitted witness ignored the attachment guard.** The branch ran
before `attachments.length === 0` and so accepted a plain pending message whose
words matched the ones under another send's manifest, releasing the wrong
custody and leaving the actual attached send pending. Only a send that carried
files can be the one Tend enriched, and the branch now requires it.

Covered with real pager/controller probes as Brian ran them: an 8120-character
prompt (whole in the snapshot at 8173 bytes, shaped in its envelope at 8206)
sent twice, in both event-first and snapshot-first orders, leaves exactly one
send in hand; and a plain send beside an attached send with the same words
leaves the plain one in hand, distinguished by its image count rather than by
words that cannot tell them apart. `outgoing-messages.test.ts` gains the unit
case. All three fail against the round-2 behaviour (checked by restoring it).

Verification: `bun run check-types` (all three), `check-deps`, `check-runtime`.
The area suite is 1356 pass / 1 skip / 4 fail: the two environment-bound
`mobile-conversation-performance` cases as before, plus
`tend-view-runtime.test.ts`'s import-surface case, which times out at the 5s
per-test limit under batch load (it takes ~6s there and passes in 8.7s when its
file runs alone). Neither is in code this branch touches.

2026-09-10 (review round 4) — Brian's re-review of 8bfc7305 crossed with the
round-3 push: the [P1] it reports (the submitted witness accepting a candidate
with no attachments) is the same finding already fixed in e4aa8a76, and the two
reproductions it confirms passing are the round-2 ones.

It asked for one case that was genuinely missing: the mixed plain/file pair with
the ATTACHMENT's message observed first, and with a long plain prompt rather
than a short one. Added as its own real pager/controller test — a 9000-character
prompt sent plain and again with a file, the enriched message published first
(the send left in hand is the plain one, named by carrying no attached file),
then both published (nothing left in hand, neither double-counted). The
short-words test gained the same second half. Both fail against the unguarded
branch.

The area suite is 1358 pass / 1 skip / 3 fail — the two environment-bound
`mobile-conversation-performance` cases; `tend-view-runtime`'s import-surface
case passed this run, which fits its 5s-per-test timeout under batch load.
