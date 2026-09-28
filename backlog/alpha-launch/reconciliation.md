# Backlog reconciliation receipt

Candidate assembled 2026-09-27 from main `2862653fe` and planning branch
`242d0cac4` in an isolated checkout, then rebased onto parent main
`9631e7b0b`. Only `backlog/**` changes. Main's completed
ticket proof and later comments take precedence over older planning labels;
distinct planning comments and evidence are carried into the canonical files.
The proposed product choices are in [choices for Brian](choices-for-brian.md).

| Earlier subject/path | Canonical ticket | Disposition |
| --- | --- | --- |
| Main committed-mail CS-16 | [CS-23](../core-stability/issues/23-committed-mail-stranded-across-restart.md) | Renamed; hosted-transfer [CS-16](../core-stability/issues/16-hosted-transfer-refused-once-per-change.md) keeps its ID. |
| Main Inbox/action-failure HR-03 | [HR-03](../human-requests/issues/03-failures-where-they-happen.md) | Current no-Inbox scope from planning branch; the earlier ticket is quoted as history. |
| Main Inbox/life-marks SDK-04 | [SDK-04](../sdk-generality/issues/04-life-marks.md) | Current life-marks scope from planning branch; the earlier ticket is quoted as history. |
| Planning switch-list ST-21 | [ST-27](../stations/issues/27-stations-list-refusal.md) | Absorbed into main's completed decoder/refusal proof; main inference-key [ST-21](../stations/issues/21-inference-key-as-credential.md) keeps its ID. |
| Planning captured-source WC-13 | [WC-18](../workers-collaboration/issues/18-captured-source-settings-ambiguous.md) | Absorbed into main's ready-for-human ticket; completed delegate-replay [WC-13](../workers-collaboration/issues/13-delegate-request-replay-starts-a-second-worker.md) keeps its ID. |
| Planning agent-authored-send WC-14 | [WC-19](../workers-collaboration/issues/19-in-action-send-authored-as-the-agent.md) | Renamed; main PRS-environment WC-14 keeps its ID. |
| Planning replacement-review WC-15 | [WC-20](../workers-collaboration/issues/20-review-commits-from-the-change-entry.md) | Renamed; main gcloud-credentials WC-15 keeps its ID. |

Eight main-only issue files that planning had deleted were retained. Later
planning comments were appended to shared tickets as labelled historical
notes; the 2026-09-23 first-run failure screenshots remain linked from the
completed LD-09. References to historical logs and `.scratch` study files
that were never committed remain descriptive text, rather than broken links
or invented evidence.

Validation of the landed reconciliation: 288 issue files, 288 distinct `ID:` headers,
288 unique issue rows in `backlog/README.md`, every issue linked from its
feature spec where one exists (`releases/` has README-only tickets), 288
inventory rows matching canonical path/ID/title/status,
and no unresolved local Markdown links. `git diff --check` passes. Statuses
beginning `done` or `wontfix` map to `closed`; the planning branch's reopened
WB-02 remains open. The alpha inventory keeps the two source statuses and a
separate `reconciled_status` column.

Independent review rejected stale cross-ID references in the first candidate;
the corrected docs-only result landed on main as `4eb393bb6`. AL-08 is done.
This receipt does not authorize an installed-state change or action on held
PR #395.
