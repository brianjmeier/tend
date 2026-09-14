# Design-system adoption · 13 September 2026

Implemented on `codex/design-system-adoption`, based on `bf5c9fe6`.
Installed shared app version: `0.0.1-alpha.26.design1`.

## Ownership and decisions

Brian approved the design proposals and requested implementation, subagent
review, installation, and computer-use QA. His subsequent direction limits
context changes to Tend's examples: current context/configuration/library source
was brought inward from `/Users/brianmeier/dev/ai-sharing/brian-setup/tend`, then
the design delta was reapplied. Runtime selection files and historical backups
were excluded. The ai-sharing checkout and live context configuration were not
modified. These contexts demonstrate Brian's workflow; they do not define Tend.

Shared kit changes include semantic accent foreground and switch thumb/shadow,
32px Press size and describedBy support, additive visible-action layouts and
linked PR numbers, stronger dark surfaces/text, named editor sizes, and shared
ConversationDetail controls/focus. Existing default row behavior remains
compatible for copied views. Workers/PR examples choose their own action
hierarchy; Profile keeps its activation, receipt, retry and draft-conflict logic.

The additional reported bugs are fixed: toolbar icons share a 20px slot so C
aligns with the other shortcut labels; a lone subworker fills its grid; model
metadata wraps below the title; the live leaf keeps its own left-aligned strip
immediately above the composer. The grid adapts to the actual pane width.

## Review and corrections

Independent subagent review identified and prompted corrections to selection
bar clearance, narrow title wrapping, real callbacks for solo PR child rows,
modifier-click interception, and desktop/phone menu dismissal. Phone sheets are
portaled, so dismissal now recognizes the owned sheet. Menu failures are shown
beside the PR instead of being available only on a hidden control.

Behavior tests cover the changed routing, phone pointerdown followed by action,
disabled explanations, and Profile confirmation only after both activation and
receipt. No changes to Profile's asynchronous state machine were required.

## Verification

- UI regression suite: 1,534 passed, zero failed.
- Authored examples: 774 passed, one platform skip, zero failed.
- Subsequent focused PR suite after visible refusal feedback: 25 passed.
- Context stylesheet suite: 31 passed.
- Core/UI/examples type checks and architecture/runtime boundary gates passed.
- Desktop/mobile production builds and packaged native build succeeded.
- App signature passed `codesign --verify --deep --strict`.
- Isolated packaged daemon startup gate passed; evidence under
  `/private/tmp/tend-packaged-daemon-agOfye`.

The previous app is preserved at
`.cache/install-backups/20260913-design1/Tend-alpha26.app`.
The installed daemon reached ready; native UI reported local Profile active and
remote Workers, PRs and Shells active after automatic daemon provisioning.

## Computer-use QA

Native Tend: opened the existing conversation with Board alongside it, inspected
the aligned toolbar and the new multi-card deck with titles and metadata, and
confirmed the live indicator at the left above the composer. Existing live
contexts intentionally retain their authored layouts until Brian requests sync.

Source fixtures (`visual.html?state=design-adoption`): inspected light/dark and
300/420/800px pane controls, actual Workers/PR/Profile views, and a 390px phone
viewport. Measurements: a single card fills 300px and 800px respectively; the
300px card retains 153.7px of title width. Three cards at 800px use 396px columns.
The indicator's x position stays 20px for zero, one and three subworkers. Every
tool shortcut, including C, has the same measured bottom (703.5px in that
fixture). Answer and Stop measure 32px high, with 20px below their status lights.

Verified PR menu Escape dismissal and phone action dispatch into the fixture's
visible disconnected-action refusal. Profile's visible choice changes its draft
and enables Apply; automated tests separately verify pending/confirmed/failure
semantics. Narrow PR legends fold away to preserve headings and titles.
Viewport overrides were reset. Browser zoom shortcuts did not establish a
200% zoom state, so that check is not claimed. No physical-device or screen-reader
pass is claimed. Destructive and external context actions were exercised only
through tests/disconnected fixtures, not against real work.

## Reference and follow-up

The Agent Native Design Contexts page records the installed/shared versus
examples-only split. Its A/B panels remain the historical review comparison.
Fresh source-rendered fixtures are reproducible with the native reference's
`render-contexts.ts` and `compile-contexts.ts`; the interactive fixture mounts
actual authored React views. The shared-token guidance and intentional exceptions
are in `docs/design-system.md`.

