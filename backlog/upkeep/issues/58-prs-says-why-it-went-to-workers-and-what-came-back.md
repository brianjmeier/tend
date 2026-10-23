# UPK-58 — Moving a PR to Workers posts what needs more work; handing it back posts what changed and updates the description

ID: UPK-58
Status: done
Type: bug
Created: 2026-10-23
Project: upkeep

## Why

R-116 (report 39): a PR sent from PRs to Workers was converted to draft with
nothing said on GitHub, so its reviewers saw it go draft with no reason. When
the Worker handed it back, nothing was posted either, and the description
still described the old state.

Paths are relative to `examples/stations/brian`. `toWorkers`
(`stations/prs/store.ts`) drafted the PR and recorded the reason but posted
nothing. `handToWorkers` handed the self-review's findings to Workers and
posted nothing. Workers' `to-prs` took only `{pr, sessionId}`. Workers cannot
write to GitHub: its gh calls reach PRs as read-only requests
(`lib/github-requests.ts`), and that boundary stays. PRs owns every GitHub
write.

## What

- Going to Workers by `to-workers`, PRs posts one comment, "Moved to draft for
  further work: <reason>", or "Moved to draft for further work." when a
  person gives no reason. A person's press now takes an optional `reason`.
  The comment is keyed on the fixer and head, so a retried call posts none.
- Handing the self-review's findings to Workers posts one comment, "Moved to
  draft for further work: the self-review found:", listing at most eight
  findings, each clipped to 300 characters, with a count of the rest. It is
  keyed on the revision's requestId.
- Workers' `to-prs` takes `summary` and `body`. Both are required for an
  agent, and a missing or blank one is refused by name before anything
  moves. A person may leave them out. They ride the babysit handoff
  (`lib/babysit.ts`).
- When PRs adopts the session, it records the owed writes in
  `<state>.handbacks.json`, keyed on the handoff's request id. On its passes
  it posts "Back for review: <summary>" and sets the body. The comment is
  checked by its marker and the body is read before it is set, so a restart
  in the middle neither repeats nor drops a write. A write that fails is
  retried on the next pass. If it fails again, PRs shows it on the PR's desk
  and mails the adopted session once with the error and the next step. The
  move is not undone.
- `io.github.body` reads and sets the description through
  `gh api repos/<repo>/pulls/<n>` with the body passed as a raw `-f` field.
  The station's command runner cannot pipe stdin, so `--body-file -` was not
  possible. It is optional and checked before use, like `setDraft`.
- Briefs: TO_WORKERS says the reason is posted on the PR for its reviewers.
  The brief a fixer hears on arriving in Workers says to hand the PR back
  with `to-prs` `{pr, summary, body}`, the body checked against the final
  diff. `to-prs`'s catalogue text says PRs posts the summary and sets the
  description when it takes the PR.

## Comments

- Landed in the commit that adds this ticket.
