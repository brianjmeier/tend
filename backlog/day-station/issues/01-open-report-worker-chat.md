# DAY-01 — Open the report Worker chat from Day

ID: DAY-01
Status: done
Type: task
Priority: alpha
Created: 2026-09-29
Blocked by: none
Spec: [Day station plan](../plan.md)

## Problem

Day can prepare a report with a Worker, but the Day page does not give Brian a
clear way to open that Worker's conversation and continue talking there.
Brian chose opening the existing report Worker chat from Day.

## Outcome and acceptance

- A visible action on Day opens the report Worker's existing chat, including
  after switching tabs or restarting Tend. It must identify the actual Worker
  that owns the report rather than guessing from a title.
- If no report Worker exists, the action states that plainly and never starts
  an unexpected Worker or invents a conversation.
- The Day report and Worker chat remain linked through the authored Day state
  and ordinary Tend navigation; core does not interpret Day-specific fields.
- Exercise the installed desktop flow with computer use after focused tests.

## Comments

2026-09-29 — Brian explicitly chose “Open the report Worker chat from Day”
when asked how he should talk to Day. Implementation is pending.

2026-09-30 — Done differently, and superseded by Brian's Q1 ruling on the Day
assistant + Night proposal. The report sweep stays its own job session and is
never opened for chat. It returns JSON parsed from its last message, so
chatting into it would corrupt a resumed report. The chat is now **Day's
assistant**: one standing session Day owns. The sun press **Talk to Day** in
Day's header opens it beside the page, and so does the same entry in the
station's ⋯. Day finds it by its `day-assistant` ref after a tab switch or a
restart, and respawns it if it is gone. The assistant reads reports through
`readReport` and can run a fresh sweep. See
`docs/adr/2026-09-30-day-assistant.md`. The installed-desktop computer-use
check is still owed: nothing has been installed.
