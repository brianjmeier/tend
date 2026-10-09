# Independent lab and Prolog review — 2026-10-03

Reviewer: separate read-only Opus agent. Verdict: request changes. This pass was static; no tests or process probes were run because other agents' lab roots were active. Production fixes require reproduced failures and launcher-level regressions.

## Findings

1. **Vite child can outlive failed startup.** `launchVite` spawns a child but rejects on readiness timeout without killing/joining it. The caller stores its handle only after the function returns, so outer cleanup cannot reach it. Review anchors: `tooling/verification/rules-engine-lab.ts:53–72,151,164–166`.
2. **Restart/stop can fail to join the replacement daemon.** Restart checks `stopping` before awaiting `spawnDaemon`; stop during that await joins the old daemon reference. Restart can return without joining the replacement, and `stopped.json` can precede its eventual supervisor drain. Review anchors: the same file, `:101–106,130–135`.

Required outcome: ownership is retained immediately at spawn; every readiness failure and concurrent stop path joins the exact owned child before declaring stopped. No stock terminal namespace or unrelated process cleanup.

## Verification surface

The existing lab acceptance tests prove copying, factory loads and Git refs, not launcher failure/concurrency cleanup. Startup proves responsive real HTML, Vite client, daemon health and draws; actual TendApp execution is separately established by the recorded browser run, not by HTML alone.

No additional confirmed Prolog defect was found. The review checked fixed goals, encoded data atoms, bounded input/output, independent timeout kill/join, isolated pinned runtime and absence from station ticks/views. The lead separately reran the real SWI tests and CLI: 8 pass, 44 assertions; `why` and `alternatives` returned captured policy evidence.

The review also checked `docs/rebuild-plan.md` and decisions D08, D09 and D23. Offline Prolog and private source-matched composition fit the contract; the cleanup findings contradict exact owned-resource teardown and remain delivery blockers until repaired and re-reviewed.
