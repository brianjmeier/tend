# BD-52 — Brian runs the Pencil probe on his iPad, before and after the ink work

ID: BD-52
Status: ready-for-human
Type: task
Priority: P0
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: [BD-42](42-pencil-device-probe.md) (the probe); the second run also by [BD-43](43-wet-ink-layer.md), [BD-44](44-palm-rejection.md) and [BD-45](45-pen-keeps-its-tool.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: split from BD-42 in the 2026-09-23 spec review (the runs need the probe built first)
Difficulty: S
Model: Opus 5.5
Effort: low

## Problem

The ink tickets' thresholds are guesses until Safari on Brian's iPad reports the real values:

- [BD-44](44-palm-rejection.md)'s 36 px palm threshold;
- [BD-43](43-wet-ink-layer.md)'s frame targets, which depend on the event rate and on coalesced events;
- [BD-50](50-pencil-hover-mark.md)'s hover mark;
- [BD-11](11-double-tap-edits.md)'s double-tap and keyboard;
- [BD-46](46-safari-touch-safety.md)'s chrome.

Only Brian holds the Pencil.

## Outcome

Brian runs [BD-42](42-pencil-device-probe.md)'s five-minute script on his iPad twice:

- **First run**: once the probe lands, before the ink work. It sets the thresholds.
- **Second run**: after BD-43, BD-44 and BD-45 land. It checks the result.

An agent (Opus 5.5) files the recordings, and copies each fact onto the ticket it changes.

## Acceptance criteria

- [ ] **First run.** Brian's screenshot of the summary and a screen recording (handwriting, a resting
  palm, a fingertip tap, hover, a double-tap edit, a pinch on the chrome) are filed under
  `backlog/board/evidence/BD-52/`. Each fact is copied, as a comment, onto the ticket it changes: BD-43,
  BD-44, BD-46, BD-50 and BD-11.
- [ ] **Second run**, after BD-43, BD-44 and BD-45. The same recording shows:
  - solid, low-latency ink;
  - no palm marks;
  - the pen inking while a finger moves shapes;
  - the pen dotting an i on a box without selecting it;
  - the pen lassoing and dragging;
  - no rubber-band on the chrome.

## Scope and non-goals

No code. If a run contradicts a ticket, the agent files the contradiction on that ticket and does not
change it here.

## Existing tickets

It runs [BD-42](42-pencil-device-probe.md)'s probe. [DK-06](../../desk/issues/06-ipad.md) (the desk on iPad)
takes any device fact that contradicts it.

## Defaults taken

None. This ticket is Brian's checkpoint.

## Comments

2026-09-23 — Split from BD-42 after the spec review.

2026-09-24 — BD-42's probe code landed through PR #370. The first physical iPad Safari/Pencil run is
now unblocked; this ticket stays ready-for-human. The second run still waits for BD-43, BD-44 and
BD-45. The PR's emulated measurements are not a substitute for either device run.
