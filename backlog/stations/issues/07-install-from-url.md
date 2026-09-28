# ST-07 — Install a context from a URL

ID: ST-07
Status: needs-triage
Type: task
Created: 2026-09-18
Blocked by: [SDK-07](../../sdk-generality/issues/07-validate-read.md), [ST-06](06-native-switches.md)
Spec: [Stations](../spec.md)
Was: CFG-06
Difficulty: L
Model: Opus 5.5
Effort: high

## Problem

A context is a directory: `tend.context.ts` built for bun, `tend.view.tsx`
built for the browser, discovered under one contexts root, hosted through a
manifest, activated by a reload. Nothing about that changes. What a plugin
system adds is provenance: where a context came from decides who updates it,
whether it can be switched off and whether you may edit it. Three origins
exist or are ticketed (native, detached, written). The fourth, installed, has
no ticket: a git URL or a package, pinned to a version, unpacked under the
contexts root beside yours.

Brian's reason against this at launch is maintenance: a catalogue with no
community. The model answers it: Tend maintains the natives only; a catalogue,
if one ever exists, is a list of URLs and the community carries its own. Copy,
not link: no registry to run, no runtime plugin loader, no second module
system; the daemon's existing build does the work.

## Outcome

`Install` takes a URL and a pin, unpacks source you can read under the
contexts root, records the pin in the manifest, and offers an update press
when the pin moves.

## Acceptance criteria

- [ ] Settings › Contexts gains `Install from URL`: a git URL or a tarball, a
  tag or commit; the source is unpacked read-only by convention under the root
  and the manifest records origin and pin.
- [ ] SDK-07's validate read is the gate: an install that does not validate is
  refused with the reasons and nothing is written.
- [ ] An installed context shows an `installed · 0.3` chip, a switch (ST-06),
  a `Detach` (ST-05, removes the pin) and an update press when the pinned
  source moves ("0.4 is available").
- [ ] Second launch (ST-03).

## Open questions for Brian

Does an installed context run on a remote machine from the Mac's copy, or does
each daemon fetch its own pin? Do natives ship compiled, or as source the app
hosts from its own bundle? Is a detach reversible?

## Comments

2026-09-18 — Filed from the canvas (CFG-06, PluginMain, PluginLifecycle) into
the Stations project. Needs triage: scope and whether it is in the second
launch at all.

### 2026-09-22 — spec review

Spec: **major-gaps**. Proposed status: **needs-triage**.
Ranked **#91 (P3)** in the 2026-09-22 prioritization.
Assignment: L · Opus 5.5 · high effort — Provenance/security model for pinned installs with genuine unresolved ambiguity — needs ADR-level thinking before implementation.

Definition gaps:

- Three open questions for Brian (remote-machine fetch behavior, compiled-vs-source natives, detach reversibility) are unresolved, blocking real acceptance criteria.
- Depends on SDK-07 (validate read) and ST-06 (switches), neither of which is built (ST-06's claimed build is stale, see ST-06).

Needs Brian:

- Does an installed context run on a remote machine from the Mac's copy, or does each daemon fetch its own pin?
- Do natives ship compiled or as source the app hosts from its own bundle?
- Is a detach reversible?

Still waits on: SDK-07, ST-06.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

2026-09-23 — ST-03 decided by Brian: this ships in launch 1 behind the beta setting flag. The flag's label, the docs and the README say it is beta; nothing else in the UI is marked. It is not parked for a second launch. See the launch-decoupling spec, "Launch shape".
