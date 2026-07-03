# Plan: Interactive review surfaces — surface DSL v2, code review view, and the feedback spine

**Status:** locked 2026-07-01 (design approved; implementation tracked in tickets 020/021/022)
**Extends:** tickets 011 (review surface maturity), 018 (agent-authored UI surfaces)
**Reference model:** BuilderIO agent-native `/visual-plan` (block catalog + strict validator + inert renderer + anchored-feedback ledger), adapted to Tend's no-build, locked-policy constraints

## Objective

Agents in Tend should be able to *express whatever they want* with the surface
DSL — most importantly, rich review artifacts: "here is what I changed and
why" for their own work, and "here is what this PR does" when reviewing
someone else's. The human reads a visual, scannable document (diagrams,
annotated code, file maps, callouts, open questions), reacts *in place*
(comments, answers, checklist toggles), and that feedback flows back into the
agent session as a durable, anchored message.

Complementary to that: a proper code review view (Codex-app style) on the
focused session — file-by-file diffs, line-anchored local comments, send-to-
agent, and the existing hash-bound approve/reject.

Done means:

1. An agent can publish a review document built from validated DSL blocks and
   the app renders it inertly with interactive feedback affordances.
2. The user can open a focused session's diff, leave line comments, and send
   them; the agent receives one durable, anchored feedback message.
3. Approve/reject stays hash-bound and human-gated (no regression of the
   existing `tend_session_review_decide` model).
4. All new rendering is default-deny inert; all new actions route through
   closed, backend-owned registries. No renderer-supplied command strings.

## The shape of it (concrete example first)

