# UPK-545 — A cut check list and superseded cancelled runs never block pr.askBot or pr.gates

ID: UPK-545
Status: ready-for-agent
Type: bug
Created: 2026-12-14
Project: upkeep
Priority: P0

## Why

On 0.1.77, a head's check list came back cut short, and cancelled runs that newer runs had superseded were still counted. `pr.askBot` and `pr.gates` were blocked by them. 0.1.77 already carried UPK-522 (landed 44a8fd98f5) and UPK-531 (landed e2fdc796cc), so their fixes missed this case. An incorrect CI decision ranks P0.

## How it is proved

Read every page of a head's checks, or say the list is incomplete instead of deciding on part of it. A cancelled run with a newer run of the same workflow at the head is superseded and never blocks. Regression with controlled answers: a paged check list, and a cancelled run followed by a passing one, each let `pr.askBot` and `pr.gates` decide on the latest runs.

## Reports

Devbox, 1 filing.

- 163 `581a900dec23` (0.1.77)

## Comments

14 December 2026. Nobody held this. Codex takes it after UPK-544.

14 December 2026, later. Triaged from the filings by Codex's lane, which holds UPK-541 to 546 as one lane.
