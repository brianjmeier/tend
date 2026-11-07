# UPK-376 — A board comment sent to a slow remote ends with a confirmed sent or not sent, and draft autosaves don't flood a slow remote

ID: UPK-376
Status: done
Type: bug
Created: 2026-11-07
Project: upkeep

## Why

R-513 (report 281). On 7 Nov Brian sent board comments on a board hosted by dev-brian, which often takes longer than 5 s to answer. Three times `board.comments.send` hit the 5 s deadline ("it may have been done — retry with the same requestId"). Only the 16:32 send was later confirmed, by an "already sent" refusal, and the client showed even that as an error. At 18:53 and 19:05 the send gave up after the two-minute ride-out, so nobody learned whether the comment had posted. While he typed, `board.comments.draft` timed out about 15 times in 4 minutes, and `sessions.draft` showed the same burst at 17:00: each save went to the slow remote as a separate request, even while an earlier save was still waiting for an answer.

Cause: `packages/renderer/src/client/shared-verbs.ts` called `board.comments.draft` and `sessions.draft` once per change, with no coalescing. Its send treated the daemon's "The comment … was already sent." refusal as a failure, and stopped once the ride-out declared the machine away.

## What

- `boardComments.send` keeps its invocation id and asks again past a sustained absence until the daemon gives a definite answer: sent, "already sent" (which counts as sent, with the comments it named), or a real refusal, which reaches the composer as "not delivered: <why>" with Retry. The comment outbox's existing Sending / sent / not delivered marks show the outcome.
- `boardComments.draft` (one queue per holder, board and comment) and `chatVerbs.draft` (one queue per session) allow at most one request in flight. While a request waits, only the latest text is kept, and that text is sent when the request ends. A retry after a lost answer is dropped when newer text is waiting, and the newer text goes instead. Callers whose text was superseded get the outcome of the latest save, so a lost save is never reported as a failure.
- The daemon's "already sent" wording and the client's check for it share one helper: `commentAlreadySentRefusal` / `isCommentAlreadySent` in `packages/protocol/src/board-comment-letters.ts`.
- No new timer in shared-verbs. The chat composer already waits 350 ms after typing stops before it saves, and coalescing caps a slow remote at one request per draft in flight. The ~1 s trailing debounce in the spec was not added.

Tests in `packages/renderer/src/client/shared-verbs.test.ts`: a send that misses the deadline and is then answered "already sent" ends as sent under one id; a send refused for a real reason ends as not sent with that reason, asked once; a send keeps asking past a sustained absence; a "rewrite of a sent comment" refusal stays a refusal; 20 rewrites while one save hangs make 2 calls and the latest words land; a save lost to the deadline is asked again with the latest words; drafts of different comments don't wait on each other; the same coalescing for `sessions.draft`.

## Comments

- Landed in the commit that carries `R-513 · UPK-376`. Size: install.
