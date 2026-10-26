# UPK-103 — One holder per PR: the PR lease, with every write fed

ID: UPK-103
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

Report R-159 (report 89), slice 1 of 4. Workers and the PR station trampled each other's PRs. #4058 is the example: a Worker was still pushing to its draft while the PR station rebased and requeued it, and each side took the other's head move for new work. Nothing said who held a PR, Safety's push limits were never set by any station, and no record said who moved a branch.

## What

- `lib/pr-leases.ts` keeps a lease `{pr, branch, project, holder, since, head, delegated, gates, pending}` per open PR of Brian's. The holder is a session or a station. A decision table picks the holder:
  1. handed to PRs → the station;
  2. a PR back in Workers (a draft with a Worker on its branch) → that Worker;
  3. a standing holder keeps it;
  4. a push to an unheld lease → the pusher;
  5. a Worker on the branch → that Worker;
  6. out of draft → the station;
  7. otherwise unheld.
  Archive or exit releases the lease: to no one while the PR is a draft, to the station once it isn't. "Release to the lock keeper" waits for slice 3.
- Pull Requests owns `~/.local/state/tend/leases/book.json` and reconciles it on every read. Workers are read from the Workers roster: slot, branch and checkout HEAD.
- Safety enforces the lease:
  - Any other session's push to a leased branch is refused, naming the holder and `actions.prs.askLease`.
  - While others hold leases, a push that does not name its branch plainly is refused: a bare `git push`, `HEAD` or `@` (a shell keeps its directory between calls, so the session's cwd may not be where git runs), quotes or variables, `--all`/`--mirror`/`--branches`, a `*` refspec, `-c alias.*`, non-built-in git subcommands, a subcommand that may run a push (`submodule foreach git push`, `send-pack`), and `env git push`.
  - Safety logs every push it allows to `leases/pushes.json`.
  - The old `push-limit` requests and `push-limits.json` are gone: no station ever sent one. The lease book is the only list.
  - The holder's other pushes are not limited, so stacked work still pushes. A lease is read as "only the holder pushes this branch", not "the holder pushes only this branch".
- The PRs station's own writes go through `leaseGuarded`: update-branch/rebase, the promotion stack's rebase, squash, set-draft/ready and auto-merge on/off.
  - With no lease or an unheld one, it takes the lease and writes.
  - With the verb delegated (`actions.prs.delegateLease`), it writes and tells the holder.
  - Otherwise it mails the holder what it would do and how to delegate, and writes nothing. The fix lane waits on `isLeasedHere`.
- Every write is fed to `leases/feed/<project>.jsonl` as `{pr, at, by, what, fromHead, toHead, newWork}`.
  - A head-moving station write is marked `pending` before it runs, so the next read attributes the move to it with `newWork: false`. The station never reads the head after a write.
  - A head move with no recorded writer is fed as `unattributed`. The holder gets one mail per head it didn't push.
  - `actions.prs.leases` shows the leases and the last 50 writes. That is what the herald reads, so a recorded rebase is not new work.
- New actions: `askLease` (granted when unheld, else the holder is asked), `releaseLease` and `delegateLease` (holder only), and `leases`.
- The `merge` action's lease and gate check comes with slice 2 (gates are locks).

## Comments

- Landed in the commit `feat(prs): one holder per PR — the PR lease, Safety enforcing it, every write fed`.
- Tests:
  - `lib/pr-leases.test.ts` (13): holder rows, feed, write rows, push refusal, codec.
  - `stations/prs/leases.test.ts` (8), in the prs testing world on #4058:
    - a held PR's rebase is mailed, not run;
    - after archive, the station rebases and feeds `prs rebase`, then `prs auto-merge on`;
    - an unattributed move is fed and mailed once, and the holder's own push is fed under its name;
    - a delegated rebase is told, and an undelegated auto-merge is asked for;
    - hand-off moves the lease, archive then ask grants it, and only the holder releases.
  - `stations/safety/tend.station.test.ts`: six lease tests, including pushes that name no branch and ones Safety cannot read.
  - `properties.test.ts`: the fidelity table gains `isLeasedHere: ["heldElsewhere"]` on the fix lane. The model holds leases still; the leases tests cover them.
- `lease-paths.ts` is split from `pr-leases.ts` so the visual harness bundle, which reaches `store.ts`, still has no Node builtins.
- Gates at load 23–46: `check-types`, `check-deps`, `check-station-rules`, the prs + lib + safety suites (2,154, after rebasing on 8fac44f; pantry-only commits since), and the repo-wide station-source list.
  - `properties.test.ts` "reading the PR's old base ref" times out at Bun's 5s default on a busy Mac, on the baseline too (4.4–6.7s against 5.3–6.7s mine). Its `beforeAll` exceeded 120s at load 46, also on the baseline.
- A commit security review flagged dropping the push-limit requests as a regression. Nothing was lost: no station ever set a limit, branch protection is still `pushAllowBranches` and the rules, and the spec asks for no second list. The same review found gaps in how unreadable pushes are read: `submodule foreach git push`, `--all`/`--mirror`/`*`/`-C`, then `cd elsewhere && git push origin HEAD`. All are fixed and tested here. Safety no longer reads the checkout's branch.
- Follow-up commit `fix(prs): lease actions are a session's own acts, and a push must name a plain branch`:
  - `ui-actions-agent-callable.test.ts` exempts `leases`, `askLease`, `releaseLease` and `delegateLease` from the PRs lead's presses. They are a session's own acts on its lease, not page presses. The first commit broke that test, and with it every sync.
  - A push destination that is not a plain branch name counts as unreadable: `heads/…`, `refs/…` after `refs/heads/`, empty, `..`, `@{`, `~` or `^`. This came from the push's security review.
- Follow-up commit `fix(prs): a write the holder or Brian asks for runs as theirs, and GitHub write tools count as pushes`:
  - Before it, the `rebase`, `squash`, `set-draft` and `auto-merge` actions reached the guard without a caller. A holder's own press was mailed back to it, and Brian's was refused.
  - Now the action names its actor, and the write table decides:
    - the holder's own ask runs as its own;
    - Brian's press runs and tells the holder ("because Brian pressed it");
    - another session's press is asked of the holder.
  - Safety treats a GitHub MCP tool that writes a branch (`push_files`, `create_or_update_file`, `delete_file`, `create_branch`, `update_ref`, `merge_pull_request`, `update_pull_request_branch`) as a push it cannot read.
- Follow-up commit `fix(prs): a press's actor is scoped to its own call chain`. The actor used to sit in a map keyed by PR, so a lane writing the same PR during Brian's press could borrow his authority. It now lives in an `AsyncLocalStorage` that `LeaseIo` injects (`actingAs`/`actor`, in `lease-io.ts`), so only the writes the press makes carry it.
- No daemon or protocol change: reload.
