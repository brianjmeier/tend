# DAY-10 — A station change can be drafted from another machine

ID: DAY-10
Status: needs-triage
Type: feature
Priority: later
Created: 2026-10-02
Spec: [Day station plan](../plan.md)
From: [DAY-07](07-cross-machine-stations.md) (option C1)

## Problem

Workers' replacement verbs write the draft into a directory on Workers'
machine (`stationSource`) and stage it from there (`replaceStation`). The asks
record that holds the person's Allow is a file on that same machine. An agent
on another machine (Day's assistant on the Mac, with Workers on dev-brian) can
call the verbs, since DAY-07 grants reach across the link. But it cannot edit
a draft that lives on the other machine, and Day cannot see the ask to draw
its Allow row.

For now Day runs where Workers runs (Brian, 2026-10-01).

## Outcome

- `stationSource` can answer the draft's files inline, and `replaceStation`
  can stage inline files, when the caller is on another machine.
- Day reads the open replacement asks from the station that holds them,
  without reading a file on its own disk.
- Core stays workflow-agnostic. If the action context needs the caller's
  machine, that is the generic piece.
