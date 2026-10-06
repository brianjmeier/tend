# Tend design-system reference proposal

Research date: 2026-09-13. **Proposal for agreement; no application or context sweep has been applied.**

Design Agent Native can help compare and discuss Tend design variants and preserve design guidance across generations. Tend already has the stronger foundation for its canonical reference: real React components, a rendered kit sheet, vendored fonts, shared semantic tokens, and equality/contrast tests. Keep that reference in the repository and treat Design as an optional exploration and review surface. A generated approximation must not replace production component behavior.

## What was actually inspected

1. **Initial live entry — reachable, editor blocked by sign-in.** Opening [design.agentnative.com](https://design.agentnative.com) redirects to `https://design.agent-native.com/` and initially displays Google/email sign-in. The screenshot below was captured during this run and the saved file inspected. The visible flow has a clear primary sign-in action and labeled email field. Later, after the user signed in, the coordinator inspected provider settings and the MCP/Codex guide; see the framework report. The editor, imports, token controls, generation, keyboard flows, persistence and export were not exercised. This is not a completed audit of the design editor.
2. **Public product explanation — readable.** The [Design product page](https://www.agent-native.com/apps/design/) describes HTML/Tailwind/Alpine generation, variants, reusable design preferences and export. These are vendor claims, not observed editor behavior.
3. **Documentation and source — inspected separately.** The [Design overview](https://www.agent-native.com/docs/template-design/) describes shared editable files feeding preview and export. [Quality and components](https://www.agent-native.com/docs/template-design-quality-and-components/) documents source checks plus rendered desktop/mobile inspection, with reusable component instances. [Brand and Figma](https://www.agent-native.com/docs/template-design-brand-and-figma/) describes design-system guidance. The companion [framework report](framework-report.md) traces actual source and its token-writeback limitations.

![Live sign-in boundary](reference-evidence/01-design-sign-in.png)

No accessibility compliance claim follows from this screenshot. No account was created, private Tend files uploaded, external design saved, or installed Tend state accessed.

## Existing Tend foundation: observed source facts

| Area | Existing contract and evidence | Reference implication |
| --- | --- | --- |
| Ownership | [Rebuild plan §§8–9](https://github.com/brianjmeier/tend/blob/5fccb0cad97ae1e936b59eb5674c0cb69be1d817/docs/rebuild-plan.md) allows arbitrary context React, optional defaults and copied source the user owns. | First-party consistency is a maintained choice; the reference cannot become an allowed-component vocabulary enforced on authors. |
| Shared styling | [Design-system documentation](../../design-system.md), [stylesheet](../../../packages/kit/src/design-system.css) define Tailwind v4, explicit source roots, own reset, semantic tokens, `type-*` voices. | Use the real sheet in live React specimens; no new product component stylesheet. |
| Existing living sheet | [KitSheet](../../../packages/kit/src/KitSheet.tsx) already imports production kit components; [visual entry](../../../tooling/visual/src/visual.tsx) renders `state=kit` and `kit-dark`. It is a 1240px-wide visual artboard. | Extend its documentation and add focused responsive stories. Do not create a competing specimen library. |
| Token authority | [Kit token exports](../../../packages/kit/src/tokens.ts) mirror [design reference tokens](../../redesign/design/tokens.ts), while [token tests](../../../packages/kit/src/tokens.test.ts) compare them with CSS. | Current mirrors are intentional and tested. A future generator needs agreement; until then update all three together. |
| Fonts | [Shared fonts](../../../packages/renderer/public/fonts/) contain `geist-latin.woff2` and `caveat-latin.woff2`. CSS pins Geist 400–600, Caveat 400–700; mono is the system stack. | Reuse these exact bytes. Do not substitute another Geist release: source comments record different glyph advances changing truncation. |
| Typography | CSS roles: pane-title 14.5; prose 13.5/1.55; row-title 13; ui 12.5; meta 11.5; eyebrow/fact 11; hand/touch 15; wordmark 22px. | Document purpose as well as size. Handwriting marks agent speech with the existing wordmark exception; identity still needs textual/structural representation. |
| Geometry | Spacing base is 4px, but KitSheet intentionally includes 6/10/14px optical spacing. Radius roles run chip 4 through palette 12px. Dark cards have no shadow; popovers lift in both palettes. | Avoid claiming every measurement is a multiple of four. Separate base scale, optical exceptions and responsive hit areas. |
| Context compilation | [Context view styles](../../../apps/daemon/src/contexts/context-view-styles.ts) fingerprints the shared sheet plus local candidates, scanning context, `.tend-ui`, adjacent shared UI; failures remain local. | Verify candidate inclusion and CSS precedence through the actual context bundle path, not only the desktop gallery. |
| Existing consumers | [Shared session rows](../../../examples/ui/session-rows.tsx) and [PR stack](../../../examples/ui/pull-request-stack.tsx) consume `tend/kit`; desktop/mobile share renderer composition. | Sweep shared first-party sources before their individual context call sites. Keep authored workflow decisions inside context code. |

The HTML reference prints the current light/dark color pairs, type specimens, voice declarations, font stacks, radii, elevation and component guidance directly from these sources.

## Concrete review findings, before agreement

**A real contrast gap remains despite green palette tests.** [Press](../../../packages/kit/src/primitives.tsx) uses `bg-accent text-white` for its accent variant. Dark `--color-accent` is `#d9b477`: white text computes to **1.95:1**, below 4.5:1 for this small text. Concrete consumers include [FileEditor](../../../packages/kit/src/file-editor.tsx) and [worker desk](../../../examples/contexts/brian/lib/worker-desk.tsx). This is a source-derived contrast calculation, not a captured end-to-end screen failure. Decide a semantic foreground for accent-filled controls or change their variant after agreement; test the actual pair in both appearances. The reference does not silently correct production.

**Density and touch are not fully settled by a palette.** Press sizes are 24/28/36px; IconButton defaults to 28px but accepts a box size. Choose a first-party minimum touch hit-area policy (44px is a proposed usability target, not an assertion that all 36px controls violate a standard). Preserve compact desktop density where deliberate. Test hit rectangles and spacing, not only painted icon size.

**Disabled reasons need a readable path.** The primitives support native tooltip reasons; a disabled control may be unreachable by keyboard and hover-only help is insufficient on touch. Add a visible explanation or programmatically connected description in the owning composition where the reason matters. This is a usage requirement proposal, not a claim every current consumer is broken.

**State presentation must remain authored.** `StateWord` combines an aria-hidden dot with words; `working`, `needs`, `returned`, etc. are presentation values. The system must not derive workflow semantics from opaque draw data. Keep Tend process facts such as running/resting separate from context-selected work state. Domain-named recipe components already exist in kit; their mere presence does not authorize domain interpretation in daemon core.

**The gallery itself contains documentation drift risks.** KitSheet’s fixed width is useful for historical pixel comparison, but not evidence of phone behavior. Some type/spacing labels restate values and its caption says “system sans” while the declared face is Geist. Derive facts from token exports and reserve prose for intent; create narrow focused stories rather than shrink the whole artboard.

**Not every renderer should inherit the same colors mechanically.** [Board SVG export](../../../packages/boards/src/board-svg.ts) has an ink-only model export contract and its own font/color choices. Inventory it as an explicit review decision. Human interactive canvas, agent-readable export, public site and source editor may need documented exceptions; do not erase such distinctions in a search-and-replace sweep.

## The proposed reference

- [Open the standalone HTML](reference/index.html): dependency-free and self-contained, with the exact vendored font bytes. Appearance switch, section navigation, component/state filtering and expandable usage notes work locally. This presents **tokens and guidance**, not replicas of the React components.
- [React template](reference/Reference.tsx): imports the actual `KitSheet`, `Press`, `Segmented`, `StateWord` and token exports. Includes a local asynchronous-state example and the usage catalog; makes no daemon calls. It is a source template for the existing visual harness, not a production entry.
- [Usage catalog](reference/catalog.ts): twelve families covering primitive actions, facts/state, rows, composed cards, headers/panes, intake, overlays, waiting, chat, board controls, empty/layout/toggle and source editor. For each it names purpose, required states, acceptance checks and source. Helpers/hooks are supporting API, not independent visual specimens.
- [Generator](reference/build.ts): reads real tokens, extracts named voice declarations from CSS, embeds source fonts and records the CSS SHA-256. Regenerate from repository root with `bun docs/research/agent-native-design/reference/build.ts`.

The HTML has documentation-specific layout styles inside its scoped research artifact. Those styles are not proposed as a second Tend design sheet. Its large editorial heading is labeled separately from application typography. The React template does not invent or copy kit component implementations.

The completed living reference should add a searchable story index around KitSheet: source link, intended use, discouraged use, real props, default/hover/focus/disabled/busy/selected/error/empty/long-content stories, desktop/tablet/phone, light/dark and reduced-motion. Component examples should execute local state only; renderer behavior stories should use the established fixture adapters. Include explicit fixture ownership and status so an absent story cannot look verified.

## How Design can help without becoming another source of truth

**Adopt the review pattern.** Use an agreed brief and source-backed visual reference, compare alternatives, inspect the rendered result at multiple widths, then record exact decisions. Design documents this iterative inspection loop; Tend can apply it directly to its React fixtures without adopting the framework. [Quality and components](https://www.agent-native.com/docs/template-design-quality-and-components/)

**Use it for bounded exploration.** A selected token/font/usage package could guide a Design prototype, with concrete questions such as dark accent foreground or density. This would be a separately authorized upload or integration later. Evaluate the generated output against the real kit; a generated Alpine button is not a verified React Press.

**Do not promise automatic repository synchronization.** The source inspected in the companion report shows design-local token selections and design-file edits; real-app token writeback is described as planned in that path. Exported files are candidate artifacts for review. Repository commits and the existing tests remain the authority for accepted Tend changes. [Source evidence and limitations](framework-report.md)

**Use customization evidence fairly.** Agent Native’s documented theme, semantic-component, slot and eject tiers indicate that it is not simply a fixed palette of unchangeable controls. Tend does not need those mechanisms because its arbitrary React/source-ownership contract already supplies the freedom. [Custom design systems](https://www.agent-native.com/docs/custom-design-system/)

## Synchronization rules to agree

1. Today: retain the reference-token → kit-token → CSS equality gate. Generate the HTML from checked source; display its hash and regenerate with each review. Never hand-edit generated token values.
2. Render actual components in the eventual gallery. Import existing samples and source, and add metadata beside stories rather than duplicate markup in documentation.
3. On a component change, review the affected stories and acceptance checks in the same change. Add a catalog-coverage check for new exported visual components; explicitly mark helpers or deliberate exclusions rather than require meaningless stories for functions.
4. Keep font bytes and visual baselines linked. When fonts change, compare wrapping/truncation, board export metrics and target-device fallback behavior.
5. On a shared CSS change, run kit/renderer tests, desktop/mobile builds and context-style compilation tests; capture focused before/after fixtures in both appearances and phone width. Source equality alone does not establish computed contrast, focus, or overflow.
6. Copied user components remain user-owned. Offer compatibility notes and source diffs; never overwrite a user’s copy automatically. This research only inventories repository-owned copies.

## Staged adoption after the agreement checkpoint

| Stage | Scope | Completion evidence |
| --- | --- | --- |
| 0: Agree | Review this reference; rule on contrast, touch density, typography/authorship, state wording and exceptions. | Explicit recorded decisions. **Current stopping point.** |
| 1: Reference | Wire the real React template into the fixture harness; add missing focused stories; settle token generation ownership. | No parallel implementations; searchable coverage; both appearances and narrow viewport inspected. |
| 2: Shared kit | Apply agreed pairing/interaction corrections at primitive owners; keep props/selectors compatible. | Relevant behavior tests plus rendered control pair/keyboard checks. |
| 3: App surfaces | Inventory renderer chrome, sidebar, navigation, command center, panes, settings, onboarding, history, source editor, chat, terminal and board controls; inspect desktop/mobile adapters. | Per-surface receipts for ordinary, empty, failure, busy and recovery paths. Native/terminal-specific exceptions explicit. |
| 4: Repository contexts | Update shared `examples/ui`, then every repository `tend.view.tsx` and carried first-party `.tend-ui` source. Use the same context compilation path as authored views. | No hard-coded replacement theme; context behavior stays authored; long data, invalid/reload and missing-view fallback tested. |
| 5: Close drift | Search retired aliases and unreviewed first-party style values; review `apps/site`, board exports and documentation as named exceptions or follow-up owners. | Alias removal only after consumer exhaustion; final fixture matrix; kit/renderer tests and desktop/mobile/context builds. |

No stage has permission to touch installed `~/.config/tend/`, restrict arbitrary user React, introduce new workflow core behavior, or migrate frameworks.

## Verification and limits

- Read `AGENTS.md` and the relevant design-system documentation for implementation; all new files are under this research directory.
- Generated HTML successfully with Bun, with stylesheet hash `9aea13dee62d89eb0116873891b42fd7e4b50379d17ebe2682cfd1a854c08596`.
- Coordinator baseline: `bun test packages/kit/src/design-system.test.ts packages/kit/src/tokens.test.ts` — 28 passed, 0 failed, 365 assertions. This does not test the newly identified accent pairing.
- Live sign-in screenshot captured and saved file inspected. Editor functionality remains unverified.
- React template TSX syntax transpilation passed using Bun.Transpiler. It is not integrated, typechecked against dependencies or browser-rendered in this change; real kit runtime behavior is not claimed from the static HTML. Existing dependencies were located in the main checkout, but no dependencies were installed or production entry changed.
- Local static preview verified by the coordinator at `http://127.0.0.1:8768/reference/`: light and dark render with the vendored fonts and expected palette; appearance toggle changes its pressed state and token values; search for `busy` returns three families; expanding Press exposes its required states. Saved light/dark screenshots were opened and inspected. Initial font-face generation missed closing braces; this was corrected and the unstyled capture replaced before acceptance. Phone/tablet, screen-reader and complete keyboard audits remain unperformed.
- No full suite or application builds run for this documentation-only proposal. No external writes, publishing, or sweep performed.

The preview is deliberately scoped to this artifact directory. Automatic approval review rejected serving the repository root because it could expose unrelated or sensitive files; the safe scoped server and displayed source paths meet the review need.

![Verified HTML reference, light](reference-evidence/02-reference-light.png)

![Verified HTML reference, dark](reference-evidence/03-reference-dark.png)
