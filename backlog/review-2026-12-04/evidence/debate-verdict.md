# Debate verdict (judge: the session lead, standing in for the owner)

Inputs: architecture-candidates.md, debate-advocate.md, debate-skeptic.md (with rebuttal).

| # | Candidate | Verdict | Why |
|---|---|---|---|
| 2 | Caller guards once, in `openTend` | IMPLEMENT (first) | Both sides agree. Duplicated + dead guards in both Host adapters; real drift found (fake garden answers `pushed`/sha to a supervisor or toolkit caller; the daemon refuses). Guards go exactly where each host call sits today (after spelling/result/empty-keep checks). Add a contract case "a supervisor's push is refused" run on both daemon and fake. |
| 1 | One call pipeline | IMPLEMENT ONLY the narrowed tool-run step (`settleTool`), as a second landing after #2 is green | Full pipeline fails the deletion test (6+ ports, deliberate differences). The run step (decode, deadline, throw→unreachable, optional abort/crash report) is the same meaning in two places and already drifted once (815ed20). Stop condition: if any test changes its answer (microtask order, ManualClock timers, crash suppression), revert and file a ticket. |
| 5 | Indexed roster view memoised per pulse | TICKET | Owner ruled "measure first" (FD-R552/553, AFTER-282). Stale-memo correctness risk; local-vs-shown classification is a product change. |
| 6 | Serial / keyed single-flight primitive | TICKET (owner question) | Effect vs plain TS is the owner's call (effect-runtime spec assigns queues to Effect). |
| 7 | "Continue" decided once | TICKET | Wire change; render-layer plan owns presses; the two sources may differ on purpose. |
| 3 | Roster store | TICKET only if a persistence bug appears | Evidence partly misread (`end` keeps parts for restore on purpose). |
| 4 | Home module | DROP | Claimed import cycle is false. |
| 8 | Shrink `Tendies` | DROP as a change | Roadmap, reached through the others. |
| – | Unknown-call suggestion drift (daemon suggests from role tools, fake from all calls) | TICKET (AFTER-266 family) | Contract-test material. |
