# Tend design review

Five proposed changes or explorations; three open reviews; no approvals recorded.
Brian expressed interest in P1 and said the overall dark theme is difficult to use. P4 is prioritized from that feedback. Other proposals remain welcome.

## P1 — Readable text on the dark accent

**PROPOSED CHANGE · Interested · not approved**

Current: Accent Press uses white text in both appearances. White on dark brass (#d9b477) is about 1.95:1.

Proposed direction / review: Use a semantic accent foreground: keep white on the light purple; use dark ink on the dark brass.

Why: Keep the existing accent character while making the small button label readable.

Decision: Accept the semantic foreground approach, retain the baseline, or explore a different accent pairing.

Inspect: Foundations → Text & accent · Controls & forms → Actions

## P4 — A more readable dark theme as a whole

**PROPOSED EXPLORATION · Prioritized from your feedback**

Current: You find the current dark theme hard to use. The baseline uses near-black paper (#151517), closely spaced surfaces, compact text and two secondary greys. Passing selected contrast tests has not made it comfortable for you.

Proposed direction / review: Explore a lighter dark ground, more distinct surfaces and stronger secondary text together. The candidate below is a discussion starting point, not a replacement palette.

Why: Readability depends on text size, surface separation, boundaries, emphasis and visual comfort—not just one button’s contrast.

Decision: Compare the overall direction. Then review real dense screens and refine the complete dark palette, including controls, overlays, focus and state colors.

Inspect: Foundations → Surfaces / Text & accent / Lines & overlays

## P5 — A roomier reading size for dense UI

**PROPOSED EXPLORATION · New proposal · needs review**

Current: The shipped scale is compact: metadata 11.5px, UI 12.5px, prose 13.5px. Secondary information can be difficult to scan even when its color passes a contrast check.

Proposed direction / review: Explore metadata at 12.5px, UI at 13.5px and prose at 14.5px with comfortable line spacing. Consider this as a first-party readability option or a revised default after comparison.

Why: Larger text may help both appearances. It also changes wrapping, row height and information density, which should be judged on real content.

Decision: Compare compact and roomier typography, then decide whether to adopt, offer a setting or revise the candidate. Users’ authored views remain their own.

Inspect: Foundations → Type scale · Structure & navigation → Rows

## P2 — Compact controls with room to hover

**PROPOSED CHANGE · Needs decision**

Current: Press sizes are 24 / 28 / 36px. IconButton defaults to a 28px square.

Proposed direction / review: Use 32px actions and 28px row icons with 6px vertical clearance; review touch hit areas separately.

Why: Make touch actions easier to hit. This is a usability proposal, not a claim every 36px control violates a standard.

Decision: Review the compact comparison treatment. Touch-specific hit areas remain open.

Inspect: Controls & forms → Actions / Icon actions

## P3 — Explain unavailable actions beside the control

**PROPOSED CHANGE · Needs decision**

Current: Some primitives support disabled reasons through native tooltips. A disabled action may be unreachable by keyboard; hover does not help touch users.

Proposed direction / review: When the reason matters, show concise nearby copy and connect it programmatically to the action.

Why: A user should be able to understand what would make the action available.

Decision: Adopt as first-party usage guidance, refine the presentation, or review specific consumers first.

Inspect: Controls & forms → Actions / Intake · Conversation & feedback → Refusals

## R1 — Authorship, handwriting and state wording

**REVIEW REQUIRED · Review the convention**

Current: Geist now includes agent lines; Caveat is reserved for the wordmark. State words remain author-supplied presentation values.

Proposed direction / review: Keep these defaults and require explicit authorship labels where identity matters. Check wording in actual first-party surfaces.

Why: Font or color alone should not carry identity or meaning. Authored work state must stay separate from process lifecycle facts.

Decision: Confirm the default convention or identify specific wording/typography to explore. This does not restrict user-authored views.

Inspect: Foundations → Fonts · Controls & forms → State words

## R2 — Live behavior before a rollout

**REVIEW REQUIRED · Verification still open**

Current: The reference contains source-rendered static specimens. It does not execute React handlers or certify runtime behavior.

Proposed direction / review: Review keyboard navigation, focus return, modal focus, announcements, reduced motion, long content and phone/tablet layouts in real fixtures.

Why: Static appearance cannot prove that an action, editor or recovery path works.

Decision: Prioritize the first live fixture group after the visual choices are agreed.

Inspect: Boards & authoring → Runtime contracts · Conversation & feedback

## R3 — Token ownership, source drift and exceptions

**REVIEW REQUIRED · Policy decision open**

Current: Token mirrors are intentionally tested. Context styles share the sheet. Board exports and other distinct renderers may have explicit exceptions.

Proposed direction / review: Retain current tested mirrors now; decide separately whether to add a token generator. Record exceptions and copy-owned compatibility notes.

Why: A Design reference must not silently become a second production source of truth or overwrite user-owned components.

Decision: Confirm current ownership, name exceptions worth inspecting, and decide whether token automation is a later task.

Inspect: Foundations · Boards & authoring → Authoring contract



## P6 — A clearer Profile example

New proposal, pending review. One confirmed destination summary, two compact fields, affected-context note and a quiet unchanged-state footer. Compare under Contexts & authoring → Profile example; P6 toggles the layout independently. This is an authored example only. Pending, failure and authentication states require later interaction review.
