# Controlled terminal crash custody

Status: **superseded; the OS-job mode failed actual execution and was removed.** Use [controlled-fixture-lease-plan.md](controlled-fixture-lease-plan.md), not this historical design. Both passive guardian-loss cleanup and later active exact bootout failed to establish exit. The active test retained a live TERM-resistant descendant whose heartbeat continued after the service label disappeared. Its private claim and failed evidence remain retained. No further OS-job experiments are authorized by this plan.

The sections below preserve the attempted design and its assumptions for review; they are not implemented guarantees or passing evidence.

## Evidence overrides the passive assumption

The installed launchd manual describes same-group cleanup, but the real test did not establish passive cleanup after guardian SIGKILL. The retained plist used RunAtLoad=true, KeepAlive=false, AbandonProcessGroup=false and ExitTimeOut=5; guardian/parent/grandchild group equality was checked. Group membership remained until exact active bootout. The artifact's word “running” has no contemporaneous raw STAT/heartbeat, and its sleep fixture may have become a zombie. Therefore passive cleanup is **unproven**, not a promised mechanism or conclusively proven live-work failure.

Use the exact registered OS job as an actively retired custody container. Keep one receipt-authenticated supervisor/guardian authority. Do not add a second process ledger, parse launchctl print as authority, or signal a persisted PID/group.

## Bounded supported scope

- Known fixture launchers, fictional Pi children and explicitly controlled same-group test descendants only. Refuse arbitrary executables and unsupported detached launch configuration. This admission does not claim to prevent arbitrary executable setsid behavior.
- Guardian crash while the authenticated supervisor lives: supervisor actively retires the exact owned job.
- Supervisor control loss while the authenticated guardian lives: guardian takes bounded owned cleanup and retires its exact established job through the same required job adapter.
- Concurrent uncatchable supervisor-and-guardian death, escaped groups, arbitrary descendants and universal whole-lab crashes are excluded and must not be called covered.
- Unsupported platforms/modes fail closed. The production SDK/core remain portable; this OS-job binding is local acceptance/lab tooling only.

## Custody and composition

One required role-named OS-job interface is bound at the private process composition root. A job has a current-user domain, never-reused random label and launch receipt. Persist its pending claim before bootstrap; establish owned custody only after observed bootstrap success plus authenticated guardian handshake matching root/session/receipt, before child admission. Conflicting service, lost acknowledgment or wrong handshake retains uncertainty; never bootout a conflicting or merely guessed label. An authenticated known guardian can close its own child without inferring job custody.

The 0600 plist and durable 0600 claim live under the verified 0700 private root (`home/job-claims`), not generic system temp. Only a short 0700 control-socket directory may live under the already-owned short-socket exception, with exact containment/cleanup; no configuration or credentials are placed there. No LaunchAgents/global config, installs, privilege changes or shared-service operations.

The private authoring owner supplies both runtime machine and generated node source; all new helper dependencies travel in-tree. Before daemon start, all six actual factories and a generated node must resolve exactly the owned private namespace/host. No shipped/shared terminal fallback.

## One active retirement flight

`openPrivateGuardianJob` owns one idempotent retirement promise, used by normal stop, unexpected authenticated channel close/error, shutdown and startup failure. Unexpected close starts exact job retirement immediately; it does not resolve successful cleanup or install a failure guard that prevents retirement.

- Close admission synchronously before awaiting any shutdown work; reject later spawns and late readiness, join every already-admitted launch.
- Keep abnormal guardian-exit diagnosis distinct from cleanup custody. `session.failure` must not skip the valid owned retirement path. `alive=false`/successful stop is published only after retirement and verification.
- Run exact `bootout --wait` through the required owned helper/timer interface. It may hang; deadline kills/joins only the retained helper handle. A timeout is bounded failure, not proof of job retirement.
- Move post-bootout group-exit verification **inside** `jobs.retire`, before removing plist, claim, socket or authority. Observe process state, never use observation to authorize signals. Report live and zombie members separately; success requires the declared exit/join condition, not a fabricated disappearance.
- Failure, denied helper, lingering work or ambiguous retirement keeps the claim in `retiring`, retains the root and surfaces the error. Never swallow EPERM, clear ownership early or fall back to a PID kill.
- Replace lab CLI restart/stop signals derived from supervisor.pid.json with authenticated live root-bound control. PID files remain observational only.
- Preserve fresh allowlisted child environment. Reject BUN/NODE preload, dynamic-loader and startup overrides rather than forwarding untrusted launch.env. Required safe SDK/Pi values are selected explicitly at the controlled-program boundary; no host secrets are inherited.

## Proof before G3 completes

1. Controlled-IO red/green cases: receipt/root/session mismatch, custody conflict/lost acknowledgment, admission/stop race, late readiness, startup rollback, guardian close triggers the single retirement flight, normal stop reuses it, helper refusal/timeout, exit verification failure retains claim, no unrelated service operation. Required jobs/timers/IDs/process ports; no global mocks.
2. A guarded real owned-job test records raw `ps` PID/PPID/PGID/STAT/elapsed and a progressing private heartbeat from a controlled TERM-resistant descendant. Verify live same-group custody and an independent sentinel before killing only the authenticated owned guardian service. The active owner retires the job once; record states before retirement and afterward. Verify no live controlled work, declared join/retirement, sentinel survival, and authority deletion only after proof. Do not label it passive success.
3. Test authenticated controller loss independently while guardian lives, with bounded retirement and root retention on failure. Explicitly exclude simultaneous hard loss; do not create an unowned escaped process to demonstrate an excluded case.
4. A fresh source-matched six-station/two-node workflow run: preflight, accepted landing/brief, edge/hop/leave/replay across daemon restart, private receipt operations and clean ordinary stop. Include ReportBook settlement/replay, source pagination and Verify outcomes through ordinary surfaces.
5. Independent ownership/security re-review, whole tests/types/boundaries/gates/builds, exact evidence and updated limits before PR/merge.

No real job operations occur during plan review. Main will authorize only exact newly claimed transient current-user test jobs under Brian's autonomous testing instruction after this correction is reviewed. Tool denials remain final. Evidence and failed claims are never erased to make a test green.
