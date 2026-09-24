# BD-05 exact-code-head drag proof after cache retirement

Code head: `a7a6f28b790f4fa70551683719f66dd5c1a4ecbd` on the replay of #312 onto `main@a47961a76100bf516b9c3ae811d347af1a6173cf`. This folder is an evidence-only follow-up commit.

`bun tooling/visual/board-proof.mjs --scenario drag-cost --prod` passed on desktop. The 96-shape 40-move drag had 8.2 ms p95 event-to-paint; the 384-shape drag also had 8.2 ms p95. Both had zero long tasks during moves. The 384-shape release had one 77 ms long task, outside BD-05's move interval and tracked separately by BD-59. [The run log](run.log), [facts](desk.facts.json), and [video](desk.webm) record the capture.

The host load averages were 83.9 before and 85.0 after the run, as recorded in [host-before.log](host-before.log) and [host-after.log](host-after.log). The measured move targets passed on this busy host. The ticket's literal idle-machine condition remains open and must be measured separately before BD-05 is marked done.

The cache-retirement churn test failed before its implementation and passed afterward. At the code head, 177 focused tests, full types/dependency checks, and desktop/mobile web builds passed. The UI shard reported 2080 pass and two mobile-release failures already reproduced on its exact main parent; a core shard had one unrelated phone gateway ready-state failure that passed in isolation with unchanged source.
