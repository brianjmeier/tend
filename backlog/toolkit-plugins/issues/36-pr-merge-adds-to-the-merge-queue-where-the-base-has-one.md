ID: PLUG-36
Status: done
Landed: 6559d81491
Type: feature
Created: 2026-12-09
Project: toolkit-plugins
Priority: P1
Blocked by: none
Spec: [Toolkits, roles and flows](../flows-spec.md), "Units: one way in, one typed result out"

# pr.merge adds to the merge queue where the base has one

**Why**: A merge on a repository with a merge queue got HTTP 405, because `pr.merge` sends only a plain merge (`toolkits/pr/landing.ts:446`).

**What**: A repository with a merge queue is handled. Where the base merges through a queue, `pr.merge` adds the pull request to the queue at the checked head, and answers `queued`. If GitHub refuses, it answers in GitHub's words.

**How**: The board already draws a place in the queue from `mergeQueueEntry` (`toolkits/github/facts.ts:22`, `toolkits/pr/waits.ts:100`). `DETAIL_QUERY` (`facts.ts:21`) also reads `isMergeQueueEnabled`, and `PrFacts` carries it. Where it is true, `pr.merge` sends `enqueuePullRequest` through `graphqlWrite` (`toolkits/github/client.ts:46`), with the pull request's `id` and the head as `expectedHeadOid`, so the commit that was checked is the one queued. It answers `queued`. It keeps the record (`forgotten`, `landing.ts:448`, runs only on a merge). A no from GitHub is answered in GitHub's words, as `wroteRefusal` does now.

**How it is proved**: Plain bun tests in `toolkits/pr/landing.test.ts`, with the GitHub fixtures answering HTTP and GraphQL. The clock comes from the garden's world. Each test takes under 2 s.

1. A base that merges through a queue: `pr.merge` sends `enqueuePullRequest` with the head, not `PUT`. It answers `queued` and keeps the record.
2. When GitHub refuses the queue, `pr.merge` answers in GitHub's words.
3. A base with no queue still gets one `PUT .../merge`.

## Comments

- 2026-12-09: split from PLUG-33 so each slice lands on its own.

### Reports checked on 13 December

Devbox, 6 filings. Last revision and report key prefix for each group

- 69 `31f712ddc56b` × 5
- 70 `2cedf2b59c2c`


13 December 2026. Verified the existing implementation on main. A queued base uses
`enqueuePullRequest` with the checked head. The answer keeps the position, a
repeat does not enqueue twice, and a base without a queue keeps the direct path.
The tests in `toolkits/pr/landing.test.ts` exercise all three with controlled
GitHub replies. No live pull request was changed.
- 2026-12-09: built; main already had it (d57e657dcf, 6559d81491: DETAIL_QUERY reads isMergeQueueEnabled, pr.merge sends enqueuePullRequest at the checked head, answers queued, and a refusal in GitHub's words; a pull request already queued answers its place). The only gap was proof 1's "keeps the record": its test now asserts the record is still there after queueing. No product code changed.
