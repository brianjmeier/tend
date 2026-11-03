# UPK-339 — Answering a question whose Worker is gone keeps the answer for the next Worker instead of failing

ID: UPK-339
Status: done
Type: bug
Created: 2026-11-03
Project: upkeep

## Why

R-463 (report 274). On 3 Nov Brian pressed an option on #3974's open question twice, and each press failed with "The session … is neither on the board nor in the archive." The fixer had been archived on 30 Oct and the daemon no longer held it. His choice was lost on every press, and the PR's lanes waited on a question nobody could answer.

## What

- `answer` in `lib/lanes/store.ts` catches `SessionGone` the way `say` does: it forgets the Worker, closes the question and keeps "You asked: <question> Brian chose: <label>. <consequence>" as the instruction. Any other relay error still throws, and the question stays open.
- The row says "The Worker that asked is gone; your answer goes to the next one".
- The kept answer is station-voiced, so the next Worker's brief carries it. The text holds the asker's own question, which must not reach a Worker in Brian's voice.
- The mute, the lease and the fixing switch still decide whether a Worker starts. A question with a gone asker stays open and holds the lanes until it is answered.

Three things the spec's tests needed beyond `answer`:

- `forgetWorker` now abandons the forgotten Worker's bound and held assignments, not only a reserved one. A question's binding stays "running", so its assignment stayed "assigned" and no later fixer could start at that head, even on a press.
- Self-review waits while a kept answer stands and a fix is owed (`isFixTaken` in `prs/policy.ts`). Otherwise it started at once with fixing off, and its settlement cleared the answer.
- A reviewer's brief now carries a non-person instruction (`startReviewer` in `prs/lanes.ts`), so the next reviewer hears a kept answer.

An open question whose Worker was already forgotten, for example by an earlier `say`, is treated the same as a gone one. It used to count as a press, which started a Worker past the switch and dropped the question's text. Words already waiting are kept ahead of the answer.

## Other paths checked

| Path | Finding |
| --- | --- |
| `tell` | Station words to a lane's Worker (Backlog's "Open the pull request."), not Brian's words to an asker. Unchanged. |
| `tellContinuation` | "Push it." to a held fix; it needs a current held binding. Unchanged. |
| `send` (`prs/store.ts`) | Goes through `say` or `press`, and both already handle a gone Worker. When a fix is owed, the press clears the question and starts a new fixer: Brian's own words, on his press. Unchanged. |
| `push` option | Reaches `answer` when the station cannot push, so it gets the fix. On an ADR, the approval names the gone session, so the next fixer's push needs a new approval. That fails safe. |
| `approve`, `request-changes`, `mark-ready`, `convert-to-draft` options | The station does the work and closes the question; nothing is relayed. Unchanged. |
| `guided` option | Starts a new cheap session from the fixer's checkout; nothing is relayed to the asker. Unchanged. |
| Fresh fixer option | Already forgets the fixer and tolerates it being gone. Unchanged. |
| Backlog `answer` | The same `answer` as PRs, so it gets the fix. |
| `press` with words, reopened relay | `press` retries through `WorkerGone`. `how.reopen.relay` (Backlog's spec press) is not a question's answer path. Unchanged. |
| Workers' shared asks | The answer is recorded before delivery. A failed delivery says it is recorded and can be retried, and nothing is lost. There is no lane and no next Worker to keep it for. Unchanged. |

## Comments

- Landed in the commit that adds this ticket.
- Still open: a `say` after a kept answer replaces it, as `say` replaces any waiting words today. When no fix is owed, self-review can still run and clear a kept answer on settling. A kept answer doesn't make a fix owed, so with nothing else owed it waits for a press of Fix.