Outward syncing into ai-sharing/live contexts awaits Brian's explicit request.
No push or publication was performed. No product decision remains open for this
implementation; physical-device, screen-reader and confirmed 200% zoom checks
remain outside the verified QA coverage above.

Source snapshot SHA-256 (changed non-test kit/renderer/example files, paths and
contents in sorted order): `7d82a625e042380b71fb9dc206390c2fd87f6c7335128904df28d8bce9b313ff`.

Changed source paths used by that snapshot:

- `examples/contexts/brian/contexts/profile/tend.view.tsx`
- `examples/contexts/brian/contexts/prs/settings.ts`
- `examples/contexts/brian/contexts/prs/solo/view.tsx`
- `examples/contexts/brian/contexts/prs/team.view.tsx`
- `examples/contexts/brian/contexts/tunnel-requests/tend.context.ts`
- `examples/contexts/brian/contexts/tunnels/README.md`
- `examples/contexts/brian/contexts/tunnels/controller.ts`
- `examples/contexts/brian/contexts/workers/intake-profile.ts`
- `examples/contexts/brian/contexts/workers/tend.view.tsx`
- `examples/contexts/brian/lib/github-budget.ts`
- `examples/contexts/brian/lib/github.ts`
- `examples/contexts/brian/lib/managed-workspaces.ts`
- `examples/contexts/brian/lib/profile-access.ts`
- `examples/contexts/brian/lib/workflow-profile.ts`
- `packages/kit/src/board.tsx`
- `packages/kit/src/chat.tsx`
- `packages/kit/src/design-system.css`
- `packages/kit/src/file-editor.tsx`
- `packages/kit/src/overlays.tsx`
- `packages/kit/src/primitives.tsx`
- `packages/kit/src/rows.tsx`
- `packages/kit/src/tokens.ts`
- `packages/kit/src/view.tsx`
- `packages/renderer/src/sessions/ConversationDetail.tsx`
- `packages/renderer/src/sessions/SessionSurface.tsx`


## Follow-up: subworker navigation (design2)

Subworker cards could appear after a desk mounted but retain its original
`stage.openSession` callback. That callback closed over the original session
lookup, so ordinary click and Open beside silently ignored newer sessions.
`DeskStage` now supplies navigation through a current ref, preserving the
stable Conversation component and its draft/stream state.

Changed paths: `packages/renderer/src/boards/DeskStage.tsx`, its colocated test,
and the four existing build-version files (wire vocabulary, Cargo manifest and
lockfile, Tauri configuration). Build: `0.0.1-alpha.26.design2`.

Verification: 98 DeskStage/SessionSurface/Shell tests passed; UI typecheck,
native bundle build, signature verification, and isolated packaged-daemon check
passed (`/private/tmp/tend-packaged-daemon-GGEAi7`). The regression mounts a real
authored Desk, adds a child after mount, replaces the navigation callback, and
checks ordinary click, Command-click, Open beside, and retained composer DOM
and draft. Reintroducing the stale callback makes this regression fail.
Subagent review found no implementation blocker and requested the full Desk
mount, which is included. Installed bundle backup:
`.cache/install-backups/20260913-design2/Tend-design1.app`.

Installed-app computer QA passed: opened a returned child from the parent deck,
returned to the parent, opened the newest child, then used its visible Open
beside control. The resulting workspace showed both parent and child as active
panes. Closed the temporary child pane and restored the parent view. The precise
late-arrival timing is pinned by the regression test; native QA verifies the
installed click paths. No configuration source was changed or synced.


## Integration with Work-only PR consolidation

Rebased the installed alpha.26 lineage and design work onto main's `1b2599bf`.
Preserved the newer `prs/context.ts` and `prs/region.tsx`, Pending/error behavior,
branched stacks, draft-state actions, and removal of Profile/Personal. Ported
linked PR numbers, visible Open beside, compact actions and menu dismissal into
the consolidated region. Updated browser and native-reference fixtures, removed
the orphan Profile test and duplicated regressions, and aligned the sanitized
example access probe with `dev-example`.

The PR task reviewed the port and confirmed its Pending, error, stack and draft
behavior survived. Independent review findings above were resolved. Verification:
1,535 UI tests passed; 776 example tests passed, one platform skip; core/UI/example
typechecks, dependency/runtime gates, renderer build and native Design fixture
rendering passed. Browser QA checked the consolidated PR list at 420px in dark
appearance and verified the disconnected Review failure is shown with the PR
number. Native runtime activation is tracked separately by the PR task; this
integration does not authorize publication-record cleanup.
