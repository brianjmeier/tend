# Visual pairing through boards, code and browser prototypes

## Governing motivation

[Visual pairing with the agent](motivation.md) is the purpose of this work:
keep the human involved in the engineering conversation through the board,
with chat, code and browser prototypes as shared ways to reason and respond.
The board must stay visible while showing code or a prototype. The human can
write code and reference it on the board. Agent skills are required alongside
the primitives so agents know how to pair using them.

These requirements were clarified by Brian on 2026-09-05 and take precedence
over conflicting assumptions in the exploration artboards.

## Source and collaboration

Imported from the visible exploration page of
[Tend Audit and Explorations](https://claude.ai/code/artifact/d4b7f42e-a83f-40cd-a354-b28707a8ff73?org=349ce479-cb17-468c-9749-7b605e085cc3) on 2026-09-05:
X1 Files (light/dark), X2 Editor, X3 Browser (light/dark), and X4 Board Cards.
The light/dark artboards describe the same features, not separate tickets.
This import covers that exploration page, not the artifact’s other pages.

Fable 5.1 High implements frontend work through the Claude Code CLI, with
Opus 5 High as fallback. Codex coordinates architecture, integration and testing.
Inspect the artifact through computer use and use Claude Code's `/design`
capability during frontend implementation. A consultation alone is insufficient.

## Shared proposal

A session can show boards, files, diffs and pages in the area beside its chat.
The exploration proposes a sheet tab strip and a Show action for the user and
agent. Adapt its toggle/divider/detached layout so the board and relevant code
or prototype can coexist; an exclusive tab switch is insufficient. Selection context
is carried with the next message: shapes, lines, hunks or a picked page element.
File ranges and frozen page snapshots can also become board evidence cards.

These are retained design candidates. The artifact’s mock interactions and
example command names do not establish working implementations or authorize
new public APIs. Compare the current code with the design before building.
Any new capability must follow the [public authoring surface](../../packages/tend/README.md)
and its shared SDK catalogue; Tend must not interpret authored workflow meaning.

## Product decisions from the sweep

Brian selected file editing with LSP autocomplete and syntax highlighting,
without scratch snippets; GitHub-style highlight/comment on diffs instead of
Accept/Reject; focus-preserving reveal beside the board; file access under the
working directory plus configured roots; and frozen code pins with explicit
refresh. These decisions supersede the corresponding artifact proposals below.
Browser scope includes both development previews and ordinary signed-in websites.
Responsive layout and browser/session mechanisms require engineering/design proofs.

## Original design questions from the artifact

| Source | Decision still needed | Artifact’s suggested direction |
| --- | --- | --- |
| q-x1 | How should boards and other surfaces coexist? | One primitive was proposed; the later requirement is to keep the board visible with code or a browser prototype. Layout remains open. |
| q-x2 | Where does the human write code and how is it referenced on the board? | Resolved: lightweight file editing, LSP completion/highlighting and exact board references; no snippets. |
| q-x3 | Embedded webview or remote browser screenshot stream? | Webview with daemon tunnel; screenshots as a fallback. |
| q-x4 | May agents open sheets immediately or must the user accept? | Resolved: open beside the board in the active session, preserving focus; cue in the background. |
| q-x5 | Files limited to the worktree or arbitrary machine paths? | Resolved: working directory plus explicitly configured roots. Touching a path does not grant access. |

The original suggested implementations remain unapproved; resolve them with Brian
and Fable 5.1 under the governing motivation. Pairing, board coexistence, human
code contributions and accompanying agent skills are required outcomes. Shared decisions do not imply that every feature must be built
at once. File and browser tickets can be refined independently while agreeing
on their common presentation contract.

## Tickets

- [SS-01 — Show and discuss files beside a session](issues/01-file-sheets.md)
- [SS-02 — Highlight and comment on diffs](issues/02-diff-review.md)
- [SS-03 — Show and inspect browser pages beside a session](issues/03-browser-sheets.md)
- [WB-04 — Pin file ranges onto a board](../whiteboard/issues/04-file-evidence-cards.md)
- [WB-05 — Pin browser snapshots onto a board](../whiteboard/issues/05-page-evidence-cards.md)
- [SS-04 — Write code and discuss it through the board](issues/04-human-code-contributions.md)
- [SS-05 — Teach and verify visual pairing through agent skills](issues/05-visual-pairing-skills.md)

## Finished Fable audit

The [Fable delivery contract and proposal map](../research/2026-09-05-fable-design-audit.md)
assign all 42 final proposals to existing owners, including UX-09 for recovery
and UX-10 for loaders. Fable implements the proposals and verifies pixel-perfect
visual fidelity; Codex reviews code, integration and behavior. The artifacts own
visual detail, subject to Brian's confirmed product decisions.
