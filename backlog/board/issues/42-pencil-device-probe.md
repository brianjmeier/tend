# BD-42 — A Pencil probe page reports what Safari gives the board

ID: BD-42
Status: done
Type: task
Priority: P0
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: none
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: 2026-09-23 board audit, Apple Pencil and ink (what Safari exposes, unverified in emulation)
Difficulty: S
Model: Opus 5.5
Effort: medium

## Problem

Chromium emulation cannot prove Safari. The following facts decide the ink work's thresholds, and none
of them is verified:

- whether Safari caps `pointermove` and rAF at 60 Hz on a ProMotion iPad;
- whether `getCoalescedEvents()` and `getPredictedEvents()` are present (Safari 18.2 shipped them:
  https://webkit.org/blog/16301/webkit-features-in-safari-18-2/);
- whether Pencil hover on M2 and later iPads (iPadOS 16.1+) arrives as `pointermove` with `buttons` 0;
- the `width` and `height` Safari reports for a fingertip and for a resting palm;
- whether two taps synthesise `dblclick`, and whether the keyboard appears on a double-tap edit;
- whether the board's chrome rubber-bands or pinches.

Pencil double-tap and Pencil Pro squeeze are not exposed to web content at all
(https://developer.apple.com/documentation/uikit/apple-pencil-interactions,
https://developer.apple.com/forums/thread/730985). D-07 asks for real device input evidence.

Brian cannot measure any of this until a probe exists, so this ticket builds the probe. Brian's runs are
[BD-52](52-pencil-probe-runs.md).

Evidence of the emulated numbers: [report.json](../evidence/2026-09-23-audit/pencil/report.json), [report2.json](../evidence/2026-09-23-audit/pencil/report2.json), [unretained audit log](../evidence/2026-09-23-audit/README.md),
[unretained audit log](../evidence/2026-09-23-audit/README.md).

## Outcome

The daemon-served board page gains a probe mode, `?probe=pen`. It logs:

- pointer rates, with and without coalesced events;
- whether predicted events are available;
- pressure and tilt ranges;
- touch contact sizes, for a fingertip and for a palm;
- hover events;
- whether two taps synthesise `dblclick`.

It shows a summary Brian can screenshot, and it prints the five-minute script that BD-52 runs:
handwriting, a resting palm, a fingertip tap, hover, a double-tap edit and a pinch on the chrome.

## Acceptance criteria

- [x] The summary reports pointermove Hz (plain and coalesced), whether predicted events and hover are
  present, fingertip and palm contact width and height, and whether two taps produce a `dblclick`. Proof:
  a unit test of the summary reducer over recorded event streams.
- [x] The page runs in emulation with BD-02's pen and touch drivers, and the summary fills in with the
  emulated values. Proof: a desk and iPad-landscape screenshot linked here.
- [x] The probe is off by default and sends nothing: without the query parameter the board is unchanged,
  and the summary stays on screen. Proof: `BoardCanvas.test.tsx`.

## Scope and non-goals

The probe is a query-parameter mode in the renderer, off by default. It collects nothing and sends
nothing. Running it on the device is [BD-52](52-pencil-probe-runs.md).

## Existing tickets

Also serves [DK-06](../../desk/issues/06-ipad.md) (the desk on iPad) if a device fact contradicts it.

## Defaults taken

The probe lives behind `?probe=pen` and can be deleted after BD-52's second run.

## Comments

2026-09-23 — Filed from the 2026-09-23 board audit (see the spec's Evidence section).

2026-09-23 — Revised after the spec review, and split. As filed, this ticket was ready-for-human for a
probe that did not exist yet, so no agent would pick it up and Brian had nothing to run. This ticket now
builds the probe (ready-for-agent), and [BD-52](52-pencil-probe-runs.md) holds Brian's two runs
(ready-for-human).

2026-09-24 — The reviewed probe code landed through PR #370, a linear replacement for #321. Reducer,
component and BoardCanvas tests, types/dependencies, desktop/mobile/sidecar builds and exact-head
desktop/iPad emulated visual proof passed. The [BD-42 evidence](../evidence/BD-42/README.md) carries
the emulated screenshots and video. BD-52 remains ready-for-human for Brian's physical Safari/Pencil
runs; emulation does not answer its device questions.
