# UX-19 — A refusal toast wraps to the screen instead of running off it

ID: UX-19
Status: done
Type: bug
Priority: unprioritized
Created: 2026-09-23
Blocked by: none
Spec: [Desktop and mobile UX](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: PR #307's UI tour, finding 5 (pre-existing on main `c81663e3`)
Difficulty: S
Model: Fable 5.1
Effort: medium

## Problem

A refusal toast is one line. The kit's `Toast` (`packages/kit/src/overlays.tsx`) is a fixed
`h-8`, `whitespace-nowrap` pill centred with `left-1/2 -translate-x-1/2`, so a long sentence
grows the pill past both edges of the window. The revive refusals are the long ones: on the
desktop they run off both sides, and on the phone most of the sentence is off screen, so the
person cannot read why their conversation did not revive. The toast is the same on main
`c81663e3`; #307 only gave it longer sentences to carry. Every caller shares it:
`SessionSurface`, `Shell`, `App`, `BoardCanvas` and `DeskStage`.

## Outcome

A toast is never wider than the window less its gutters. A long sentence wraps onto as many
lines as it needs, stays centred, and keeps its icon beside the first line. A short toast looks
as it does today. On the phone it sits clear of the safe area as it does now.

## Acceptance criteria

- [x] `Toast` caps its width at the viewport less a gutter on each side and wraps its text; a
  one-line toast keeps today's height and look. The kit's sheet (`KitSheet.tsx`) shows a short and a
  long toast.
- [x] A test proves a long refusal wraps inside the window at desktop width (1440) and phone width
  (390): the toast's box stays inside the viewport and its full text is present.
- [x] Design-system and contrast tests stay green.
- [x] Visual proof, before on main and after, on desktop and phone, light and dark: the OpenCode
  refusal in the kit (main had no OpenCode program), the missing-pi revive
  refusal in the app, and one short toast unchanged.

## Evidence

The tour's evidence folder:
[`backlog/cli-first-citizen/evidence/2026-09-23-307-rulings/`](https://github.com/brianjmeier/tend/tree/claude/provider-feature-linear/backlog/cli-first-citizen/evidence/2026-09-23-307-rulings)
(finding 5 in its `README.md`). Open these files there:

- `desktop-light-08-opencode-revive-refused.png`, `desktop-dark-08-opencode-revive-refused.png`:
  the refusal runs off both edges on the desktop.
- `phone-light-08-opencode-revive-refused.png`, `phone-dark-08-opencode-revive-refused.png`: most of
  the sentence is off the phone's screen.
- `phone-light-10-missing-pi-revive-refused.png`, `phone-dark-10-missing-pi-revive-refused.png`,
  `desktop-light-10-missing-pi-revive-refused.png`: the missing-pi refusal, the same way.
- `desktop-light-08-opencode-revive-refused.webm`: the refusal as it appears.
- `capture-output.txt`: the refusal sentences verbatim.

## Comments

- 2026-09-23 — Filed from PR #307's UI tour. Happens on main `c81663e3` too.
- 2026-09-25 — [#382](https://github.com/brianjmeier/tend/pull/382) merged.
  Chromium's 1440px and 390px geometry gate, kit sheet and before-and-after
  captures are in [UX-19 evidence](../evidence/2026-09-23-ux-19/README.md).
  The OpenCode frames use the kit because that program was absent on the
  original main; the missing-pi frames use the real app.
