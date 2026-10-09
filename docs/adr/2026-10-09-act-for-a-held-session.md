# A station acts for a session it holds

Date: 2026-10-09
Status: accepted. Brian chose this route (option A) on 2026-10-09 in the
arrow-semantics plan (`backlog/workflow-visualization/arrow-semantics.md`).

Builds on [one action seam](2026-10-01-one-action-seam.md),
[generic session grants](2026-09-27-generic-session-grants.md) and
[reviewed grants](2026-09-30-reviewed-grants.md).

## Context

Workers' monitors watch an external wait and mail their Worker when it
changes. Brian wants a monitor that, on alert, runs an action itself: start
the next ticket once the first is done, report to the backlog, babysit a PR.
"Any action the owner may call" includes other stations' actions that Workers
grants its Workers (`lib/worker-capabilities.ts`): backlog's `update`,
PRs' `fix`, and so on.

Station code could not run an action at all. Its handle reaches sessions,
requests, grants and boards, never `invokeAction`. An agent's call goes
through the one action seam: access, confirmation, grant admission (and
review), journal. Station code that wanted the same effect would have to copy
an action's body or mail the agent and wait for it to act.

## Decision

`tend.actions.invoke({ as, operation, input })` runs `operation`
(`actions.<station>.<action>`) as if the session `as` had called it. It is
trusted station code only: no wire verb, no agent tool.

1. **Held now.** `as` must be a session the calling station holds at the
   moment of the call: one standing in it, or one standing in a station one
   of its own sessions owns — what `StationProps.sessions` lists. A session
   that moved elsewhere (parked in PRs, say) is refused.
2. **Admitted as that session.** The call takes the agent route of the one
   action seam, with the session as caller and the station it stands in as
   the issuer: access, then `admitGrantedCall` against that session's current
   grants, reviewed when the grant says `review: "issuer"`. It never takes
   the forwarded shortcut a hosting daemon uses for a call the reading daemon
   already admitted.
3. **Refused outright.** An action the person keeps (`access: "user"`, not
   `delegable`); any action that declares `confirm`, whatever the input says
   — nobody is watching to confirm; an action on a station this daemon does
   not host, so a remote station is refused.
4. **Marked.** The journal entry is the session's call, as an agent's would
   be, plus `via: { kind: "on-behalf", stationId }`. `stations.calls` and
   `grants.calls` both show the mark, so the target station and the issuer
   can tell the agent's hand from the station's.
5. **An agent's call cannot borrow another session.** While a station runs
   an action an agent called, `actions.invoke` acts only as that agent.
6. **A dry run beside it.** `tend.actions.check({ as, operation, input })`
   answers `{ ok: true }` or `{ ok: false, refusal }`: the same held-session,
   access, confirmation, remote-station and grant admission `invoke` meets,
   with the refusal `invoke` would throw, word for word. It never runs the
   action and never journals a call. A grant the issuer reviews answers
   `ok`, because the review happens only when the call is made. It takes the
   input too, since validation and a resource-scoped grant read it.
7. **The daemon owns the gate.** A session-owned station gets neither port:
   its handle answers `invoke` and `check` with "A session-owned station
   cannot act for a session; its owner acts."

Core learns no workflow word: it reads the session's standing, the grants
the station already minted, and the action's own declaration.

## Why

- **No new reach.** A station already decides what its held sessions may do:
  `sessionCapabilities` mints their grants. Acting as one of them reaches
  nothing that session could not reach by itself.
- **What it adds** is crossing to other stations' actions with the same
  admission and the same record an agent's call gets. Workers can run
  backlog's `update` as a Worker without copying it, and the backlog station
  sees one call from that Worker, marked as Workers' hand.

## Risk

Attribution. The action sees `ctx.caller` as the agent, and its effects
(comments, mail, records) are attributed to the agent, though the agent did
not choose this call at this moment. The `via` mark is how the journal tells
them apart. Mail an action sends does not carry the mark yet: `MessageVia`
names the station the send went through, and threading the on-behalf station
into it is a follow-up if a reader needs it.

## Uses

- Monitors that act (Workers, now): a monitor's `then: { kind: "act" }` runs
  its action as the monitor's owner when it fires; `addMonitor` refuses one
  `actions.check` refuses, in place of the copy of these rules Workers kept.
- Task release (arrow semantics, slice 3): a released task's first move.
- PRs' click actions, later: a press that runs a lead's action as the lead.

## Rejected

**Workers calls its own action closures directly.** It skips admission and
the call journal, so nothing records that a Worker's grant was used, and it
cannot reach another station's actions — backlog and PRs are the point.

## Reversibility

The verb is one handle method and one branch in the daemon's action route;
the journal's `via` field is optional and older entries read unchanged.
Removing the verb leaves every other caller as it was.
