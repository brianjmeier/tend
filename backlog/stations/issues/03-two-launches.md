# ST-03 — Two launches: stock first, customizable second

ID: ST-03
Status: done
Type: decision
Created: 2026-09-18
Spec: [Stations](../spec.md)
Was: PO-03

## Problem

Brian, near the end of the Nakul call: "if I get like a basic version, like
you said, that is just stock and you cannot customize anything, I'm probably
going to start there", and then "eventually we launch the version that has
plugins or something like that". His reason against plugins at launch is the
maintenance burden of a catalogue with no community yet. Nakul's audience
point: Cursor and Eclipse were liked because you could toggle what you wanted;
the audiences for stock and customizable differ, so they may carry different
names.

Today nothing in the backlog says which launch is which. LD-02 writes the
stranger's page, ST-05 draws a detach door on first run, ST-06 draws switches;
each assumes a different launch.

## Outcome

The launch-decoupling spec says which launch is which and what each contains;
the tickets under it are marked for one or the other.

## Acceptance criteria

- [x] **One public launch named Tend.** Stock use starts with Workers, Pull
  requests and Tunnels managed by Tend and all on; Workers is always present.
- [x] Customization is a beta in that same launch, behind one labelled setting:
  native switches (ST-06), Customize (ST-05), URL install (ST-07), Station
  builder (CB-01), and the authored stations directory. The first-run page
  leads with stock use and gives beta authoring a short separate section.
- [x] [Launch decoupling](../../launch-decoupling/spec.md#launch-shape-st-03-brian-2026-09-23)
  records Brian's 2026-09-23 ruling. The implementation tickets remain open;
  this decision ticket closes only the choice of launch shape.

## Comments

2026-09-18 — Filed from the canvas (PO-03, PluginMain "Which launch gets which
door") into the Stations project.

2026-09-23 — Brian chose one stock public launch with customization available
as a labelled beta in the same build. The old two-launch criteria above were
replaced by the explicit ruling in the launch-decoupling spec. This closes the
decision, not ST-05/06/07 or the beta setting implementation.
