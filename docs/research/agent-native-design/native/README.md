> Source integration update: the runnable context fixture generator now uses
> the consolidated Work-only PR view. Profile and Personal specimens in the
> saved online comparisons are historical design proposals, not current example
> source. New source fixtures no longer import those removed components.

# Current reference: six categories

The active [Design project](https://design.agent-native.com/design/Gn1KNE1zU5xlyP3JfxBkS?view=single&screen=Nvt5X5ZidH-aQOaF7JjPf) now has **six category pages**, with internal tabs. The original 45 sheets are preserved as non-rendering archive assets; they are no longer individual canvas pages. Their frame placements are preserved in the project’s referenceArchive metadata.

Categories: Review & decisions; Foundations; Controls & forms; Structure & navigation; Conversation & feedback; Contexts & authoring.

Contexts & authoring now contains actual repository context views with invented data and separate current/proposed comparisons. See `context-comparisons.md`. P1–P5 can be isolated individually; Profile also offers P6; comparisons do not change production.

The decision hub contains six proposals/explorations and three open reviews. Every item states the current baseline, proposed direction, rationale, status and decision to make. P1 is marked interested, not approved. P4 explores overall dark-theme readability in response to Brian’s feedback; P5 explores a roomier text scale. All candidates remain unapproved and unapplied. See `review-decisions.md` and `consolidated-project.json`.

Verified: six active HTML pages and six canvas frames, all read back through MCP; 45 archive assets retained. Browser preview confirmed the decision tabs change visible panels; the broader dark proposal fits the frame without horizontal overflow. Source component behavior remains static. Only reference navigation executes.

The scripts and manifest below describe the **historical input sheets**. Do not replay their 45 creation payloads into the consolidated project. Read current Design snapshots before editing categories. No production code changed during consolidation.

---

# Tend reference in Agent Native Design

Primary deliverable: [Tend Design System](https://design.agent-native.com/design/Gn1KNE1zU5xlyP3JfxBkS).

45 editable screens plus `tend.design.md` and `tend.tokens.json` were saved through the Design MCP. `saved-project.json` records screen IDs. This is the project reference; the separate reusable Design Systems library is not linked because the available MCP has no create/update-design-system action.

The reference covers each light/dark color role, exact vendored Geist and Caveat, system mono, the type ramp and named voices, geometry, source-rendered KitSheet sections and dedicated component fixtures. Every screen states that contexts, fields, domain terms and workflows are examples, not platform restrictions.

`render-entry.tsx` imports the real kit. `extras.tsx` supplies additional illustrative fixtures. `build.ts` compiles the real stylesheet and packages self-contained editable screens; its documentation rules are isolated from specimen typography and grids. The bundled font bytes are the repository files. Static output preserves DOM and CSS but does not retain React event handlers.

## Verification

- Every screen was read back after creation or visual edits; all 45 contain the authorship note and both font faces.
- Browser checks covered the opening and state sheets, typography, header-state, conversation, Press variants, Intake, Confirm and InboxRow. Measured samples had no horizontal document overflow. Conversation content required increasing its frame from 1600 to 1950px.
- `bun test packages/kit/src/design-system.test.ts packages/kit/src/tokens.test.ts`: 28 pass, 0 fail, 365 assertions.
- `bun docs/research/agent-native-design/native/check-fixtures.ts`: no diagnostics in the dedicated fixtures. This is a scoped fixture check, not a whole-repository typecheck.
- MCP export-png could not run: hosted service lacks Playwright/Chromium. Browser previews were used instead.
- Design's token index flattens CSS declarations, includes Tailwind implementation variables and can report a dark override as a single token value. Use `tend.tokens.json` for explicit light/dark pairs.

## Decisions and remaining review

Current defaults are preserved. White text on dark brass accent is recorded as a contrast issue (~1.95:1); a dark foreground is a proposal. Touch-target policy remains open. Keyboard behavior, modal focus, recovery, reduced motion and the real FileEditor/host-slot integrations still require live fixtures. Runtime-backed components have a contract sheet rather than a false static imitation.

No production application, example context or installed Tend configuration changed.

## Regeneration

The scripts use the already-installed dependencies in `/Users/brianmeier/dev/tend`; they do not install packages. Adjust the resolver's package root if that checkout moves.

```
bun docs/research/agent-native-design/native/render.ts
bun docs/research/agent-native-design/native/build.ts
bun docs/research/agent-native-design/native/check-fixtures.ts
```

Generated payloads and intermediate render output are ignored. Reconcile with a fresh Design snapshot before saving edits: never blindly replay creation payloads over a user-edited screen. The saved content may contain Design's stable node IDs, which should be preserved during edits.


## Source refresh after rebase

Rebased detached HEAD from a5c77d27 to origin/main at bf5c9fe6. Git skipped a5c77d27 because its patch was already upstream. No conflicts; untracked reference work retained. See `source-refresh.md` for updated coverage and remaining gaps.
