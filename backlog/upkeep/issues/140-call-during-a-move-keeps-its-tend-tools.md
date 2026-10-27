# UPK-140 — A tool call that arrives while its session is moving keeps its Tend tools

ID: UPK-140
Status: done
Type: bug
Created: 2026-10-27
Project: upkeep

## Why

R-220 (report 116). Session sess-d11a3b85-d9d9 (THE-6423 "Babysit PR #4106 through merge") runs on the devbox. Its `tools` reads were refused 80 times from 20 to 27 Oct with "registered in station "workers", not "prs"". The spec guessed that a launch path minted a credential for the wrong station. The evidence says otherwise. The devbox record has `movedFrom: ["prs"]`, and the devbox log shows refusals in both directions (issuer "prs" while held in "workers", and issuer "workers" while held in "prs"). So the session moves between the two stations over PR hand-offs, and a credential never names the wrong station: `resolveAgent` reads the station from the record that holds the token.

The refusal was a race. `ensureAgentCapabilities` resolved the issuer with `holderFor` before it queued behind the session's grant transition. A move that had already started (its grant revocation re-reads the tool list) then committed, and `evaluateAgentCapabilities` refused the issuer it had resolved too early. The refused list was the last one the agent saw. R-214's `movedFrom` mapping never ran, because it ran before the move landed, and the log wrongly said "never moved from … restart it".

## What

- `ensureAgentCapabilities` declares through `declareAfterMoves`: when the declaration finds the session in another station and `holderFor` now resolves the caller to a different holder, it declares once more with that holder. A station the session never moved from is still refused, logged once.
- `admitGrantedCall` and `checkGrantedCall` resolve their issuer after the declaration, so their grant lookup uses the station the move landed in.
- No launch path had to change: every local and conversation credential resolves to the station holding the session's record. Item 1 of the spec needed nothing, and `movedFrom` already covers item 2's hand-off relation.

## Comments

- Tests: `session-host.test.ts`: a call made during a move, in either direction, declares with the station the move lands in and logs nothing; a granted call checked during a move resolves against the destination. R-214's move tests and the unrelated-station refusal still pass.
- The existing devbox session needs no restart once the devbox runs this build. Its record already has `movedFrom: ["prs"]`, so its next tools read declares under "workers". Its last tool list may be the refused one until something prompts a re-read, for example its next turn or a grant change.
- Size: install. No station code changed.
- Commit: `fix(sessions): a tool call that arrives mid-move declares with the station the move lands in`.
