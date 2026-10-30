# UPK-282 — Off-hours Slack refusal offers scheduling, allows a send scheduled into working hours, and honors Brian's in-session override

ID: UPK-282
Status: done
Type: bug
Created: 2026-10-29
Project: upkeep

## Why

R-396 (report 161). Late on 29 Oct PT, Brian asked sandy-bear to nudge three reviewers on his own #pr-market channel. Safety refused slack_send_message with "Keep the message and post it after Fri Oct 30, 9:00 PT". Because of the "no variants" rule, slack_schedule_message looked like routing around the refusal, so the agent was left to remember the message across turns. When Brian wrote "today I override, please send", the same call was refused again. He pasted the message himself.

The cause: `offHoursSlack` in `stations/safety/station.ts` was a pure time gate. It refused every name in `SLACK_SENDS` outside working hours, including schedule tools, whenever the post was due. It never asked `brianSaid` whether Brian overrode it. The refusal and `OFF_HOURS_SLACK_LINE` said "keep the message" and never mentioned scheduling.

## What

- A schedule call (`slack_schedule_message`, `schedule_message`, `chat.scheduleMessage`, `chat_scheduleMessage`) is judged by its `post_at` (unix seconds, a number or a numeric string) and not by the current time. If it posts inside working hours, it goes on to the usual rules. If it posts outside, it is refused, naming the next working start. If it has no readable `post_at`, it is refused with that reason.
- A plain send outside working hours is refused with: "Outside Brian's working hours (…). Schedule it instead: slack_schedule_message with post_at <seconds> (<when>). That is the allowed form of this message, not a variant."
- Before Safety refuses on hours, it asks `brianSaid.confirm` whether "Brian explicitly overrode the working-hours rule for this Slack message in this session". If he did, the call goes on to the usual rules, and an allow carries his quote. If he did not, the refusal adds: "Brian can override this in this session by saying so, e.g. 'I override working hours for this Slack message'."
- `OFF_HOURS_SLACK_LINE` now says to schedule the message for the named time. It no longer says "keep the message".
- Sends during working hours are unchanged.

Tests: `stations/safety/tend.station.test.ts`, "Slack posts wait for Brian's working hours".

## Comments

- Landed in the commit that carries `R-396 · UPK-282`.
- An override and a schedule into working hours both lift only the hours gate. The rules, and the reviewer, still judge the call.
- Follow-up: the override question carries the call itself (cut to 400 characters) and asks whether Brian's words cover this exact message, so one override is not read as covering a later send. Making each override single-use is left for Brian.
