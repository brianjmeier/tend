# Desk and file quick wins

Product patch applied after root APPLY. The menu/Find/prose baseline was captured; missing/partial/status baseline continues against frozen private source bytes. Baseline 836612c88 plus audit backlog. Owned source: worker-desk.tsx, desk-file-tree.tsx, desk-file-door.tsx, file-editor-model.ts; related tests. Kit model and file-door extensions explicitly approved by root.

- IA-04: remove unimplemented Web/Terminal menu choices; keep attachment elsewhere.
- IA-05: Close desk calls the supplied stage.close in every owner context.
- VIA-13: opening Find or advancing its match switches prose to Source so the actual selection is visible.
- VIA-14: partial tree filter notice wraps, identifies indexed subset and offers Browse folders clearing the filter. Partial picker notice is actionable to clear and browse; does not claim narrowing completes the index.
- VIA-16: stable repository word while branch is absent; no stale authored branch suffix presented as live branch.
- VIA-17: generic model says No file open / Opening… / Could not open until a ready read. Failed desk explicitly prints requested machine/root/path and offers Retry file / Browse workspace files. Retry uses original identity; browse changes no target until a file is selected.

Deferred: preserving previous editor buffer through a failed switch changes controller semantics; no root substitution, pane policy, remote resource routing, security, or core domain additions. Generic saved-state correction is preferable to a host-only concealment. Existing persisted-draft/refused-switch behavior remains.

Before/after flows for root: README.md → Read as prose → Find in file; reenable prose while Find open then Next match. Open a region menu; Close desk in two authored owners. Partial index query with zero matches then Browse folders in tree and picker. Failed README read, identity/error and Retry file success. Status unavailable with authored label containing branch suffix. Root owns browser captures and widths; wrapping requires screenshots, not a class assertion.

Tests added before source changes. Initial desk run: 99 pass, 3 expected new failures (find visibility, partial browse, menu); additional recovery/picker tests subsequently added. Shared model test fails on initial Saved instead of No file open as expected. Product patch file includes source only; existing label assertions will be updated when applied.


## Adversarial revision (included in applied source)

- VIA-16 now fixes the shared `labelOnBranch` helper, so header crumbs and FileDoor section labels follow the same rule as the tree: while status is unknown, show only the repository word; once Git reports, show its actual branch. A known non-Git root retains its authored label (the existing contract), without a branch badge. No guessed Git status is introduced.
- VIA-17 recovery now requires the shown failed resource and requested resource to match. Failed A followed by pending B cannot claim B failed. Retrying A clears the previous failed marker as that new read begins. The deferred-B test resolves B only after asserting Opening and no false recovery banner.
- VIA-14 FileDoor keeps its result-row arrow indexing unchanged. A partial search supplies an ordinary Browse folders button through Palette's existing preview slot, inside the focus trap on desktop and phone. It remains focusable when ordinary file matches exist, instead of being an unreachable clickable note row. Partial notices remain explanatory rows. Unit test verifies native tabIndex/focus plus keyboard-style click; root verifies actual Tab/Enter navigation.

Revised RED: pinned Bun worker-desk and file-editor-model tests produced **141 pass / 9 expected failures**, 1,298 assertions across 150 tests. Log: `/private/tmp/tend-files-red-review.log`. Existing editor behavior tests remain passing before production changes. The product patch dry-applies cleanly. No production source was changed for this revision.

Additional before/after capture targets:

- Open Files with an authored root label `monorepo · stale-branch` and delayed filesStatus. Capture `[data-desk-root]`, PageHeader crumb, and `[data-desk-file-door]` root section. All three should show stable identity before status, then the actual branch returned by filesStatus; don't fabricate a branch from the authored suffix.
- Refuse A read, then select B with B's read promise unresolved. Capture `[data-desk-file-recovery]` disappearance and generic Opening state before resolving B. B must not receive A's failure label; retry preserves the exact machine/root/path.
- Partial index with a matching README query, then with no match: `[data-desk-door-recovery]` should contain a native button named Browse folders; Tab to it, Enter, assert query clears and folder browsing returns without selecting a file. Capture desktop and phone.

Prior previous-buffer preservation remains explicitly deferred. It requires a controller-state policy beyond this bounded UI correction. Root owns private fixture operations, browser evidence and APPLY timing.


Follow-up focus correction, now applied: FileDoor owns a local paletteHost ref. Browse folders clears the query/selection and synchronously focuses the existing combobox through that local ref before its own preview button unmounts. No timer, global DOM lookup, generic Palette behavior, or result index change. The with-matches test now asserts document.activeElement is the query after keyboard-style activation. Its isolated baseline run remains the expected failure because the current source still lacks the Browse button (0 pass / 1 expected fail, 106 filtered; `/private/tmp/tend-files-focus-red.log`). Full preapply baseline remains 141 pass / 9 expected failures. Patch dry-run passes; no Files production source changed.

The same review correction also covers the tree Browse folders action: an input ref restores focus to Filter files synchronously before the button disappears. Its existing partial-tree behavior test now focuses the recovery button and asserts post-action focus on the filter field. No generic focus API change.


## Applied source verification

Root authorized corrected Files APPLY after the required capture boundary. Product changes now include header/tree/picker identity, tree accessible group identity, matching failed-resource recovery, both Browse focus restorations, Source-visible Find, implemented-only resource menu, neutral Close desk, and shared editor saved-state truth. Existing menu/close/root-label tests were updated to the deliberately changed labels; behavior assertions remain.

Focused green: `/opt/homebrew/bin/bun test examples/stations/brian/stations/workers/desk/worker-desk.test.tsx packages/kit/src/file-editor-model.test.ts` — **150 pass / 0 fail**, 1,272 assertions. Log: `files-wave-green.log`. Shared rendering regression: `/opt/homebrew/bin/bun test packages/kit/src/file-editor.test.tsx` — **60 pass / 0 fail**, 587 assertions; `files-editor-green.log`. Existing React act warnings remain in unrelated suite paths; no test fails. Scoped whitespace check passes.

All product edits remain in worker-desk.tsx, desk-file-tree.tsx, desk-file-door.tsx, desk-tree-status.ts and file-editor-model.ts; behavioral tests in the existing WorkerDesk/model files. The tree's accessible group names only the stable repository word so screen-reader identity cannot retain the stale authored suffix after the visible label changes. No root substitution or fabricated Git branch.

Intentional Board semantics remain deferred: this slice removes dead Web/Terminal entries and uses Close desk but does not rename the active Board capability, change its renderer, or redesign layout negotiation. Previous editor buffer preservation through failed switching remains deferred. Root owns all fixture refresh and AFTER visual/keyboard evidence; this report claims source/test results only. Independent actual-diff review requested from Astra.

Integration typing correction: removed unsupported exact:true from the WorkerDesk Testing Library ByRole query for the stable Files group. String role-name matching remains exact by default. Combined relevant suites pass 349 tests (integration-compat-green.log). No Files production behavior changed.
