# Day scoped design QA

Approved for the four captured changes: UI-01 Goal draft actions, IA-02 General persistence scope, VIA-18 refusal placement and VIA-19 settled summary placement. No blanket Day all-flow pass is implied.

| Change | Inspected result | Evidence boundary |
| --- | --- | --- |
| UI-01 | Desktop Add/Save/Cancel are explicit. Phone draft field occupies its own full-width row with usable actions below. Refusal retains words/repository; newer draft remains after older success. | Parent measured field 326×44 and actions 44px. Extra after-state Goal comes from real duplicate-activation proof. `day-goal-durable.json` confirms exactly one accepted Goal. |
| IA-02 | Configure General narrows Save/Cancel scope. Desktop explanation and immediate heading now align with the centered card. Normalized phone settings pair shows scope explanation before immediate controls; the separate General modal shows its renamed title. | Detailed scope paragraph is not visible inside the phone modal. `day-settings-scope-durable.json` confirms separate calendar persistence and unchanged General file after dirty Cancel. Held permission/meeting behavior remains partial. |
| VIA-18 | Refusal moved from below 30 Later rows to its initiating row on desktop/phone. Closing Later retains a task-named error. | Parent reports one actual alert on reopen; reviewer inspected screenshots, not live CUA. Scheduling policy is unchanged and outside this visual approval. |
| VIA-19 | At 17:20 the settled summary is outside the time rail, clear of the now-line on desktop/phone. Phone shelf uses full content width and keeps text/actions legible. | Parent measures left 8px, margin 0, width 374px and reports no work dispatched from rendering. Pending and external workflows are outside these images. |

Final captures use the corrected complete CSS source inventory. Earlier incomplete-host margin/input observations are withdrawn as product defects. Current IA-02 immediate-phone comparison replaces the earlier mismatched scroll/tooltip capture.

Inspected pairs live in `evidence/`: `before/after-ui01-{desktop,phone}`, `before/after-ui01-edit-{desktop,phone}`, `before/after-ia02-general-{desktop,phone}`, `before/after-ia02-immediate-phone`, `before/after-via18-row-{desktop,phone}`, and `before/after-via19-settled-{desktop,phone}`. Additional inspected images cover Goal refusal/newer draft, prior bottom-of-list refusal, and closed Later feedback. Full reasoning is in `day-wave-review.json`.

Verification: meaningful deferred tests were source-reviewed. Parent reports 170 passing tests, 603 assertions, no failures, and prior all-typechecks passing. Root owns the final class-only source check before commit; this reviewer did not rerun tests or drive UI automation.

General nondefault prefill and General Save remain unproven. [SSC-01](../../station-settings-cache/issues/01-preserve-values-after-source-replacement.md) remains a separate deferred daemon StationHost admission/public-settings-metadata defect. Ordinary owner restart restores file values for QA but does not fix the product defect. Canonical settings navigation and atomic multi-section Save remain deferred.

Changed review paths: `day-wave-review.json` and `day-design-qa.md`. No application files changed by this reviewer. No remaining blocker was found within the four scoped changes.
