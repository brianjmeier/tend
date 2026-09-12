# Tend design system

`packages/kit/src/design-system.css` is the shared Tailwind v4 stylesheet.
Desktop and mobile import the same sheet; context-view compilation embeds its
shared tokens in each authored view bundle. The kit in `packages/kit/src/`
contains presentational components composed from utilities. Shared application
behavior belongs in `packages/renderer/src/`, not in the kit.

## Tokens and voices

The `@theme` block defines colors, spacing, typography, radii, and elevation.
Dark appearance swaps tokens under `[data-appearance="dark"]`. The design
reference values are maintained in `docs/redesign/design/tokens.ts`; change these
alongside the stylesheet when the visual contract changes. Text tokens are
checked for WCAG AA contrast on the supported paper, surface, card, and board
backgrounds in both appearances. Secondary and faint text must remain legible.

Named `@utility type-*` voices carry recurring text treatments. Compose ordinary
layout utilities at the call site; add a named voice only for a recurring
semantic treatment. The sheet uses its own base reset and does not import
Tailwind Preflight. Avoid introducing a second stylesheet full of component
classes: `design-system.test.ts` guards the kit-first utilities contract.

Geist is the chrome face, the agent's own line included (ledger g-q21 retired
the handwriting voice); Caveat is reserved for the wordmark. Both faces are vendored under `packages/renderer/public/fonts/`, so
packaged screens do not depend on a font CDN. Keep font files and measured
reference metrics aligned.

## Shared and authored components

The public `tend/kit` surface carries component source into context-owned
`.tend-ui/` directories. Component props and existing externally consumed
selectors are compatibility contracts even though the internal implementation
uses utilities. The kit depends on neutral protocol/board contracts and must
not import renderer or application implementations.

The stylesheet declares source roots explicitly because the shared kit and
renderer live outside either application's Vite root. When adding a new source
root, check both desktop and mobile builds for missing utilities.

Context-authored views may use Tailwind utilities. The daemon's
`apps/daemon/src/contexts/context-view-styles.ts` compiles a cached,
content-fingerprinted sheet per context against the shared tokens and
embeds it in the view bundle. Candidate scanning includes that context's own
source, its carried `.tend-ui` source, the `lib/` directory beside it, and the
adjacent authored `ui/` directory — no other context's source, so one view's
bad class fails that view's build alone, naming the file. Authored
layout and projections remain the context's responsibility; see
`examples/ui/presentation.md` for navigation and action projection.

## Verification

Run the kit tests, renderer tests, and desktop/mobile builds after a shared
style change. `packages/kit/src/design-system.test.ts` checks stylesheet
ownership; `tokens.test.ts` checks palette and contrast; component tests check
behavior and markup contracts. Use the fixture harness at
`visual.html?state=<name>` for browser inspection, including both appearances
and narrow phone widths. Fixture code lives in `tooling/visual/src/`.
