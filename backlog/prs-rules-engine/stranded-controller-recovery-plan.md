# One-time recovery of stranded private test controllers

Status: independent follow-up found no remaining plan-level blockers. **Main authorizes implementation and bounded current-host proof using newly owned finite children only** under Brian's existing autonomous testing instruction. No historical probe, signal or retirement is authorized by this approval. Historical controllers still require separate leaf evidence and explicit approval after the proof. This does not revive OS-job cleanup or add a shipping process framework.

## Need and scope

The old `lease-g3-final-01` lab controller and two earlier failed-test private controllers remain unresolved. Their captured code has no independent authenticated control-close action; repeated stop reuses a rejected flight, and new source cannot hot-load a repair. Never claim these roots cleaned or use their saved PID/group as signal authority. Their private failed evidence remains intact.

The only candidate historical roots are these exact direct children of this worktree's `.cache/rules-engine-lab/`:

- `test-cooperative-lease-zcfvaG`: `children/process-owner.json` is private 0600. Read-only health reported not ready, guardian exited, not admitted/released/stopped. Main release is signed; declared grandchild release is empty. **Missing grandchild release is unresolved, not leaf proof.**
- `test-cooperative-lease-Ekjbl0`: same private owner-record location. Read-only health reported not ready, guardian exited, not admitted, released and stopped. Both declared releases are signed. Records/health alone still do not certify absence of unknown children.
- `lease-g3-final-01`: private `lab-control.json`, `failure.json` and `stopped.json`. Daemon exit 0, daemon endpoints/proxy gone, no child-owner record, but old lab controller remains unresolved. It has no read-only health action.

No receipt/token value is included here. Each record and socket must be freshly descriptor-validated; these names alone authorize nothing. Any unresolved declared participant or live/ambiguous child blocks retirement.

Only an exact controller leaf with all daemon, renderer, guardian and declared fixture work already proven gone can be a recovery target. No arbitrary process tree, daily-driver process, installed configuration, shared terminal/service namespace or privilege change is in scope.

## Candidate kernel identity authority

Read-only investigation found current macOS SDK declarations for `LOCAL_PEERTOKEN`, `audit_token_to_pidversion`, and `proc_signal_with_audittoken`. Apple XNU's exact-target path compares pidversion, obtains the target process reference, applies ordinary signal authorization and signals that referenced process. This is a candidate atomic identity-bound operation, not a userspace PID precheck followed by kill.

A one-time native helper would:

1. Validate the exact allowed private root, receipt record, socket directory and socket ownership/type/mode/containment; preserve their descriptors/identities for revalidation.
2. Connect only to that socket, retain the same connected descriptor and obtain its kernel-supplied peer audit token. Stored PIDs and process-observation numbers are diagnostic only and never fed to a signal operation.
3. Authenticate read-only over that same connection. Private-process `/health` is supported. Old lab-control has no health route: its source checks the Bearer receipt before dispatch, so a reviewed random unknown-path GET must yield the exact 404 refusal only after correct authentication, with a wrong-receipt 403 control; neither path invokes stop/restart. Bound headers/body/request and never record secrets.
4. Require exact expected executable/argv/root, current-user peer and controller-leaf inventory; refuse unsupported APIs, token mismatch, changed socket/receipt, unclear descendants or any ambiguous observation. No PID fallback.
5. Invoke only the proven identity-bound signal operation against that live peer token. TERM may not retire the old lab controller because it catches TERM and returns the rejected stop flight; exact hard retirement requires explicit permission. Revalidate freshly for each effect; never reuse the token for another target.
6. Observe the exact kernel process incarnation's exit and endpoint state read-only, preserve historical records, and record actual success/failure. A denied signal is final. Missing endpoint alone is not exit proof.

## Exact bounds and exit observation

The exact three candidate root/home paths and receipt record locations are listed above; there is no wildcard target enumeration. The missing-release root is not an admitted target unless independent participant-exit evidence resolves that uncertainty. Read-only current-child inventory may use only the freshly authenticated peer's kernel-derived PID, bracketed by token-bound identity checks, never a global process sweep or signal authority. Closed admission, current child absence and every declared participant's known lifetime evidence must all hold.

Use a six-second helper operation budget, with nonblocking connect/read/write and monotonic per-phase limits of one second for connect and two seconds for authentication/body. These phase limits share, rather than extend, the overall budget. Signal-result and exit observation consume only the remaining budget. Parent composition retains the helper's actual spawned handle immediately, imposes an independent eight-second deadline, then stops/joins that handle within a further two seconds. The total parent budget is ten seconds. A join failure is reported and retains evidence; it is never called cleanup. A helper interrupted after a possible signal has an uncertain result and cannot certify target exit.

Candidate identity-bound exit observation: authenticate a new connected socket read-only first, obtain its kernel peer token, register a private kqueue `EVFILT_PROC / NOTE_EXIT` subscription to the PID extracted from that token and reject registration errors, then revalidate token-bound executable/current identity and authenticate a second fresh request on the **same connected descriptor**. Compare a second peer token as well; no reconnecting HTTP client substitutes. Kernel peer-token lookup alone is insufficient because it uses the peer socket's last PID; the fresh authenticated responses and unchanged token/executable bind this known non-FD-transferring controller.

Only an observer established while the original audit-token identity is proven live may certify its later kernel exit event. XNU's process knote attaches to a process reference, not a future lookup by PID; pre-attach exit is not replayed and therefore refuses. Signal authority remains exclusively `proc_signal_with_audittoken`, never the numeric observer identifier. After `NOTE_EXIT`, require the same token's identity-bound `proc_pidpath_audittoken` read to return `ESRCH`; permission/other errors are uncertainty. Prove this exact authenticate→token→subscribe→token-revalidate→authenticate→signal→NOTE_EXIT→token-absent path on finite children on the current host. If binding/observation is unavailable, refuse; socket disappearance or PID-only inspection never substitutes.

Installed kernel is Darwin 25.6.0 / `xnu-12377.161.14`; exact source is not published. The nearest published same-major `xnu-12377.121.6` supports the described checks, but must not be promoted to proof of this host. Local API/authorization/stale-generation/exit-observer proof remains mandatory.

## Bounded proof before any historical recovery

Compile only under the ignored worktree cache with the existing SDK/compiler; no dependency/system install or entitlement change. First run a read-only availability check. With newly owned finite helpers, verify correct live peer/root receipt, wrong receipt/socket/UID/shape refusal, an intentionally wrong PID-version copy of a genuine test token refuses without affecting a separate sentinel, and the original token returns `ESRCH` after its proven exit. Do not churn OS PIDs to force reuse. All created children retain actual spawn handles and finite lifetime so proof failures cannot create another stranded owner. No launchctl, task_for_pid, ptrace, malformed crash request or numeric/group signal fallback.

This proof must establish actual host support and ordinary same-user authorization, not rely solely on headers or another OS version's implementation. If support fails, stop with evidence; do not route around a denial.

## Delivery disposition

Until the reviewed helper is proven and historical recovery is explicitly authorized, retain the failed roots and report unresolved controllers. Safe cleanup of later fresh roots does not dispose of these older processes. Normal feature tests, recovery UI proof and latest-main checks can continue independently.
