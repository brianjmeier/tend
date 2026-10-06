# Autonomous isolated design pass — October 4, 2026

## Human authorization

Brian authorized working through all audit backlog autonomously, quick wins first, using Astra insights and parallel pro/adversarial agents. Difficult problems and rearchitecture may be deferred with reasons. After completing this bounded audit pass, start Tendy. Do not wait for human answers; record open questions and choose reversible defaults. Build/run only isolated state and stations from another directory. Never run or alter the main build/setup.

Brian also requested rebasing to latest main first. Fetched origin/main and rebased successfully onto `836612c88dd7561db03823601bfe87d507d0b60a`. The preserved backlog commit is now `d725297c4`.

## Goals and owners

| Owner | Goal | Owned outputs |
| --- | --- | --- |
| Root | Complete32 finding dispositions, choose quick wins, coordinate implementation and all UI captures, integrate tests and durable visual decision records, then Tendy | execution/goals.md, changes.json, decisions.md, build_review.py,index.html; integration and evidence |
| Astra design advocate | Source-check every finding against current main; argue for useful small changes, specify state comparisons | execution/advocate-triage.json |
| Astra adversarial reviewer | Challenge misleading state/authority, architecture shortcuts and stale findings; identify safer alternatives | execution/adversarial-triage.json |
| Isolated QA worker | Prepare real owned daemon/station/state and seeded production view fixtures; prove isolation and cleanup | tooling/verification/ui-audit/, execution/isolation-plan.* |
| Frontend implementer (Astra after recorded Fable auth failure) | Implement assigned slices after before evidence, plus meaningful tests | Only root-assigned app/kit/example source and associated tests per wave |

All workers preserve one another's edits. At most four Codex agents are active, plus a bounded Fable availability probe (completed); avoid parallel native builds/browser processes that repeat the previous memory problem. Root owns the computer-use session. No provider sessions or external actions are needed for fixtures.

## Definition of this pass being done

Every finding receives one of: verified already addressed, implemented and verified quick win, bounded prototype/exploration verified, or explicitly deferred difficult/rearchitecture item with reason, owner, evidence and a follow-up question. An audited claim is never silently upgraded to a successful task proof.

Every changed screen/state has matching current before/after captures at the same dimensions, a plain description of what changed and why, source/test references and remaining limits. Relevant actual daemon outcomes are independently read. Targeted tests and required style/type/dependency checks pass. Test gaps remain explicit; responsive screenshots do not prove a native keyboard or window.

The original all-flows coverage remains a separate truth: unexercised native/external branches are documented honestly instead of claiming this quick-win pass exhaustively tested them. The UIA tickets will be updated to reflect Brian's new autonomous authorization and any deferred scope.

Then Tendy resumes in the same isolated manner, starting with an authored station/display-name/presence slice that fits the law; larger coordination semantics remain outside core. No push, publish, dependency installation or daily-driver access.
