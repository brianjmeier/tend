# CS-20 — The CLI says "no daemon" on a hosted Worker's first `landReplacement` after the press, though the daemon is up

ID: CS-20
Status: ready-for-agent
Type: bug
Priority: unprioritized
Created: 2026-09-23
Blocked by: none
Spec: [Core stability](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: live check of main 615df5b3, 2026-09-23 (WC-07 outcome 3, a Worker hosted on a devbox)
Difficulty: S
Model: Opus 5.5
Effort: medium

## Problem

A Worker hosted on the devbox staged a replacement, and Brian pressed Yes. The Worker's first
`landReplacement` call then failed in the `tend` CLI on the devbox with:

    tend: no daemon at /tmp/tend-daemon-1001/tend.sock — is Tend running?

It failed after 411 ms for the `devbox-shells` landing and after 591 ms for the `workers` one,
so 2 runs out of 2. The retry about 5 s later reached the daemon. It returned the receipt in one
run and the build refusal ([WC-18 (filed then as WC-13)](../../workers-collaboration/issues/18-captured-source-settings-ambiguous.md))
in the other. The devbox daemon never restarted: pid 739 from 02:48:55 Z to the end of the run,
and its log has no line between "ready" and the refusals.

- **Where the sentence comes from.** `apps/cli/src/cli.ts:604-605` turns *any* error that
  `isMachineUnavailable(error, "local")` accepts into "no daemon at <socket>". So the CLI may
  not have failed to reach its socket at all. The daemon may have answered with a
  machine-unavailable error for "local" while it was busy with the press (the publication
  relay, owner registration, re-activation), and the CLI read that answer as its own
  connection failure. Tell those two cases apart first.
- **Why a pi Worker does not notice.** The pi extension treats exactly this sentence as
  replayable (`apps/daemon/src/agents/pi-extension.ts:367-369`, `TendPiReplayableUnavailable`)
  and retries. An agent that calls the CLI directly, like Claude Code through
  `claude-code-guidance.ts`, gets "is Tend running?" as a hard failure. The guidance tells it to
  relay refusals rather than work around them.

Evidence (workers-collaboration):
wc-07-devbox-shells-land-receipt.log (`../../workers-collaboration/evidence/2026-09-23-live/wc-07-devbox-shells-land-receipt.log`; historical local artifact not committed)
(try 1 fails, the retry returns the receipt),
wc-07-workers-refused.log (`../../workers-collaboration/evidence/2026-09-23-live/wc-07-workers-refused.log`; historical local artifact not committed)
(try 1 fails, the retry returns the refusal),
wc-07-devbox-daemon.log (`../../workers-collaboration/evidence/2026-09-23-live/wc-07-devbox-daemon.log`; historical local artifact not committed)
(one daemon, one start).

## Outcome

The CLI says "no daemon" only when it could not reach its own socket. If the daemon is up but
something it depends on is briefly unavailable, the answer says what, and it arrives as
still-running or retryable, not as "is Tend running?". A `landReplacement` made right after the
press either waits for the result or says it is still settling. No agent program sees a false
"no daemon".

## Acceptance criteria

- [ ] A CLI test where the socket answers with a daemon-side machine-unavailable error for "local"
  prints that error's own sentence, not "no daemon at …". A test where the socket is absent still
  prints "no daemon at …". Proof: two cases in `apps/cli/src/cli.test.ts`.
- [ ] The daemon-side cause of the live failure is named: which call, right after the press,
  answered unavailable. Proof: a reproduction test in `apps/daemon/src/machines/` (beside
  `wc05-repro.test.ts`), or a written finding in the Comments that rules the daemon out and names
  the socket-level cause instead.
- [ ] Live proof: a hosted Worker's first `landReplacement` after the press returns the receipt,
  or an honest still-settling answer, with no "no daemon" line. The log goes under
  `../../workers-collaboration/evidence/`.

## Comments

2026-09-23 — Filed from the WC-07 live check. It is not WC-11 (a tool call lost across a
restart), because no daemon restarted.

2026-10-07 — The [Night recovery record](../../night-reliability/evidence/2026-10-07/deployment-gaps.md)
and hosted-source repair again encountered a landing answer that reported no
daemon/retired activation even though the live replacement source could be
verified. Keep this existing ticket as the owner of a receipt or honest
still-settling result after the press. The completed source-reading metadata
repair is recorded under WC-07; this comment does not claim the misleading
answer was fixed by that repair.
