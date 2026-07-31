# Canvas session refs — exploration brief (NOT scheduled for implementation)

*Status: exploration only, per Brian 2026-07-31 — "have a subagent explore,
but not implement right away." Researched read-only against `769e55cc`.
Nothing here is decided; §5 lists the calls only Brian can make.*

# Stateful canvas regions — design brief

*(read-only research; worktree `/Users/brianmeier/dev/tend-wt-canvas`, branch `claude/shared-canvas-poc`)*

## 1. The problem, and why the perceiver rule makes it subtle

Brian wants **parts of the canvas to be stateful**: a drawn region that binds to a live thing (a session, a GitHub monitor) and does something when clicked (opens a session window).

The teardown's rule (`tend/docs/board-api.md:10-15`) is: **perceiver-read surfaces DRAW, code-consumed controls stay TYPED** — "code cannot perceive." A clickable region is read by *both*: a human perceives the label ("#141 — medic on it"), and **code consumes the target** (which window to open). So the naive move — a new drawn element kind `ref` — quietly re-imports semantics into the drawing, which is exactly what the teardown deleted (`session-ref` is in the deleted list, `board-api.md:16-20`). But the opposite naive move — a typed component beside the canvas — collides with the renderer's *sole-canvas* board path (`ui/src/ArtifactPanel.tsx:141-157`, `1386-1419`): a board is rendered as a canvas only when the document is exactly one canvas; anything else falls back to the legacy component walk.

The rule actually **decides this cleanly** once you split the region in two: the *mark* stays drawn (ink, geometry, label — perceived), and the *binding* (`{rect, target}`) is typed data code consumes. That split is the whole recommendation.

Second subtlety: the interactive board is a **drawing surface**. Every pointer-down starts a stroke/shape/note (`ArtifactPanel.tsx:614-677`). A click-to-open region painted *into the bitmap* fights the pen and needs a new tool mode or modifier. A DOM overlay does not.

## 2. Prior art in-repo — what died and how

- **`session-ref` (retired).** `board-api.md:224-262`: `{type:"session-ref", properties:{sessionId, label?, note?}}`, resolved **at render time** against the live snapshot — live status chip, click opens the session's floating window ("same code path as clicking the session row"), archived → ghosted chip, home-scoped. The only structural renderer change it needed: two injected capabilities, `resolveSessionRef(sessionId) → live view | undefined` and `onOpenSession(sessionId)` (`board-api.md:259-262`). **It was never built** — it was a designed-but-unshipped step 1 (`board-api.md:285-289`) that the 2026-07-29/30 teardown deleted along with the other 25 types. Recorded loss: "liveness and click-to-open died with the reference types" (`board-api.md:22-27`).
- **Decision 1 was closed *because of* refs.** `agent-boards-plan.md:136-145`: Brian's session-links direction is what killed freeform in July — "reference-typed components presuppose the structured model." The canvas teardown reversed that knowingly. So this feature is the *one* place the two decisions genuinely conflict, and it needs an explicit seam, not a re-litigation.
- **The anti-coupling rule survives and binds** (`board-api.md:81-100`): "**References point at Tend entities only** (sessions, contexts), by id" (:90). No component/property/enum may name `pr`, `branch`, `review`.
- **What a "GitHub monitor" is today.** Not a URL — it is a *context*. `examples/contexts/pr-medics/pr-medics.ts:912-993` polls GitHub and calls `setBoard(buildFleetBoard(...))` every poll; `buildFleetBoard` (`:459-510`) draws one boxed row per PR in status ink and prints the medic's session id **as a text element** — `printed(MEDIC_COLUMN_X, top+20, \`medic ${sessionId}\`, …)` (`:442-446`). That string is the tombstone of `session-ref`: it names a session the user cannot click.
- **Liveness is already solved for context boards** by redraw (the poll repaints the whole board). It is *not* solved for agent boards — an agent only draws when it acts. So "live-state rendering" is only a real problem for the ref chip itself, not for the monitor.

## 3. Options

