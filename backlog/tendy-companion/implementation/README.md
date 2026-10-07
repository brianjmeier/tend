# Implementation checkpoints — October 6, 2026

**Latest continuation:** [next-phases manifest](snapshot-next-phases-2026-10-06.json)
and [complete WIP patch](next-phases-wip-2026-10-06.patch). This patch includes
the earlier work; do not apply it together with an earlier complete patch.
The exact standalone 05/06 code is published in draft PRs
[#532](https://github.com/brianjmeier/tend/pull/532) and
[#534](https://github.com/brianjmeier/tend/pull/534), both targeting
`codex/tendy-companion`, neither merged. [Continuity receipt](continuity/README.md)
includes exact-phase06 proof and its layering repair. [Actual Goals receipt](day-proof/goals-receipt.md)
captures the desktop candidate; the latest small UI retakes/PR remain pending.
Actual isolated mobile Goals editing is blocked by the canvas-scaled viewport,
not by the transport. The current human question is overview then full-size
Open view, or a main view full-size by default, preserving the same iframe/draft
and independent arrangement. Later phases are not complete. GitHub CI jobs
could not start because of account billing/spending limits; local source-matched
passes are recorded independently.

## Completed TENDY-05 checkpoint

**Current: TENDY-05 complete in `/Users/brianmeier/.codex/worktrees/81bf/tend`.**
The candidate remains uncommitted and isolated. It is not installed or a general
Tendy release. [Integration receipt](evidence/tendy05-2026-10-06/README.md) records
green types, strict link integration, real persistence/restart and a compiled
desktop source-refresh/edit proof, including the draft-loss regression it found.

- [Current manifest](snapshot-tendy05-2026-10-06.json): 40 application/test paths,
  three verification sources, hashes, exact scopes and cleanup.
- [Current complete patch](integrated-wip-2026-10-06.patch): against application
  baseline `41a82ffe8`. Forward reconstruction, all resulting hashes and reverse
  checking passed. Use this patch on a clean matching baseline **instead of** the
  original patch; never apply both. It includes the verification sources.
- [Executable proof](verify-live-view.ts), [desktop entry](live-view-browser.tsx)
  and [HTML](live-view-browser.html): use a fresh verify-tend `serve` manifest.
  The desktop entry explicitly selects the trusted loader. The default isolated
  page/mobile bridge remains unavailable for named board views.

Next are [TENDY-06](../issues/06-prove-inherited-assistant.md) and
[TENDY-07](../issues/07-live-goals-today-board.md). No actual Goals registry/template,
AFK-independent policy, termination/Pause migration or mobile bridge was added.

## Original handoff checkpoint — historical

**Original state: isolated WIP, not release-ready.** Application source remained
uncommitted in the originating worktree. This directory makes it portable for a new
agent without treating passing component tests as a completed feature.

## Recover the work

- [Patch](wip-2026-10-06.patch): all 28 changed/new application files.
- [Manifest](snapshot-2026-10-06.json): baseline commit, before/after SHA-256,
  patch hash, file list and verification scopes.
- Fresh full diagnostic logs: [core](core-types-2026-10-06.txt),
  [UI](ui-types-2026-10-06.txt), [examples](examples-types-2026-10-06.txt).

Baseline checkpoint: `aabc569d2ad0b0f96d13b2f07ccb0aed1f801c8b`.
Application source before this patch matches production main `41a82ffe8`.
The baseline also includes local delivery/framing records and the Day
session's documentation-only decisions commit.

If using the existing `/Users/brianmeier/.codex/worktrees/2c4b/tend` checkout,
inspect `git status` and the manifest first: the patch is already present in the
working files. **Do not apply it twice or reset it.**

On a fresh isolated checkout containing this handoff and unchanged application
source, after checking the manifest:

```sh
git apply --check backlog/tendy-companion/implementation/wip-2026-10-06.patch
git apply backlog/tendy-companion/implementation/wip-2026-10-06.patch
```

These are instructions for the implementing agent, not commands executed by
this handoff. Forward application against a clean baseline and reverse checking
against the current WIP both passed. If checking out the original baseline commit itself, copy this patch outside
the checkout first: the handoff artifacts were committed later. A later main
checkout needs a new compatibility check; do not force the patch through
conflicts. The manifest baseline records the pre-patch application, not a
commit that already includes this handoff directory.

[Handoff validation receipt](handoff-validation-2026-10-06.json) records link,
index, hash and patch checks performed for this documentation checkpoint.

## What the patch contains

| Slice | Present in WIP | What is not proven/completed |
| --- | --- | --- |
| Inherited Tendy navigation | Authored Today labels and Tendy navigation/search target the existing `day-assistant` session; alive-first selection matches backend; ordinary opening omits compose; absent-instance fallback uses existing explicit action | Declared station/header title remains Day. No daemon identity/history migration, live deployment or per-session tending policy change |
| Generic shape | `kind: "view"`, geometry and exact `source: {station, view}`; strict decoding/deep clone, anchors/fit and labelled SVG fallback; no link/color/draw metadata | Full integration types fail; no real daemon round-trip proof yet |
| Desktop host | `boardViews` registry in existing compiled station module, current source draw/props, scoped action dispatch, per-element fallback, pointer/keyboard ownership, frame geometry | Port-level/component tests only. No authored Goals registry/template, real compiled integration, restart proof or complete accessibility proof |
| Mobile | Existing isolated mode is respected | Host deliberately shows unavailable. The isolated registry bridge must be implemented; do not import authored code into the privileged parent as a shortcut |

## Verification at handoff

The originating workers reported these scoped passes, retained separately from
this handoff's fresh type checks:

- Day view/presentation/helper: 206 tests, 734 assertions; selector parity and
  draft-free navigation regressions went red to green.
- Board suite: 397 passes, 18 existing todos; ten new strict shape/geometry/SVG
  cases went red to green. SDK catalogue/export pin suite: 68 passes.
- Renderer host/loader/canvas/pen/desk/delta: 370 passes, 2,714 assertions across
  ten files. Same-geometry source refresh retained the input node/focus/draft;
  ordinary controls dispatched to the source station without canvas mutations.
- Workers reported dependency/runtime and whitespace checks passing.

**Fresh checks at this checkpoint all exit 2:** core has five diagnostics, UI
nine, examples five. They are exact lines in the linked files. The first task
is [TENDY-05](../issues/05-integrate-live-view-contract.md).

Important seams include `session-boards.ts` and `apply-ops.ts` spreading a
session link onto the new view union, native box constructors in flowchart and
Mermaid authoring, and broad test-fixture union types. Fix the narrow contracts;
do not make live views session-linkable or weaken validation merely to silence
TypeScript.

A full source suite, real compiled board registry/persistence/restart test,
model-outage proof, native Tendy build, mobile bridge and per-session
termination/Pause migration remain unverified. Keep the installed alpha.75 app
and real station directories out of this work.

## Suggested first verification commands

Run the three type projects individually so all failures are visible; the
aggregate script stops at the first failing project. These commands have not
been rerun after a fix because this checkpoint changes documentation only.

```sh
/opt/homebrew/bin/bun run check-types:core
/opt/homebrew/bin/bun run check-types:ui
/opt/homebrew/bin/bun run check-types:examples
/opt/homebrew/bin/bun run check-deps
```

For TENDY-05's affected owner/constructor seams, use the existing behavioral
suites as the starting scope, then add the actual round-trip/rejection cases:

```sh
/opt/homebrew/bin/bun test apps/daemon/src/sessions/session-boards.test.ts packages/renderer/src/boards/apply-ops.test.ts packages/kit/src/board-authoring/flowchart-revision.test.ts packages/kit/src/board-authoring/mermaid-state-revision.test.ts
```

Also rerun the changed geometry/host/presentation suites in the manifest's
scope when those paths change. Complete the real daemon/compiled-registry proof
through [verify-tend](../../../.agents/skills/verify-tend/SKILL.md), rather than
substituting mocked unit passes for persistence or mobile behavior.
