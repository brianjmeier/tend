# BD-01 — The visual harness mounts the app once

ID: BD-01
Status: ready-for-agent
Type: bug
Priority: P0
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: none
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: 2026-09-23 board audit, direct manipulation (tooling finding)
Difficulty: S
Model: Opus 5.5
Effort: low

## Problem

`visual.html` evaluates `tooling/visual/src/visual.tsx` twice. The script tag loads
`/tooling/visual/src/visual.tsx`. The `/tooling/visual` alias in `apps/desktop/vite.config.ts:28`
rewrites `@vitejs/plugin-react`'s refresh self-import to a `/@fs/…` URL, and the browser treats that
as a second module. So `createRoot` runs twice (`visual.tsx:445`), two `TendApp` trees mount, and both
keep window key listeners. The detached tree's patches still reach the shared `wiredClient`
(`tooling/visual/src/visual-fixtures.ts:2942-2947`). The console logs "createRoot() on a container
that has already been passed to createRoot()".

The effect on board QA: after a drag, ArrowRight moved the box from x 365.6 back to 301 (the ghost
tree's stale board plus 1), and undo counts doubled. Served from a single URL, the same nudge gives
366.6. Every BD ticket proves itself in this harness, so it has to mount once first.

Evidence: [debug-nudge2.webm](../evidence/2026-09-23-audit/manipulation/debug-nudge2.webm) (the revert), [debug-once.webm](../evidence/2026-09-23-audit/manipulation/debug-once.webm) (correct once the entry is
loaded from one URL).

## Outcome

`visual.tsx` evaluates once, there is one React root, and a key pressed on the board acts once.

## Acceptance criteria

- [ ] A mount counter set by `visual.tsx` reads 1 after load, and the console carries no
  "already been passed to createRoot" warning. Proof: a check script in `tooling/visual/`
  (a BD-02 `smoke` step, or a standalone `check-single-mount.mjs` if BD-02 has not landed) that
  exits non-zero otherwise. It fails on main today.
- [ ] Drag "intake" 80 px right in `?state=whiteboard`, then press ArrowRight once: the box ends
  at the dragged x + 1, and one ⌘Z undoes only the nudge. Proof: a desktop video of that sequence.
- [ ] `bun run check-deps` and `tooling/visual/src/*.test.ts` stay green.

## Scope and non-goals

Tooling only; no product code changes. The fixtures themselves do not change.

## Existing tickets

None. Every other BD ticket depends on this for its visual proof.

## Defaults taken

How to fix it is the implementer's choice between two one-line options: drop the `/tooling/visual`
alias and reference the harness by relative path, or serve `visual.html` so that the script tag
uses the same id as the alias. Either is easy to reverse.

## Comments

2026-09-23 — Filed from the 2026-09-23 board audit (see the spec's Evidence section).
