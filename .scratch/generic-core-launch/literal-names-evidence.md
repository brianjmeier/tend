# SDK-05 / CFG-04 literal-name slice

Base: 41c5be931eb079b3cf4daf2d8c3848e1e0fec884.
Branch: codex/generic-literal-names. Sol implemented; Astra inspected the diff and
browser screenshots. This completes only the parser-removal slice, not the full
SDK-05/CFG-04 tickets (subtitle, other presentation work and neutral examples remain).

## Behavior

`worker:kept · Fix layout` previously printed `Fix layout`. Session surfaces now
print the whole authored name. Rename snapshots remain literal. The daemon's
native-feed label uses the same name. Session storage, authored titles, empty-name
id fallback, parent identity, ordering and lifecycle are unchanged. No migration
rewrites stored names. JOIN_KEY_NAME and goalOfName have no remaining code readers.

Builder PR #179 at 256413577720d77b4113e2bb7d892ad79dc01de5 adds only the
initialSources Settings prop in Shell; its hunk is disjoint from this slice's
name labels. Chat released its DetachedBoardWindow overlap. No other lane files
were modified; no main merge or installed-config mutation was performed.

## Verification

Focused command:

```sh
bun test packages/renderer/src/sessions/names.test.ts packages/renderer/src/sessions/subagents.test.ts packages/renderer/src/shell/palette-index.test.ts packages/renderer/src/shell/sidebar-model.test.ts packages/renderer/src/shell/ArchivePage.test.tsx packages/renderer/src/shell/Shell.test.tsx packages/renderer/src/shell/Shell.screens.test.tsx packages/renderer/src/app/DetachedBoardWindow.test.tsx apps/daemon/src/sessions/inbox.test.ts
```

Before implementation, the six changed behavior suites (excluding names/Shell/
Shell.screens from that command) recorded 95 pass, 7 fail. Failures exposed old
parsing in inbox, detached window, palette, archive, sidebar and related-child
names. One detached linked-card test failed after its preceding async assertion
aborted cleanup; it passed with the completed implementation. The final run below
includes all nine suites.

- Focused approved suites: 173 pass, 0 fail, 726 assertions. Covers daemon spoken
  names and projected source/title, sidebar names and empty fallback, authored
  navigation/related-title behavior, palette/search, archive, detached title and
  Shell/screen behavior.
- `bun run check-types`: core, UI and examples pass.
- `bun run check-deps`: boundary and daemon runtime ownership gates pass.
- `bun run build` and `bun run build:mobile`: pass; both retain large-chunk
  warnings. No chunking changes made in this slice.
- `git diff --check`: pass.
- Isolated Chromium fixture: 1440x900 desktop, 820x1180 tablet and 390x844 phone.
  Confirmed full legacy-pattern names, no stripped labels, rename snapshot update
  and no page errors. On phone, clicked the Home row into its session and checked
  its literal heading. Existing narrow-width truncation remains; it does not
  remove the prefix from the name. Astra inspected all three viewport screenshots
  and the phone session screenshot.

The browser baseline before implementation reproduced stripped names. This is
browser viewport evidence, not native phone/iPad hardware, live daemon rename,
packaged upgrade or full-suite acceptance. No claim that remaining launch tickets
are complete. Independent reviewer owns acceptance at the published head.

## Reproduce browser proof

From this checkout, run `bun run dev --host 127.0.0.1 --port 5191 --strictPort`, then
`bun .scratch/generic-core-launch/literal-names-qa.mjs`. The fixture uses only an
in-memory client; it never reaches the installed daemon or config. The script
writes screenshots to the platform temporary path `/private/tmp/tend-literal-*`
on the tested macOS host. Chromium/Unix-socket tooling may require sandbox approval.
Stop the Vite server after inspection.

## Dependencies

None added or upgraded. Manifest and lockfile unchanged. Existing frozen workspace
dependencies were installed by the coordinator. Tests/builds use the existing
Bun 1.4.2, TypeScript 5.9.3, Vite 8.1.4, React and happy-dom setup; browser QA uses
the existing Playwright/Chromium installation. No native toolchain change or
runtime dependency impact. No alternative library is needed for deleting a parser.
