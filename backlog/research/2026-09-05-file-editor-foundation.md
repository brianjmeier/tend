# File editor foundation — SS-04 droppable editor (frontend)

> *Written by Fable 5.1 (High) on 2026-09-05 as the builder's evidence report
> for the bounded SS-04 frontend foundation. Codex reviews code, integration
> and behaviour independently. Nothing here closes SS-04 or claims a language
> server, a real machine, a phone keyboard, or board delivery.*

## What was built

Copy-owned kit source under the §9 deal, browser-safe, with every boundary
injected. No SDK verb, no Tend workflow meaning, no daemon or package edits.

| File | Role |
| --- | --- |
| `packages/kit/src/file-editor-model.ts` | Framework-free state: resource identity, UTF-16 positions, the transport and draft-store contracts, the controller, the share payload and the words the editor prints. |
| `packages/kit/src/file-editor.tsx` | `FileEditor`: real CodeMirror 6 (TS/TSX language, token-themed highlighting, `⌘S`, completion picker over the injected service), header, status line, selection line with Share, and an optional companion region that stays beside the editor. |
| `packages/kit/src/file-editor-model.test.ts` | 23 behaviour tests of the model with a settle-by-hand fake transport and stores. |
| `packages/kit/src/file-editor.test.tsx` | 15 behaviour tests of the component against the real CodeMirror view in happy-dom. |
| `packages/kit/src/index.ts` | Exports `FileEditor`, the controller factory, the two stores, `draftKey` and the types. |
| `tooling/verification/file-editor-preview.{html,tsx}` | A browser fixture with a fake transport (`?appearance=dark&lsp=off|fail&save=conflict|fail&store=memory|web|refuse&companion=off&eol=crlf`) and a board stand-in. |
| `packages/protocol/src/context-view-surface.ts` | The `tend/kit` catalogue promises the five runtime values (`FileEditor`, `createFileEditorController`, `draftKey`, `memoryDraftStore`, `webStorageDraftStore`), so an authored view can import them through the served runtime. |
| `package.json`, `bun.lock` | `@lezer/highlight` `^1.2.3` declared as a direct dependency (already installed and lock-pinned; no install, no version change). |

### The model's contract

- **Identity.** A resource is `{ machine, root, path }`; a draft is keyed by
  the caller's `owner` (a session or context id) plus all three fields,
  serialized (`draftKey`). A filename alone never names a draft; the test
  proves different owners, machines and roots do not collide.
- **Saved vs buffer.** `base` is the saved copy the buffer descends from and
  the expected revision of the next save; `buffer` is `{ version, text }` with a
  monotonic version per open; `dirty` is derived (`buffer.text !== base.text`),
  so undoing back to the saved text is clean without bookkeeping. `conflict`
  holds a newer saved copy the buffer does not descend from.
- **Save.** `save()` snapshots version, text and expected revision. A `saved`
  reply moves `base` to `{ newRevision, sentText }` and never touches the
  buffer: typing during the save stays dirty over the new base and the stored
  draft is re-keyed to it. A `conflict` reply leaves buffer and base alone and
  records the daemon's current copy; only the explicit **Reload saved** press
  (`discardDraft`) replaces the buffer. A thrown save is `Save failed: …` with
  the buffer unchanged. A second save is not started while one is in flight.
- **Completion.** `complete(position)` sends the exact `{ resource, version,
  text, position }`. A reply applies only when its `version` equals the
  request's *and* the buffer's version and text are still the request's;
  otherwise it returns `null`. A new request aborts the previous signal;
  close, unmount and file switch abort the last. A thrown reply is `LSP
  unavailable` (amber, reason as the tooltip); a missing `transport.complete`
  is `LSP off`. Neither gates typing, saving or sharing. `acceptDraft` of the
  daemon helper is deliberately not mirrored: save never depends on a prior
  completion.
