# DAY-07 — Day's cross-station features work across machines

ID: DAY-07
Status: needs-triage
Type: feature
Priority: later
Created: 2026-10-01
Blocked by: DAY-05 (tend#455)
Spec: [Day station plan](../plan.md)

## Problem

From the DAY-05 review: two things assume Day and the station it works with run
on the same daemon.

1. **Context replacement.** Drafts are written on Workers' machine and the asks
   record is per machine. If Workers runs on the devbox and Day on the Mac, the
   assistant can't edit the draft and Day can't see the ask to Allow/Refuse it.
2. **`tend.stations.actions()`** lists only stations this daemon hosts, so a
   station on another machine is missing from "What the assistant may do".

Day runs on the devbox for now (Brian, 2026-10-01), where Workers runs, so
neither bites today. Both are the same machine-crossing gap.

## Outcome

Replacement drafts and asks, and the action listing, reach across machines the
same way the rest of the cross-station requests do; tested with a two-daemon
setup.