Shared facts all three must respect:
- The daemon is a dumb store: component `type` is an open kebab regex (`src/artifact.ts:147-150`) and properties are unvalidated JSON. **No daemon route change is needed for any option** — writes ride `POST /v1/agent/artifacts` and `…/artifacts/marks`, both already in the bridge allowlist (`src-tauri/src/uds.rs:194-204, 213-215, 225-230`). A new route *would* need its arm at `uds.rs:206-247`; none of these need one.
- The element grammar is duplicated in exactly two places and ratcheted: `src/board.ts:112-184` and `examples/profiles/pi-personal-subscription/pi-extension.ts:131-142` + `CANVAS_ELEMENT_GRAMMAR:216`, ratcheted by `examples/profiles/pi-personal-subscription/board-parity.test.ts`.
- Opening a session window needs an **attachmentId**, not a sessionId: `App.tsx:1596-1605` (`openSession`) and `:1609-1618` (`openBoard`) call `attachmentWindowManager.open({attachmentId, title, contextTitle, retention})`. Resolution `sessionId → {attachmentId, displayName, lifecycle, activity}` comes from the snapshot (`ui/src/client.ts:51-63`), and `lifecycle === "missing"` is already refused (`App.tsx:1597`). A context target maps to `openContextBoard`/region focus (`App.tsx:1623-1658`).
- There is **no URL opener**: `src-tauri/Cargo.toml:21` carries only `tauri-plugin-single-instance`. Opening `github.com/...` needs a new Tauri plugin + capability. Treat as out of scope and a safety decision, not a chore.

### Option A — a new drawn element kind `ref`
`canvasElementKeys.ref = {kind, x, y, w, h, target, label?, color?, author?}` (`board.ts:112-121`), painted into the bitmap, clicked via the existing `canvasElementHit` (`ArtifactPanel.tsx:445-489`, today used only by the eraser).

- **Grammar/daemon:** `board.ts` + pi profile + parity ratchet (3 edits). No route, no `uds.rs` arm.
- **Authoring:** rides `board_update` `add` unchanged — the cheapest possible agent surface.
- **Interaction:** ✗ fights the pen. Needs a 7th "point" tool, or cmd-click, or refs clickable only on non-interactive renders. All three are new interaction rules on a surface Brian just feel-tested.
- **Live state:** ✗ the bitmap is repainted from `documentElements` (`ArtifactPanel.tsx:583-598`); live status must be injected and would force per-element re-tinting inside the paint loop.
- **Safety:** the marks rail shares the validator (`board.ts:620`), so **the user could hand back a `ref`** — stamped `author:"user"` (`:637-640`), harmless but it breaks the stated invariant "the user's toolset IS the agent's element grammar" (`ArtifactPanel.tsx:504-514`) unless a user-facing ref tool exists, which is meaningless.
- **Glance:** ✗ the glance strip renders only when **every** element is text (`ArtifactPanel.tsx:790-818`); one `ref` demotes every fleet board from handwritten lines to a bitmap.
- **Rule fit:** ✗ a `kind` whose meaning is decided by the protocol, not the perceiver — the deleted `session-ref` wearing a stroke's clothes.

### Option B — typed binding *beside* the ink, on the canvas component (recommended)
Add one property to the `canvas` component rule (`board.ts:240-264`), a sibling of `elements`:

```
refs: [{ x, y, w, h, sessionId? , contextId?, label? }]   // ≤32, integer geometry, same coordinate space
```

Rendered as absolutely-positioned DOM chips inside `.artifact-canvas__wrap` (`ArtifactPanel.tsx:871`) — the same technique the note-entry input already uses (`:886-905`, `left/top` as `%` of width/height).

- **Grammar/daemon:** one `PropertyRule` in `board.ts` + the pi profile's `board_update` param. Element grammar untouched → `board-parity.test.ts` untouched. No route, no `uds.rs` arm, no daemon change.
- **Authoring:** `board_update({refs: [...]})` — a **set**, not a delta, exactly like `label`/`width`/`height` today.
- **⚠️ Real hazard found:** `drawOnBoard` rebuilds the canvas properties from an explicit allowlist — `buildCanvasBoardDocument(merged, {label?, width?, height?})` (`pi-extension.ts:372-388`). Any property not in that list is **silently dropped on the agent's next draw**. Meanwhile `mergeCanvasMarks` spreads `{...properties, elements: merged}` (`board.ts:658`), so the user's hand-back *preserves* it. The two rails would disagree invisibly — precisely the failure class the queue-fan-out retro flagged. `refs` must be added to the carry-forward list in the same commit.
- **Interaction:** ✓ chips are real `<button>`s above the canvas; pointer events never reach the drawing surface, so the pen is untouched. Focusable, keyboard-reachable, `aria-label` free.
- **Live state:** ✓ DOM. `resolveRef(sessionId) → {attachmentId, displayName, lifecycle, activity} | undefined` injected into `ArtifactRenderer` (exactly `board-api.md:259-262`, one prop instead of two), with `onOpenRef(target)` wired to `App.tsx:1596`/`:1623`. Status repaints on snapshot change with zero board writes. Missing/archived → ghost chip, never an error.
- **Safety:** targets are **ids of Tend entities only** — resolution *fails closed* to a ghost chip, so a forged/nonexistent id opens nothing. Nothing daemon-side needs to trust the board. Blast radius of a malicious board = "opens a window the user could already open."
- **Glance:** ✓ `elements` stays text-only, so the handwritten glance strip survives; chips can append as quiet extra lines.
- **Rule fit:** ✓ textbook. Ink is perceived; `refs` is consumed by code; the chip renders in machine print, which `board-api.md:313` already argued for.

