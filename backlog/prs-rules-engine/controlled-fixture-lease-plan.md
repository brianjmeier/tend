# Controlled fixture lifetime lease

Status: Astra follow-up found no remaining plan-level blockers; Main approves implementation under Brian's autonomous completion/testing/merge instruction. Actual bounded cooperative-fixture proof remains required. Replaces the unproved OS-job mode; its failed evidence stays retained. Scope is cooperative, explicitly allowlisted terminal fixtures, not universal arbitrary-process cleanup.

## Actual ownership boundaries

The required PR/Backlog/Day/Workers flows normally spawn `conversation` sessions. `session-host.ts` routes those to the daemon conversation owner, whose NDJSON child/process-group ledger owns them. They do not call `acceptanceTerminal`; their actual runs, restart and cleanup remain independent G3 evidence. A terminal lease must not be presented as their custody proof or replace that owned logic.

Terminal `launch` fixtures use the separate private supervisor/guardian. The existing receipt API prevents persisted-PID signals but cannot force a child to die after loss of both usable control and OS cleanup. Real passive and active OS-job attempts did not establish the promised exit condition. Remove that unproved mode and OS-job-only implementation/tests; retain all failed claims, plists and recovery records as evidence. Retire only jobs already proven owned, never infer authority from a PID/label.

## One cooperative lease, existing owner

Add controlled-fixture mode only at the lab composition root; keep ordinary acceptance mode clearly scoped. Reuse the existing authenticated supervisor socket and session/receipt bookkeeping, not a second guardian, process ledger or OS service.

- Before guardian spawn, issue immutable `{home, sessionId, receipt, token}` lease state for an exact allowlisted fixture program. Root/token/session/receipt must all match on renewal.
- Client logic takes required `now`, `timers`, `request`, `selfStop` ports. Before the fixture main loads, require a first authenticated acknowledgment. Renew on the same owned socket every 500 ms; denial, connection loss or no fresh acknowledgment within a 3,000 ms lease invokes self-stop once. Hung request is bounded. No ambient time or global test patching.
- Revocation is synchronous on stop and the retained guardian handle's actual exit. Delayed readiness/renewal after revoke is refused. Terminal admission waits for guardian-ready **and** the fixture's first matching lease acknowledgment; daemon-only restart does not revoke because the supervisor lives.
- Normal stop revokes first, then joins through existing owned handles. After guardian loss, never signal its old numeric group; known responsive fixture participants self-stop on revoked/lost lease. Controller loss makes renewal fail/expire. A dead controller cannot certify cleanup: retain the root; never fabricate completed teardown.
- Record known participants and authenticated release acknowledgment plus bounded read-only exit/progress evidence. An unknown survivor or missed release fails and retains custody. Do not claim that a blocked/malicious event loop, arbitrary fork/setsid or unregistered descendant will cooperate.

## Concrete protocol and timing

Astra identified admission, natural-release and timing gaps. Resolve them without changing original Pi bytes:

- Order: create pending session/lease and expected participant incarnations → spawn guardian → allow matching first renewal while admission is pending → acknowledge the preload and allow main import → mark terminal admitted only after guardian readiness and every declared participant's first acknowledgment. A known parent may load main to create its declared grandchild; public terminal readiness waits for that grandchild afterward. No parent/main-import wait on a child it has not yet created.
- Each participant has an owner-issued incarnation nonce and request sequence. Match acknowledgments/releases against the current root/session/receipt/token/incarnation and request flight. A stale response or replaced connection cannot renew/revoke a successor. Revoke directly in the retained guardian handle's exit callback before awaiting stdout/stderr drains.
- Use exact monotonic bounds: 3,000 ms lease validity from issue/last matching acknowledgment, 500 ms renewal interval, 1,000 ms total request-plus-body deadline, at most one outstanding request. Independent expiry and request timers are armed through required ports. Timeout/denial/error transitions once to stopped, aborts the request, fences late success and imports, and invokes self-stop; never start another physical request if an abort-ignoring request remains outstanding. The responsive-fixture self-stop bound is the remaining lease validity, not a promise to interrupt a blocked event loop.
- Original Pi can call process.exit on stdin EOF or after its answer. Do not monkey-patch process.exit. The preload composition installs a synchronous exit hook which writes an authenticated bounded release record through a required sync writer into its predeclared private participant file. Natural exit and cooperative self-stop both write the same current-incarnation release; matching release is accepted after revocation. Validate owner/mode/regular-file/receipt/incarnation and signature before consuming it. Do not log/store lease secrets in evidence. A bounded optional authenticated release request may supplement, never delay exit; missing/failed release keeps the root unresolved.
- Keep release separate from main admission: a byte-preserving Pi that exits naturally may be observed/released without claiming sustained child execution. The TERM-resistant heartbeat/known-grandchild proof is separate and explicitly lease-aware. Controlled current-process selfStop is bound only in preload/fixture composition; owned logic is not mocked.

