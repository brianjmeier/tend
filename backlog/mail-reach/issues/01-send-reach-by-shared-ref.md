ID: MR-01
Status: needs-triage
Type: task
Created: 2026-10-20

# An agent mails only a session it shares a ref with

Brian, 2026-10-20, on leads talking to each other: "station leads can talk to
each other, station leads and project leads can talk to each other, project
leads can talk to each other. Project leads cannot talk to workers of other
projects, of course. Station leads can talk to its station's workers." He
chose to leave enforcement as a follow-up.

## Today

The "cannot" rows hold only by brief text. `sessions.peers` refuses a ref the
caller does not wear, but `sessions.send` checks no ref:
`apps/daemon/src/sessions/session-mail.ts` (commit and provenance for an agent
sender) and `apps/daemon/src/transport/procedures.ts` (the only send gate is a
reviewed grant). An agent that knows a callsign can mail any session.
`docs/adr/2026-10-15-peers-by-shared-ref.md` describes ref-bound reach for
reads only.

## Ask

- Enforce in core: an agent's `sessions.send` reaches a session only when both
  wear a common ref (leads share `leads`, a project's sessions share its
  project ref, a station's Workers share the station ref). Person and station
  sends stay unrestricted.
- First audit every current agent-to-session mail flow (talk-back, delegation,
  revise requests, moved-in mail, ticket notes) for one that would be refused.
- Refusal words name the rule and the way through ("ask that project's lead").
- Update the peers ADR to cover sends.
