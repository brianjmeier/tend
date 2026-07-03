# TICKET-022: Surface DSL v2 + agent-published review documents

**Status:** backlog
**Label:** P1
**Area:** contexts
**Depends on:** 020 (feedback send); shares webview files with 021 — one owner at a time for `app/main.js` / `app/styles.css`
**Relates to:** 009, 010, 018
**Created:** 2026-07-01

## Summary

Grow the ticket-018 surface DSL into a review-document language — the
agent-native `/visual-plan` block set adapted to Tend — and let agents publish
interactive review docs the app renders inertly with anchored feedback.
Blocks: `section`, `prose`, `callout`, `code`, `annotated-code`, `diff`,
`file-tree`, `html` (sanitized diagrams), `checklist`, `question-form`; every
block takes an optional `id` anchor. Docs live in the session workspace
(`.pi/docs/<docId>.json`), published through a validating `review_doc`
extension tool, read through the existing bounded file commands, rendered in
a Docs panel whose comments/answers/toggles send through
`tend_session_feedback`. Full spec: `docs/review-surfaces-plan.md`
(Specs C/D/E, M4–M6).

## Acceptance criteria

- [ ] `VIEW_CATALOG` v2 in `app/view-schema.js` with per-block structural
      `check` hooks, caps, and anchor-token validation;
      `src/view-schema-blocks.test.mjs` accept/reject vectors per block plus
      a representative full review document.
- [ ] `buildView` renders all display blocks DOM-free; `diff` renders through
      `app/diff-doc.js`; `html` emits an `htmlMarkup` slot the browser
      mounter sanitizes via `view-markup` (never innerHTML).
- [ ] `review_doc` extension tool (publish/get/list) validating with the
      shared validator imported into the bun bundle; malformed docs rejected
      with collected errors; tool allowlisted in Reviewers/Working contexts;
      bun tests (no real workspace clones — failure injection).
- [ ] Docs panel: lists `.pi/docs/` via `tend_session_files_list`, fetches
      via `tend_session_file_preview`, renders display+input categories,
      block-hover comment affordance, question submit + checklist toggles
      collected as drafts, Send posts `source:"doc"` feedback with
      `docId`/`blockId` anchors.
- [ ] Injection suite extended: hostile doc fixture (script, `url()` styles,
      proto-path bindings, forged intents, oversized tree) renders inert and
      triggers nothing privileged.
- [ ] `agent/skills/review-doc/SKILL.md` (catalog, quality bar,
      publish→feedback→republish loop) + Reviewers route prompts instruct
      publishing and updating review docs.

## Notes

- Board-level doc chips and hot-reload push are deferred (see plan
  non-goals); the Docs panel refreshes on open/send/manual.
- The style allowlist in `view-html.js` does not grow in v1 — diagram look
  comes from new `ui-diagram-*` classes in `styles.css`.
