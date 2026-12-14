# UPK-545 — A superseded CI run or bot answer never decides a head

ID: UPK-545
Status: needs-triage
Type: bug
Created: 2026-12-14
Project: upkeep
Priority: P0

## Why

Revision 163, on 0.1.77, reports a superseded CI run or bot answer counting at a head. 0.1.77 already carried UPK-522 (landed 44a8fd98f5) and UPK-531 (landed e2fdc796cc), so their fixes missed this case. An incorrect CI decision ranks P0.

## How it is proved

Triage from the filing: what was superseded, and what the loop decided because of it. Write the outcome here and move the ticket to `ready-for-agent`. Regression with controlled run and review answers.

## Reports

Devbox, 1 filing.

- 163 `581a900dec23` (0.1.77)

## Comments

14 December 2026. Nobody held this. Codex takes it after UPK-544.
