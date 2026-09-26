# BD-02 — One script proves a board change with a mouse, a finger and a Pencil

ID: BD-02
Status: ready-for-agent
Type: task
Priority: P0
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: [BD-01](01-harness-mounts-once.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: 2026-09-23 board audit, direct manipulation and Apple Pencil audits (their drivers)
Difficulty: M
Model: Fable 5.1
Effort: medium

## Problem

The audit agents each wrote their own drivers (`lib.mjs`, `desktop.mjs`, `ipad.mjs`, `bench.mjs`,
`pw/*.mjs`; see [bench.mjs](../evidence/2026-09-23-audit/pencil/bench.mjs) and [bench2.mjs](../evidence/2026-09-23-audit/pencil/bench2.mjs)). Every BD ticket asks for video proof on
desktop and iPad, with a Pencil where it matters, and D-07 says a responsive screenshot does not
prove input. `tooling/visual/board-fullscreen.mjs` and `shot.mjs` take stills; nothing drives
touch or pen pointers or measures frame timing.

## Outcome

`bun tooling/visual/board-proof.mjs --scenario <name> [--profile desk|ipad-land|ipad-port] [--prod]`
opens `visual.html?state=whiteboard`, plays a scripted interaction with a mouse, a finger (CDP
`Input.dispatchTouchEvent`) or a pen (CDP `Input.dispatchMouseEvent` with `pointerType: "pen"`,
force and tilt), records a video and step screenshots into `.cache/board-proof/<scenario>/`, and
prints the facts the scenario asserts (for example a shape's geometry mid-drag).

## Acceptance criteria

- [ ] Three profiles: desk 1440×1000 (mouse), iPad landscape 1366×1024 and iPad portrait 1024×1366
  (`hasTouch`, `isMobile`; touch and pen). Proof: `--scenario smoke` produces a webm and screenshots
  per profile; they are linked from this ticket.
- [ ] Scenarios are one small file each under `tooling/visual/board-scenarios/`, with a documented
  shape (steps, printed facts, exit code), and `smoke` is the only scenario this PR adds. Each BD
  ticket's own PR ports its audit finding as its "before" scenario, which exits non-zero on main with
  the audit's measured fact:
  - letter-key in BD-03;
  - move-drag in BD-06;
  - shift-resize in BD-07;
  - pen-stroke in BD-41, extended with timing in BD-43;
  - palm in BD-44;
  - eraser in BD-47.

  Proof: the scenarios folder's README and the `smoke` run.
- [ ] A frame-timing helper records p50/p95 event-to-paint (rAF after the input) and long tasks
  (PerformanceObserver) in the page and prints them; `--prod` runs against `vite build` + `vite preview`
  so the numbers are not dev-build inflated. BD-05 and BD-43 use it.
- [ ] Chromium comes from `/opt/pw-browsers` through `executablePath`; the script never installs a
  browser. It never touches `~/.config/tend/`.

## Scope and non-goals

Tooling only. Not part of `bun test` or local CI: each board PR runs its scenario and attaches the
output. A real-device check is separate: [BD-42](42-pencil-device-probe.md) builds the probe, and
[BD-52](52-pencil-probe-runs.md) is Brian's run.

This ticket is sized M: the three profiles, the touch and pen drivers, the timing helper and `--prod`
are one PR. The ported scenarios are not part of it.

## Existing tickets

None.

## Defaults taken

Output under `.cache/board-proof/` (ignored). The PR author copies what the PR cites into
`backlog/board/evidence/BD-NN/`.

## Comments

2026-09-23 — Filed from the 2026-09-23 board audit (see the spec's Evidence section).

2026-09-23 — Revised after the spec review. It is sized M, not S. The six ported "before" scenarios moved into their own tickets' PRs (BD-03, BD-06, BD-07, BD-41, BD-43, BD-44, BD-47), so this ticket is the drivers, the smoke scenario and the timing helper.
