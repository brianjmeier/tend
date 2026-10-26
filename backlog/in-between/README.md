# The in-between phase

Spec: [Between now and Tendy](https://claude.ai/artifact/9a8ViZGAEidmXMds6XpjLR), written 2026-10-25 from
`backlog/tendy-path/in-between-brief.md`. Source page: `spec.html`.

Three capabilities on today's Tend, before any Tendy: the **herald** (reviewer asks on Slack as a PRs
station flow), the **Lead as an attention manager** (one Attend list ranked by code, each row opening
the real conversation), and the **Slack nudger** (one reminder on a quiet Slack ask, then Brian's list).
No migration: each step is a station flow, a kit view, a core field or a guidance change, useful the
day it lands. Tendy is the skin at the end.

The recommendation on the page: the herald lives in the PRs station (its facts, lanes and receipts
already hold most of it); the attention list is a view ranked by code, with the Lead keeping one
pointing press; the nudger is a station timer over the asks record, not a monitor.

## Questions for Brian

IB-Q1 nudger definition, N and K · IB-Q2 whose voice posts · IB-Q3 which PRs the herald watches ·
IB-Q4 Tarun and auto-merge standing or daily · IB-Q5 does a Lead session stay · IB-Q6 where Attend
shows · IB-Q7 reviewer questions to Brian or the fixer · IB-Q8 one quiet-day switch or per flow.

## Tickets, in build order

| # | ID | Ticket | Track | Depends on |
|---|---|---|---|---|
| 1 | TP-01 | [A question exists only if it is recorded](../tendy-path/issues/01-ask-exists-only-if-recorded.md) | attention | — |
| 2 | IB-01 | [One Slack seam that reads and posts, and records who it spoke for](issues/01-one-slack-seam.md) | herald, nudger | IB-Q2 |
| 3 | IB-02 | [The PRs station knows which PRs are ready to announce](issues/02-ready-to-announce.md) | herald | IB-Q3 |
| 4 | IB-03 | [Review upkeep is PRs lanes, not a session](issues/03-review-upkeep-lanes.md) | herald | IB-Q4 |
| 5 | IB-04 | [A words session writes the announcement; the station checks it and posts it](issues/04-words-session-and-post.md) | herald | IB-01, IB-02 |
| 6 | IB-05 | [A quiet day holds every Slack post and shows it held](issues/05-quiet-days.md) | herald, nudger | IB-01, IB-Q8 |
| 7 | IB-06 | [The station reads its posts' threads; a reviewer's question is an ask to Brian](issues/06-thread-replies-become-asks.md) | herald | IB-04, TP-01, IB-Q7 |
| 8 | TP-02 | [The roster says when a session last turned, got mail, pushed](../tendy-path/issues/02-roster-activity-signal.md) | attention | — |
| 9 | IB-07 | [One Attend list across stations, each row opening the conversation](issues/07-one-attend-list.md) | attention | TP-01, IB-Q6 |
| 10 | IB-08 | [Leads stop coordinating: no Lead-to-Lead mail, no relays, one pointing press](issues/08-leads-stop-coordinating.md) | attention | IB-07, IB-Q5 |
| 11 | IB-09 | [A project is a filter on Attend; Project Lead sessions retire](issues/09-project-is-a-filter.md) | attention | IB-07 |
| 12 | IB-10 | [A Slack ask names its person and is answered from the thread](issues/10-slack-ask-names-its-person.md) | nudger | IB-01, TP-01 |
| 13 | IB-11 | [The nudger reminds a quiet Slack ask, then brings it to Brian](issues/11-nudger-reminds-quiet-asks.md) | nudger | IB-10, IB-05, IB-Q1 |

The three tracks run side by side. IB-02, IB-04 and IB-06 together are TP-10 split into landable
steps. TP-06 and TP-07 are not on these paths (the herald needs no monitor once it is a station
flow). TP-05 and TP-11 sit beside IB-07 on the Workers page, not under it.
