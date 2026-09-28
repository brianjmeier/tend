# UX-16 — A native device pass for the failed-view recovery states (iPhone, iPad, VoiceOver, touch)

ID: UX-16
Status: ready-for-human
Type: task
Priority: unprioritized
Created: 2026-09-23
Blocked by: none
Spec: [Desktop and mobile UX](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: [UX-09](09-context-view-recovery.md) AC3 and AC5b (closing proof rows #5 and #8); the 2026-09-23 UX gap pass
Difficulty: S
Model: Fable 5.1
Effort: medium

## Problem

`backlog/success.md` requires phone and iPad simulator evidence for touch and assistive behaviour,
and says browser resizing is geometry evidence only. UX-09's evidence (on `claude/close-gaps-ux`)
is Chromium at the device viewports (88 PNGs), jsdom tests, and real-browser probes (roles, focus,
boxes). There is no simulator on the agent's box, so UX-09 #8 is only partially verified
([closing proof](../../closing-proof-2026-09-23.md), UX-09 row #8).

## Outcome

A VoiceOver and touch run on iPhone and iPad covers the three failures, the sentence popover and
the five recoveries. It is recorded under `backlog/ui-ux-audit-2026-09-04/evidence/`.

## Acceptance criteria

- [ ] Brian runs it on his devices, or waives it in writing here and in UX-09 (why this is
  `ready-for-human`).
- [ ] Focus lands on Retry and on the word, as `probe.json` says.
- [ ] The sentence opens by tap and by VoiceOver.
- [ ] A busy press refuses a second tap.
- [ ] The last-good view stays whole during a reload.
- [ ] Both appearances; recordings or captures committed.

## Comments
