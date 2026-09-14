# CFG-04 authored navigation order and resting child facts

Dependent base: PR #181, 43d26ffaee8a5a502d17f5e3fe5d737496c8fd41.
Branch: codex/generic-authored-facts. Only four product files changed:
packages/renderer/src/shell/sidebar-model.ts and its test;
packages/renderer/src/sessions/subagents.ts and its test.

Authored navigation keeps its declared top-level order before the visible-row
budget and through expansion. Rows within explicit groups retain that order;
the author's group sequence remains unchanged. Without authored navigation,
existing state sorting remains. Wire-only dead children use sessionState's
resting fact, while authored returned status remains authored. Parent precedence,
nesting, lifecycle, stored names and the literal-name fixes from #181 are unchanged.
No inferred completion, schema/API change or placement redesign.

## Verification

Sol behavior-first command:

```sh
bun test packages/renderer/src/shell/sidebar-model.test.ts packages/renderer/src/sessions/subagents.test.ts
```

Before implementation: 36 pass, 3 intended failures, 99 assertions. The failures
showed authored state sorting before budgeting, reordering within a group, and a
dead wire child labeled returned. Final: 39 pass, 0 fail, 103 assertions.

Astra integration command:

```sh
bun test packages/renderer/src/shell/Shell.test.tsx packages/renderer/src/shell/Shell.screens.test.tsx packages/renderer/src/sessions/SessionSurface.test.tsx
```

112 pass, 0 fail, 620 assertions. Expected failure-fixture logs and React act
warnings occurred; they did not fail tests. Combined focused coverage: 151 pass.
UI types, dependency/runtime ownership gates and diff whitespace checks pass.
`bun run build` and `bun run build:mobile` pass with existing large-chunk warnings;
no bundle-splitting or warning suppression change is included.

Browser fixture loads an authored present export into actual TendApp with an
in-memory client. Tested 1440x900 desktop, 820x1180 tablet and 390x844 phone:
declared mixed-state order, six/four visible rows, expansion to seven in the same
order, opening the parent, generic dead child resting and explicit authored child
returned. No page errors. Astra inspected desktop/phone child cards and phone/
tablet expanded navigation screenshots. The tablet test uses its ordinary Sidebar
button before inspecting rows; the initial harness wait omitted that step and
timed out, then the corrected interaction passed. No product workaround.

Run `bun run dev --host 127.0.0.1 --port 5191 --strictPort` followed by
`bun .scratch/generic-core-launch/authored-facts-qa.mjs`. Screenshots go to the
platform temp directory as tend-authored-order-* and tend-authored-children-*.
The fixture intentionally has no live transcript transport; it proves model/UI
presentation, not chat execution, native hardware, daemon lifecycle or full-ticket
acceptance. Stop Vite afterward. No installed configuration is read or changed.

## Dependencies and integration

None added/upgraded; manifest and lockfile unchanged. Existing Bun 1.4.2,
TypeScript, React/happy-dom and Playwright/Chromium supply verification; no custom
dependency replacement is needed. Preserve #181 and merged #175 during eventual
integration. This PR does not merge/install anything; reviewer/integration owns
approval, stack reconciliation and source-matched acceptance. Remaining CFG-04
and SDK-05/SDK-06 scope is not closed by this slice.
