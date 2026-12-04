ID: SLACK-01
Status: needs-triage
Type: feature
Created: 2026-12-04
Project: slack
Spec: [Slack](../spec.md)

# A Tendy schedules a Slack message that goes out in working hours, after its checks pass

**Why**: Before Gardens a Worker could schedule a Slack message: a channel or a thread, a topic, what it should say, a time, and the pull requests it is about with the checks each must pass when it goes out (open, not a draft, mergeable, CI green, the review bot's approval at the head). At its time the station checked the pull requests live, left out those that failed, and handed the message to a session to write from what was true then. A send that could not go out was never skipped silently: its scheduler was told why and how to schedule it again (UPK-457). A time outside his working hours (9:00 to 18:00 America/Los_Angeles, Monday to Friday, UPK-101) moved to the next working start, and Safety refused a Slack post off-hours with words saying to keep the message for later. He used it daily, and it kept his posts out of his off-hours. Gardens has none of it: `toolkits/messages` holds mail, words that wake nobody and asks. `backlog/gardens/rebuild.md` lists R-610 and R-632 as carried; the code does not do them. Brian picked it back on 4 Dec from the review of what Gardens lost.

**What**:

- A tool schedules a send: the channel, a thread or none, a topic, what it should say, a time, the pull requests and the checks each must pass. Scheduling a topic already scheduled in that channel changes that send. Sends can be listed, changed and cancelled.
- At its time Tend checks each pull request live, reading only the fields its checks need. A pull request that cannot be read is checked again at the next look, three times at most; one that fails is left out. When none passes, or a read never succeeds, the send is skipped and its Tendy is told why and how to schedule it again.
- The message is written when it goes out, from live state, by the Tendy that scheduled it, or by the garden's head when that Tendy has ended, and posted as the person.
- His working hours are one setting: zone, days, start and end. A time outside them moves to the next working start. A Slack post outside them is refused, in words that say to keep it for later.
- The person sees what is scheduled, with its time and checks, and can cancel it.

**How**: The old code is on `origin/backup/main-before-gardens`: `examples/stations/brian/lib/scheduled-sends.ts`, `scheduled-send-words.ts`, `working-hours.ts`, `stations/workers/scheduled-messages.tsx` and `scheduled-send-actions.ts`. In Gardens a listener is the timer and the checks are `toolkits/github` reads. Hours are pure functions over the clock Tend hands in, zones through `Intl`. Open: whether Tend posts with the person's Slack sign-in (which waits on the credentials module, SAFE-11) or the Tendy posts with its own Slack tool. Either way the off-hours refusal is Safety's.

**How it is proved**: With a fake clock and the pretend GitHub: a send set for 23:00 on a Friday goes out on Monday at 9:00 PT; a pull request that fails its checks is left out of the message; three unreadable looks skip the send with one letter that names why; a Slack post at 10:00 PT on a Saturday is refused in words; both daylight-saving changes.

**Ref**: UPK-101 and UPK-457 on `origin/backup/main-before-gardens`; the review of 4 Dec of what the station app did that Gardens lost, item 5 of its ten.
