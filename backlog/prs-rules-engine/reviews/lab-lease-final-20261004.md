# Independent cooperative lease review — 2026-10-04

The lead preserved the separate read-only reviewer's actual reports. Source review is not an executed test run.

## Scoped implementation review

No confirmed finding in reviewed lease client/owner, admission, guardian or materializer code. No unplanned terminal behavior found. Normal conversation children remain under the daemon owner; the cooperative lease applies only to allowlisted terminal fixtures. The reviewer inspected clock-bound tests, real Pi/heartbeat/grandchild cases and G3 artifacts, but did not run them.

`lease-g3-clean-03/stopped.json` records daemon exit 0, joined private owner and removed endpoints. Its preflight/node-source evidence follows the later owner edits and workflow survived restart. This is distinct from the earlier failed `lease-g3-final-01` stop.

Detached/unregistered/blocked descendants, native attachment and remote hosts remain unproved. The approved scoped plan and Astra follow-up align with the implementation; no glossary change is needed.

## Whole-run follow-up

**Request changes for branch delivery.** Run 05 is red: core 3,685 pass / 7 fail; other shards passed. Six cases time out at supervisor socket publication. Startup ignores child stdout/stderr, so current logs do not establish whether startup stalled or refused. The seventh test missed its five-second natural-release setup deadline; a populated release file observed afterward could have been written during failure cleanup and does not prove timely release.

No evidence of shared-terminal or installed-app access was found in these failures. The retained fixture uses a private 98-character control-socket path. No broad cleanup or process signals were performed by the reviewer.

Require a diagnosed repair and complete passing whole-run/gate reruns. Do not extend deadlines without cause or classify failures as pre-existing. The old failed root and any unresolved supervisor authority remain retained, not silently marked cleaned.

## Historical controller recovery limitation

A further read-only review of the old `lease-g3-final-01` control source found only `restart` and `stop`. Restart returns under the stopping guard; stop reuses its already rejected memoized promise. No authenticated operation closes the control server independently, so neither operation can release this running old controller's last event-loop resource. Future source changes cannot hot-load it. The reviewer used no credential/control call, PID signal or filesystem cleanup. On-disk socket/record presence alone proves neither current live custody nor cleanup.

## Later source repair approvals

The independent reviewer closed the startup/readiness and ordinary PATH-admission findings. Controlled launches remain absolute/allowlisted, watch plus bounded read-only probes preserves the original deadlines, and failed acquisition retains its root.

The startup diagnostic now descriptor-validates the original private 0600 file and reads at most its last 4,096 bytes. Real >1 MiB and sparse >4 GiB logical-file regressions prove the tail/refusal/rollback path. Retained local logs are intentionally uncapped on disk, like daemon/Vite logs; this is not a claim of a file-retention cap. The reviewer withdrew the physical-retention policy finding and approved the bounded read repair, without rerunning tests.

Portable canonical Bun selection, copied fetch helper and PR-check projection align with their focused tests; no additional finding in that review. Broad run 06 closed startup/release failures and failed only the then-missing fetch-helper copy. That copy now has nine passing focused lab tests; whole final-source approval still requires the post-rebase run.

The one-off native helper's sanitized nine-case ledger/source hashes were independently reviewed and approved **for newly owned finite children only**. Wrong UID is an incorrect expected-UID control, not a foreign-user process. Historical leaf custody and effect permission remain separate.

Verdict: **scoped source/new-child proof approvals; no branch-wide green claim until final checks and historical-controller disposition**.
