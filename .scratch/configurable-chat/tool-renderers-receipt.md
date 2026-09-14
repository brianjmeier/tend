# CFG-02 A: selected tool bodies

Base: PR #180, `27c8a4d4c50b386360bb46dc66e1e6ade059a5ab`.

Views may select `conversation.ToolBody`, with local override and null semantics
matching existing parts. The host retains literal tool name/call ID, failure and
running status, fold choice, bounded generic fallback, and original-data access
outside the authored error/Suspense boundary. Complete supplied text can be
expanded. Unknown names carry no inferred Pi/read/edit/skill meaning in core.

Raw facts retain content, details, nullable error state, conservative completeness,
and orphan result rows. Call references address the original assistant entry;
they are not call-only blobs. Live events have no original reference until their
snapshot. Preview facts must not be parsed as complete schemas. No pager, wire,
subscription, runtime owner, or installed configuration change.

The shared Pi adapter is `examples/ui/conversation-pi.tsx`. Workers explicitly
selects a Brian-owned droppable copy in `examples/contexts/brian/ui/` through its
normal `@ui` alias. The plain relative import builds locally but fails transfer;
a test proves the refusal and the alias copy's capture at `.tend-ui/`. No resolver
or capture fence was broadened. Copy ownership is intentional, not an automatic
synchronization contract.

The stable host-supplied `Diff` prop renders readonly authored file/line facts
through the existing AnnotatableDiff and session AnnotationContext. Tests prove
annotation draft/component retention and that only the originating session port
receives the existing annotation action. No WC-04b patch was copied.

Verification:
- 195 tests passed across eight focused files, 1329 assertions.
- Core/UI/examples TypeScript, dependencies/runtime gates, desktop/mobile/sidecar
  builds passed. Builds retain the existing large-chunk warning.
- Real served authored type/view bundle and Workers adapter bundle passed; source
  transfer refusal/copy capture passed.
- Actual browser fixture: default literal unknown/error row, selected Pi edit,
  streaming after selection, retained draft, subscriptions remained one. Visually
  inspected at 390x844, 768x1024, 1440x900; viewport restored.
- `git diff --check` passed. No native/device/installed/live-Pi test claim.
- Full suite not rerun: prior PR #180 full-suite and matched-base limitations remain
  documented in composition-receipt.md; this is focused verification, not a
  blanket full-suite pass.

Changed paths: kit conversation contract/exports/tests; protocol view value
catalogue; renderer chat model/tests, view validation/tests, SessionSurface and
Transcript/tests; daemon installed-type/bundle test; shared and Brian-owned Pi
adapter plus shared adapter tests; Workers authored selection; visual fixture;
this receipt and renderer planning spec.

Open questions: B2 request lifetime/origin semantics remain separately gated.
B1 unsafe automatic next-input handoff is a separate approved implementation.

Review correction: live-to-snapshot adoption must preserve structural absence of
optional result facts. Copying an absent field as own `undefined` incorrectly
made a pending tool look completed to authored renderers. Both adoption paths
now preserve absence. Added the exact mid-run start→snapshot regression; the
chat model suite passes 60 tests and the renderer TypeScript check passes.
