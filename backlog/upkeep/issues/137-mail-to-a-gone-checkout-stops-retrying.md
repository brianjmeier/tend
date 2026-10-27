# UPK-137 — Mail to a session whose checkout is gone stops retrying, and its sender hears why

ID: UPK-137
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

R-216 (report 112). The devbox's prs-workers freed the checkout of session sess-dd5c88c6-925a (THE-6068) while mail for it was still queued. From 21 to 27 Oct, Tend tried to wake it 276 times ("The working directory … could not be resolved"). The mail never arrived and the sender was never told. `isReadyFor` in `apps/daemon/src/sessions/mail-delivery.ts` treated every not-ready state as temporary. Nothing told a missing working directory apart from "booting", so revive failed on each wake.

## What

- `MailReadiness` has a new kind, `gone`. The session host returns it for a resting conversation whose absolute `launch.cwd` is not a directory. The composition root checks this with `statSync`; it is injected as `directoryStands`.
- When mail delivery finds a session `gone`, it cancels that session's wakes and reports once. Its queued mail is marked undeliverable (the delivery watermark moves past it), and each agent sender gets a notice from station `tend` that quotes the message and gives the reason. Each notice has a stable id, so a daemon restart never tells a sender twice.
- `sessions.send` to a gone session is refused with the same reason.
- When the checkout comes back, new mail is delivered again. Mail already marked undeliverable stays undelivered.
- Station side (`examples/stations/brian/lib/worker-lifecycle.ts`): the idle-clone reclaim is shared by Workers, PRs, Backlog and Retrospective. It keeps the clone of a session that still has unspoken mail, checked through `tend.sessions.messages`. That call is feature-detected, and a message only counts as queued when it says `spoken: false`. Against a tend without either, the clone goes after the day as before.
- Limit: "undeliverable" is held in memory. If the daemon restarts and the checkout has also been recreated, mail that was already reported undeliverable would be delivered late. Persisting the mark would add a mailbox field and its decoders. Do that if it ever matters.

## Comments

- Landed in the commit "fix(mail): stop retrying mail to a session whose checkout is gone, and tell its senders".
