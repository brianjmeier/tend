# UPK-61 — PRs offers every session the PR writes: edit, reply, review, merge, close, request review, dismiss, attach (slice 2 of the pr-tools replacement)

ID: UPK-61
Status: done
Type: bug
Created: 2026-10-23
Project: upkeep

## Why

R-118 (report 41): since UPK-57 agents read pull requests through
`actions.prs.*`, but for every write they still dropped to pr-tools or raw
`gh`. In the scan, ~42 shortfalls were "no way to edit a body, title or base";
replying needed the thread node id and refused comment ids; `--reply-to`
returned 422 while a pending review existed and nothing could submit or
discard it; there was no merge, auto-merge, close, request review or dismiss;
attach depended on an uninstalled gh extension.

Paths are relative to `examples/stations/brian/stations/prs`. The reads
(`reads.ts`, offered in `station.ts` with access "all") had no write
counterpart. The station already wrote to GitHub for its own lanes (`io.ts`),
but offered none of it to sessions.

## What

- `github-calls.ts`: the repository check, the GitHub runner calls and the
  plain error mapping, shared by reads and writes. Reads say "was not read",
  writes "was not changed"; writes are never retried, so a timeout says to read
  the PR before trying again.
- `writes.ts` + `write-actions.ts`: `edit`, `reply`, `resolve`, `reviewPr`,
  `comment`, `merge`, `closePr`, `reopen`, `requestReview`, `dismiss`,
  `attach`, all access "all", effect "outside", each description naming every
  input, its default and an example. Each answers `done` and `now` (the PR's
  state in brief).
- Names: the spec's `review` and `close` already are station actions
  (`review` starts the reviewer, Safety rules and the lead use it; `close` is
  the page's confirmed close, monitors use it). The GitHub writes are
  `reviewPr` and `closePr`; each description points at the other verb.
- `reply` items take `threadId` or `commentId` (two typed fields: the action
  schema has no union); a commentId reaches its thread. Replies go through
  the REST replies endpoint on the thread's first comment. A pending review of
  the gh user is checked first and refused with the sentence naming
  `reviewPr` pending submit/discard; GitHub's own pending 422 maps to the same
  sentence per item.
- `attach` uploads nothing (GitHub has no supported upload API) and calls no
  extension: it refuses with the commit-and-link steps and the markdown per
  file at the PR's head branch. Paths must be relative to the caller's
  workspace; absolute paths and `..` are refused (the SDK does not tell a
  station the caller's cwd).
- `store.ts`: the hand-back fallback now says `actions.prs.comment` /
  `actions.prs.edit` instead of `gh pr comment/edit --body-file`.
- README section "Writing to pull requests from any session".
- Tests: `writes.test.ts` (a–i against a fake runner behind the real command
  service and budget).

## Comments

- Fix commit: see `feat(prs): every session writes to pull requests through the PRs station` on tend main.
- Hardening after the security review: `resolve` resolves only threads on the
  named PR (a thread node id from another repository was resolvable), and pr,
  reviewId, commentId and line must be whole positive numbers before they
  reach a GitHub path or a typed `-F` field. `dismiss` stays open to every
  session as the spec asks: GitHub only lets maintainers dismiss, and the call
  passes Safety.
