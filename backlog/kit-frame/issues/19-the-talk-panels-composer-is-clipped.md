ID: FRAME-19
Status: in-review
Type: bug
Created: 2026-11-27
Project: upkeep
Blocked by: the first install being tested, and Brian's word (FD-R38)
Spec: [The app drawn from the kit](../spec.md)

# The talk panel's composer is clipped at the panel's bottom at times

**Why**: Seen on 0.1.9 on 27 November in a window about 1000 px wide and 640 px tall: with a long conversation the composer's lower edge sat under the panel's bottom edge. Also seen: the update band and the outage band push the whole frame down while they show.

**What**: The composer is whole at every panel height; the conversation above it takes what is left and scrolls.

**How it is proved**: Shots of the talk panel with a long conversation at window heights 600, 720 and 900, the composer whole in each.

**Ref**: the talk panel in `apps/app/src`; FRAME-17 moves the conversation into the garden's body at wide widths, the panel stays for narrow ones.

## Comments

2026-11-28: built on brian/night-talk. The composer keeps its whole height and the transcript above takes what is left (the conversation is a grid: transcript minmax(0,1fr), composer auto); the seal bed measures it inside the panel at 600, 720 and 900 px tall windows. The bands: with a 48 px band in place on the scratch daemon the frame shrinks under it and its lower edge stays at the window's foot, so nothing was changed there.

2026-11-28, review fixes: what sits above the composer (asks, review notes, widgets) takes at most half the panel and scrolls in its own box, so with three asks at a 600 px window the conversation keeps room and the composer stays whole (seal bed).