### Option C — annotation layer keyed by element index, stored beside the document
**Reject.** `mergeCanvasMarks` filters removed indexes and appends (`board.ts:635-641`), so **every erase shifts every later index**. An index-keyed layer would silently rebind "open session X" to an unrelated stroke after any hand-back that erases. Same defect as the old erase rail, minus its optimistic-revision gate. Also splits one document into two stores with no atomic write.

## 4. Recommendation + incremental path

**Option B.** Smallest honest first slice (one vertical, agent-authored, one target kind):

1. `board.ts`: `refs` property rule on `canvas` — ≤32 entries, integer geometry in the same 0–4000 space, `sessionId` (bounded id) + optional `label`; aliases `links`/`sessions` → `refs`. Rejected whole, with the naming-the-fix message the compiler already produces.
2. `pi-extension.ts`: `refs` on `board_update` + **carry-forward in `buildCanvasBoardDocument`** (`:372-388`) — the invisible-loss fix.
3. `ArtifactPanel.tsx`: overlay chips in `.artifact-canvas__wrap`; new optional props `resolveRef` / `onOpenRef`; absent → chips render as still labels (fixtures, context boards, glance).
4. `App.tsx`: supply `resolveRef` from the snapshot it already holds and `onOpenRef` → `openSession` (`:1596`).
5. Dogfood: `buildFleetBoard` (`pr-medics.ts:459-510`) replaces `printed("medic <id>")` (`:442-446`) with a `ref` box in the same coordinates — the tombstone becomes the feature, and it proves the primitive with zero domain vocabulary.

Then, only if pulled: `contextId` targets (→ `openContextBoard`, `App.tsx:1623`) for "connect this region to the GitHub monitor."

**Do NOT build:** `url`/`pr`/`http` targets (breaks anti-coupling `board-api.md:90`, and needs a new Tauri opener capability — `Cargo.toml:21` — turning a malicious board into a phishing surface); agent-declared arbitrary `actionId` on a ref (a ref navigates, it does not dispatch — dispatch already has `button`); a new daemon route or `uds.rs` arm; a `ref` element kind or any user-facing ref tool; cross-home refs (ghost them, as `board-api.md:245-246` already decided); renderer-side GitHub polling (contexts redraw — `pr-medics.ts:961`).

## 5. Open questions only Brian can answer

1. **Chip over paper, or ink on paper?** Option B puts a printed DOM chip above the bitmap. Post-redesign the texture rule is *authorship* (user prints, agent sketches, ccd8dbf0). Is a machine-print chip floating over the paper the right voice, or must a ref look hand-drawn (which forces Option A's costs)?
2. **Does this reopen the perceiver rule, or extend it?** I read `refs` as "typed because code consumes it." Confirm — otherwise every future stateful region will argue the same way and the vocabulary grows back.
3. **Who may author a ref?** Agent + context only (recommended), or does the user get a "link this" affordance? The latter breaks the toolset-parity invariant (`ArtifactPanel.tsx:504-514`).
4. **Does `clear:true` wipe refs?** Recommend yes (one board, one wipe), but it's a semantics call.
5. **Is an erased ref speech?** Marks travel by element index; refs aren't elements, so a user cannot currently erase one. Should they be able to, and should the agent hear it?
6. **Targets: sessions first, or sessions+contexts together?** Brian's "monitor on GitHub" is a context; shipping only sessions leaves his headline example unbuilt for a slice.