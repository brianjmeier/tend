# AG-04 — A revive refusal names the real cause, not "does not speak the transport"

ID: AG-04
Status: done
Type: bug
Priority: unprioritized
Created: 2026-09-23
Blocked by: none
Spec: [Feature context](../spec.md)
Difficulty: S
Model: Opus 5.5
Effort: medium

## Problem

When OpenCode's stored session is gone, **Revive** refuses with:

> This agent program does not speak the transport Tend requires ("describe" refused: OpenCode could
> not load its session (Internal error: OpenCode service failure); the conversation was not revived
> and its session is kept for the next try.).

The first half is wrong. OpenCode speaks the transport; it answered the `describe` probe with its own
refusal, that the session could not be loaded. #307's `apps/daemon/src/conversations/transport-client.ts`
(`probeOne`) wraps every `refused` probe outcome in the transport-mismatch sentence, so a program
that understood the probe and declined it for a reason of its own reads as the wrong kind of program.
The person is told to suspect their install when the real cause is a missing session.

On main: main `c81663e3` has no `transport-client.ts` and no OpenCode program, so this sentence
cannot be produced there. The tour's README lists it among the findings seen on #307's surfaces. It is
filed against #307's code and waits for #307.

## Outcome

A probe the program understood and declined is refused in the program's own words ("OpenCode could not
load its session …; the conversation was not revived and its session is kept for the next try.").
The transport-mismatch sentence is kept for a program that really does not speak the transport: one
that does not know the probe, as the "predates who" fake agent in the tests.

## Acceptance criteria

- [x] The transport client tells a program's refusal of a probe it understood apart from a program
  that does not know the probe, from what the program sends, not from which program it is. No
  per-program code path.
- [x] Daemon test with an injected program: a `describe` refused for a reason of its own surfaces
  that reason as the refusal, with no "does not speak the transport" prefix.
- [x] The existing transport-mismatch tests (`transport-client.test.ts`, `conversation-host.test.ts`,
  "This fake agent predates who") still pass unchanged.
- [x] The session is still kept and **Revive** is still offered after the refusal (A18).
- [x] Visual proof, before (#307's branch) and after, on desktop and phone: the OpenCode revive
  refusal. The historical main at filing could not show a before because the sentence did not exist there.

## Evidence

The tour's evidence folder:
[`backlog/cli-first-citizen/evidence/2026-09-23-307-rulings/`](https://github.com/brianjmeier/tend/tree/claude/provider-feature-linear/backlog/cli-first-citizen/evidence/2026-09-23-307-rulings)
(section 08 and finding 5 in its `README.md`). Open these files there:

- `capture-output.txt`: the refusal verbatim, the "does not speak the transport" line.
- `desktop-light-08-opencode-revive-refused.png`, `phone-light-08-opencode-revive-refused.png`: the
  refusal on screen.
- `desktop-light-08-opencode-revive-refused.webm`: the revive and its refusal.

## Comments

- 2026-09-23 — Filed from PR #307's UI tour. Unlike the other three tour findings filed today, this
  one is not on main `c81663e3`: the sentence lives in #307's transport client.
- 2026-09-25 — [#383](https://github.com/brianjmeier/tend/pull/383) merged the
  current-main repair. The per-probe tests, retained-session retry and
  desktop/phone before-and-after capture are recorded in
  [AG-04 evidence](../evidence/2026-09-23-ag04-revive-refusal/README.md).
