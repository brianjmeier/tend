# UPK-528 — A Reviewer can refresh a moved head without submitting a dummy review

ID: UPK-528
Status: ready-for-agent
Type: bug
Created: 2026-12-13
Project: upkeep
Priority: P1

## Why

After new commits, naming the current head gave a refusal pointing at the previous commit. Naming an obsolete commit was the only way to refresh.

## How it is proved

Recheck the live head when the requested commit differs from the pin. Refresh the checkout and require a fresh read before posting. Reject arbitrary commits and retain the assignment check.

## Reports

Devbox, 2 filings. Last revision and report key prefix for each group

- 97 `ec7abe1f3102`
- 140 `508b8f1e17f5`

## Comments

13 December 2026, on `codex/upkeep-reports-dec13`. When an assigned Reviewer names the live head and its pin is older, the call moves the checkout and asks for a fresh read. It posts nothing on that call. Tests cover a subsequent post, an unrelated commit, the wrong pull and a fork.

Proof in `toolkits/pr/reviewing.test.ts`.
