# Agent Native Design × Tend

Research date: 2026-09-13. Tend source: `a5c77d277aa58e8ddc9461408b151ba09860de88`.
Status: **proposal for agreement; no production design changes or migration**.
Two parallel research agents handled the design-system reference and framework comparison; this document synthesizes their findings.

## Recommendation

Make Tend's real kit the living design reference. Use Agent Native Design as an optional place to explore and compare proposals, with reviewed changes brought back into Tend's source. Keep arbitrary context React, opaque draws, copy-owned components, and the one SDK unchanged.

The starting point is already present: [`KitSheet.tsx`](../../../packages/kit/src/KitSheet.tsx) renders actual kit components through `visual.html?state=kit` and `state=kit-dark`. Extend that reference with intended usage, interaction states, accessibility checks, and source links. A visually similar gallery implemented separately would introduce another thing to keep synchronized. The existing [design-system contract](../../design-system.md) and [views and components](../../architecture.md#views-and-components) describe the current contracts.

The evidence does **not** establish that Agent Native forces application UIs into a fixed component vocabulary. Its [framework](https://github.com/BuilderIO/agent-native) shares capabilities between UI and agents, while its [Design app](https://www.agent-native.com/apps/design/) works with editable HTML prototypes. The meaningful distinction is who can extend which surface: editing an application repository is different from a Tend user installing a context whose view owns arbitrary React inside its region. Preserve that latter property explicitly.

## Deliverables and evidence

- [Design-system audit and reference proposal](design-system-report.md): existing sources, component/state coverage, synchronization strategy, accessibility findings, and reference usage.
- [Framework and board comparison](framework-report.md): pinned primary-source evidence, recovered historical context, tradeoffs, and adopt/adapt/reject decisions.
- [Interactive HTML reference](reference/index.html), [actual-component React template](reference/Reference.tsx), [usage catalog](reference/catalog.ts), and [generator](reference/build.ts). Local preview: `http://127.0.0.1:8768/reference/`.

Evidence labels throughout the reports distinguish **observed in the live UI**, **observed in source**, **inference**, and **proposal**. A source inspection proves what the inspected revision implements; it does not prove that revision is deployed on the hosted app.

### Live app inspection

1. **Open the requested Design URL — reachable.** `https://design.agentnative.com` redirects to `https://design.agent-native.com/`.
2. **Initial editor access — blocked by sign-in.** The first inspection reached the account/sign-in screen. No project, generation, refinement, or export was performed.
3. **Provider settings after the user signed in — readable.** The hosted AI-provider menu offers API-key providers, Builder credits and Ollama; no Codex subscription sign-in was observed there.
4. **External Codex connection — documented in the live app.** Settings → MCP → Codex publishes the connection command and the app's MCP endpoint. This is a supported route for Codex to operate Design; setup and tool execution were not performed. See the framework report's subscription section.

![Design app sign-in boundary, captured during this research](reference-evidence/01-design-sign-in.png)

The exact sign-in screenshot is evidence of the access boundary only. It is not evidence about editor focus handling, keyboard editing, responsiveness, output quality, or accessibility compliance.

![Live Design instructions for connecting Codex](reference-evidence/05-design-codex-mcp.png)

## Decisions proposed for agreement

| Decision | Recommendation | Why |
| --- | --- | --- |
| Design authority | Existing Tend CSS, kit, token mirrors, and tests | They already ship to first-party surfaces and authored views. |
| Living reference | Extend the actual-component sheet with a searchable usage/state catalog | Review behavior and appearance together; avoid replica components. |
| Agent Native Design | Optional design exploration and comparison tool | Its source-first prototype model is useful, but real-app token writeback is explicitly unavailable in inspected source; see the framework report. |
| First-party consistency | Require agreed roles and primitives across shipped app UI and repository examples | A coherent default should not require a fixed authored layout. |
| User-owned contexts | Keep defaults optional and copied source user-owned | Repository consistency is not permission to overwrite installed customization. |
| Boards | Keep board geometry and arbitrary context UI as distinct surfaces | A closed drawing format need not become a schema for application UI. |
| Agent/UI parity | Continue deriving operations from the existing catalogue | Agent Native's shared-action idea reinforces an existing Tend principle. |
| Design feedback | Attach observations to a specific source revision and explicit target | Avoid applying visual feedback to stale or unrelated source. |

One concrete finding should be resolved before calling the reference agreed: `Press kind="accent"` combines a theme-swapped accent background with fixed white text. The dark pairing is outside the tested palette pairs and falls short of ordinary-text contrast. Real consumers include the kit file editor and Brian's repository worker desk. The detailed report contains the calculation and proposed decision; production remains unchanged. WCAG's ordinary-text minimum is 4.5:1, with defined exceptions for large, inactive, decorative, and logo text ([W3C contrast guidance](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html)).

## Staged adoption plan

**Stage 0 — this review.** Agree on existing colors and type voices, component usage, accessibility acceptance, and the ownership boundary. The reference is a proposal; a green palette test is not complete component accessibility evidence. **Stop here before the app/context sweep.**

**Stage 1 — establish the maintained reference.** After agreement, integrate the React catalog with the existing visual harness. Keep live component imports, load the production stylesheet and vendored fonts, and show source location, supported props, intended usage, states, and current verification for each family. Preserve `KitSheet` as the broad visual fixture. Specify owners and require corresponding reference changes when a public variant or interaction contract changes. Continue the existing token-mirror equality checks; generate derived inventories rather than manually copying CSS values into documentation.

**Stage 2 — resolve shared primitive gaps.** Fix approved issues in `packages/kit/` first, including the accent contrast pairing and any agreed state coverage. Test actual foreground/background combinations in both appearances. Review keyboard focus, labels, busy versus disabled, errors, menus, text wrapping, reduced motion, and touch targets with real controls. Use the existing component tests and visual fixtures; add behavior tests where the change warrants them.

**Stage 3 — sweep the application shell.** Inventory and update `packages/renderer/src/` plus `apps/desktop/src/` and `apps/mobile/web/src/`: navigation, settings/pairing, headers, dialogs, command center, session/conversation surfaces, editors, board controls, and empty/loading/failure states. Map each discrepancy to an agreed component or token before editing. Include detached board windows and phone/tablet layouts. Keep application behavior in renderer/platform owners.

**Stage 4 — sweep repository-owned contexts.** Cover `examples/ui/`, shared context libraries, every `examples/contexts/**/tend.view.tsx`, Brian's repository contexts, and component-source distribution. Reuse agreed primitives while preserving authored layouts, projections, and workflow decisions. Exercise context stylesheet compilation, carried `.tend-ui` components, and local/remote bundle semantics in isolated fixtures. Treat copied component compatibility as a contract; publish source updates through the existing copy-owned mechanism, never silently overwrite installed copies.

**Stage 5 — close coverage and prevent drift.** Run relevant kit/renderer/example tests and desktop/mobile builds; include context-style tests. Run dependency/runtime gates after boundary changes. Capture both appearances at desktop, phone, and tablet sizes, then check keyboard operation, focus return, reduced motion, and text scaling. Record intentional exceptions, ownership, and evidence. The model-facing board SVG/PNG path deliberately uses its own ink/font rendering contract in [`board-svg.ts`](../../../packages/boards/src/board-svg.ts); review geometry/font parity separately instead of replacing it blindly with browser theme styling.

Each implementation slice should leave a small reviewable diff, component/source mapping, and verification receipt. Full-suite/build gates apply to implementation when undertaken; this documentation-only research does not claim them.

## Questions to settle before the sweep

1. Keep the current light violet/dark brass palette and Geist/Caveat voices as the baseline, resolving concrete defects rather than reopening the visual direction?
2. Use a paired foreground token for filled accent controls, or restrict the filled accent variant? Either choice must pass both appearances and cover its actual consumers.
3. Make actual-component usage and state coverage part of the maintained reference's acceptance criteria, with desktop and touch examples?
4. Which density and touch hit-area policy should the reference require? The current 36px touch Press and a proposed 44px hit area need an explicit design decision.

## Verification and limitations

- At research time, `AGENTS.md` and the historical rebuild plan were read.
- Baseline: `bun test packages/kit/src/design-system.test.ts packages/kit/src/tokens.test.ts` — **28 passed, 0 failed, 365 assertions**.
- These gates establish the current stylesheet/token contract; they do not establish all control contrast or full accessibility.
- Hosted editor interaction remains untested. Initial sign-in and later authenticated provider/MCP settings were inspected; no hosted generation, project mutation, upload, or export was performed.
- The HTML reference was visually inspected in light and dark, its appearance control changed both palette and token labels, searching `busy` returned three families, and expanding Press exposed its usage/state guidance. The real React template remains source-only and was not integrated or runtime-tested.
- No dependencies installed, production sources edited, code pushed/published, or installed Tend configuration accessed. All deliverables are scoped to this directory.
- Prototype-specific verification and source provenance are recorded in the design-system report. Historical-retrieval limits and pinned upstream evidence are recorded in the framework report.
