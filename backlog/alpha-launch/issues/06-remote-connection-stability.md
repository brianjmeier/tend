# AL-06 — Explain and stop the recurring remote reconnect loop

ID: AL-06
Status: ready-for-agent
Type: bug
Priority: alpha
Created: 2026-09-26
Blocked by: none
Spec: [Alpha launch](../spec.md)

## Problem

Brian repeatedly sees `reconnecting · The machine is unreachable` followed
by `the connection dropped — reconnecting`, sometimes after many attempts.
That wording is not a root cause. A
resource-busy stream refusal can be flattened into a bare close (CS-09), and
process pressure once retired the SSH master (CS-08). Other failures remain
possible. A remote machine is part of the alpha promise, so this recurrence
cannot be treated as cosmetic.

## Outcome and acceptance

- [ ] Reproduce or capture a new episode with redacted reason codes,
  timestamps, request latency, SSH-master lifetime and machine load. Do not
  print command arguments, transcript content, credentials or private state.
  Distinguish transport loss, resource-busy refusal, deadline, publication
  contention and host exhaustion before changing retry policy.
- [ ] Preserve a typed failure reason through stream decode, supervisor and
  UI. A healthy SSH connection with an application refusal must say that
  reason, not `the connection dropped`; retry only when the reason is
  retryable and show useful progress.
- [ ] Fix each demonstrated cause and run synthetic fault tests plus a
  representative Mac↔Linux loaded soak. The connection either remains
  stable under the expected Worker load or recovers without duplicate
  actions, stranded mail, disappearing stations or manual reload. Record
  the observed baseline and post-fix incident counts.
- [ ] Complete CS-08's real Linux process-reaping proof and check CS-09,
  CS-18, hosted-transfer CS-16 and WC-17 against the captured reason. Keep
  only the causal tickets in the release gate; defer unrelated transport
  refactors.

## Comments

2026-09-27 — The alpha.50 local smoke captured a distinct remote failure:
`ssh dev-brian true` through the configured Google Cloud IAP route refused
because its credential needs interactive reauthentication. The local Tend
daemon stayed ready while remote stations repeatedly said reconnecting. CS-09
is on main, but its `resource-busy` correction cannot repair this auth case.
The remaining work is to carry this reason through the connection UI, restore
the IAP login through the normal human sign-in, and then prove loaded recovery.
See [alpha.50 local smoke](../../alpha-launch/evidence/2026-09-27-alpha50-local-smoke.md).

2026-09-27 — `87caa0435` adds a narrow classifier for the observed
`gcloud.compute.start-iap-tunnel` non-interactive reauthentication line. The
SSH master keeps at most 16 KiB of stderr briefly in memory for classification;
raw text does not enter the machine error, log or UI. The reason is mirrored in
the TypeScript and Rust connection state. Focused synthetic tests and type and
boundary checks pass. Alpha.51's installed Backlog frame displayed the typed
reason during reconnect attempt 208. Human sign-in and the loaded recovery
proof remain; the machine is not yet reachable.

2026-09-28 — Brian completed interactive IAP reauthentication. A
noninteractive SSH probe then succeeded, the Mac and dev-brian daemons both
reported alpha.52/ready, and all six station frames cleared. In installed
computer-use QA later that night, one existing Shell session remained
`alive` in the board snapshot while its attachment showed
`closed · dev-brian`. One UI Retry moved through `opening` and restored
terminal output and a prompt without sending input or restarting the shell.
This proves that instance reattached; it does not identify the initial close
cause or satisfy the loaded-soak and process-reaping criteria. Capture the next
episode's typed reason and SSH-master lifetime before changing retry policy.
