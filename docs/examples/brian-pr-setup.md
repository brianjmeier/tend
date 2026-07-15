# Brian's PR setup

Status: optional personal configuration example. This is not a Tend product
contract, built-in information architecture, or required core behavior.

## Context configuration

Brian installs three contexts:

- **Workers** for active implementation sessions.
- **PR Babysitters** for GitHub PRs under Brian's authority.
- **PR Reviewers** for other people's PRs that Brian may review.

The repository includes optional, explicitly installed Workers and Reviewers
starters at `examples/contexts/workers` and `examples/contexts/reviewers`.
They are examples of this personal configuration, not product defaults.

When a worker opens a PR, Brian's context code uses the generic Tend toolkit to
transfer that session entirely from Workers to PR Babysitters. A session is
controlled by only one context at a time. Worker, babysitter, and reviewer rows
open different isolated Zellij sessions. Opening attaches without interruption;
closing the surface detaches; stock program/Zellij controls stop and exit.

Creating a context may itself be an agent-led Pi session. That agent can use the
toolkit to create or start a worker if its context code chooses. Tend does not
hard-code the interview or a “Start worker” step.

Attention-first ordering is a possible follow-up configuration, not a core
product requirement.

## Babysitter context behavior

The watcher:

- Reads all authored open PRs through a deterministic portfolio snapshot.
- Persists a cursor in context-owned storage and emits typed deltas for new PR,
  human activity,
  approval, changes requested, CI failing, CI green, conflict, merged, and
  closed.
- Filters bot noise and retries transient read failures with a bounded policy.
- Never performs GitHub mutations itself.

The reasoning session:

- Re-reads current PR state before acting.
- Identifies the action owner and separates mechanical fixes from product
  decisions that return to Brian.
- Delegates bounded fixes, then reviews and verifies them before any push or
  re-review request.
- Considers draft state, current-head CI, unresolved threads, human approvals,
  conflicts, and stack/base topology. Approval alone is insufficient.
- Rebases stacked PRs onto their actual updated parent, never blindly onto
  `main`.
- Stops on lease failures or concurrent remote updates and compares fresh
  state.
- Requests another CodeRabbit review after changes and never posts
  `@coderabbit resolve`.
- Keeps push, review-request, queue, and merge actions separately policy-gated
  and audit logged.

GitHub access, cursor persistence, and GitHub policy are owned by Brian's
context code and its chosen libraries. It uses the same generic Tend toolkit as
every other context only for Tend canvas and session behavior.
