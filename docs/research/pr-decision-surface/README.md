# Visual explanations for held PR reviews and fixes

Status: design proposal and interactive prototype. Production integration is pending.

## Rulings that shaped the build (2026-09-30 → 2026-10-01)

- The explanation is drawn with **native board shapes, grouped per section**, on the PR conversation's own board. It is not one big HTML shape.
- **No margin notes.** Agents place free text badly with today's board tools.
- **Stored groups** (BD-22, tend#475) let a section move as one.
- A PR keeps **one conversation per side** for its whole life (tend#446). The board lives on that conversation and dies with it.
- **Live widgets** are prebuilt monitor-and-widget pairs. A station places them and the monitor patches the board directly, with no agent in the loop. PR checks is the first pair (tend#476).
- Landing rules don't change. A hold that only waits on CI reads "Nothing needed · you can step in".
- The decision rail acts on **one click**. Anything hard to reverse gets an undo countdown instead of a confirm step.
- Board comments are drafts, sent together in one message, as Tend's board comments already work.
- The board fits the pane's width, so only vertical scrolling is needed.

`prototype.html` is version 11 of the [Held PR Desk prototype](https://claude.ai/artifact/2nygynyb7SJEsxrAxpMaG8), the approved spec.

## Motivation

When an agent decides not to land a PR review, Brian currently sees a long draft review with Post and Discard, followed by a separate conversation explaining why the review was held. A similar situation occurs when a fixer prepares work but holds it before pushing. Understanding the decision requires reading dense prose and reconstructing the flows, cases, and trade-offs.

Brian wants the board and HTML to make that reasoning visible:

- Zoom out to explain the PR's context and purpose.
- Explain the changes visually.
- Compare the issues, options, bugs, and relevant cases in a graph.
- Highlight the exact part of the flow that prevented the review or fix from landing automatically.
- Ask clear questions in plain English, restating the context needed to answer them.
- Keep discussion available: ask further questions, challenge a conclusion, or inspect a case before choosing Post or Push.

Use the best medium for each part. Prose explains motivation, evidence limits, and judgment. Diagrams explain branches, relationships, case comparisons, and the stop point. An explanation can alternate text, diagram, text, and diagram. The board should remain a shared surface for discussion, with rich HTML where it helps.

## Prototype

Open [prototype.html](prototype.html) in a browser. It is a self-contained file with inline styles and JavaScript and no external assets.

The review example uses the supplied screenshots of PR #3676 at `8cc634c`: the agent's verdict was APPROVE, local validation passed, and the review was held because 19 CI checks were still pending at filing. Later CI status is unknown. The displayed PR title is an explanatory label derived from the review, rather than verified PR metadata.

The fix example is explicitly illustrative. It demonstrates asking whether deployment should preserve an operator's intentional timer pause; the screenshots do not show a fix held on that question.

Select a shape to inspect its explanation and evidence, prepare a question about it, switch to the fixing example, or preview CI finishing green. The composer records messages locally in the page. No message, review, or push is sent to Tend or GitHub.

## Existing capabilities to reuse

The ai-sharing skills `tend-explain-diff` and `explain-diff-html` already investigate surrounding behavior, compare old and new paths, and ground explanations in source and tests. Adapt that work to an agent's held decision, without imposing one fixed document format.

- [Board geometry](../../../packages/boards/src/board-geometry.ts) already carries scriptless HTML shapes alongside editable shapes.
- [HTML rendering](../../../packages/renderer/src/boards/HtmlShape.tsx) supports sandboxed documents and element picking. Scripts, navigation, and network access are disabled; prototype controls belong in the surrounding authored view or session UI.
- [Board comments](../../../packages/boards/src/board-comments.ts) pin questions to shapes or HTML elements and retain reply threads. The board UI can send a comment batch to a session.
- [PR context actions](../../../examples/contexts/brian/contexts/prs/context.ts) already include board authoring helpers, Post, Push, and Answer.
- [PR reports](../../../examples/contexts/brian/contexts/prs/report.ts) already capture the verdict, findings, landing judgment, reason, and questions; [the desk](../../../examples/contexts/brian/contexts/prs/desk.tsx) presents them alongside the worker conversation.

## Proposed implementation

1. Extend the authored PR workflow guidance so a held review or fix produces an explanation tied to the reviewed head or held work. Include context, behavior, cases, evidence, the actual hold point, and any question requiring a person.
2. Use native board shapes for editable flows and relationships, HTML for composed explanations, and existing comments for questions about a specific part. Preserve the board as discussion changes the explanation.
3. Bring the explanation and its session conversation into the PR desk. Keep discussion available before and after a decision, while Post and Push remain explicit actions.
4. Distinguish a temporary wait from a human decision. CI pending is a visible wait with a next step; an unresolved trade-off needs a contextual question and comparison of choices.
5. Reconcile the explanation when the head or evidence changes. Validate current facts before landing and clearly mark reasoning that belongs to an older head.

PR semantics, explanation structure, and landing policy belong in trusted PR context code and its authored view. Tend core continues to transport opaque content and expose generic board and session capabilities, as required by [the current architecture](../../architecture.md#1-the-product-and-the-ownership-layers).

## Verification and open decisions

The inline interaction script parses, IDs are unique, and the artifact has no external asset references. Visual verification was blocked because the in-app browser tool rejected the local `file://` URL. The user inspected the prototype directly during design iteration. No production code changed, so runtime, dependency, and application test gates were not run for this proposal.

Before implementation, decide how a PR desk opens the relevant session board and how the authored workflow records its explanation's provenance. Also decide whether an explicit human override may land work while the agent's hold criterion remains unresolved.