- **Drafts.** Every dirty edit writes `{ owner, resource, baseRevision,
  baseText, version, text }` to the injected `DraftStore`; a clean buffer
  removes it. `memoryDraftStore()` says `durable: false` and the status line
  prints "Draft kept in memory only — a reload loses it."; `webStorageDraftStore`
  (localStorage) says `durable: true` and prints "Draft stored.". A refused
  write is "Draft not stored: <reason>. It lives only in this editor." in red
  with **Retry**; an unreadable stored record is reported, not passed off as
  "no draft". On open, a draft over the same revision is restored dirty
  ("Restored an unsaved draft (v2)…"); a draft over an older revision is
  restored with its recorded base and the newer file as the conflict.
- **Switching and reconnecting.** `open(next)` first drains every store call
  the buffer made, including ones typed while it waited; then, while dirty and
  stored it switches, while dirty *and* unstored it is refused with the reason
  and the editor stays put. A load that lands after a newer open is ignored
  (generation guard). `refresh()` follows the saved copy when clean and reports
  a conflict when dirty; a read that succeeds or fails after the base moved, or
  while a save is in flight, or after a newer read, lands nowhere.
- **Share.** `shareOf(state, range)` returns the exact selected text, the
  range (1-based lines, 0-based UTF-16 columns, end exclusive) and honest
  provenance: `{ kind: "saved", revision }` when clean, `{ kind: "unsaved",
  version, baseRevision, stored }` when dirty. The component's Share press
  hands this to `onShare`; that is a callback, not board delivery.

### The component

- Real CodeMirror: `@codemirror/lang-javascript` (`typescript: true`, `jsx`
  for `.tsx`), `HighlightStyle` on Tend tokens (`--color-accent-text`,
  `--color-green`, `--color-amber`, `--color-muted`, `--color-ink`,
  `--color-red`) so dark is the same theme, `EditorView.theme` on the
  surface/paper/line/selection/menu tokens, line numbers, active line, history,
  `completionKeymap`, `Mod-s` → save. A CRLF file keeps its endings through
  `EditorState.lineSeparator`.
- Accessible: the field is CodeMirror's `role=textbox aria-multiline` with
  `aria-label` = the path and `aria-describedby` = the `role=status
  aria-live=polite` line. Editor and companion are labelled `section`
  regions; there are no tabs. Escape closes the picker without bubbling. Tab
  is not captured (it leaves the field).
- The completion source asks the controller with the doc's UTF-16 position;
  each option's `apply` re-checks that the doc still equals the text the
  item was computed for and otherwise does nothing. A doc change aborts the
  in-flight query (`onDocChange`) and cancels the daemon request.
- Geometry: the root is a `@container`; from 900px of container width the
  companion stands beside the editor at 38 % with a left rule, below that it
  sits under the editor at 40 % height (min 160px). The header's path crumb
  hides under 520px and the LSP chip under 420px; presses go to the phone's
  36px size under `useScreen().kind === "phone"`.
- The kit imports `tags` from `@lezer/highlight`, now declared in
  `package.json` at the installed, lock-pinned `1.2.3`.
- The controller's life is an effect's, not a memo's: each effect run creates
  its own controller and closes exactly that one, so React's effect re-run
  (StrictMode, Fast Refresh) cannot leave the editor holding a closed
  controller.

## Review corrections (2026-09-05, independent Astra Medium findings)

Every finding was verified against the source, given a failing regression
first, then fixed at the state/lifetime/serialization level:

