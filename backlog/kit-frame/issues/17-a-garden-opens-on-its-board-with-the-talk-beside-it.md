ID: FRAME-17
Status: done
Type: task
Created: 2026-11-27
Project: upkeep
Blocked by: nothing; ruled "Both now, then 0.1.10" (FD-R44, FD-R45)
Spec: [The app drawn from the kit](../spec.md)

# A garden opens on its board with the talk beside it

**Why**: Brian, 27 November, looking at a Gardener's garden on dev-brian: "the default view of that tendy not being the chat or an empty board but being those "safety state", "working here" all that is weird. I kinda dont get it. I dont find it as importnat as the rest." The garden opened on Working here, Held here and Safety; the conversation was behind the foot's talk field and what the Tendy draws came last.

**What**: Ruled "Board, talk beside": the board takes two thirds and the conversation one third (his starter board of 13 November). Working here shows only when the garden has Tendies. Held here, the list of calls Safety refused and Databases move behind one Details press. Home is unchanged.

**How it is proved**: Shots of a Gardener's garden and a Builder's garden at 1440 opening on board and conversation, the same at 380, and the Details press open.

**Ref**: `toolkits/board/index.ts` (`LEAD_TEMPLATE`, `GARDEN_TEMPLATE`); the `details`, `tendies`, `holds`, `listed`, `board` parts.

## Comments

2026-11-28: built and reviewed on `brian/frame-joined`, whole suite green on the join; waits for the look on the installed 0.1.10 (Mac and dev-brian).

2026-11-28: seen on the installed 0.1.10: the Gardener's garden on dev-brian opened on board and conversation with Details at the head, with nothing for the person to do; the phone at its width shows the board alone with the foot's talk field. Follow-ups: FRAME-20, FRAME-21, FRAME-22.

2026-12-13: Held here leaves Details again, by Brian's word "make listeners visible on the board by default": it stands last in the body of the worker and lead boards. Databases and Safety stay behind Details.
