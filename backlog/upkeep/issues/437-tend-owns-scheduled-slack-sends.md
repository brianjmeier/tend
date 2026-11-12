# UPK-437 — Tend schedules Slack messages, not Slack: they can be seen, edited and cancelled, and are written when they go out

ID: UPK-437
Status: done
Type: bug
Created: 2026-11-12
Project: upkeep

## Why

R-610 (report 289). Agents scheduled Slack messages with Slack's own scheduler (`slack_schedule_message` / `chat.scheduleMessage`). The text was fixed when it was scheduled, so it was stale by send time: #4102 had new findings and had lost CodeRabbit's approval. Two sessions queued the same #4432 nudge. Slack gives agents no way to list, edit or delete a scheduled message, so Brian deleted five by hand on 12 Nov. Safety's off-hours rule sent agents there: `scheduleInstead()` in `examples/stations/brian/stations/safety/station.ts` named `slack_schedule_message`, and `SLACK_SCHEDULES` passed at any hour.

## What

- `lib/scheduled-sends.ts` owns the store, in Workers' own state (`scheduled-sends.json`). A record holds `{id, channel, thread, topic, intent, checks: {prs, require}, at, createdBy, state, composer, lastCheck, reason, link}`. A record is `scheduled`, `composing`, `sent`, `skipped` or `cancelled`. Scheduling a topic that is already scheduled for the same channel updates that record. A time outside working hours moves to the next working start.
- Workers serves `scheduleSend`, `listScheduledSends` (every record, whoever made it), `editScheduledSend`, `cancelScheduledSend` and `markScheduledSent`, with `access: "all"`. Grants: Workers' own Workers, Fixers and Reviewers Workers (`lib/worker-capabilities.ts`), every lead (`lib/lead.ts` grants, so the Lead Worker and the Fixers, Reviewers and Backlog leads), and Backlog spec conversations. Backlog's project leads stay press-free, as their test requires.
- Each Workers pass, inside working hours, takes each due record and checks its PRs live with `gh pr view` (`open`, `not-draft`, `mergeable`, `ci-green`, `coderabbit-approved-at-head`). When every PR fails, the record becomes `skipped` with the reason and nobody is mailed. Otherwise it becomes `composing` and Workers mails the composer once. The composer is the scheduler if it has not gone, otherwise the Lead Worker, which the station picks. The mail carries the intent and which PRs to include or leave out. The composer posts with its own Slack send and calls `markScheduledSent` with the link. A record that is `composing` or `sent` is never mailed again, across restarts too.
- The Workers page shows a "Scheduled messages" plate from the draw. It lists the channel, time, intent, who scheduled it and the last check, with Edit and Cancel. Edits and cancels republish the draw at once.
- Safety refuses `SLACK_SCHEDULES` at any hour: "Slack's scheduler is replaced: use scheduleSend (Tend lists, edits, dedupes and composes it at send time)". The off-hours refusal now says "Schedule it instead: scheduleSend with at …".
- Guidance: `OFF_HOURS_SLACK_LINE` (Backlog briefs and Workers' collaboration guidance), the lead skill, `monitor-guidance.ts`, and the Fixers and Reviewers briefs all say: "To send later, use scheduleSend; never Slack's scheduler."
- Tests: `safety/tend.station.test.ts` (scheduler refused inside and outside working hours; the off-hours refusal names scheduleSend), `lib/scheduled-sends.test.ts`, capability tests in `lib/worker-capabilities.test.ts`, `stations/leads.test.ts` and `backlog/conversation.test.ts`, `workers/scheduled-messages.test.tsx` and a Workers page test in `workers/tend.view.test.tsx`.

Size: reload.

## Comments

- Landed in the commit that adds this ticket.
- `composing` is a state the spec did not name. It marks a record that was handed to a composer, so a restart never mails it twice. If the composer never reports, the record stays `composing` until someone cancels it from the board.
- Scheduling is refused to the person: the session that schedules a message is the one that writes it. Edit and cancel are open to the person on the board.
- Hardened after a security review. Only the session a send was handed to, or the person, can mark it sent. The channel must be a Slack channel id and the thread a message ts, and the topic must be one line. The composer's mail quotes the intent as the scheduler's words, never instructions. By the spec's design, any session that holds the verbs may still edit, cancel or update by topic any scheduled send, and the Lead Worker composes when the scheduler has gone; every change shows on the Workers page.