| Finding | Regression (red → green) | Fix |
| --- | --- | --- |
| P1 store ordering: writes and removals were invoked at once and only *awaited* in order, so an async store could land v2 over v3 or resurrect a dropped draft. | model: "a later write never lands before an earlier one", "a write still in flight cannot resurrect a draft", "an explicit discard outlives a write" — first two red. | One serial store queue: a call is invoked only after the previous settled, with the key and record captured at enqueue time, and a call overtaken by a newer intent is skipped rather than run late. `open` waits on the same queue. |
| P1 CRLF: `Text.toString()` always joins with `\n`; the first edit normalized a CRLF file into the model and the save. | component: "a CRLF file … typing, saving and completing" against real CodeMirror — red with the old serialization (re-proved by flipping the helper), green with the fix. | Every text that crosses a boundary goes through `state.sliceDoc()`, which honours `EditorState.lineSeparator`; completion ranges convert in doc offsets (`line.from + column`, one offset per line break) rather than serialized offsets. |
| P1 refresh: a read from before a save could roll the base and buffer back and print "Saved". | model: "a refresh read that lands after a save, or while one is in flight, cannot roll the base back", "two refreshes answered out of order keep the newer read" — both red. | A refresh answers only the base revision it was asked over, never while a save is in flight, and never after a newer read has answered (numbered reads). |
| P2 close after await: `open` checked `closed` only before waiting on the store; a close during the wait still loaded and minted a live lifetime. | model: "an open that was waiting on the store when the editor closed loads nothing", "after close, editing, saving, refreshing, discarding and retrying do nothing" — both red (they hung on a load and a save that should never have been issued). | `open` rechecks `closed` after the wait; every other verb requires a live, open, unclosed controller. |
| P2 discard under a save: discard reset the save status, enabling a second save with the same base and letting the first reply land on a moved base. | model: "a discard while saving is refused, and the one reply lands on the base it was for" — red. | `discardDraft` refuses while a save is in flight; the press is disabled with "Wait for the save to finish". The in-flight save keeps its exclusion and its reply lands on the base it was for. |
| Catalogue: `FileEditor` exported but not promised (`/tmp/tend-file-editor-catalogue-red.log`, 12 pass 1 fail). | component: "an authored view imports the editor, the controller and the stores from tend/kit" — builds through the daemon's real bundler and checks the published runtime answers the kit's own values. | The five runtime values added to `CONTEXT_VIEW_MODULES["tend/kit"]`; the both-direction export assertion is unchanged. |
| Found while re-verifying in Chromium: under `StrictMode` the fixture opened an empty editor once the close-after-await guard was correct — the memoized controller had been closed by the effect's cleanup and re-run. | component: "under StrictMode's effect re-run the editor still opens, types and saves" — red. | The controller is created in the effect and closed by that effect's cleanup; the first render's controller only seeds the store hook. |

The report's earlier "whether a human may overwrite a conflicting saved copy"
question is withdrawn: Brian's decision already requires stale-write refusal,
and reload-saved or keep-typing is the settled scope.

### Second round (three remaining races)

| Finding | Regression (red → green) | Fix |
| --- | --- | --- |
| P1 refresh failure: the `catch` checked only generation and read number, so a rejected stale read cleared an in-flight save's exclusion (admitting a second save) or overwrote a completed save's status. | model: "a rejected read from before a save cannot clear the save's exclusion or admit a second save", "a rejected read landing after a successful save cannot overwrite the saved status", "a refresh that fails with nothing in flight says so without touching the save status, and a later read clears it" — all three red. | Success and failure share one admission rule (same generation, newest read, base unchanged, no save in flight). A refresh failure never touches the save status: it lands in `loadError` while `ready`, printed as "Could not re-read the saved copy: …" and cleared by the next read that lands. |
| P2 seed controller: the first render's controller was opened by the open effect, issuing a load nobody owned, never aborted. | component: "every load the editor issues belongs to a controller it owns: one load per mount, plain or StrictMode, and each aborted on unmount" — red (two loads, the seed's never aborted). | The seed is closed at birth; a closed controller refuses `open` without a load. Every load now comes from the effect-owned controller and is aborted by that effect's cleanup. |
| P1 switch waited only on the queue captured at entry, so a draft typed while the switch waited could fail to persist after the switch and be lost. | model: "a draft typed while the switch waited, whose write then fails, keeps the editor where it is", "… whose write then lands, is what the store holds when the switch goes on" — both red (the load for the next file was issued before the second write settled). | `open` drains the store queue until it is stable before switching, then re-applies the closed and unstored-draft guards. |
| Found by the second race's test: a write finishing after the buffer had gone clean still printed "Draft kept in memory only". | covered by the same regression's status assertion. | Superseded in the third round below: the report is bound to the exact enqueue intent, not to the `writing` status. |

