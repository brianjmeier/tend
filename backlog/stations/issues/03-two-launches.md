# ST-03 — Two launches: stock first, customizable second

ID: ST-03
Status: ready-for-human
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

- [ ] **Stock (first launch):** natives only, all on, Workers fixed; Settings
  shows them as facts; no install, no detach, no contexts root in the UI. The
  SDK still exists and Brian keeps running his written contexts, but a stranger
  never sees a directory. Brian confirms which natives: the artboards assume
  Workers, Inbox, Pull requests.
- [ ] **Customizable (second launch):** switches on natives (ST-06), install
  from a URL (ST-07), detach per row (ST-05), the Context Builder as the way to
  write one (CB-01), the contexts root as a path in Settings. Possibly its own
  name.
- [ ] `backlog/launch-decoupling/spec.md` records the two launches; ST-05 and
  ST-06 are marked second launch; LD-02's page describes only the stock
  version.
- [ ] The bar for Tiago's and Nakul's copies is the stranger's: an installed
  build that updates itself (REL-04) and a page that says what it is (LD-02).
  Not open source until the launch shape is chosen.

## Comments

2026-09-18 — Filed from the canvas (PO-03, PluginMain "Which launch gets which
door") into the Stations project.
