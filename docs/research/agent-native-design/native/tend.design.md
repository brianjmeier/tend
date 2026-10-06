# Tend design system

This project documents Tend's shipped default kit and separately identified proposals. Its screens contain editable, static markup rendered from actual React components with the compiled production styles. Event handlers are not retained.

## Authoring contract

Tend renders the workflows its users write; it never defines one. Contexts own arbitrary React views and authored actions. Authored draws remain opaque. A worker desk, PR queue, inbox, board or transcript is an example composition, never the universe of supported workflows. All fixture names, fields, messages and actions in this reference are illustrative.

Copied kit components are author-owned source. Consistency in first-party surfaces does not restrict what users build. Do not introduce workflow-specific core code based on these examples.

## Sources

Baseline: a5c77d277aa58e8ddc9461408b151ba09860de88.
Tokens and named voices: packages/kit/src/design-system.css.
Tested mirrors: packages/kit/src/tokens.ts.
Real specimens: packages/kit/src/KitSheet.tsx and individual component modules.
References: docs/architecture.md and docs/design-system.md.

## Foundations

Use semantic roles, not guessed literal colors. Both light and dark are first-class. Purple light accent becomes brass in dark. Text selection derives from the current accent. Transparent swatches must be evaluated over their actual surface.

Geist is the interface face (exact vendored latin variable 400–600); Caveat is reserved for the wordmark (400–700). The current kit prints agent lines in Geist, using the UI text voice. Keep authorship explicit beyond the font. Mono is the platform stack. Do not substitute a newer Geist build without checking changed metrics.

The type ramp preserves 14.5, 13.5 and 12.5px sizes. Spacing unit is 4px, with intentional optical 6/10/14px values. Radii are component roles from 4 to 12px. Elevation swaps by appearance.

## Components

Every state needs an explicit word where meaning matters. StateDot is aria-hidden. Presentation states are author-selected, never inferred from opaque data.

Keep component sizes and supported variants from source. Busy and disabled are distinct. Icon actions need accessible names. Keyboard behavior, modal focus, announcements, recovery and reduced motion require live checks; a static specimen does not certify them.

Domain-shaped exports such as PrRow, InboxRow and SubagentCard are optional recipes. Their props and labels do not become Tend-wide schemas.

FileEditor needs its real draft controller, store and transport. RegionIntake, RegionActions and ExternalLink depend on host integration. Do not fake working behavior with a static illustration.

## Unresolved proposals

Current accent Press uses white text, which has about 1.95:1 contrast on the dark brass. The dark foreground shown in the review is a proposed correction, not a production change.
Current Press touch height is 36px. Larger target policy remains a decision.
No application rollout has been performed by creating this reference.
