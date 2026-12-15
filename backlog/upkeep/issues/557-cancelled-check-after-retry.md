# UPK-557 — A cancelled check still counts as a CI failure after a reported retry passed

ID: UPK-557
Status: needs-info
Type: bug
Created: 2026-12-15
Project: upkeep
Priority: P0

## Why

On 0.1.83, `pr.view` showed red CI and `pr.owes` asked for a fix after a later check of the same name passed. This build includes UPK-522 and UPK-545. Those fixes cover newer workflow runs and pagination. A name alone cannot distinguish a retry from two independent jobs.

With a complete list at one head, replaying a cancellation then a pass through `ciOf` and `owes` clears the debt for a higher run number in the same workflow and event. Both results survive under the same run number, or with a suite but no workflow identity. An incomplete list can also leave CI red. The report does not distinguish these cases.

## Missing fact

At the same head, what showed the pass replaced the cancellation? For the two checks, give only whether the app, suite, workflow and event matched, the relative run and attempt numbers if known, and whether `pr.view` showed `facts.checks` as a list or `null`. Was the base the default branch? A stacked pull also reads the head’s check runs separately. Omit names, links and identifiers.

## How it is proved

Replay that pair in both orders with controlled GitHub replies. With a complete list and a confirmed replacement, only the replacement counts: a pass leaves no failed check or CI debt on an otherwise green head, and a pending retry stays running. Check `pr.view` and `pr.owes` together. A cancellation with no replacement, an independent failing job of the same name, and an incomplete list must never turn green.

## Reports

- `e88054744065` — one filing on 0.1.83, 15 December 2026 at 02:21 UTC.
