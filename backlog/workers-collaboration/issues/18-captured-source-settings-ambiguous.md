# WC-18 — Captured source resolves a code module beside settings.json

ID: WC-18
Status: ready-for-human
Type: bug
Priority: high
Created: 2026-09-25
Blocked by: none
Spec: [Workers collaboration](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)

## Problem

Workers imports `./settings` while its source holds both `settings.ts` and
`settings.json`. A normal on-disk build selects the code module, but the
captured source resolver treated the two files as ambiguous. A Worker could
run this source but could not land a replacement; the refusal reached the
Worker after the person's approval. The original replay branch called this
WC-13. Current main already has a completed, unrelated WC-13 for delegate
request replay, so this canonical ticket uses the unused WC-18 ID.

## Outcome

Captured relative imports follow Bun's code-before-JSON resolution order
while keeping source-boundary and genuinely ambiguous-code refusals. A
replacement of the shipped Workers tree can land without editing its imports.

## Acceptance criteria

- [x] A capture holding `settings.ts`, `settings.json`, and an extensionless
      import builds with the code module; a file wins over a folder index.
      A captured `.mts` or `.cts` stem refuses instead of falling through.
      `apps/daemon/src/contexts/context-source-build.test.ts` proves these.
- [x] Missing paths, escaping imports and multiple code modules still refuse;
      the real Workers tree builds captured and on disk with the same station
      identity and settings declarations.
- [x] Local and authenticated remote publication tests replace the shipped
      Workers tree after a one-line README change and return exact receipts.
- [ ] A real signed-in Worker program lands the literal hosted change in the
      daily-driver flow. The recorded credentialed fake-pi Worker session
      proves daemon, CLI and UI integration but not autonomous agent behavior.

## Comments

2026-09-25 — Code and automated acceptance landed in the current-main
replacement of #299. [Before/after evidence](../evidence/2026-09-23-first-run-bugs/wc-13-before-after.txt)
and the [credentialed session receipt](../evidence/2026-09-23-first-run-and-replacement/wc-13-live-land-replacement.txt)
retain the source branch's historical WC-13 filenames. WC-07's literal live
Workers rerun remains a human checkpoint until a real program uses this fix.

### Historical WC-13 captured-source bug, now WC-18 carried during backlog reconciliation (2026-09-27)

The earlier ticket is retained below as history; its old status and wording do not replace this ticket.

> # WC-13 — The captured build refuses `./settings` when a context holds `settings.ts` and `settings.json`
>
> ID: WC-13
> Status: ready-for-agent
> Type: bug
> Priority: unprioritized
> Created: 2026-09-23
> Blocked by: none
> Spec: [Workers collaboration](../spec.md)
> Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
> Was: live check of main 615df5b3, 2026-09-23 (WC-07 outcome 3, the literal case)
> Difficulty: XS
> Model: Opus 5.5
> Effort: low
>
> ## Problem
>
> A Worker on the devbox staged a one-line README change to `workers` (ask `8d426e2e`, 162 files,
> `314061dc → cb10f0b8`) and Brian pressed Yes. Every `landReplacement` call for about 218 s then
> answered:
>
>     Context load replace-8d426e2e-… was refused: The source does not build: The captured source
>     cannot resolve "./settings": the captured path is ambiguous; include its extension.
>
> The devbox daemon logged the same refusal about every 5.5 s. Nothing landed.
>
> - **Cause.** Workers holds both `settings.ts` and `settings.json`. Both `tend.context.ts:3` and
>   `context.ts:55` import `"./settings"` (`examples/contexts/brian/contexts/workers/`). The captured
>   source resolver tries every extension in turn and refuses when more than one file matches
>   (`apps/daemon/src/contexts/context-source-build.ts:53-56`; the extension list, `.json` included,
>   is at `:29`).
> - **The on-disk build does not refuse.** Bun's own resolver takes `settings.ts` first, so the same
>   tree builds and runs from disk. Only the captured build refuses. That means a tree that runs
>   cannot be replaced.
> - **The pair is recent.** `settings.json` became a station's own settings file (`stationSettingsFilename`,
>   `apps/daemon/src/contexts/station-settings.ts:16`) in 62d6e330 (2026-09-21). Workers has held it
>   since then. The 2026-09-19 devbox landing of `workers` (WC-07) predates the pair.
> - **A local Worker is affected too.** Every `contexts.load` prepares its capture through
>   `prepareCapturedContextSource` (`apps/daemon/src/contexts/context-load.ts:108`), and so through the
>   same resolver. There is no local path that skips the captured build. A local Worker's
>   `landReplacement` of `workers` refuses the same way. So does any context that pairs `settings.ts`
>   with its `settings.json` and imports it without an extension. The live local run landed `shells`,
>   which has no such pair, so it passed.
> - **The refusal reaches the Worker.** WC-07's alpha.41 fix holds: the Worker hears the reason as
>   its tool error on every call, and nothing hangs. But the Worker cannot act on "include its
>   extension" without editing Brian's imports, and the refusal comes only after his press.
>
> Evidence:
> wc-07-workers-refused.log (`../evidence/2026-09-23-live/wc-07-workers-refused.log`; historical local artifact not committed) (each call and its
> answer), wc-07-devbox-daemon.log (`../evidence/2026-09-23-live/wc-07-devbox-daemon.log`; historical local artifact not committed),
> [wc-07-e-01-workers-ask-on-row.png](../evidence/2026-09-23-live/wc-07-e-01-workers-ask-on-row.png),
> [wc-07-e-02-workers-after-press-yes.png](../evidence/2026-09-23-live/wc-07-e-02-workers-after-press-yes.png).
>
> ## Outcome
>
> An extensionless relative import in a captured tree resolves exactly as the on-disk build resolves
> it. A tree that builds from disk also builds captured, so every Workers replacement can land. A
> captured import still refuses when it is truly ambiguous under the on-disk rules, or when it leaves
> the tree.
>
> ## Acceptance criteria
>
> - [ ] Captured resolution follows Bun's extension order. In particular a code file (`.ts`, `.tsx`,
>   `.js`, …) wins over `.json` for the same stem, so `./settings` resolves to `settings.ts` beside
>   `settings.json`. Proof: a new case in `apps/daemon/src/contexts/context-source-build.test.ts`
>   that builds a capture holding `settings.ts`, `settings.json` and an entry importing
>   `"./settings"`. It fails on main today.
> - [ ] The existing refusals stand: an ambiguity the on-disk build would also refuse or pick
>   arbitrarily, a path outside the capture, and a missing file. Proof: the current
>   "ambiguous extensionless imports refuse" test is kept or narrowed to such a case and stays green.
> - [ ] Captured and on-disk agree on the real tree. Proof: a test captures
>   `examples/contexts/brian/contexts/workers/` and builds it through `buildCapturedContextSourceInProcess`.
> - [ ] Live proof: a Worker's `landReplacement` of a one-line `workers` README change returns its
>   receipt, locally or from the devbox. The receipt is recorded under `../evidence/`.
>
> ## Comments
>
> 2026-09-23 — Filed from the live check of WC-07. The devbox half of WC-07 (a hosted Worker
> landing another context) passed. This bug blocked only the literal case.