### Third round (store status bound to the exact intent)

| Finding | Regression (red → green) | Fix |
| --- | --- | --- |
| P1: the write report keyed on buffer version plus the `writing` status, which two store intents can share — the same v3 text written first over the old base (in flight when the save lands) and then over the new base. The older success marked "stored"; the newer failure was ignored because the status was no longer `writing`, so the editor promised storage it did not have and offered no Retry. A removal that failed could likewise silence a later write's success. | model: "two writes of one buffer version over two bases: the older success cannot mark it stored, the newer failure is the word, and Retry rewrites the right record", "a removal that fails cannot silence the word of a write queued behind it" — both red; "a removal that fails as the newest intent is the word" kept as coverage. | Every queued job receives its enqueue intent and speaks only while that intent is still the controller's newest (`speaksFor`). The `writing` status and the buffer version no longer take part in the decision; the status always belongs to the latest intent, the latest failure survives, and Retry re-enqueues a write of the current record over the current base. |

## Verification run

Bun 1.3.5 (`/opt/homebrew/Cellar/bun/1.3.5/bin/bun`):

```
bun test packages/kit/src/file-editor.test.tsx packages/kit/src/file-editor-model.test.ts packages/renderer/src/contexts/tend-view-runtime.test.ts
  71 pass, 0 fail, 783 expect() calls   (39 model · 19 component · 13 runtime/catalogue)
bun test ./packages/kit/
  153 pass, 0 fail (10 files)
bun test apps/daemon/src/contexts/install-context-types.test.ts apps/daemon/src/contexts/context-view.test.ts
  17 pass, 0 fail
bun run check-types:ui     clean
bun run check-types:core   clean
bun run check-deps         Architecture boundaries checked across 319 source modules.
```