A Reviewers-context agent finishes analyzing PR #131. It publishes a review
doc via the new `review_doc` tool: a `section` per finding, each with a
`callout` (severity), an `annotated-code` block anchoring margin notes to the
suspect lines, one `diagram`-style `html` block showing the data flow it
traced, a `file-tree` of touched files, and a bottom `question-form` ("Should
I flag the missing null-check as blocking? [yes/no/freeform]").

Brian opens the session, reads the doc in the Docs panel, drops a comment on
finding 2's code block ("this is fine, it's guarded upstream"), answers the
question, and hits **Send to agent**. Tend persists a feedback ledger file in
the session workspace and delivers a one-line prompt through the session's RPC
pipe: the agent reads the ledger, addresses each item, and republishes the doc
with finding 2 dropped.

For the agent's *own* work, the same session's **Review** panel shows the
working-tree / vs-base diff; Brian comments on lines Codex-style, sends, and
finally approves against the exact diff hash.

## What exists today (grounding — verified 2026-07-01)

The design composes existing, tested machinery. Nothing here is speculative:

- **Descriptor DSL + validator** — `app/view-schema.js`: `VIEW_CATALOG`
  (display/input/action categories), `validateDescriptors` (iterative,
  never-throws, node/depth caps, collect-all-errors), `buildView` → inert
  view nodes, `resolvePath`/`isSafePath` (prototype-safe dot-paths). Tests in
  `src/view-schema.test.mjs`.
- **Sanitized free-form HTML** — `app/view-html.js` (default-deny tag/style/
  attr allowlists, `bindText` `{path}` tokens) + `app/view-markup.js`
  (DOMParser → rebuild-from-allowlist, never innerHTML). This is already the
  "agent draws a diagram" surface: semantic HTML + layout-only styles.
- **Inert renderer + closed intents** — `app/main.js` `renderSurface()`
  (fail-soft to placeholder), `executeIntent()` → `tend_execute_intent` →
  Rust `tend_intent.rs` closed registry (v1: navigational intents only).
- **Review backend** — `src-tauri/src/tend_review.rs`:
  `tend_session_review_prepare/snapshot/decide` — diff sources (working-tree,
  branch-range) with FNV-64 `diffHash`, truncation caps, focused-session
  authorization (`tend_authz::focused_session_request` discards forged
  workspace/transport/gitCommand), approve/reject with `STALE_REVIEW_DIFF`
  protection, decision records persisted to workspace
  `.pi/review-decisions/` (symlink-guarded, local or over SSH via streamed
  stdin). **No UI calls these yet.**
- **Unified diff parser (JS)** — `src/review-diff-preview.mjs`
  `parseUnifiedDiff`: per-file line records with `kind`
  (add/remove/context/hunk/meta) and old/new line numbers — exactly what a
  line-commentable diff renderer needs. Node-only today (Buffer used in
  sibling helpers, not the parser).
- **Message delivery into sessions** — extension `sessions` tool action
  `send` (`agent/extensions/tend.ts`) → `startSession(record, prompt)` →
  `writeRpcCommand` `{type:"prompt"}` into the live process stdin or detached
  FIFO; CLI `tools/tend` `send <session> <message>` → `tend-runtime.mjs`
  `sendMessage`. Rust already shells one-shot `tend <args> --json` through
  transports with SSH auto-recovery (`tend_workspace.rs`
  `context_command_spec` + `ProcessRecoveryRunner`).
- **Bounded workspace reads** — `src-tauri/src/tend_file.rs`:
  `tend_session_files_list` (bounded browse/search) and
  `tend_session_file_preview` (up to 1 MB) with the same focused-session
  authorization. These can read `.pi/docs/*.json` with zero new Rust.
- **Extension bundle pipeline** — `src-tauri/src/tend_extension.rs` embeds
  the bun-built `tend.bundle.mjs` (FNV-32 version marker, idempotent
  install), so extension-side changes ship with the app automatically.

## Locked decisions

1. **Keep the TS/JSON descriptor DSL; no MDX runtime.** Ticket 018's call
   stands. "The MDX DSL" is the *pattern* (block catalog + validator + inert
   renderer) lifted from agent-native; the encoding stays descriptors +
   sanitized HTML to fit the no-build app. Agents get expressiveness through
   a richer catalog, not through a compiler.
2. **One feedback spine for both surfaces.** Code-review line comments and
   doc-block comments/answers are the same thing: an anchored feedback item.
   One command, one ledger format, one delivery path.
3. **Feedback is durable-first, prompt-second.** The full payload is written
   to the session workspace (`.pi/review-feedback/`, mirroring
   `.pi/review-decisions/` with the same symlink guards and remote stdin
   streaming); the RPC prompt is a one-line pointer. Survives agent
   restarts, avoids argv/newline limits, keeps transport shapes trivial.
4. **Review docs live in the session workspace** (`.pi/docs/<docId>.json`),
   not in `PI_TEND_HOME`. The authoring agent's cwd *is* the workspace; reads
   ride the existing bounded file commands (local + SSH already solved);
   no board-state plumbing across three implementations (Rust state reader,
   `tend-runtime.mjs`, extension board widget) for v1.
5. **Docs are untrusted input.** They are composed from other people's PR
   content. Everything renders through the existing inert paths
   (`textContent`-only view nodes; `view-markup` sanitizer for the `html`
   block); validation failure fails soft to the existing placeholder; new
   blocks carry no new privileged attributes.
6. **Actions stay closed.** Feedback "Send", checklist toggles, and question
   answers produce *data* routed to `tend_session_feedback` (focused-session
   authorized). Approve/reject keeps riding `tend_session_review_decide`
   verbatim. Nothing agent-authored can name a command.
7. **No syntax highlighting in v1.** No vendored highlighter; +/- tone
   coloring, file headers, and monospace match the terminal-first aesthetic.
   Revisit only if review use in anger demands it.

## Spec A — feedback spine: `tend_session_feedback`

New Rust module `src-tauri/src/tend_feedback.rs`, command registered in
`main.rs` + `tend_command_names` (kind `write-remote`) + a native-only handler
in `src/tend-command-contract.mjs` (same pattern as review snapshot/decide).

Request:

```json
{
  "sessionId": "…",
  "feedback": {
    "source": "code-review" | "doc",
    "docId": "…",              // doc source only
    "diffHash": "…",           // code-review source: hash the comments were made against
    "baseRef": "origin/main",  // optional, code-review source
    "items": [
      {
        "id": "fb-1",
        "kind": "comment" | "answer" | "check",
        "anchor": {
          "file": "src/app.js", "side": "new", "lineStart": 156, "lineEnd": 160,
          "quote": "expect(fake.topicOpened)…",   // first anchored line, drift insurance
          "blockId": "finding-2",                  // doc anchors
          "questionId": "q1", "checklistItemId": "item-3"
        },
        "text": "…",                               // comment body / freeform answer
        "answer": { "optionIds": ["yes"], "freeform": "…" },
        "checked": true
      }
    ]
  }
}
```

Behavior (in order):

1. Authorize via `tend_authz::focused_session_request` — canonical session,
   workspace, transport; forged inputs discarded (mirror
   `tend_review.rs::focused_session_request`).
2. Validate: 1–200 items; per-item text ≤ 10 000 chars; total serialized
   payload ≤ 256 KB; anchors are structural data only (no paths interpreted —
   they are *labels for the agent*, never dereferenced by Rust).
3. Persist ledger record to
   `.pi/review-feedback/<sessionid>-<postedAt>-<n>items.json`
   (`safe_component` naming, symlink-guarded dirs, remote via the exact
   `persist_remote_decision_record` stdin-streaming pattern). Record adds
   `kind: "tend-review-feedback"`, canonical `sessionId`/`contextId`/
   `workspacePath`, `postedAt`.
4. Deliver a one-line prompt through the existing one-shot CLI:
   `tend send <sessionId> <line>` via `context_command_spec` +
   `ProcessRecoveryRunner` (SSH master auto-recovery for free). Line:
   `Human review feedback (<n> items) recorded at <relative ledger path>.
   Read it now and address each item; anchors reference file:line ranges in
   your working diff and block ids in your published review docs. Republish
   affected docs marking addressed items.`
5. Response `{ recordPath, delivered, session? }`. Delivery failure (dead
   session, `sendMessage` error) is **not** a command failure: the ledger is
   the source of truth; return `delivered: false` with the reason so the UI
   can say "saved; agent will see it on next start". (Implementation must
   verify `tend-runtime.mjs` `sendMessage` semantics for a dead session and
   pin them in a test.)

Tests (cargo, mirroring `tend_review.rs`): forged workspace/transport ignored;
non-focused session rejected; ledger lands under the canonical workspace;
oversized/malformed payloads coded-rejected; filename sanitization.

## Spec B — code review view (Codex-style)

Webview only; backend already exists.

- **Entry:** the focused-session HUD (`#session-panel` in `app/index.html`)
  gains `Review` and `Docs` toggles beside `⌘ Shell`. Toggling swaps the
  terminal pane for the panel (terminal stays attached; xterm re-fit on
  return — same discipline as the shell-pane toggle).
- **Data:** `tend_session_review_snapshot` for the focused session (optional
  `baseRef` input, default none → working-tree only; both sources render as
  tabs when present). Refresh button re-snapshots; a changed `diffHash`
  flags stale drafts instead of silently rebasing them.
- **Rendering:** new DOM-free module `app/diff-doc.js` owns
  `parseUnifiedDiff` (extracted from `src/review-diff-preview.mjs`, which
  re-imports it — one parser, node tests keep passing) plus pure
  diff-view-node building. `main.js` mounts: left file rail (path, status
  badge, +N −N, click-to-scroll), per-file sticky header, line rows with
  old/new gutters, add/remove tones from existing tokens.
- **Comments:** click/drag on the new-side gutter opens the inline composer
  card ("Local comment", textarea, Cancel/Comment) anchored to the selected
  range — the Codex interaction. Drafts render as chips under their lines;
  edit/delete before send. Drafts persist to `localStorage`
  (`tend-review-drafts:<sessionId>`) keyed by `diffHash` so a reload or a
  stale snapshot never loses text.
- **Send:** footer bar — `N local comments · Send to agent` →
  `tend_session_feedback` (`source: "code-review"`, anchors with
  file/side/lineStart/lineEnd/quote + the snapshot's `diffHash`). On success,
  drafts convert to "sent" chips and clear from local storage.
- **Decide:** `Approve` / `Reject` buttons call `tend_session_review_decide`
  with `expectedDiffHash`; reject double-confirms (it restores the worktree
  to HEAD); `STALE_REVIEW_DIFF` surfaces as "diff moved — refresh and
  re-review", never auto-retry.
- **States:** loading / error / empty (clean tree) / truncated-diff notice —
  explicit, textContent-only, matching board conventions.

## Spec C — surface DSL v2 block catalog

Extend `VIEW_CATALOG` + `buildView` in `app/view-schema.js` (display category
unless noted). Every new block takes an optional `id` (token
`/^[A-Za-z0-9_-]{1,64}$/`) emitted as `data-block-id` — the comment anchor.
Structural validation gains an optional per-spec `check(node)` hook in the
catalog, keeping `validateDescriptors`'s collect-all-errors contract.

| Block | Props | Notes |
|---|---|---|
| `section` | `title?`; container | Groups blocks under a heading; the document rhythm unit |
| `prose` | `text` (≤ 20 000) | Paragraphs split on blank lines; textContent only |
| `callout` | `tone? ∈ info/success/warning/danger/decision`, `title?`, `text` | Findings, decisions, risks |
| `code` | `text`, `title?`, `lang?` | Inert `pre/code` |
| `annotated-code` | `text`, `title?`, `lang?`, `startLine?`, `annotations[≤100]: {line, endLine?, note, tone?}` | The file-map / finding block: margin notes anchored to lines |
| `diff` | `patch` (≤ 512 KB), `title?` | Rendered through `app/diff-doc.js`; same line rows as the review view |
| `file-tree` | `title?`, `files[≤500]: {path, status?, note?}` | Touched-files map with change badges |
| `html` | `markup` (≤ 64 KB) | Free-form diagrams; sanitized via the existing `view-markup` path — build emits an `htmlMarkup` view-node field the browser mounter sanitizes |
| `checklist` | `id?`, `title?`, `items[≤100]: {id, label, checked?, note?}` | Toggles collect into feedback drafts (kind `check`) |
| `question-form` (input) | `id`, `title?`, `questions[≤20]: {id, title, mode ∈ single/multi/freeform, options?[≤10]: {id, label, detail?, recommended?}}` | Submit collects `answer` feedback items |

Diagram vocabulary: add `ui-diagram-*` presentational classes to `styles.css`
(panel/node/edge-label/muted) so `html`-block diagrams have a consistent,
tokened look without touching the style allowlist. The existing layout-only
style allowlist in `view-html.js` is already sufficient for box-and-arrow
flex/grid diagrams; **it does not grow** in v1.

`renderSurface` gains an `allowedCategories` extension for doc rendering
(display + input); board surfaces keep display + action exactly as today.

Tests: extend `src/view-schema.test.mjs` patterns in a new
`src/view-schema-blocks.test.mjs` — per-block validation accept/reject
vectors, cap enforcement, anchor-token rejection vectors, buildView output
shapes, and a representative full review document that validates and builds.

## Spec D — review documents: publish, store, render

- **Storage:** `.pi/docs/<docId>.json` in the session workspace.
  `{ kind: "tend-doc", id, sessionId, title, status: draft|ready|updated,
  blocks: [...], createdAt, updatedAt }`. Doc + blocks bounded by the
  validator caps (maxNodes 500, maxDepth 8) and the 1 MB preview ceiling.
- **Publish:** new extension tool `review_doc` in `agent/extensions/tend.ts`
  (actions `publish` / `get` / `list`), validating with the *same*
  `validateDescriptors` imported from `app/view-schema.js` into the bun
  bundle — one validator, both sides; malformed docs are rejected at publish
  time with the collected errors so the agent can self-correct. Tool added to
  the Reviewers/Working contexts' `allowedTools`.
- **Read path (zero new Rust):** the Docs panel lists
  `tend_session_files_list` under `.pi/docs/` and fetches each with
  `tend_session_file_preview` (≤ 1 MB). Refresh on open, after send, and via
  a manual button. Hot-reload/watch is deferred (009's seam).
- **Render:** Docs panel reuses `renderSurface` with display+input
  categories; hovering any block with an `id` shows the comment affordance;
  question submissions and checklist toggles accumulate in the same draft
  ledger as review comments; **Send to agent** posts `source: "doc"` feedback
  with `docId` + `blockId` anchors.

## Spec E — agent-side guidance

- `agent/skills/review-doc/SKILL.md`: the block catalog with prop shapes,
  the quality bar (lead with a concrete summary; one finding per section;
  annotated code over prose; a single bottom question-form; visual-plan
  document-quality rules adapted), the publish/consume workflow (publish →
  await feedback ledger prompt → address → republish with items resolved).
- `agent/contexts/reviewers.mjs` route prompts: after "prepare review
  findings and a review package", instruct publishing a `review_doc` and
  updating it on re-review events. Working context gets a lighter nudge
  ("publish a review doc when your change warrants visual review").

## Security invariants (carried, not new)

- Agent-authored content is untrusted: inert rendering only, default-deny
  allowlists, fail-soft placeholders. The `html` block goes through the
  existing `view-markup` rebuild — never innerHTML.
- No renderer-supplied commands: feedback/decide/intent requests carry ids
  and data; Rust rehydrates session/workspace/transport from trusted state
  (`tend_authz`), and only the focused session is addressable.
- Injection test to add: a hostile review doc (script tags, `url()` styles,
  `{__proto__}` bindings, forged `data-intent`, oversized trees) renders
  inert and can trigger no privileged action — extending the existing
  ticket-018 injection suite to the new blocks.
- Ledger/doc writes stay symlink-guarded and workspace-scoped on both
  transports.

## Milestones (tickets 020/021/022)

| M | Scope | Files (primary) | Ticket |
|---|---|---|---|
| M1 | Shared diff core: extract `parseUnifiedDiff` → `app/diff-doc.js`; `src/review-diff-preview.mjs` re-imports; tests | `app/diff-doc.js`, `src/review-diff-preview.mjs`, `src/diff-doc.test.mjs` | 021 |
| M2 | Feedback spine (Spec A) | `src-tauri/src/tend_feedback.rs`, `main.rs`, `src/tend-command-contract.mjs` | 020 |
| M3 | Review panel UI (Spec B) | `app/main.js`, `app/index.html`, `app/styles.css` | 021 |
| M4 | DSL v2 catalog (Spec C) | `app/view-schema.js`, `app/styles.css`, `src/view-schema-blocks.test.mjs` | 022 |
| M5 | Docs publish + panel (Spec D) | `agent/extensions/tend.ts`, `app/main.js`, contexts | 022 |
| M6 | Agent guidance (Spec E) | `agent/skills/review-doc/`, `agent/contexts/*.mjs` | 022 |

Sequencing: M1 → M3 (parser first); M2 parallel to everything (Rust-only);
M4 → M5. File-ownership note for parallel agents: exactly one owner for
`app/main.js`/`styles.css` at a time (M3 and M5 touch both — run them as one
webview workstream or strictly sequenced).

## Verification

- `npm run check` in `tend/` (node tests + bun extension tests + cargo
  test/check). Extension tests must not clone real workspaces (bun test
  poisoning gotcha — use failure injection, see
  `tend-routing.integration.test.mjs` patterns).
- New: diff-doc golden tests; view-schema block vectors; cargo feedback
  authz/persist/deliver tests; contract test for the new command name.
- End-to-end smoke (QC server + `?mock=1`, then native): publish a fixture
  review doc into a session workspace → Docs panel renders → comment + answer
  → Send → ledger file exists with anchors → session received the one-line
  prompt (or `delivered:false` on a dead session) → Review panel line-comment
  → send → approve with fresh hash; reject path restores and records.
- Injection smoke: hostile doc fixture renders inert (no script, no intent
  execution, placeholder on validation failure).

## Non-goals / deferred

- Syntax highlighting, side-by-side diff, intra-line word diffs (v1 is
  unified, toned, monospace).
- Board-level doc chips / cross-session doc index (needs the three-way board
  plumbing; revisit with ticket 001's canvas work).
- Checkpoint-aware reject baselines — stays in ticket 011.
- Hosted sharing/multi-user comments (agent-native's cloud half) — out of
  scope; Tend is local-first.
- Doc hot-reload push (piggybacks ticket 009's watcher seam when it lands).
