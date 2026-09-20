# ST-05 — Two doors on first run / detach

ID: ST-05
Status: ready-for-agent
Type: task
Created: 2026-09-18
Blocked by: [CA-02](../../context-authoring/issues/02-editable-examples.md), [ST-03](03-two-launches.md)
Spec: [Stations](../spec.md)
Was: LD-08

## Problem

Tiago at 30:21: the person being onboarded is not going to learn the DSL.
Brian's answer at 31:38 was Create React App's eject: agree on a couple of
basic contexts that are somewhat generic ("these ones are too particular for
my workflow"), ship them inside the app and keep them updated with Tend; a
detach copies their source into the user's contexts folder, where it becomes
theirs.

Under ST-03 the detach is a second-launch verb, not a first-run door: the
stock launch ships the natives with no door at all. This ticket is the detach,
drawn as a first-run choice only if the second launch keeps one.

## Outcome

A stranger reaches a first session with no authored file; a detach produces
editable sources that activate through ordinary discovery; the shipped set
keeps updating until detached.

## Acceptance criteria

- [x] The natives (CA-02's examples) are hosted from the app bundle's resource
  paths, the way remote daemons already receive packaged resources; they update
  with every release.
- [x] `Detach` on a native's row in Settings copies its source into the
  contexts root under its own name; from then on it is the user's (rename, add
  actions, change the view) and stops tracking Tend. The copy activates through
  ordinary discovery and reload; nothing else is written.
- [x] Each example is installable unedited: the detach copies it byte for
  byte and it runs (CA-02's new criterion).
- [ ] The First run artboard's two doors (Use it as it comes · Detach and make
  it yours) are drawn only in the customizable launch; the stock launch shows
  no door.
- [ ] Open for Brian: is a detach reversible; does a detached copy on a remote
  machine come from the Mac's copy or from each daemon.

## Comments

2026-09-18 — Filed from the canvas (LD-08, First run artboard) into the
Stations project. Its consumer relationship with CA-02 is recorded on CA-02.

2026-09-20 — Built in PR B: the natives (Shells and PR Babysitters) are hosted
from the app bundle's resource root and update with the app; Settings ›
Contexts › Shipped gives each a switch and Detach, and Detach copies the
native's source into the contexts root under its own name, where it activates
through ordinary discovery and reload. What did not: Workers fixed-on waits for
a stock Workers (CA-02); the first-run door is not drawn.
