# UPK-44 — Findings Workers could not take are handed over once, and the PR keeps the refusal as trouble for Brian

ID: UPK-44
Status: done
Type: bug
Created: 2026-10-23
Project: upkeep

## Why

R-94: when no Worker took a PR's self-review findings, Workers settled the
request as refused and the PRs station handed the same findings again under a
new id (`revise-4054-378bd72-again-1` … `-again-37`) on every rung of the trouble
ladder. Each copy reached the Lead, whose `actions.workers.resolveRevision` is
refused by design for station mail, so the Lead's inbox filled and the findings
never reached anyone who could act.

## What

- `stations/prs/store.ts`: the `-again-${attempts}` re-hand loop is gone. A
  refused request leaves standing `revise` trouble that names the refusal and
  says what to do: "Work #N yourself or start a Worker on it; a new head gets a
  fresh self-review." It clears when the head moves or a Worker reply arrives.
- `lib/lanes/store.ts`: `core.fail` (only caller is this one) records the
  trouble as not retryable, so it shows on the PR row as station trouble at
  once and is told to the PRs lead a single time, instead of climbing a retry
  ladder that no longer retries.
- Safety's Lead policy and `lib/revise-requests.ts` are unchanged; whether the
  Lead may resolve station-asked revisions is Brian's separate call.
- A new self-review round (work back from Workers) at a new head hands its
  findings over once, as before.

## Comments

- Landed with the commit "fix(prs): hand refused self-review findings over
  once and keep the refusal as the PR's trouble" (size: reload).
