# DAY-01 — Open the report Worker chat from Day

ID: DAY-01
Status: ready-for-agent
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