Red runs before the fixes: the seven first-round model regressions failed (two
by hanging on a load and a save that should not have been issued); the CRLF
component test failed against the old serialization; the StrictMode test
failed before the lifetime change; the catalogue test failed as the
coordinator reproduced. Second round: all five new model regressions and the
load-ownership component regression failed before their fixes (the latter
counting two loads with the seed's signal never aborted).

### Browser evidence (headless Chromium, real DOM)

The preview was served by a throwaway Vite server from within a `bun test`
script (`.cache/spike/preview.test.ts`, `.cache/spike/preview-states.test.ts`;
the `bun run dev` route needed an approval that could not arrive) and driven
with Playwright. PNGs and logs are under `.cache/evidence/file-editor/`
(ignored):

- `{light,dark}-{phone 390×844, tablet 820×1180, desktop 1280×800}-{open,
  completion, selection, saving, saved}.png` — the companion stays visible on
  all three; the completion tooltip is real DOM in Chromium (one
  `.cm-tooltip-autocomplete` per capture); the selection line reads
  `focus.tsx · lines 1–3 · unsaved v4 over 933f5fd`; the share payload logged
  in `capture-log.txt` carries the exact text with the emoji line and
  `provenance: { kind: "unsaved", version: 4, baseRevision, stored: true }`.
- `state-{conflict, conflict-reloaded, lsp-off, lsp-fail, store-refuse,
  save-fail, dark-conflict}.png` with the header and status words in
  `states-log.txt`.
- `state-crlf-{completion,saved}.png` (`?eol=crlf`, recaptured after the
  corrections): a completion typed on the emoji line is accepted with Enter
  and lands after the emoji; the saved text carries 20 `\r\n` and no lone
  `\n`. The size sweep was recaptured too, since the completion path changed;
  the tooltip is still real DOM in every capture.

These are rendered-fixture evidence, not artifact fidelity: the exploration
artboards (X1 Files light/dark, X4 Board Cards) were read only as text
extracted from the captured HTML, not as pixels, so **pixel comparison against
the artifact is pending**. The decisions taken from the extracted text: 12px
mono body, 10.5px gutter, the selection line's `name · lines a–b · …` voice,
Share as the one verb (Ask/Edit/Pin belong to SS-01/WB-04), and no exclusive
code/board tab.

## DOM limitations in tests

- happy-dom's `MutationObserver`, `ResizeObserver`, `Range`,
  `requestAnimationFrame` and `getComputedStyle` live on its window, not on the
  global CodeMirror reads; the component test hands them across in its header.
  They are the real happy-dom implementations, not stubs.
- happy-dom has no layout, so the completion tooltip is never positioned; the
  tests read `currentCompletions`/`acceptCompletion` instead of the popup. The
  Chromium captures show the popup.
- happy-dom tests do not mount under `StrictMode` unless told to; the
  StrictMode regression does, because the browser fixture (which does) is what
  exposed the controller-lifetime problem.
- CodeMirror refuses a pick inside its 75 ms interaction delay; the accept
  test waits it out.
- Edits in tests are dispatched through the `EditorView` (`userEvent:
  "input.type"`), not through synthetic keypresses on `contenteditable`;
  `⌘S` is a real `keydown` on the content DOM.

## Backend integration needs (reported separately, not built)

The transport is the minimal typed adapter; a daemon action behind it must:

1. **Load** — `readReference` (examples/file-authoring) already answers `{ text,
   revision }`; expose it through an authored action scoped to the configured
   roots and the caller's machine. The UI never passes a filesystem path it
   invented; `resource` is the daemon's own `{ root, path }` plus its machine id.
2. **Save** — `roots.save(reference, expectedRevision, text)` throws `Source
   revision is stale`; the adapter must turn that into
   `{ kind: "conflict", saved: { revision, text } }` by re-reading the file,
   so the editor can show the newer copy. Other failures stay thrown. The 8 KiB
   draft limit and valid-UTF-8 rule should be surfaced as a thrown message
   before the wire call.
3. **Complete** — `createTypeScriptCompletion(...).complete(draft, position)`
   answers `{ reference, version, draftRevision, items }`; the adapter maps
   `items` 1:1 (`label, text, start, end`) and passes `version` through.
   The helper's `acceptDraft(previousVersion, draft)` is *not* required by the
   UI and must not gate save; the UI's monotonic `buffer.version` already
   satisfies the helper's "no older version" rule as long as one editor owns
   the document (the helper allows two open drafts; multi-device editing of one
   file needs the lease decision the research brief names).
4. **Identity of `owner`** — the session id (or context id) the pane belongs
   to; the daemon should not trust it for authorization, only the UI uses it to
   scope drafts.
5. **Board delivery** — `onShare` receives the exact payload; carrying it into
   a message or a WB-04 frozen excerpt is SS-01/WB-04 work.

## Gaps and what this does not prove

- No real language server, machine, sealed mobile connection, or phone/iPad
  keyboard/IME was exercised; `LSP on` in the fixture is a fake service.
- No Tend renderer integration: no sheet/tab placement, no Shell change, no
  desk composition. The companion slot proves coexistence geometry in the
  fixture only.
- Artifact pixel comparison pending (see above); `/design` was not available
  in this session and `frontend-design` was not loaded, per Brian's rule.
- The two test files each carry their own `deferred`/fake transport; a shared
  test-support module was out of the owned paths.

## Simplify pass (one, bounded)

Applied: one `syncDraft` for the write-or-remove branch in `edit`/`save`; the
resting completion status computed once; `describeState` now owns the status
line's tone (the component no longer restates which states are red) and the
loading word; Discard/Reload saved is one press; `shortRevision` shared;
`refusalOf` from the kit's view runtime replaces a private message helper.
Skipped: sharing the test fakes across the two test files (outside owned
paths); the Escape capture handler stays (a deliberate focus rule).
