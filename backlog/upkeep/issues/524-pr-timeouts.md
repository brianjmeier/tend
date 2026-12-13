# UPK-524 — A large pull request does not stall every Fixer look

ID: UPK-524
Status: ready-for-agent
Type: bug
Created: 2026-12-13
Project: upkeep
Priority: P0

## Why

Reads, judging, logs, replies and leaving timed out. One reply had partly posted. On 0.1.76 the listener still exceeded its budget when a direct read worked.

## How it is proved

Bound repeated work within a look. Exercise long histories and several tended pulls, preserve order and avoid replaying writes. A slow read must not turn into a false success.

## Reports

Devbox, 19 filings. Last revision and report key prefix for each group

- 4 `df40785f1238`
- 29 `228996b016ad`
- 31 `8cfa55ef5b3a` × 2
- 32 `d7d94182e5da`
- 43 `3e88c12150f1`
- 47 `6c767b7b7b01`
- 65 `2c333e25cc0e`
- 68 `41d0be9c1709` × 9
- 128 `0eafbd8226e5`
- 146 `50253dfb18fe`

## Comments

13 December 2026, on `codex/upkeep-reports-dec13`. Pull and bot review reads have time limits. The Fixer resumes at the first pull it had no time to start and retains active findings beyond its history limit. Logs use a head-only query. Batch replies keep the URLs already posted and distinguish unanswered items from unsent ones. Controlled tests cover an interrupted comparison, a terminal failure after a post and 201 active findings across repeated checks.

Proof in `roles/fixer/index.test.ts`, `toolkits/pr/index.test.ts`, `toolkits/pr/writes.test.ts`.
