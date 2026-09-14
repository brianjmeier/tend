# Tend design-system adoption plan

Source reviewed: `bf5c9fe6` (alpha.26). This is a code adoption plan, not an implementation or installation. The editable comparison is [Tend Design System](https://design.agent-native.com/design/Gn1KNE1zU5xlyP3JfxBkS). Earlier reference notes describe historical approval states; the decisions below incorporate the subsequent conversation.

## Outcome and boundaries

Implement the accepted action hierarchy and PR refinements through the kit's real components, then adopt the readability and Profile improvements with complete behavior coverage. Preserve the current authored workflows, callbacks, dispatch authority, session lifecycle and recovery semantics.

The production source of truth remains `packages/kit/src/design-system.css`, its tested token mirrors, and droppable component source. Design HTML is a visual reference, not production code to copy. Its broad CSS overrides, native disclosure menus, disconnected buttons and fabricated fixtures must not become the implementation.

Workers, PR lanes, Profile, folders and monitors are Brian's authored examples. Shared components accept neutral presentation props and slots; they must not infer those concepts from arbitrary draws. Do not touch installed `~/.config/tend/`, install dependencies, publish or deploy as part of this plan.

## Decisions carried into implementation

| Improvement | Planned treatment |
| --- | --- |
| Action hierarchy, explicitly accepted | Open beside and the applicable next action stay visible. Workers Rename and Archive move into a visible More menu. PR next actions stay visible; Mute and other management actions remain available in More. Running-worker Stop remains visible. No action is discoverable only on hover. |
| PR links, explicitly requested | The PR number is an underlined external link. Remove the redundant GitHub text/icon affordance. Preserve separate row/desk navigation. |
| Compact controls | Use a deliberate 32px action size and 28px row icon boxes in these compositions, with at least 6px vertical clearance. Do not globally enlarge every button or shrink phone controls. |
| PR lights/action spacing | Reproduce the accepted separation; the reference measures about 20px from status-light bottom to Answer/Stop top. Establish this through row layout, not an Answer-specific selector. |
| P1 accent foreground | Introduce an appearance-aware foreground role for accent fills. White on purple in light; dark ink on brass in dark. Also audit accent-filled selection indicators. |
| P3 unavailable-action guidance | Provide persistent explanations when they help someone understand why an action is unavailable. Associate the explanation with the control. |
| P4 dark palette and P5 reading size | Carry the preferred directions into full-state fixtures. The candidate values are inputs to validation, not a fully verified new palette or a newly authorized settings feature. |
| P6 Profile redesign | One confirmed destination summary, compact fields, affected-context explanation and a clear unchanged state; retain the existing activation, authentication, conflict and retry behavior. |

## Findings from the source audit

The inspected code mostly uses semantic colors. A blanket replacement of every hex value or arbitrary utility would create churn and could break valid rendering contracts.

| Finding and evidence | Change and reason |
| --- | --- |
| `packages/kit/src/primitives.tsx:184`: accent Press uses `bg-accent text-white`. | Add `accent-foreground` to the theme and token mirrors; use it in Press. The foreground must follow the fill across appearances. |
| `packages/kit/src/chat.tsx:254`: the selected choice indicator also uses white on an accent fill. | Use the same foreground role, verify checkmark visibility and selected/focus states. Fixing Press alone leaves this pairing behind. |
| `packages/kit/src/rows.tsx`, `PressTrack`: hidden actions are absolutely positioned over content. Worker rows bake in Rename/Open beside; `atRest` only provides More. | Provide explicit in-flow action and menu slots. Reserve width so actions cannot cover titles, facts or status lights. Keep action importance in the authoring caller. |
| `examples/contexts/brian/contexts/workers/tend.view.tsx:570`: Done/Idle rows assign Archive to the lead; `:622` requests only More at rest. | Put Open beside in the visible utility slot; retain Answer/Clear when appropriate. Move row Archive/Rename to the existing session menu. Preserve bulk-selection operations as a separate deliberate mode. |
| `examples/contexts/brian/contexts/prs/team.view.tsx:196`: running lane utilities use `hidden ... group-hover:flex`. `:262` puts the external link and More in hover verbs. | Keep Open beside/More reachable at rest; use the current authored verb projection to populate menus and next actions. Preserve Stop versus Mute eligibility rules. |
| `examples/contexts/brian/contexts/prs/solo/view.tsx:210` and `prs/team.view.tsx:262`: separate GitHub links duplicate the number. | Add a neutral number-content/link slot to the existing row component; retain the number value for its other contracts. Compose the existing ExternalLink with underlined semantic link styling. |
| `packages/kit/src/view.tsx:576`: ExternalLink preserves host navigation, but defaults to a muted link with underline only on hover. | Add a deliberate visible-link treatment, preferably an additive variant; do not replace host routing with a raw anchor. Ensure nested links do not also open the row. |
| `packages/renderer/src/sessions/ConversationDetail.tsx:20`: custom `bg-black/40`, `rounded-xl`, `shadow-xl`, raw Close/pagination buttons and local dialog focus handling. | Adopt `bg-scrim`, named radius/elevation, Press/IconButton and shared feedback treatments. Reuse a suitable dialog foundation if available; otherwise extract the smallest shared focus/dismiss primitive after comparing existing overlays. Preserve bounded content paging. |
| `packages/kit/src/overlays.tsx:255,267` and `view.tsx:645`: switch variants use different knob colors and hardcoded shadows. | Review switch states together. Tokenize a recurring switch-thumb treatment where needed; share visual behavior without collapsing distinct menu, settings and mobile contracts. Add focus/reduced-motion coverage. |
| `packages/kit/src/primitives.tsx`: disabled reasons are primarily native titles; `IconButton.reason` becomes a title. | Add typed `aria-describedby` support to Press/IconButton and a consistent field/help-text composition. Use visible explanations at callers, not a tooltip-only blanket policy. |
| `examples/contexts/brian/contexts/profile/tend.view.tsx:185,194`: bespoke radio cards and select; activation states are tightly integrated. | Recompose with a shared field/selection treatment where its contract fits. A native select is appropriate; it needs consistent tokens, dimensions, label and focus. Do not force a full-screen Intake into an inline settings form. |
| `examples/contexts/brian/contexts/prs/PrFilters.tsx:35,45`: repeated hand-built action styles. | Review Filters for Press with appropriate dialog semantics and author links for the shared link treatment. Preserve command-center behavior and event propagation; raw semantic controls are not inherently wrong. |
| `examples/contexts/brian/contexts/workers/tend.view.tsx:911`: individual Delete clone uses a trash icon without the danger tone, while bulk Delete uses it. | Align individual and bulk destructive treatments with IconButton's existing `tone="danger"`; retain their confirmation and refusal behavior. |
| `packages/kit/src/file-editor.tsx:55–97`: colors use tokens correctly but editor, gutter, tooltip and completion type sizes are local literals. | Map recurring editor type roles to the relevant tokens or a small explicit editor scale. Keep CodeMirror's theme API and measured code-layout requirements. |

### Values and usages to preserve deliberately

- Literal palette definitions in `design-system.css`, `packages/kit/src/tokens.ts` and `docs/redesign/design/tokens.ts` are intentional, and their agreement is tested. Update them together. A new token generator is unnecessary for this rollout.
- Terminal ANSI colors in `TerminalAttachmentPanel.tsx` are a separate terminal palette, not substitutes for UI state colors. Keep the ANSI ramp; verify terminal background/foreground/cursor/selection against the new theme. Terminal font metrics need measurement, not blind replacement.
- `PhoneSettings.tsx` deliberately renders the pairing QR black on white. Preserve that scan-friendly exception.
- Board/SVG font sizes tied to coordinates and zoom are not ordinary CSS mistakes. Keep geometry explicit and verify export, zoom and editing alignment if typography changes.
- `font-hand` on “Tend” in Sidebar, PairingScreen and DetachedBoardWindow is the retained wordmark convention. It is not stale agent handwriting.
- Numeric spacing and icon geometry are legitimate Tailwind composition. Add a role only when repeated usage has a meaningful shared contract; do not tokenize every pixel.

## Implementation sequence

### 1. Establish the migration contract and fixtures

Update `docs/design-system.md`, the relevant entries in `docs/redesign/ledger.md`, and the decision record to identify accepted changes and superseded hover rules. Preserve unrelated historical decisions. Add source-backed live fixtures for the states below before changing their behavior. Record the source revision and proposal revision used for comparison.

**Done when:** implementation owners can distinguish accepted behavior, candidate palette/type values, and authored examples; fixtures render actual callbacks rather than decorative substitutes.

### 2. Fix foreground roles and control contracts

Change `design-system.css`, both token mirrors, `primitives.tsx`, `chat.tsx`, and their tests. Add the accent foreground role. Add an explicit 32px Press size while preserving existing size contracts; use it at targeted callers instead of silently changing every `sm`. Keep 28px icon boxes in the revised desktop row composition. Add description-ID support to controls and field help/error association where missing.

**Done when:** light/dark accent labels and selection indicators are validated; busy, disabled and focus states stay stable; the new size does not resize phone Intake or unrelated dense controls.

### 3. Implement action layout and migrate Workers/PRs

Change `rows.tsx` to expose neutral visible-action/menu slots, using the existing PressTrack where possible. Deprecate the restrictive hover-only composition incrementally; avoid a global forced-hover flag. Migrate Workers, team PRs, solo PRs and running lane rows through those slots. Extend PR-row number rendering without putting GitHub knowledge in the kit. Reuse ExternalLink and real Menu/session-menu behavior.

Account for row press, Open beside, modifiers/new-tab behavior, menu anchoring, focus return, disabled/busy actions and current action eligibility. Link activation must not also activate a row. A retained clone with no session must not acquire a fake Open beside action. Archive must still invoke the same lifecycle path. Do not hide Stop merely because it is destructive.

Reserve a stable action column. Keep title/facts shrinkable, age and lights readable, and the accepted light/button separation consistent across all PR rows. Below the width where columns fit, collapse utility actions into an always-visible menu; never reintroduce hover-only discovery. Measure the actual pane/container width, not just the app window.

**Done when:** no revised action depends on hover, no overlay obscures content, every menu action reaches its existing handler, compact controls have breathing room, and linked PR numbers work in both desktop and phone arrangements.

### 4. Rebuild Profile using the field/control contracts

Change only the authored Profile view and its presentation tests. Render the actual applied selection in the summary; distinguish a draft, saved-but-pending selection and last confirmed state. Use compact controls and the approved layout. Preserve compare-and-swap expectations, external refresh/rebase, authentication fallback, partial activation, busy state, missing runtime capability and retry behavior.

An unchanged profile explains “No changes to apply.” A disabled action that requires a change explains that change. Successful persistence must not be presented as successful activation. The static redesign's disabled selects are preview artifacts and must become real controls.

**Done when:** unchanged, edited, applying, confirmed, pending, failed, conflict, authentication-required and fallback states are coherent and keyboard-usable.

### 5. Apply dark readability and typography as a complete system

Validate the P4/P5 candidates on the migrated components and full-state fixtures, then update theme values and mirrors together. Include surfaces, text, accent washes, selected/hover states, borders, focus, status indicators and scrims. Test combinations actually used; passing text-on-paper checks alone is insufficient.

Candidate inputs: P4 paper `#202022`, deep `#1a1a1d`, surface `#29292d`, card `#343439`, turn `#303035`, ink `#f2f2f4`, muted `#c0c0c7`, faint `#b2b2bc`; P5 metadata/note 12.5px, UI 13.5px, prose 14.5px with 1.6 line height. These are not a complete certified palette. Validate semantic colors and washes alongside them. Keep Geist; Caveat remains wordmark-only. Reconcile hardcoded recurring text sizes before claiming the new scale applies everywhere.

**Done when:** dense content remains readable in both appearances and narrow panes; truncation does not hide essential actions or errors; contrast and geometry tests cover actual pairings. No new readability preference is added unless separately chosen.

### 6. Clean up outlying compositions

Migrate ConversationDetail to shared surface/control/focus conventions. Reconcile switch presentation and the single-clone danger tone. Consolidate repeated field/link/action treatments only where semantics match. Audit editor/terminal/board adapters against the final type and color values, documenting deliberate exceptions.

If new kit exports are introduced, update `packages/kit/src/index.ts` and `packages/protocol/src/context-view-surface.ts` and verify context source carrying/building. Existing copied `.tend-ui` sources are user-owned: do not overwrite them automatically.

**Done when:** exceptions have explicit reasons, ordinary application UI shares the same primitives, and context bundles compile independently with the expected public surface.

### 7. Complete coverage and keep the reference synchronized

Extend KitSheet and `tooling/visual/src` within the existing six categories:

- Workers: working, needs-answer, inline answer pending/error, done, idle, failed launch, child sessions, monitors and missing capability.
- Retained clones: reclaimable, local edits, occupied clone, reclaim failure, individual/bulk delete confirmation and partial failure.
- PRs: Personal and team, relevant next actions, running worker, stack folds, long names, Mute/Stop eligibility, pending/relaunch, review instructions, post/discard and failures.
- Profile's complete state matrix from slice 4.
- Real grouped menus, keyboard navigation and focus restoration; dialogs, toasts, refusals and unavailable-action descriptions.
- Folder drag/drop, sidebar resize, session workers deck, FileEditor and RegionActions/RegionIntake host slots.

Refresh Design from source after each meaningful slice, retaining A/current versus B/proposed until that slice lands. Record a source hash and state inventory. Keep proposal-specific changes reproducible rather than relying on hand-edited HTML. Add a focused first-party token/primitive audit with documented exceptions; do not prohibit custom styling in users' arbitrary authored views.

## Verification and rollout

Use behavior-first tests for changed interactions and source-contract tests for exported APIs. Do not add tests that merely repeat a CSS string with no contract behind it.

Per slice, run the affected kit, renderer and authored-context suites. At the shared-style integration boundary run:

```sh
bun test packages/kit/src/design-system.test.ts packages/kit/src/tokens.test.ts
bun run test:ui
bun run check-types
bun run check-deps
bun run build
bun run build:mobile
```

Verify context-style candidate scanning and copied-source exports with the affected daemon/protocol tests. Add full `bun test` at integration when runtime-facing interfaces change. Do not run installation/type-install scripts against the daily driver.

Inspect live fixtures in light/dark, wide and narrow panes, phone/tablet, 200% zoom, keyboard-only and reduced motion. Assert that visible action rectangles do not overlap row content or lights; exercise actual menus and state transitions. Contrast checks must include accent foreground, links, status indicators and relevant backgrounds. Screenshots supplement behavior tests; they do not prove accessibility compliance.

Ship reviewable slices in this order rather than one visual rewrite. Keep token/palette migration separate from action behavior to make regressions attributable. Installation and deployment remain outside this planning task.

## Planning verification and limits

This plan is grounded in read-only searches and inspection of kit, renderer, Workers, PRs, Profile, design docs and existing comparison notes at the stated revision. It is a targeted audit, not an exhaustive lint result across every platform or third-party renderer. No production code changed and no new tests were needed for this documentation-only turn. The previous source-refresh verification had 28 token/design-system tests passing; that does not establish that this proposed implementation passes.
