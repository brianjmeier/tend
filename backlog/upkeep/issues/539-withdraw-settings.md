# UPK-539 — A proposer can withdraw its own pending settings

ID: UPK-539
Status: done
Landed: 70ae9c06c1
Type: feature
Created: 2026-12-13
Project: upkeep
Priority: P2

## Why

A superseded settings proposal stayed on the person’s card. The proposer had no way to take it back.

## How it is proved

Withdraw only the caller’s waiting set without applying it or dropping other proposals. Test a stale answer and absence of a waiting set.

## Reports

Devbox, 1 filing. Last revision and report key prefix for each group

- 20 `51a68e485085`

## Comments

13 December 2026. settings.withdraw takes back the proposing Gardener’s own set. A replacement gets a new ask version even when its text is identical. A stale press cannot save a different secret under the same label. The proposal refresh runs after the write queue is released. Tests cover simultaneous answers, other proposals remaining on the card and an empty withdrawal.

Proof in `apps/daemon/src/settings/change.test.ts`, `apps/daemon/src/compose-gardens.test.ts`.
