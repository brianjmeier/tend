# Replacement rejection prerequisite

Status: internal implementation frozen for review. The public replacement snapshot remains separately frozen; fresh public preflight integration is not included.

## Decision

A proven refusal before publication is terminal. It must not retain a destination reservation indefinitely. Unknown hosting failures, a retained acceptance witness, exchanged recovery, or competing tree evidence remain pending and retain the existing recovery barrier.

Hosting supplies an internal `preflightReplacement` check of the live activation, canonical source digest, and local custody under its existing serialized admission. It creates no reservation or durable record. This capability is not yet invoked by the frozen public service.

Prepared replacement returns either its existing receipt or a typed rejection reason (`expected-context`, `expected-source`, or `ownership`). Only selected semantic checks can produce rejection, after confirming there is no prior acceptance witness and before entering no-op persistence, pin persistence, exchange, or runtime acceptance. Unknown exceptions keep their prior behavior. A matching historical witness keeps its existing replay/recovery semantics; a bad witness is never converted into rejection.

The journal checks the old canonical digest before acquiring a fresh reservation and repeats the check after reservation. A raced host refusal settles only after independent inspection proves the recorded pair remains unchanged. It writes a bounded `replacement-rejected` progress record before clearing uncertainty or releasing the reservation. That record binds the original admission and retains the private stage plus intent evidence when applicable. Captures and stages are not deleted, and rejected admissions still count toward existing limits.

Failed rejection persistence retains the original barrier until recovery. Failed release retains the live reservation handle for retry. Terminal replay never reacquires a reservation, recompiles, exchanges, or activates the rejected generation. Once release succeeds, hosting can resume its existing serialized local discovery for a destination whose old activation was suppressed during cold recovery. Failed discovery leaves the rejection terminal and the reservation released; retry resumes discovery without restoring custody.

No public verb, input, receipt, catalogue, or exception subclass was added. One separately recorded line in `context-load.ts` throws an ordinary error for the new internal terminal result so the working tree type-checks. The public snapshot itself remains unchanged. Its old-ID/digest test expectations still require the planned public integration update from pending to terminal errors.

## Verification

The initial wrong-ID and wrong-digest tests failed because both remained pending. After the fix, corrected requests succeed in the same process and after restart, while the rejected request replays its original terminal result. Tests also cover a competing declaration racing preflight, unchanged inode/source and absent acceptance witness, before/after rejection-write failures, release failure, held/failing discovery, malformed rejection records, a forged typed rejection after actual exchange, and accepted no-op witness recovery.

The complete journal/generation suites passed: 136 tests, 684 assertions, zero failures. Core type checking passed. After a small catch-placement cleanup, five focused classification/recovery tests passed again (31 assertions). The renamed same-process/restart race cases were rerun separately. Logs use the prefix `/private/tmp/tend-replacement-rejection-`: `red.log`, `initial-green.log`, `settlement.log`, `cold.log`, `races.log`, `full.log`, `final-classification.log`, `final-races.log`, and `types.log`.

## Remaining step

Independent internal review and cleanup precede fresh public preflight integration. That later step must prove semantic expectation mismatch refuses before source capture/admission and update the frozen public tests. The broader CB-02 boundaries remain unchanged.
