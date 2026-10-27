# UPK-182 — Mail from an agent on a remote machine reaches a session on the Mac, and a refusal says unreachable instead of "does not exist"

ID: UPK-182
Status: done
Type: bug
Created: 2026-10-27
Project: upkeep

## Why

R-272 (report 157). tidy-gecko, a PRs worker on the devbox, sent its replies to the Mac keeper steady-whale. Every send was refused with 'The session "steady-whale" does not exist.': 71 refusals from 10-21 to 10-27, so the keeper never got the replies. UPK-167 made mail go from the Mac to the devbox, but nothing carried it the other way. A remote daemon serves its local procedures with no router (`bootstrap/daemon-sidecar.ts` builds `createRemoteProcedureRouter` only on the Mac), and it has no link back. A Mac callsign therefore reached the local `sessions.send`, which refused it as unknown. Because the refusal said "does not exist", the sender read it as a typo and kept retrying. Reports 7, 129, 143, 145 and 156 show the same pattern and should be re-read against this.

## What

- `apps/daemon/src/machines/home-mail.ts`. On a remote daemon, `routeMailHome` sends an agent's mail to a name this machine does not hold (live or archived) through `remoteAgentMailAdmission`, then into an outbox. The Mac's `startHomeMailCourier` long-polls `machines.homeMail.next` over the link it already keeps to each machine. It delivers each letter through its own routed `sessions.send` as the forwarded sender (the R-264 rule, in the other direction) and answers `machines.homeMail.answer`. There is still one sealed connection, and the devbox never dials the Mac.
- Only the person's own socket caller collects or answers mail. An agent or a phone is refused.
- The Mac delivers a letter only when the merged view's own ownership (`sessionOwner`, keyed by the Mac's link and refusing an id two machines claim) puts its sender on the handing machine (`rosterSender`). The `machine` a remote writes into its snapshot is not trusted. The sender's station and callsign come from that record, not from the letter, so a remote daemon cannot sign mail as a Mac session, as another machine's session, or under a callsign it does not hold.
- If a name matches no session on any machine: 'No session called "X" on this Mac or <machine>. Live peers: …'. It names up to eight board callsigns, closest words first, and leaves out the sender.
- If the Mac has not polled in the last 5 s, or does not collect the letter within 10 s, the refusal says the Mac is out of reach and that sending again before it reconnects will not help. If the Mac took a letter but gave no answer within a minute: "it may have arrived".
- `docs/architecture.md` §6 has a paragraph on the path.

Tests: `apps/daemon/src/machines/home-mail.test.ts` runs a real devbox socket against a Mac courier. It covers delivery by callsign as the forwarded agent, a devbox-held name staying local, the refusal that names live peers, the refusal while the Mac is unreachable (never linked, and linked but not collecting), and the check that only the link may collect.

Live check after the install: ask a devbox worker to `sessions_send` the keeper a one-line test.

## Comments

- Landed in the commit "fix(daemon): an agent's mail on a remote machine reaches a Mac session; an unreachable Mac is not 'does not exist'".
