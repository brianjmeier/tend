# Public local replacement through contexts.load

Status: public local replacement and preflight integration independently reviewed and verified on the merged internal rejection prerequisite.

## Scope and contract

The existing request union is unchanged: `{ requestId, source: { machine: "local", directory }, destinationName, operation: { kind: "replace", expectedContextId, expectedSourceDigest } }`. The expected digest identifies canonical source bytes, not an activation fingerprint or the new captured source. The existing catalogue stays user/context-only; an agent reaches it through an authored action.

The service now passes the existing replacement hosting capability into journals, calls `replace`/`resumeReplace`, projects the same receipt shape, and restores exactly `[admission.input.operation.kind]` authority. Existing create admissions remain valid. Retry comparison includes the complete normalized operation, including both expected-old fields. Malformed/missing fields and known semantic expectation mismatches refuse before source capture or admission. Unadmitted request IDs can be corrected; admitted requests retain their complete binding. Completed receipts replay historical facts even after a later replacement or removal of the original authoring directory.

There is no new public verb, route, input, receipt schema, or inventory. The public service uses the independently reviewed internal preflight/rejection prerequisite; the journal remains the durable source/result owner. One active load, global count/byte limits, context request ownership, user recovery, and activation lease checks remain shared with creation. Admitted work outlives its originating activation; a real authored self-replacement test returns the receipt and then observes its old handle refusing a write.

## Verification

Initial replacement/no-op/replay tests failed against the create-only service. Catalogue and missing-expectation checks also reproduced their validation gaps. The initial frozen slice passed all 66 load/catalogue tests with 238 assertions using `/opt/homebrew/Cellar/bun/1.3.5/bin/bun`. Core type checking passed. The final preflight integration adds seven behavior tests; its focused verification is recorded below.

The full scoped run covers existing local creation plus usable replacement, controller/inode preservation for an identical no-op, old ID/digest and controller/view refusal preserving the old source/action, intent/exchange/completion restart boundaries, physical pin-directory write failure and repair, historical receipt replay after ID-changing replacement, same-request binding across restart, mixed create/replace capacity and concurrency, authored self-replacement, cross-context refusal/user recovery, and real user RPC retry with the same invocation ID. Direct agent RPC remains refused.

The first sandboxed full run passed 63 tests and hit three EPERM Unix-socket listen failures. Repeating the identical suite with local socket access passed all 66; failures were not skipped or weakened. Logs:

- `/private/tmp/tend-public-local-replacement-red.log`
- `/private/tmp/tend-public-local-replacement-validation-red.log`
- `/private/tmp/tend-public-local-replacement-vertical.log`
- `/private/tmp/tend-public-local-replacement-full-focused-sockets.log`
- `/private/tmp/tend-public-local-replacement-types.log`

Preflight integration logs use `/private/tmp/tend-public-replacement-preflight-`: `red.log`, `green.log`, `races.log`, `full.log`, and `types.log`. Final scoped verification passed all 73 load/catalogue tests with 307 assertions, including real Unix-socket RPC retries. Core type checking passed.

No module mocks, spies, or global test substitutions were introduced. Recovery tests use real compilation/hosting and existing journal write seams or actual temporary filesystem failures. This is not physical power-loss proof.

## Admission and terminal refusal

The [internal rejection prerequisite](2026-09-05-replacement-rejection-prerequisite.md) resolves the earlier availability defect. Fresh replacement requests run hosting preflight before capture or request storage. Replays bypass preflight and resolve their immutable journal admission. A rejected, unadmitted request has no binding to retain; the caller may correct its inputs under the same ID.

Injected capture tests initially reproduced source access before semantic refusal. The corrected tests show zero capture calls, unchanged admission inventory, and an available destination reservation for wrong old ID or digest. Corrected requests succeed in the same process and after restart. A lease that retires during preflight also refuses before capture/admission.

A competing declaration injected after successful preflight exercises the later authoritative hosting check. The public call returns an ordinary terminal error only after the journal retains rejection and releases custody. Same-request replay bypasses preflight and capture; changed admitted input refuses. Corrected new requests succeed both in-process and after restart. Historical rejection and successful receipts replay after the authoring directory is removed, even when their old expectations no longer match the current canonical source. Unknown or possibly effectful publication outcomes retain the existing pending recovery behavior.

## Remaining CB-02 boundaries

Remote source, SSH execution, coordinated multi-file authoring snapshots, physical client workflows, and move/spawn continuation are not established here. Displaced source retention, missing-tree repair, and cross-build migration remain the existing internal recovery boundaries. CB-02 stays open. The public service changes do not establish renderer mounting/readiness.

## Final isolated candidate

The eight-path candidate was assembled on merged main `482ea1fa`. Files with matching original hashes were copied exactly; the SDK and three documentation files received only their reviewed incremental patches, preserving other merged content. Independent Astra Medium review cleared both the implementation and exact assembly. The single bounded cleanup pass found no substantive simplification; the approved backend-tooling fallback was used while Claude was unavailable.

The isolated load/catalogue run passed **73 tests, 307 assertions, zero failures** in 54.34 seconds. All three TypeScript projects, 310 dependency boundaries, and desktop/mobile/sidecar builds pass. Final plain Bun 1.3.5 suite: **3,341 pass, 68 opt-in skips, zero failures**, 16,420 assertions across 268 files (740.80 seconds). The separate enabled acceptance run passes **40 tests, 335 assertions, zero failures** in 79.73 seconds. Logs: `/private/tmp/tend-public-replacement-candidate-focused.log`, `/private/tmp/tend-public-replacement-candidate-full-tests.log`, and `/private/tmp/tend-public-replacement-candidate-enabled.log`. These execution results do not close the broader boundaries above.
