# UPK-172 — A peer daemon's admission of a forwarded agent call is final, for station actions and sessions.send alike

ID: UPK-172
Status: done
Type: bug
Created: 2026-10-27
Project: upkeep

## Why

R-264 (report 151). Since UPK-167 an agent's `sessions.send` reaches a session on another machine. The receiving daemon delivers a forwarded send without an admission of its own (`procedures.ts`, the forwarded branch). Only the sending daemon's `remoteAgentMailAdmission` checked the target. Forwarded station actions work the same way: `admitAgentAction` runs on the sending side. Nothing recorded that this trust is intentional, so a security review flagged it. The other half of that review, the removed `isAgentBaseCall` check, was a false positive: `sessions.send` is in `AGENT_BASE_TOOLS`.

## What

- The rule is kept and recorded. The sending daemon admits. The receiver can't re-check, because the grants, mail policy and reviewed targets live on the sending machine, so it trusts that admission as final. There is a code note at both forwarded branches in `procedures.ts`, and a paragraph in `docs/architecture.md` §6.
- What the receiver can know, it checks:
  - The `Tend-Forwarded` identity is honoured only on the daemon's owner-only Unix socket, which a peer reaches through the SSH forward. That socket already serves an uncredentialed caller as the person, so a forged identity there grants nothing more. The phone arm now refuses the marker instead of ignoring it.
  - A forwarded caller is refused with `CREDENTIAL_CANNOT_REACH` on every tool but `sessions.send`, before its input is decoded. Previously an off-list tool answered with its input schema.
  - A forwarded send meets the ordinary refusals for an archived or missing target.
- Differs from the spec: the spec says such mail is "signed with the sender's callsign and machine". The forwarded identity carries no machine: the wire refuses a `machine` key, and the receiving daemon cannot tell which peer is on its socket. The mail is signed with the sender's session and callsign, with the station it came through as `via`. Adding a machine would need a wire change on both daemons, so it is not in this ticket.

Tests: `procedures.test.ts` ("a peer daemon's forwarded send is delivered on its admission alone, and meets this daemon's own refusals") and `daemon-server.test.ts` ("a forwarded agent identity arriving off the daemon's own socket is refused"). The forwarded action tests in `procedures.test.ts`, `daemon-server.test.ts`, `remote-routing.test.ts` and `tests/acceptance/station-actions-remote.test.ts` pass unchanged.

## Comments

- Landed with the fix commit on tend main (`fix(daemon): a peer daemon's admission of a forwarded agent call is final`).
