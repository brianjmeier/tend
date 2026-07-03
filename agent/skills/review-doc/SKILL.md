---
name: review-doc
description: Publish scannable, interactive review documents with the review_doc tool — validated DSL v2 blocks (sections, callouts, annotated code, file trees, diagrams, checklists, question-forms) that Brian reads in the Docs panel and reacts to in place. Use when preparing a PR review artifact or explaining what a change did and why.
---

# Review Documents

Use this skill when you are preparing a review artifact: "here is what this PR
does" when reviewing someone else's work, or "here is what I changed and why"
for your own. Instead of a wall of prose, publish a **review document** — a
visual, scannable set of blocks that Brian reads in the Docs panel and reacts to
*in place* (comments, answers, checklist toggles), which flow back to you as a
durable feedback ledger.

Publish with the `review_doc` tool. Documents live in your session workspace at
`.pi/docs/<id>.json`; the app reads them through its bounded file commands.

## The tool

- `review_doc(action="publish", doc={ id, title, blocks })` — validates `blocks`
  and persists the document. `id` must be a safe single path component
  (`[a-z0-9._-]`); ids that would escape `.pi/docs` are refused. Republishing the
  same `id` updates in place (createdAt preserved, updatedAt bumped).
- `review_doc(action="get", id)` — read one document back.
- `review_doc(action="list")` — list `{ id, title, status, updatedAt }`.

Validation is **collect-all-errors**: a malformed document is rejected at publish
time with the full list of problems. Fix every one and republish — do not publish
a partial document. Docs are untrusted content and render inert; you never inject
markup or commands, only data.

## Block catalog (DSL v2)

Every block takes an optional `id` (token `[A-Za-z0-9_-]{1,64}`) — the comment
anchor Brian's feedback is attached to. Give findings and the question-form an id.

| Block | Key props | Use it for |
|---|---|---|
| `section` | `title?`, `children[]` | The document rhythm unit — one finding per section |
| `prose` | `text` (≤ 20 000) | Short framing paragraphs; split on blank lines |
| `callout` | `tone? ∈ info/success/warning/danger/decision`, `title?`, `text` | Severity/decision/risk flags |
| `code` | `text`, `title?`, `lang?` | Inert code snippet |
| `annotated-code` | `text`, `startLine?`, `lang?`, `annotations[≤100]: {line, endLine?, note, tone?}` | The finding block — margin notes anchored to suspect lines |
| `diff` | `patch` (≤ 512 KB), `title?` | A unified patch, rendered like the review view |
| `file-tree` | `files[≤500]: {path, status?, note?}`, `title?` | Map of touched files with change badges |
| `html` | `markup` (≤ 64 KB) | Free-form box-and-arrow diagrams (sanitized on render) |
| `checklist` | `items[≤100]: {id, label, checked?, note?}`, `id?`, `title?` | Toggles that collect into feedback |
| `question-form` | `id`, `questions[≤20]: {id, title, mode ∈ single/multi/freeform, options?[≤10]: {id, label, detail?, recommended?}}` | The single bottom decision block |

Documents are bounded: ≤ 500 nodes, ≤ 8 levels deep. Categories allowed are
display + input (no action blocks in docs).

## Quality bar

- **Lead with a concrete summary.** The first block is a `prose` or `callout`
  that says what the change is and your bottom line in one or two sentences —
  not "I reviewed the PR."
- **One finding per section.** Each `section` holds a single finding with its own
  `id`; group its evidence (callout + annotated-code) under it. Don't interleave.
- **Annotated code over prose.** When the point is about specific lines, use an
  `annotated-code` block with margin notes on the exact lines, not a paragraph
  describing them. Show, anchored.
- **A single bottom question-form.** Put decisions you need from Brian in ONE
  `question-form` at the end (single/multi for choices, freeform for open ones).
  Don't scatter questions through the document.

## Workflow: publish → await feedback → address → republish

1. **Publish.** Build the document and `review_doc(action="publish", ...)`.
   Publishing a `question-form` posts an ask so Brian sees it in "Waiting on you".
2. **Await the feedback ledger.** Brian comments on blocks, answers the
   question-form, and hits Send. You receive a one-line prompt pointing at a
   feedback ledger under `.pi/review-feedback/`. Read the ledger — anchors
   reference block ids in your document (and file:line ranges in your diff).
3. **Address each item.** Resolve or respond to every ledger item. Update your
   analysis, drop findings that Brian dismissed, add ones he flagged.
4. **Republish.** Publish the SAME `id` with resolved findings dropped and any
   new ones added. Only *new* question-form blocks re-queue an ask, so
   republishing to address feedback won't spam "Waiting on you".
