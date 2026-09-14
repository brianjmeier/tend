# Context examples and proposal comparisons

Active Design category: [Contexts & authoring](https://design.agent-native.com/design/Gn1KNE1zU5xlyP3JfxBkS?view=single&screen=e7NrjXn5eVIZhHsZenrwp).

The project remains at six category pages. This category now opens with Workers, Pull Requests, Shells, Tunnels and Profile, followed by a supplementary shared-action example and the previous board/runtime references.

## Provenance and scope

The examples import the actual repository views at `examples/contexts/brian/contexts/{workers,prs,shells,tunnels,profile}/tend.view.tsx`. They render with invented data, fixed example timestamps and no connected actions. The personal-profile PR branch is shown. They are not screenshots of live sessions or installed configuration. Shell title-slot actions are omitted by static rendering. The supplementary action form is explicitly a composed kit example, not an existing context toolbar.

No installed Tend configuration was accessed or changed. No process, tunnel, GitHub action or profile activation is connected to the design. Only comparison navigation and controls execute.

Contexts, their field names and their workflows are examples. Users may author arbitrary views. These samples do not define Tend-wide schemas or constraints.

## A/B comparison

Each example shows A/current and B/proposed using the same content and width. Both have light/dark appearance controls. Individual P1–P5 switches affect only B:

- P1: dark foreground on the existing brass accent-filled action. Explicitly demonstrated in the shared-action example; not fabricated in contexts without that control.
- P2 (revised): 32px actions, 28px row icons and at least 6px vertical clearance. Touch hit areas require a separate device review.
- P3: a visible and associated reason for Profile’s already-confirmed disabled Apply state, and the shared example’s missing-title state. Other examples explicitly report no relevant unavailable action.
- P4: a lighter, separated dark candidate. Paper `#202022`, deep `#1a1a1d`, surface `#29292d`, card `#343439`, turn `#303035`, ink `#f2f2f4`, muted `#c0c0c7`, faint `#b2b2bc`; line 18%, strong line 26%, hover 7%, selected 11%. These are candidate values, not shipped tokens.
- P5: metadata/note 12.5px, UI 13.5px, prose 14.5px with 1.6 line height. Both appearances are affected.

The proposals are applied only to design comparisons. Interest in P1 and priority for overall dark readability are recorded; no production adoption is implied. R1–R3 remain reviews and integration work, not visual changes that can be completed by CSS.

## Source and verification

`context-fixtures.tsx` defines illustrative data and renders real components. `render-contexts.ts` resolves the current worktree kit plus existing installed dependencies. `compile-contexts.ts` compiles the real stylesheet for the rendered classes. Generated intermediate files remain ignored.

Browser checks confirmed the Workers data and baseline/proposed computed styles: dark surface 28/28/31 versus 41/41/45; metadata 11.5 versus 12.5px. Disabling P4/P5 restores B to the baseline without altering A. Light mode gives both the current white surface. Category navigation is scoped to its own tabs so nested component tabs do not interfere.

All context actions remain static. Accessibility and device behavior of proposed changes need live validation before production adoption.

Earlier browser checks (before compact-control revision): all five context tabs load, both sample versions have no horizontal overflow, and content bottoms fit a 1900px frame (Workers 1265, PRs 1167, Shells 1169, Tunnels 1235, Profile 1792). Profile retains its 24px disabled baseline action; the proposed version is 44px with an associated visible reason. The shared accent action retains white-on-brass at 28px in A and uses dark-on-brass at 44px in B.


## Compact controls and Profile redesign revision

P2 replaces the rejected 44px visible controls. Shells row icons measure 28px inside 41px rows, with 6px above and 7px below; baseline remains 24px.

P6 is a separate Profile layout proposal: one confirmed destination summary, compact machine/account and repository fields, affected contexts and an explicit unchanged-state footer. The original B markup is retained behind the P6 toggle; A is untouched. New controls are disconnected static specimens. This is Brian’s authored example, not a Tend workflow contract. Pending, failure and authentication states remain for interaction review.


## Source refresh — bf5c9fe6

Workers, Personal PRs, Shells, Tunnels and shared actions were re-rendered from the rebased source. Profile source is unchanged; P6 retained. Added a PR lanes tab within the existing category with invented Needs you, Working and Yours examples rendered through the current pure PR projection. The repository-selected Work profile is respected by the Workers fixture; no installed configuration is read.

Browser verification: Workers and PR lanes have no horizontal overflow; PR lanes fit the 1900px reference frame (content bottom 1655px). Important PR actions remain visible at rest; supplementary actions are still hidden until hover/focus.


## Accepted action hierarchy and PR refinements

Applied to B previews only, after explicit user agreement. Workers keeps Open beside visible and moves Rename and Archive into a visible More disclosure. PR lanes keeps the relevant next action and More visible; the running worker retains Open beside at rest. Mute is inside More where the source offers it. No row action depends on hover in these revised clusters. Menu disclosures work; their entries remain disconnected example actions.

PR numbers replace the separate GitHub text/icon affordances in both Personal PR and PR lane proposals. Links are underlined in the semantic accent-text color and preserve the fixture destinations. PR lane buttons retain 32px height, with a measured 20px vertical gap below status lights. Baseline A, earlier compact controls, dark/readability candidates and the Profile redesign remain intact.

Verified through saved MCP readback and browser: underlined clickable anchors; Answer/Stop spacing and height; Workers Open beside visible at rest; Rename/Archive exposed in More; no horizontal overflow. This is an accepted design direction, not an implementation in Tend core or the authored context source.
