# Four-provider model catalog integration — 2026-09-28

This candidate is on `codex/model-catalog-four-provider`, based on main after the reviewed legacy Worker replay fix. It is **not installed** and does not include Day PR #439.

## Checked

- New Worker and existing chat use one searchable provider/model menu. A row chooses the exact value in one click; legacy models have a separate section. Qualified LiteLLM routes and known input/output prices remain visible. Bare Codex and Claude aliases print their program name below the model while retaining the exact ID for search and accessibility.
- The catalogued `stations.models` read can serve a program before any Worker exists. Managed Codex, OpenCode and Claude discovery belongs to the station activation, refreshes no more than hourly per activation, and supplies cached rows to UI reads. Discovery does not send a prompt or create a Worker conversation. A selected model is still checked at admission/launch.
- The combined Worker/model slice passed 842 tests across 73 files after rebasing on main; type, dependency, and runtime ownership checks passed. The packaged/local gate passed 169 tests, failed 0 and skipped 11. The earlier broad suite passed 9,674 tests with four tool-list expectation failures introduced by the new SDK read; those four assertions were updated and their 131 affected tests passed. A second full broad run was not made.
- The isolated preview build at `/private/tmp/tend-preview-eKP0oK` passed strict signature verification and its packaged daemon started and drained in a private state directory. Its bundle identifier is `dev.tend.qa.6d647e4e`; the preview has **not been launched** while Brian uses installed alpha.53. It was built before main's external-link log redaction commit `ed40f54d7`; rebuild from the final reviewed head for exact-head native QA.
- One-time real CLI probes before this final integration returned 7 Codex and 133 OpenCode model rows with no Worker. A signed-in Claude no-prompt initialization returned offered aliases without a conversation; those aliases are not a claim of entitlement. These probes were not repeated against the final native preview.
- A read-only dev-brian audit observed the hourly LiteLLM attempt and sanitized cache refresh automatically at 18:29:40 UTC. The fresh v2 cache holds 33 valid chat routes with complete input/output prices and model facts: all 32 Pi static routes plus `openai/global/gpt-6-sol`; no duplicates or invalid rows. The audit made no credential call or GET because the managed watcher had just done so. `publicLiteLLMModels` refuses a partial `/models` or `/model/info` response before publishing a fresh cache, but raw endpoint responses were not captured independently.

## Remaining QA before merging or installing

- Open the exact isolated preview through `tooling/verification/desktop-preview.ts start` when desktop UI testing will not interrupt Brian's work. Verify zero-session provider tabs, search, legacy section, route/price labels, one-click selection and draft persistence, then use the harness's owned cleanup.
- In the native preview, verify that the 33 fresh Pi routes (including the extra Sol route) are offered from the cache before a Worker exists. The hourly watcher is observed; test a later model addition only when one is actually available, respecting the hourly request bound and never copying the credential to Tend or the Mac.
- Integrate the other session's updated Day PR only after its outstanding acceptance items and exact-head QA are complete. Run its QA plan and combined Worker/Day desktop and mobile checks before a later install.

An open menu stops cache polling after its finite 19-second cold-discovery window; revisiting the tab observes a later hourly refresh. Claude safe mode may run managed policy hooks, and the discovered aliases are not an entitlement check.
