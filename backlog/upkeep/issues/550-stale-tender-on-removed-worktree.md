# UPK-550 — A pull request still looks held after a worktree disappears

ID: UPK-550
Status: needs-info
Type: bug
Created: 2026-12-14
Project: upkeep
Priority: P2

## Why

On 0.1.78, a pull request still showed a tender after its worktree disappeared. If that Tendy had ended, a stale claim could prevent another Tendy from taking the work.

## Missing fact

Was the tender still on the roster, ended by the person, or ended by another Tendy? Which read or refusal still showed it holding the pull request? A live Tendy can tend several pull requests without a worktree on each branch.

## How it is proved

Replay that removal and check who `pr.tender` names and whether another Tendy can take the work. An ended Tendy cannot hold it. Preserve a live tender’s claim and the rule that ending a tender by hand leaves the work alone.

## Reports

Devbox, 1 filing. Last revision, report key prefix and build

- 184 `4bf39cc6b939` (0.1.78)

## Comments

14 December 2026. Tracked separately from the Database lane's UPK-549. Nobody holds it yet.
