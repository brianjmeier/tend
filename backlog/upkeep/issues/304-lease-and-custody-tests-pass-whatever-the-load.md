# UPK-304 — The lease and custody tests that spawn real processes pass whatever the machine load, so a busy Mac never blocks a release

ID: UPK-304
Status: done
Type: bug
Created: 2026-10-30
Project: upkeep

## Why

R-420 (report 249). alpha.209 was not published: the release gate failed on three tests in `tests/acceptance/private-fixture-lifecycle.test.ts` ("controller crash leaves the root retained…", "the unchanged original Pi releases its lease synchronously on stdin EOF", "missing matching release refuses cleanup and retains custody"), each at about 15 s. The report also named `apps/daemon/src/conversations/agent-availability.test.ts`; that was log interleaving, the EOF test lives in the lifecycle file. Run alone they failed or passed at random at every commit tried while the Mac sat at load average 20–42.

The fixture's lease windows were wall-clock constants: the owner granted 3000 ms from creation (`private-fixture-lease-owner.ts`), the client gave each request 1000 ms (`private-fixture-lease.ts`), the supervisor proved release within 3000 ms (`private-process.ts` `joinFixture`) and the cooperative guardian escalated after 5000 ms. Under load a participant's cold start with the preload overran the grant, its first ack was refused as expired, it self-stopped, and the supervisor waited out its 15 s admission bound. The tests measured how long the machine took, not release on EOF or custody on a missing release.

## What

- `FixtureLeaseTiming` (`grantMs`, `renewEveryMs`, `requestMs`, `releaseProofMs`) is required by the lease client, the lease owner and the controlled-fixture process mode. The supervisor passes it to children through admission (`TEND_FIXTURE_LEASE_TIMING`, read by the preload) and the release proof to the guardian as its cooperative grace (`TEND_PRIVATE_TERMINAL_GRACE_MS`; ordinary mode keeps 5000 ms).
- `labLeaseTiming` keeps today's values for the rules-engine lab. `patientLeaseTiming` grants 600 s with 60 s hang guards for real-process tests: "release before expiry" now releases far before an expiry the test sets.
- The supervisor's admission guard is 60 s. The lifecycle test's waits default to 60 s on the watched event, and its tests time out at 120 s. The missing-release test keeps a 1 s release proof, whose refusal is the behaviour under test whatever the load.
- The guardian-crash sentinel exits when the test closes its stdin, not after 8 s.

Tests: `private-fixture-lease.test.ts`, `private-fixture-lease-owner.test.ts` and `private-process-guardian-control.test.ts` prove the injected timing on a test clock. The lifecycle file ran 20 times in a row under 32 core burners with 0 failures. Skipping the participants' release write fails the release tests, and accepting cleanup without a matching release fails the custody test.

## Comments

- Landed in the commit that carries this ticket (R-420 · UPK-304).