## Byte-preserving external program adapter

Original echo and scripted Pi wrappers/TS remain byte-identical. Their shell wrappers already execute `TEND_FAKE_PI_RUNTIME`. Materialize an owned root-local runtime shim that invokes the verified Bun executable with one explicit owned `--preload=<private program/lease.ts>` and then the original script/argv. The supervisor validates the caller's original runtime/argv first, then selects that fixed shim and injects only owner-issued lease credentials into its fresh allowlisted outbound environment. No arbitrary BUN_OPTIONS/NODE_OPTIONS/loader/preload from launch input or host secrets.

Apply this replacement ONLY to allowlisted terminal launches. Daemon-owned conversation children continue using real Bun and their existing daemon lifecycle; do not globally rewrite `TEND_FAKE_PI_RUNTIME` or make Day sweeps wait for a terminal lease they never received.

The known heartbeat descendant test explicitly loads the same lease and passes its exact receipt to its known grandchild; participation is acknowledged before ready. No generic wrapper pretending to control arbitrary grandchildren. An explicit fixture-local authenticated self-stop/revocation path replaces the accidental recovery-by-filesystem-refusal used for the failed test; that old recovery stays evidence, not successful custody.

The paired machine authoring materializer carries all lease/control dependencies inside generated node source. Before daemon start, load all six real factories and one generated node; refuse any namespace/host not exactly private. No production test flag, SDK/core terminal registry, shared terminal, installed config, provider credentials or new dependency.

## Red → green proof

1. Through injected ports and the repo's test clock: missing/wrong root/session/receipt/token refuses before main import; correct acknowledgments keep lease live; denial/failure/hung request/expiry self-stop once; revocation blocks late acknowledgment; current request flight cannot outlive its bound.
2. Through the existing supervisor interface: issue before spawn, guardian-ready plus first lease gate, synchronous stop/guardian-exit revocation, admitted launch join, malformed/late participant refusal, daemon restart preserves lease, failed release retains root. No numeric PID authority.
3. Real controlled terminal child using original Pi bytes and the owned shim: first-ack start gate; a TERM-resistant known heartbeat participant progresses; killing ONLY the still-owned guardian handle revokes the lease and the child self-stops within the lease bound. Wrong-token independent sentinel is unaffected. Controller SIGKILL yields client connection-loss/expiry; root remains for inspection. Record raw state and heartbeat, never call process existence alone a live-work proof.
4. Negative cases refuse unsupported arbitrary/detached/unregistered fixtures before execution. Do not create more unowned escaping processes. No blocked/event-loop-malicious guarantee.
5. Fresh actual six-station/two-node G3 run and normal cleanup; unchanged daemon conversation custody remains its own proof. Independent ownership/security re-review, whole tests/types/boundaries/gates/builds, decision/evidence updates, PR/no-comments/merge goals.

Implementation is authorized under the existing autonomous completion/testing instruction and the reviewed follow-up. Plan approval is not execution proof; final implementation review and bounded actual runs remain required. Tool denials remain final; failed OS evidence is not removed or rewritten as a passing result.
