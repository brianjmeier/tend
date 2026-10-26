ID: IB-11
Status: needs-triage
Type: task
Created: 2026-10-25
Spec: [Between now and Tendy](https://claude.ai/artifact/9a8ViZGAEidmXMds6XpjLR)

# The nudger reminds a quiet Slack ask, then brings it to Brian

**Why**: Brian named a Slack nudger without defining it. The nearest rules on record are the herald's: "don't be annoying or repetitive", read the channel and threads first, no correction follow-ups, if nothing survives send nothing, and "don't ping someone before their morning". Today a reviewer who does not answer is noticed by Brian or by nobody.

**What**: Under the definition in IB-Q1: an open Slack ask with no reply from its person for N of their working hours gets one short reminder in its thread, at most K, never on a quiet day (IB-05), never if the person or Brian wrote in the thread since the last post. After the last reminder the ask goes to Brian's Attend list ("Charvi has not answered #3580 since Tue 14:10"). Every reminder is a ledger row.

**How**: A station timer over the asks record on each tick, not a monitor: an ask outlives its asker (TP-01) and monitors are capped and deleted with their Worker. Owed `remind:<ask>:<n>` with receipts. Working hours and time zone per person in the rules file. The reminder is a template from that file; no model. Code name `remind`, since `nudge` is the PRs lane that asks the review bot (`prs/lanes.ts:396`).

**Ref**: dev-brian `herald-notes.md` ("Before EVERY post", timezones on 23 Oct); IB-01, IB-05, IB-10

**Now**: Reviewers get one polite reminder without Brian or a session.

**Toward Tendy**: A policy every scarf's asks get for free.

## Comments
