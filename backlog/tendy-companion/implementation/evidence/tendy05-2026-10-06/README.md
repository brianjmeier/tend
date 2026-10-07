# TENDY-05 integration receipt — October 6, 2026

Completed in `/Users/brianmeier/.codex/worktrees/81bf/tend` from application base
`41a82ffe8f795f5fa1f619dc66d0446a87012155`. The candidate is uncommitted and
isolated. No daily-driver, live station, provider, remote machine, installation,
push or external service was used. The originating handoff checkout was read
and its hash-checked patch applied once in this checkout.

[Current source manifest](../../snapshot-tendy05-2026-10-06.json) lists all 40
application/test paths and three verification sources with before/after hashes.
[Complete recovery patch](../../integrated-wip-2026-10-06.patch) reconstructs
those exact bytes from the base; forward, reconstructed hashes and reverse
checks pass. This patch replaces the original 28-file patch on a fresh base.

## Changes and decisions

- Retained all 28 original WIP files. Narrowed daemon link admission on the
  actual discriminated shape in `session-boards.ts`; optimistic `apply-ops.ts`
  projects links only onto rect/ellipse/diamond/Mermaid shapes. `isFramedKind`
  and strict view validation retain their original meaning.
- Narrowed native box constructors in `flowchart-revision.ts` and
  `mermaid-state-revision.ts`, and the legacy conversion/island/Workers fixtures.
  A rectangle becoming a diamond drops rectangle-only corners/fill, retaining
  its identity, geometry, group, color and session link. State text renames keep
  their style/geometry/link. No invalid view/link combination was cast away.
- Added two-owner RPC, persistence, refusal, restart and production-client
  coverage in `tests/acceptance/board-authoring.test.ts`. It uses the existing
  deterministic fake program build fixture and actual daemon owners.
- The real compiled browser test found a draft-loss bug beyond the component
  ports. `LazyBoardCanvas.tsx` switched from React.lazy to the underlying
  function after its first load, remounting the whole canvas at the next source
  update. It now retains one lazy component type, including after preload.
- The three proof sources under `implementation/` use a fresh verify-tend world,
  an actual compiled named registry, actual `TendApp` and the production page
  client. The desktop entry explicitly chooses the trusted loader. It does not
  bypass or implement the isolated mobile bridge.

No SDK verb, top-level document field, persistence owner, workflow-specific core
branch or authoring dependency was added by the integration repair.

## Verification

All commands used existing `/opt/homebrew/bin/bun` 1.4.2. Dependencies were
temporarily borrowed from
`/Users/brianmeier/.codex/worktrees/alpha70-main-integration/tend/node_modules`;
no package/browser/runtime was installed. The earlier default dependency tree
lacked MCP, and the handoff's delivery dependency tree lacked Zapier. The full
existing integration tree resolved both. The original before logs retain those
environment failures; the final logs below use the complete tree.

| Scope | Result | Evidence |
| --- | --- | --- |
| Core types | exit 0 | [log](tendy05-core-after.txt) |
| UI types | exit 0 | [log](tendy05-ui-after.txt) |
| Examples types | exit 0 | [log](tendy05-examples-after.txt) |
| Dependency boundaries, including runtime | exit 0 | [log](tendy05-deps.txt) |
| Runtime ownership | exit 0 | [log](tendy05-runtime.txt) |
| Seven affected owner/constructor/fixture suites | 130 pass, 0 fail | [log](tendy05-affected-tests.txt) |
| Preserved boards/renderer/API/Day scopes, 21 files | 995 pass, 18 existing todo, 0 fail | [log](tendy05-preserved-tests.txt) |
| After lazy fix: DeskStage, BoardCanvas, BoardView | 163 pass, 0 fail | [log](tendy05-lazy-regression.txt) |
| Real board-authoring acceptance, `TEND_ACCEPTANCE=1` | 2 pass, 0 fail | [log](tendy05-acceptance.txt) |
| Actual compiled desktop interaction | passed | [result](result.json), [trace](trace.zip) |

The scopes overlap and must not be summed. The ordinary whole-tree suite was
not run. The initial regression log contains two real failures (optimistic view
linking and rectangle styling); its third test incorrectly assumed a state-to-
choice change preserves its kind-keyed ID, and was corrected to test a text
rename. [Initial log](tendy05-regressions-red.txt).

The meaningful compiled regression is retained independently:
[draft-loss result](compiled-refresh-red/result.json),
[failed screen](compiled-refresh-red/failure.png),
[ARIA](compiled-refresh-red/failure.aria.txt),
[trace](compiled-refresh-red/trace.zip). Two earlier harness attempts failed on
missing generated action descriptions and an incorrectly served Vite HTML
entry; their ignored `.cache/verification/tend/` evidence remains local and they
are not passes or product regressions.

## Real interaction and independent effect

The person opens the fixture station and its authored board door. The registry
loads through the existing served module and loader. Typing, an authored source
refresh, Save, and a deliberate action refusal use the production client.

1. [Compiled named view](01-compiled-view.png), [ARIA](01-compiled-view.aria.txt).
2. [Source refresh while typing](02-refresh-draft-retained.png),
   [ARIA](02-refresh-draft-retained.aria.txt): the observed fact changes; the exact
   input node, focus, local draft and geometry remain. Board read is unchanged.
3. [Refused action](03-action-refused.png), [ARIA](03-action-refused.aria.txt):
   the refusal is visible, the draft remains and the source file is unchanged.
4. [Saved action](04-action-saved.png), [ARIA](04-action-saved.aria.txt):
   [actual browser RPCs](browser-requests.json) name the source station/action;
   [source disk bytes](source-after.json) and [durable daemon document](state-after.json)
   agree independently. [Before board](board-before.json) and
   [after board](board-after.json) are identical.

[Load receipt](load-receipt.json) proves the actual compiled station/view
activation. `invocation-*.json` retains each helper doctor/CLI argv, output and
exit code. [Browser errors](browser-errors.json) has no page or external-request
errors. No model is configured; no browser spawn/prompt/board.patch request is
made during these ordinary controls. This is a generic fixture with a deliberate
refusal, not an actual Goals action or a timed provider-outage experiment.

The separate acceptance test proves both station-owned and conversation-owned
bindings survive the existing StateWriter, daemon restart and production stream
decoder. It rejects link/add-with-link/invalid-source updates and a spawn link
to a view before a second session or board mutation exists.

## Cleanup and open gates

[Browser cleanup](browser-cleanup.json) records browser/context/fixture-server
closure. [World cleanup](cleanup.json) has scratch and socket removed with no
errors. [Dependency cleanup](dependency-cleanup.json) confirms the borrowed link
was removed. Failed draft-loss run cleanup is retained beside its red proof.

Next: TENDY-06 inherited identity/history/draft/authority continuity and TENDY-07
the actual Goals registry/template/edit proof. General per-session tending,
bounded termination, persistent Pause, AFK migration and instance appearance
remain separate. No mobile/native/SSH delivery, stale-edit guard, physical
gesture or performance-budget claim is made. Existing reviseGoal still has no
expected-revision input. There is no new permission question for TENDY-05.
