# Closing proof — the 24 "close now" tickets (2026-09-23)

The 2026-09-22 prioritization proposed closing 24 tickets. Before any file is
deleted, four Opus reviewers checked every item in each ticket — every
checkbox, acceptance criterion, Outcome bullet, promised evidence image and
follow-up raised in its Comments — against the code on `main` (930caad), with
file:line, test name and landing commit or PR for each. A ticket is CLOSABLE
only when every item is done, or not applicable by a recorded Brian decision,
or carried by another ticket that exists.

**Result: 4 of 24 are closable (WC-01, DK-05, DK-10, DK-11). 20 are not.**
Most of the gaps are small: a follow-up with no ticket to carry it, an item
you need to accept or waive, or missing evidence. A few are real unbuilt
behavior (ST-11, ST-19, DK-01's activity dot, DK-03's bubble covering the
selection, WC-08's `latestChange`). No ticket file has been deleted.

The tests each ticket names were run as part of the full local shard run on
`main` + #287 + #285 (see the ticket-by-ticket sections).


## Closing pass 2026-09-23

The agent-closable gaps of the 20 open tickets were worked on four branches. The branches are local
worktrees, **not yet pushed or merged**, each cut from `origin/main` 615df5b3:

| Group | Branch | Worktree | Commits |
| --- | --- | --- | --- |
| desk | `claude/close-gaps-desk` | `/home/user/wt-gaps-desk` | 10 (d215d5a8 … 6c170dbf) |
| stations | `claude/close-gaps-stations` | `/home/user/wt-gaps-stations` | 4 (8f4e7b0b … bc896669) |
| workers | `claude/close-gaps-workers` | `/home/user/wt-gaps-workers` | 4 (ce700c6b … 4d838f0c) |
| ux | `claude/close-gaps-ux` | `/home/user/wt-gaps-ux` | 4 (3271ff33 … e3ceaa63) |

Each branch had its own review and a fix pass. This backlog pass filed every follow-up with no home
as a ticket, and added a dated "2026-09-23 — closing pass" comment to each of the 20 tickets. Where
a branch had already edited a ticket's text, the comment notes that instead of repeating the edit.
No ticket file was deleted.

### Per ticket

| Ticket | Done (branch) | Moved to | Waiting on Brian | State |
| --- | --- | --- | --- | --- |
| DK-01 | #3 dot for a conversation already on the rail; #4 stub drag-out test; #6 window-wide `⌘J` with composer focus, on-screen desk only; #11 evidence re-shot; #19 status (desk) | #16 → [DK-16](desk/issues/16-shared-pointer-drag.md) | Sanity-check the `⌘J` design; should [DK-24](desk/issues/24-shell-wide-keymap.md) own it? (does not block) | closable on merge |
| DK-02 | — | #6 → [DK-22](desk/issues/22-a-context-posts-a-line-to-a-conversation.md); #8 → [DK-25](desk/issues/25-bind-cmd-l-and-cmd-t.md); #10 → [DK-24](desk/issues/24-shell-wide-keymap.md); #11 → [DK-26](desk/issues/26-terminal-region.md) | — (DK-25 asks the `⌘L`/`⌘T` question) | **closable now** |
| DK-03 | #3 the bubble covers none of the selection, measured on its own box, re-hung on resize, hidden during a drag; #9 docstring (desk) | #6/#17 → [DK-22](desk/issues/22-a-context-posts-a-line-to-a-conversation.md); #4 → [DK-23](desk/issues/23-copy-link-copies-a-link.md); #16 → [DK-18](desk/issues/18-bubble-placed-by-useinview.md); re-measure test → [DK-19](desk/issues/19-bubble-remeasure-test-seam.md) | Accept that the cue line closes against DK-22, and that the inert Copy link closes against DK-23 | closable on merge + Brian's yes |
| DK-04 | #3 detached-board file-card press test (desk) | — | #5: is footprint + copy cursor enough, or is the lifted card and "release to add" owed? | closable on merge + Brian's yes |
| DK-06 | #2 stub-drag-up test, ticket sentence corrected (desk) | #15 → [DK-17](desk/issues/17-touch-rules-on-the-screen-mark.md) | Is DK-17 wanted (else `wontfix`)? | closable on merge |
| DK-07 | #6b/#7 pairing doc names no dead path; #9 ticket paths (desk) | — | — | closable on merge |
| DK-08 | #9 board-glyph dot for an unopened drawing; #3/#8 order text and caption; #12 status (desk) | #10 → [DK-20](desk/issues/20-session-shape-by-omission.md) | Accept DK-20 as the home, or call the drift tolerable | closable on merge |
| DK-09 | #11 `⋯ → Open board` reaches a view's desk; #12 no-Desk stage forwards a session key (desk) | new: [DK-21](desk/issues/21-shell-b-key-over-a-desk.md) (B key) | #13 the ticket's own yes (`ready-for-human`) | closable on merge + Brian's yes |
| DK-12 | #7b skill and `filesMoved` text; #9b the arrival frames; editor retry on `treeMoved` (desk) | — | — | closable on merge |
| ST-11 | #1–#10: 124 lines, `station-admission.ts`, per-key comments, whole-file frame, `defineStation` refusals (stations) | the rest of the load path's "context" wording → [ST-25](stations/issues/25-load-path-speaks-station.md) | How ST-01 shows the 4:00 frame (ST-01's call; does not block) | closable on merge (then rename the title, tick the ACs, set done) |
| ST-19 | #2, #4, #5, #7, #9, #11–#14, #16: README in every brief, the file that refused, `repairStation` tested end to end, sparkles (stations); #19 README row (this pass) | new: [ST-24](stations/issues/24-repair-reaches-a-station-without-an-agent.md), [ST-26](stations/issues/26-a-whole-custody-for-tests.md) | ST-24's fallback ruling (not an AC here) | closable on merge |
| WB-02 | — | — | Rerun the try-it once WB-10 and WB-11 land | not closable (reopened; WB-10, WB-11) |
| WB-03 | row 6 try-it **passed live** 2026-09-23 (already recorded) | — | — | **closable now** |
| WB-06 | — (#13 noted: collision-aware placement has landed) | #14 → [WB-12](whiteboard/issues/12-reordered-diagrams-keep-their-shapes.md) | WB-12: accept the limitation or ask for it | **closable now** |
| LD-03 | — | #11 → [LD-11](launch-decoupling/issues/11-one-durable-object-per-home.md) | #9 whose account the default relay runs on at launch, recorded in the ticket | not closable until #9 |
| WC-05 | row 6 `Ready · <verdict> · <why>` on the row, said once on the desk (workers) | — | AC5: accept the 2026-09-23 local live landing, or waive; #1 why Shape 1 | closable on merge + Brian's yes |
| WC-07 | #10 16 KB cap-drop test (workers) | #11 → [WC-17](workers-collaboration/issues/17-register-owner-bursts.md) | Outcome 3: accept the 2026-09-23 `devbox-shells` landing (literal case blocked on WC-18 (filed then as WC-13)); Outcome 2a: synthetic ledgers | closable on merge + Brian's yes |
| WC-08 | Outcome 3b `contextSource` answers `latestChange` (workers) | AC4 → [WC-20 (formerly WC-15)](workers-collaboration/issues/20-review-commits-from-the-change-entry.md); the sync lag → [WC-16](workers-collaboration/issues/16-remote-history-entry-lags-a-sync.md) | WC-20 (formerly WC-15): make the change in ai-sharing, or waive AC4 | closable on merge |
| WC-12 | — | AC4 → [WC-19 (formerly WC-14)](workers-collaboration/issues/19-in-action-send-authored-as-the-agent.md) | WC-19 (formerly WC-14; it conflicts with rebuild-plan §5) | **closable now** |
| UX-09 | #7 retained last-good case; #8 88 captures, desk/phone/both iPads, light and dark (partial: Chromium only); harness mounts once (ux) | Codex review → [UX-18](ui-ux-audit-2026-09-04/issues/18-codex-review-of-ux09.md); native pass → [UX-16](ui-ux-audit-2026-09-04/issues/16-native-device-pass-for-recovery.md); found: [UX-13](ui-ux-audit-2026-09-04/issues/13-tablet-header-verbs-are-touch-sized.md), [UX-14](ui-ux-audit-2026-09-04/issues/14-rail-section-label-truncates.md), [UX-15](ui-ux-audit-2026-09-04/issues/15-harness-s2contexts-crashes-prs.md), [UX-17](ui-ux-audit-2026-09-04/issues/17-reload-in-flight-is-visible.md) | TDA-01 artifact access or his own comparison; accept `signoff.md` in place of Fable authorship; run or waive UX-16; UX-13's tablet treatment | not closable on merge |

### Closable

- **Now,** with no branch: DK-02, WB-03, WB-06, WC-12. The original four still hold: WC-01,
  DK-05, DK-10, DK-11.
- **Once its branch merges:**
  - `claude/close-gaps-desk`: DK-01, DK-06, DK-07, DK-08, DK-12.
  - `claude/close-gaps-stations`: ST-11, ST-19.
  - `claude/close-gaps-workers`: WC-08.
  - `claude/close-gaps-ux`: none.
- **Once its branch merges and Brian says yes:**
  - desk: DK-03 (the moves to DK-22 and DK-23), DK-04 (criterion 5), DK-09 (the ticket's yes).
  - workers: WC-05 (AC5), WC-07 (Outcome 3 and 2a).
- **Not closable yet:** WB-02 (reopened on WB-10 and WB-11), LD-03 (the default-account decision),
  UX-09 (the TDA-01 comparison, a Codex review, and the native pass or a waiver).

### Filed in this pass (26)

- **Desk:** DK-16 through DK-26.
- **Stations:** ST-24, ST-25, ST-26.
- **Workers:** filed then as WC-14 through WC-17; the agent-send and review-commit subjects are canonical [WC-19](workers-collaboration/issues/19-in-action-send-authored-as-the-agent.md) and [WC-20](workers-collaboration/issues/20-review-commits-from-the-change-entry.md).
- **Whiteboard and launch:** WB-12, LD-11.
- **UX:** UX-13 through UX-18.

Each one cites the ticket and the proof row it came from. Two proposals were not filed on their
own:

- DK-02's shared trace line and DK-03's cue line are one ticket, DK-22.
- The same follow-up proposed in two report passes was filed once. This covers DK-18, DK-19 and
  DK-23.

### Notes

- **BD-01 overlap.** `claude/close-gaps-ux` commit 3271ff33 fixes the same bug as BD-01, "the
  visual harness mounts the app once", and 4a53a172 proves it with a test that drives Vite. When
  that branch merges, BD-01's own criteria (a mount counter and a clean console) should be checked
  against the fix, not rebuilt.
- **Commit trailers.** Four branch commits on desk (d215d5a8, d91b4200, b0359cb9, 13435215), three
  more on desk (acb5f7cb, aa777141, 6c170dbf) and all four on ux carry `Co-Authored-By: Claude
  Fable 5.1`. The task asked for `Claude Opus 5.5`. The fix passes declined to rewrite them, on the
  grounds that the trailer names the model that ran. Rewriting history is Brian's call.
- **Index gaps.** DK-13, ST-20, SDK-10 and CH-08 have ticket files but no README row. This pass left
  them alone, apart from ST-19, whose row the stations report asked for.


## Closing proof: DK-01 to DK-06 (desk, group A)

Tree: `/home/user/tend` at main `930caad` plus backlog docs. The local clone is **shallow** (51 commits, grafted at `37d0d5fe`), so the landing commits are not in local history. Landing PRs were checked on GitHub, and every one is merged. The PR head SHAs are listed below.

| Ticket | PR(s) | Merged | PR head sha |
| --- | --- | --- | --- |
| DK-01 | #108 | 2026-09-11 | `668a1b19` |
| DK-02 | #109 | 2026-09-11 | `84538e72` |
| DK-03 | #112 | 2026-09-11 | `cc062b69` |
| DK-04 | #115 (file kind), #117 (gesture); card-press fix in #157 | 2026-09-11 / 09-12 | `4da2534e`, `35867b06` |
| DK-05 | #107 (merge `c283e70a`, per the 2026-09-22 review) | 2026-09-11 | `b37485ed` |
| DK-06 | #119; row-measures-itself follow-up in #157 (DK-11) | 2026-09-11 | `80aa4daf` |

Path shorthands: `WD` = `examples/contexts/brian/contexts/workers/desk/worker-desk.tsx`, `WDT` = `…/desk/worker-desk.test.tsx`, `DS` = `…/desk/desk-standing.ts`, `RG` = `packages/kit/src/regions.tsx`, `RGT` = `packages/kit/src/regions.test.tsx`, `FE` = `packages/kit/src/file-editor.tsx`, `FET` = `packages/kit/src/file-editor.test.tsx`, `BC` / `BCT` = `packages/renderer/src/boards/BoardCanvas(.test).tsx`.

---

## DK-01: Size and tuck the desk's regions; retire the layout presets

| # | Item | Verdict | Evidence |
| --- | --- | --- | --- |
| 1 | Dividers between regions, dragged to size, with a minimum per region | DONE | `RG:189` `resizeRow` (cascade), `RG:318-360` gesture; floors `WD:215-218` (`REGION_MIN`, `REGION_MIN_BLOCK`). Tests: `RGT` "the neighbour gives first…", "when the neighbour reaches its floor the region BEYOND it gives…", "only when everything on that side is at its floor…"; `WDT` "the regions stand in a row with dividers, at the shares the desk opens on, and a double-click evens them out". |
| 2 | Past the minimum it snaps to a 28px edge rail; the stub keeps name, icon, key and live state | DONE | Rail `RG:133-134` (`w-7` desktop / `w-11` touch), stub `RG:497-545` (icon, `StateDot`, name, `Kbd`). Tests: `RGT` "a tucked region is a stub on the rail keeping its name, its key and its live state…", "the divider moves with the finger DOWN the column, and past a floor… lands on the rail". |
| 3 | A tucked conversation shows new activity, derived from the revision at tuck time | **PARTIAL** | Code: `DS:118-137` (`tuckedAt`, `chatActivity`) and `WD:1103` (`dot: "unread"`). **No test pins the derivation.** The only test is the kit's `RGT` "a region carries a stub dot…", which hands in a `dot` and never checks revision against tuck time. **Gap in the code:** `chatTuckedAt` returns the previous `tuckedAt` when the base arrangement already has chat tucked, and that is `null` on mount. So a conversation that arrives already tucked (a DK-08 remembered desk, or a layout lent through `given`) never gets the dot, however much activity follows. |
| 4 | Back from a tuck: click the stub, drag it out, press its key, or double-click a divider | DONE (with caveats) | Click `RG:513`, drag-out `RG:517-531`, double-click `RG:461`, keys `WD:1164` (⌘J), `WD:1174` (⌘P), `WD:1190` (B). Tests: `RGT` "the stub brings it back, and a divider's double-click evens the row out"; `WDT` "the conversation is a peer … ⌘J asks for it back". **Drag-out has no test anywhere** (no `pointerDown` on `[data-region-stub]` in any test file). ⌘P opens the file door (the picker); it does not untuck Files by itself. |
| 5 | The conversation has no special minimum and tucks whole, composer included | DONE | `WD:1096-1103` (a chat region like the others); `WDT` "the conversation is a peer: it tucks whole, composer and all…". |
| 6 | A global compose binding restores the conversation focused in the composer (⌘J, collision-free) | **PARTIAL** | `WD:1164-1172`. No other ⌘J binding exists in `packages/renderer/src` (checked `sheet-keys.ts` and `CommandPalette.tsx`). The binding is **desk-scoped, not global**: it fires only while focus is inside the desk, and "a document holding no focus is the shell keymap's case", which DK-02 says is still owed and which has no ticket. `WDT` asserts the un-tuck only. **Composer focus is never asserted.** |
| 7 | An unsent draft survives tuck and restore; nothing unmounts (amended by DK-06: the scroll offset does not survive) | DONE | One list: `RG:396-414`. Tests: `RGT` "tucking and restoring never remounts the region…", "crossing a threshold is a re-render, never a remount: the draft survives both ways", "the width threshold is a re-render…"; `WDT` "a tucked region is a named stub on the rail — held, not unmounted…". |
| 8 | Mid-drag the yielding region fades and shows "release to tuck" | DONE | `RG:416` (`opacity-40`), `RG:425-430` (label). `RGT` column drag asserts `[data-region-yielding='chat']`. Evidence: `dk-01-releasing.png`. |
| 9 | `Even / Files / Board / Chat` removed; "even out" survives only as the divider double-click | DONE | No `Segmented` or Layout control in the desk. `WDT` asserts `queryByRole("radiogroup", { name: "Layout" })` is null. |
| 10 | Nothing vanishes at any divider position | DONE | The rail exists in every layout, including stacked (`RG:489-497`). `RGT` "a tucked region has a way back when the desk is stacked…". |
| 11 | Evidence at 1440×900: even, file-dominant, board-dominant, one tucked | DONE (**stale**) | `backlog/desk/evidence/dk-01-{even,file-dominant,board-dominant,releasing,tucked}.png` all exist. They predate DK-03 (they show the old Share strip and the Ask/Edit toggle) and DK-11. With today's floors (`WD:215`: 560 · 560 · 280 = 1400), a 1440 window with the 244px sidebar gives the desk about 1196px, which the DK-11 docstring says now stands three regions **down**. The frames cannot be reproduced on main. |
| 12 | Open question: is the kit primitive shared with `PaneTree`? | DONE | Answered: separate `RegionRow` (`RG`). |
| 13 | PR #108 P1: the width threshold remounted every region | DONE | `RGT` "the width threshold is a re-render, never a remount…". |
| 14 | PR #108 P2: a cancelled drag collapsed the row | DONE | `RGT` "a cancelled drag leaves the row at the shares it had, not at flex-grow 0". |
| 15 | PR #108 P2: a tucked region had no way back when stacked | DONE | `RGT` "a tucked region has a way back when the desk is stacked…". |
| 16 | Left for later: a shared `usePointerDrag` | **NOT DONE, no home** | `usePointerDrag` appears only in this ticket's text. No ticket carries it. |
| 17 | Left for later: the composer's draft has no store | DONE elsewhere | Daemon-persisted chat draft: `packages/renderer/src/chat/chat-draft.ts:1` ("serialized, debounced persistence"). DK-08 records that the daemon holds a conversation's draft. |
| 18 | Left for later: "Region" is overloaded | N-A (decision) | Deliberately not renamed; the docstring distinguishes the two. This was the agent's call; no Brian quote. |
| 19 | 2026-09-22 review: flip the status and README row to done | NOT DONE (docs) | Status still reads `ready-for-agent`. This is bookkeeping and goes away when the file is deleted. |

**Test files:** `packages/kit/src/regions.test.tsx`, `examples/contexts/brian/contexts/workers/desk/worker-desk.test.tsx`, `examples/contexts/brian/contexts/workers/desk/desk-arrangement.test.ts`

**Verdict: NOT CLOSABLE.** Missing:
- #3: a remembered or lent tucked conversation never shows the activity dot, and no test pins the derivation.
- #6: ⌘J is desk-scoped rather than global, and composer focus is never tested.
- #16: `usePointerDrag` has no home.
- #4: stub drag-out has no test (the code is there).
- #11: the evidence is stale against DK-11's floors.

**Summary:** DK-01 replaced the desk's `Even/Files/Board/Chat` preset switcher with the kit primitive `RegionRow`. Regions sit side by side with draggable hairline dividers, and space cascades from neighbour to neighbour before anything yields. Dragging past a floor fades the region, labels it "release to tuck", and on release puts it on a 28px rail as a named, keyed stub. It comes back by click, drag or double-click. Nothing unmounts on the way, so drafts and editors survive. ⌘J brings the conversation back and focuses the composer. The rough edges are an activity dot that is missing for a conversation that was already tucked when the desk opened, a compose key that only works while the desk has focus, and a pointer-drag refactor that nobody owns.

---

## DK-02: Open a file with no board, and give every region a door

| # | Item | Verdict | Evidence |
| --- | --- | --- | --- |
| 1 | A desk with a file and a conversation and no board reads as complete | DONE | `WD:1023`. `WDT` "a desk with no board is complete, not degraded…". Evidence `dk-02-no-board.png`. |
| 2 | The empty case is the default: an untouched Worker is a conversation only (DK-08) | DONE | `WDT` "opens as one region — the conversation, filling the desk — with no file region, no board, no rail and nothing asked of the daemon"; `tend.view.test.tsx` "a fresh Worker opens only its conversation and waits for a file door". Evidence `dk-08-first-open.png`. |
| 3 | `DeskProps.Boards` optional; a view lent none says the door is unavailable | DONE | `packages/kit/src/view.tsx:242` (`Boards?:`); `WD:175` (`unavailable` label), `WD:1223` (disabled). `WDT` same test as #1. |
| 4 | `+` menu: File… ⌘P, Board B, Web… ⌘L, Terminal ⌘T. With a board present its row says so. Web and Terminal dimmed with their reason | DONE (caveat) | `WD:747-761`, `WD:174-179`. `WDT` "`+` opens the region menu: the doors that work, and the two that say why they do not yet". **The test only checks the absent-board row** (title "Open the board · B"). With the board standing, the row label is plain "Board" and only its title says "Tuck the board · B". The on-rail case reads "Board (on the rail)". |
| 5 | The shapes glyph carries state: lit, dot, plain, disabled | DONE | `WD:1211-1230`. `WDT` "the board's glyph carries its state — absent, open, on the rail — and pressing it is a door in both directions". |
| 6 | Agent opening a file leaves a trace line in the conversation (file and range) | **NOT DONE, no home** | The box is unchecked. The ticket says it waits on a context→conversation post primitive "which no ticket yet owns". The 2026-09-22 prioritization (row DK-02, and B5) says "Move … to a new ticket", but **no such ticket file exists**. SS-01 mentions it only in a *proposed* criterion, and SS-01 is itself slated to close. |
| 7 | ⌘P browses: a trailing `/` lists a folder, ←/→ walk it, live peek, same `filesList`/`filesRead`, one listing kept | DONE | `desk-file-door.tsx`; `WDT` "⌘P browses as well as finds: …", "↵ runs the row the door is showing…", "the filter searches the whole tree…". Evidence `dk-02-file-door.png`. |
| 8 | `[~]` ⌘P and B bound, with ⌘J; ⌘L and ⌘T deliberately not bound | **PARTIAL, no home** | ⌘P `WD:1174`, B `WD:1190`, ⌘J `WD:1164`. ⌘L and ⌘T are unbound (`WD:1182` comment). The choice was the agent's, not a quoted Brian decision. "Bind them when the regions arrive" has no carrier: SS-03 (`backlog/session-sheets/issues/03-browser-sheets.md`) never mentions a desk region or ⌘L, and no ticket owns a terminal region. |
| 9 | No UI path creates a board the human did not ask for | DONE | Callers of `openRegion("board")`: B (`WD:1192`) and `setDropped` (`WD:741`). `setDropped` is reachable only when `hasBoard` (`WD:718`, `WD:847`, `WD:972`). `WDT` "neither is offered where the desk has no board…". |
| 10 | Owed: a shell-wide keymap (⌘P, ⌘L, ⌘T, B, ⌘J) | **NOT DONE, no home** | No keymap exists in `packages/renderer/src/shell`. Outside this file, "keymap" appears only in `design.html`. |
| 11 | Owed: web and terminal regions | **PARTIAL home** | Web: the menu row names SS-03, but SS-03 does not list a desk web region. Terminal: no owner. |
| 12 | PR #109: the doors menu had no way out | DONE | `useDismiss` (`WD:647`). `WDT` "Escape closes the doors, and so does a press outside them". |
| 13 | PR #109: ↵ acted on the filesystem rather than the drawn row | DONE | `WDT` "↵ runs the row the door is showing: it retries a refused folder, and it refuses a link the list refuses". |
| 14 | PR #109: `Element` missing from Brian's `test-dom.ts` | DONE | Verified by the ticket's own regression pair. The test DOM is not re-audited here. |
| 15 | Evidence: no-board, board-opened, doors, file-door | DONE | `backlog/desk/evidence/dk-02-{no-board,board-opened,doors,file-door}.png` all exist. |

**Test files:** `examples/contexts/brian/contexts/workers/desk/worker-desk.test.tsx`, `examples/contexts/brian/contexts/workers/tend.view.test.tsx`, `packages/kit/src/view.test.tsx`

**Verdict: NOT CLOSABLE.** Missing:
- #6: the trace line has no ticket.
- #8 and #10: ⌘L/⌘T bindings and the shell-wide keymap have no ticket.
- #11: the terminal region has no owner.

These go away if Brian files the "context posts to a conversation" ticket and a keymap ticket, or waives them.

**Summary:** DK-02 made the board optional. A desk can be a file and a conversation, or just the conversation, and it reads as complete. The board's shapes glyph became a stateful door (plain, lit, dotted, or disabled with a reason), and pressing it toggles the board on and off the rail. A `+` menu opens any region, and names what owns the web and terminal regions, which don't exist yet. ⌘P became a real browser over the worker's machine with a live peek, sharing one listing cache with the file tree. What remains is the agent's trace line in the conversation, plus the ⌘L/⌘T and shell-wide keymap work, none of which has a ticket.

---

## DK-03: The file is an editor: a selection bubble, and the agent's cue as a mark

| # | Item | Verdict | Evidence |
| --- | --- | --- | --- |
| 1 | Directly editable; caret, current-line band, changed-line gutter mark, position readout | DONE | `FE:1017-1018` (`highlightActiveLine*`), `FE:102` (gutter), `FE:217-218` (`Ln n, Col m`). `FET` "typing turns the word unsaved…", "the changed-line gutter marks clear when the save lands…", "the status line carries the caret's own readout…". |
| 2 | LSP completion where served; the helper's reason where not (Linux refused) | DONE | `examples/contexts/brian/lib/desk-backend.ts:16-19,231`. `FET` "a transport without a language service says 'LSP off' and still edits"; `WDT` "with the draw's LSP on, a completion names the editor…", "⌘P says symbols are off, in the language server's words…". |
| 3 | Selection raises a bubble anchored at the selection that **covers none of the selected text**, and hides during a drag | **PARTIAL (defect)** | `FE:468-486` `anchorFor` hangs the bubble 6px above the **head line**, so a multi-line selection that ends low has the bubble sitting on its own earlier lines. **The ticket's own evidence shows this:** `dk-03-cue-marks.png` has the bubble over selected lines 128–129, and `dk-03-selection-bubble.png` over 129–130. Hiding during a drag (`FE:686`, `onDragging`) has no test. |
| 4 | One primary verb plus `⋯` for Copy link; no Ask/Edit toggle | DONE (caveat) | `FE:822-880`. `FET` "selecting raises a bubble at the selection carrying one verb…". Copy link is **present but disabled** (`FE:876`: "Deferred: there is no link scheme to copy yet."). A working Copy link lives only in SS-01's unchecked line 37, and SS-01 is slated to close. |
| 5 | Composer chip shows range and provenance via `provenanceWords`; no stale selection across sheets | DONE | `desk-attachment.ts`; `WDT` "the bubble attaches the exact selection with its provenance…", "an unsaved selection says so; Remove drops it…", "another staged session starts clean…". Evidence `dk-03-selection-bubble.png` (`saved d5965a5`). |
| 6 | `[~]` Cue renders as wash, lens line with dismiss, ruler tick, **and a line in the conversation** | **PARTIAL, no home** | Wash `FE:81,413`, lens `FE:309-376`, ruler `FE:1224-1266`. `FET` "the agent's cue is a mark in the file: a wash…, a lens line…, a ruler tick, one dismissal…". **The conversation line is not built**, and it is the same orphan as DK-02 #6. No ticket file owns it. |
| 7 | Cue and selection are distinct and coexist; the cue is standing | DONE | `FET` same test as #6 ("the human's selection can stand beside it"); `WDT` "every ranged Reveal is applied…". |
| 8 | Tapping the lens selects the cued range | DONE | `FE:351-357`. `FET` asserts `selection(editor)` equals `[0, 21]` after the lens-select click. |
| 9 | The kit's Share strip removed | DONE | `FET` asserts no `[data-file-editor-selection]` and no "Share" button. (The file header docstring at `FE:12` still describes "the selection line … with Share", which is stale.) |
| 10 | What is sent is specified: `attach` → `fileBlockOf` → `[tend file]` with path, range, provenance, exact text | DONE | `desk-attachment.ts:37-48`, `lib/desk-types.ts:185`. `WDT` "the block fences around text that holds a fence…". |
| 11 | State what replaces the "nothing has been written" guarantee | DONE | `desk-attachment.ts:48` and `board-guidance.ts:156`. `WDT:1388` asserts the line. (Leftovers: `WD:39` still says "Ask and Edit attach", and the `WDT` describe block is still named "Ask and Edit".) |
| 12 | Exactly one place dismisses the cue | DONE | The lens `×` (`FE:360-370`). `FET` "…one dismissal…". |
| 13 | No verb bar above the file | DONE | `WDT` "is a mark in the file, not chrome: no row above the desk…". |
| 14 | Open question: the selection needs a real token, not a 12% literal | DONE | `--color-selection` in `packages/kit/src/design-system.css:111`, used at `FE:68`. |
| 15 | Re-shoot evidence once DK-10 lands (the tree was stacked) | DONE | Both shots now show the tree beside the editor. |
| 16 | Review skip: route the bubble through `useInView` "in its own change" | **NOT DONE, no home** | No ticket carries it. |
| 17 | 2026-09-22 proposed criterion: file the conversation-post ticket | **NOT DONE** | No ticket file exists. |

**Test files:** `packages/kit/src/file-editor.test.tsx`, `examples/contexts/brian/contexts/workers/desk/worker-desk.test.tsx`, `examples/contexts/brian/contexts/workers/desk/desk-cue-renderer.test.tsx`, `examples/contexts/brian/contexts/workers/board-guidance.test.ts`, `examples/contexts/brian/lib/desk-backend.test.ts`

**Verdict: NOT CLOSABLE.** Missing:
- #6 and #17: the conversation line has no owning ticket.
- #3: the bubble visibly covers selected text in the ticket's own evidence.
- #16: the `useInView` follow-up has no home.
- #4 (caveat): Copy link is inert, and its only home is SS-01, which is slated to close.

**Summary:** DK-03 turned the file region into a real CodeMirror editor, with a caret, active-line band, changed-line gutter, `Ln/Col` readout, and LSP completion where the helper allows it. The old verb bar and the kit's Share strip are gone. Selecting code raises a bubble with one verb ("put these lines in the conversation") and a `⋯` menu. The agent's cue is now marks in the file: a wash, a lens line with the only dismiss control, and a ruler tick. The shared range reaches the agent as a `[tend file]` block carrying path, range, provenance and exact text. Still missing: the cue's line in the conversation (no ticket), a bubble placement that stays off the selected lines, and a working Copy link.

---

## DK-04: Drag a selection, or a whole file, onto the board

| # | Item | Verdict | Evidence |
| --- | --- | --- | --- |
| 1 | Dragging a selection creates a card with path, range and revision; no frozen excerpt (`retained` deleted); an unsaved selection carries no revision | DONE | `WD:732-735` `cardOfShare`; `packages/boards/src/board-geometry.ts:124-136,619-645` (`file`, `range?`, `revision?` refused without a range). Tests: `WDT` "the path bar carries the OPEN FILE, and the bubble carries the SELECTED LINES…", "a selection carried from an UNSAVED buffer claims no revision…"; `board-geometry.test.ts` "a revision needs a range…". |
| 2 | Dragging the file (path bar) creates a file card: name, and path when the name is ambiguous; no range | DONE (shape changed by Brian) | Path bar draggable at `WD:801-810`. Brian rejected the tab silhouette ("all four corners are rounded now"). `BCT` "is drawn as a card standing on its own — four rounded corners…", "two checkouts of the same relative path are told apart…", "truncation never eats the part that tells two checkouts apart…". Evidence `dk-04-file-card.png`. |
| 3 | Clicking a card opens it at its range, opening a closed or tucked file region; on a detached board it brings the desk forward (Brian, 2026-09-11) | DONE (caveat) | Tests: `WDT` "pressing a card on the board opens what it names, at its lines", "a card opens the file region when it is not standing: the card is a door", "a card brings the file region back off the rail — the iPad case…"; `BCT` "pressing a card opens what it names…"; whole-line reveal `FET` "a reveal of whole LINES takes each one entire…". Detached case: `packages/renderer/src/app/DetachedBoardWindow.tsx:220`. **No test covers a file-card press on a detached board.** `DetachedBoardWindow.test.tsx` covers only a linked session card. |
| 4 | Both cards are ordinary shapes: placed, moved, connected, surviving reload | DONE | `apps/daemon/src/sessions/session-boards.test.ts` "a card is placed, connected, moved, selected, removed and put back like any shape"; `board-geometry.test.ts` "a card decodes and re-encodes exactly, with a range and without…"; `BCT` "an arrow at a file card stops at its edge…", "a line stops at the shape it names — the ellipse's rim, the diamond's facet…". |
| 5 | The drag is legible mid-gesture: lifted card under the cursor, drop footprint, and a "release to add" affordance | **PARTIAL** | Footprint: `BC:1739-1752,2413-2425`, tested by `BCT` "the footprint shows where it would land BEFORE the release…". **No custom drag image** (`setDragImage` appears nowhere), so what follows the cursor is the browser's ghost of the bubble or path bar, not a card. **No "release to add" text or label exists.** The only affordance is `dropEffect = "copy"` (`BC:1742-1745`, where the phrase appears only in a comment). No mid-gesture evidence frame. |
| 6 | Only when the desk has a board (open or tucked); never creates one | DONE | `WD:718`. `WDT` "neither is offered where the desk has no board…". |
| 7 | Touch or tucked: the selection's menu and the file's `⋯` carry the equivalent | DONE | `FE:873-875`, `WD:847-860`. `WDT` "a hand that cannot drag asks instead…"; `BCT` "a card asked for by a verb lands where the eye is, once per nonce". |
| 8 | "pin" in no label, tooltip, docstring or test name this ticket touches | DONE (nit) | No hits in `board-card.ts`, the desk folder, or `board-geometry.ts`. Nit: a fixture board is still named `"pinned"` in `BCT:1588` (inside the DK-04 card describe block). It is data, not a test name. WB-04's title still reads "Pin file ranges onto a board". |
| 9 | Decide: the file card is `evidence` with no range, or its own kind | DONE | Brian: one element, `file {source, range?, revision?}`; `evidence` deleted. |
| 10 | Not met: the frozen excerpt or preview | MOVED → WB-04 | `backlog/whiteboard/issues/04-file-evidence-cards.md:85-99` (store or "preview of the lines as they are now"). |
| 11 | Not met: a range has no columns (last line left out) | DONE | `FileEditorReveal.whole` (`FE:230-235`); `FET` test in #3. |
| 12 | PR #115: two worktrees printed the same name | DONE | `BCT` "two checkouts of the same relative path are told apart…". |
| 13 | PR #115: the rename cost the ellipse and diamond their edges | DONE | `BCT` "a line stops at the shape it names…". |
| 14 | PR #117: last line left out; one-line card opened as a caret | DONE | See #11. |
| 15 | PR #117: an unsaved selection claimed the saved revision | DONE | See #1. |
| 16 | PR #117: detached board opens the file | N-A (Brian) | "Brian: desk-forward is enough … this is not deferred work". |
| 17 | 2026-09-11 bug: a card press didn't open a closed or tucked region | DONE | See #3 (two probe tests). |
| 18 | 2026-09-11 bug: machine mismatch on agent-written cards | MOVED → DK-12 | `backlog/desk/issues/12-a-card-can-name-what-is-not-there.md`; `WDT` "a card naming another machine explains itself…". |
| 19 | Evidence | DONE | `backlog/desk/evidence/dk-04-file-card.png` exists. |

**Test files:** `packages/renderer/src/boards/BoardCanvas.test.tsx`, `packages/boards/src/board-geometry.test.ts`, `packages/boards/src/board-svg.test.ts`, `apps/daemon/src/sessions/session-boards.test.ts`, `examples/contexts/brian/contexts/workers/desk/worker-desk.test.tsx`, `packages/kit/src/file-editor.test.tsx`, `packages/renderer/src/app/DetachedBoardWindow.test.tsx`

**Verdict: NOT CLOSABLE (one item).** Missing: #5. The mid-gesture legibility is only a dashed footprint plus a copy cursor. There is no lifted card under the cursor, no "release to add" affordance, and no mid-gesture evidence. It becomes CLOSABLE if Brian accepts the browser ghost and copy cursor as meeting #5. Test gap: #3 has no test for the detached-board file-card press.

**Summary:** DK-04 removed the word "pin" and made the gesture the name. You drag a selection (from its bubble) or a whole file (from its path bar) onto the board. It lands as a single `file` card: a range and revision when it points at lines, the bare name when it names a file. The board draws a dashed footprint before the release, rejects foreign or malformed drags, and places the card itself. For a hand that can't cross the rail, a `⋯` menu item does the same thing. Pressing a card opens its file at its lines and brings the file region back if it was closed or tucked. On a detached board, a press brings the Worker's desk forward (Brian's call). Excerpts moved to WB-04 and the machine-mismatch case to DK-12.

---

## DK-05: One destination from the Worker row, and the stage methods it deletes

| # | Item | Verdict | Evidence |
| --- | --- | --- | --- |
| 1 | Row press opens the desk in the focused pane; ▣ beside; ⌘-click as a tab; all via `stage.open(id, how)` | DONE | `examples/contexts/brian/contexts/workers/tend.view.tsx:381-419,487`. Test `tend.view.test.tsx` "a row has one destination, the Worker's desk, in three placements; no verb says 'pair'…" asserts replace, beside and tab, with no session tabs. |
| 2 | `Pair` verb removed | DONE | No `Pair` in `tend.view.tsx`; the same test asserts no "Pair" button. |
| 3 | ~~`stage.openSession` removed~~; amended: it stays and DK-09 changes its behaviour | DONE (amended) | `packages/kit/src/view.tsx:151` (`openSession`, documented as the session's desk per DK-09). `packages/renderer/src/shell/tab-id.test.ts` "a session's place is its context's desk, keyed by the session", "every kind round-trips through its string". |
| 4 | `DefaultContextView.tsx` handled deliberately | DONE (superseded by DK-09) | `packages/renderer/src/shell/DefaultContextView.tsx:125-137` now uses `openSession`, which lands on the session's desk. |
| 5 | `DetachedBoardWindow.tsx` `detachedWindowPort().openSession` left alone | DONE | `packages/renderer/src/app/DetachedBoardWindow.tsx:212,220,232` still call the port's own `openSession`. |
| 6 | Verb column reserved so hover shifts no chips and hides no age | DONE (mechanism replaced) | The `minmax(74px,auto)` track was later replaced by a fixed 40px age track, with the verbs reserved inside the line (`packages/kit/src/rows.tsx:553-565`, comment "never over the age (DK-05)"). `packages/kit/src/kit.test.tsx` "a row is three tracks — dot · line · a fixed age…" (asserts `not.toContain("minmax(74px,auto)")`) and "a row without a hand stays one compact 38px line, and the age column is there whether or not the row carries verbs". |
| 7 | Rows without a session keep `Clear` | DONE | `tend.view.test.tsx` "Clear on a lost launch and Clear failed (N) in the header carry a glyph and archive the slot". |
| 8 | Evidence: a row at rest and hovered, age in both | DONE | `backlog/desk/evidence/dk-05-row-{rest,hovered}.png` exist. They predate the row redesign. |
| 9 | Known limit: the row overflows below about 660px (window-width column set) | DONE elsewhere | Superseded by the three-track row (`rows.tsx:565`, `grid-cols-[14px_minmax(0,1fr)_40px]`). No hard floors remain. |
| 10 | Notes: `menuFor`, `intakeRequest`/`consumeIntake` are on the wrong type | N-A (informational) | Recorded for the next person, not owed by this ticket ("not deleted by this ticket"). |
| 11 | Brian's "change the behaviour and use it everywhere" | MOVED → DK-09 | `backlog/desk/issues/09-one-way-in.md`. |

**Test files:** `examples/contexts/brian/contexts/workers/tend.view.test.tsx`, `packages/kit/src/kit.test.tsx`, `packages/renderer/src/shell/tab-id.test.ts`

**Verdict: CLOSABLE.**

**Summary:** DK-05 gave the Worker row one destination, the Worker's desk, in three placements: press for in place, ▣ for beside, ⌘-click for a new tab. The `Pair` verb is gone. This fixed Brian's "the sidebar and the list open different things" bug, because both now open the same `d:` desk tab. `stage.openSession` survived deliberately, and DK-09 later redefined it to land on the session's desk everywhere. The age column is protected from hover verbs. The original `minmax(74px)` track has since been replaced by a fixed age track that still honours the rule.

---

## DK-06: The desk on iPad, both orientations

| # | Item | Verdict | Evidence |
| --- | --- | --- | --- |
| 1 | Landscape 1024×768: two regions plus a 44px rail; app rail folds; `+` and `⋯` 44px; divider 12px with a 44px hit zone | DONE (caveat) | `RG:127-134` (`w-3`, `after:-left-4`, `w-11`). `WDT` "two regions and an edge rail: the board and the file are alternates…", "the rail, the dividers and the desk's own boxes are all a finger's size" (checks `+` at 44px; no header `⋯` is asserted). `RGT` "touch draws the divider 12px with a 44px hit zone, and the rail 44px…". App rail: the shell slide-over (`packages/renderer/src/shell/Shell.tsx:361`); `Shell.screens.test.tsx` covers only the 820px portrait tablet. Evidence `dk-06-landscape.png` shows a sidebar handle plus ‹ › rather than a single back chevron. |
| 2 | Portrait 834×1194: one region over the conversation, horizontal divider, 44px bottom rail; dragging to either edge fills; **a rail stub dragged up takes the region slot** | **PARTIAL** | `WDT` "one region above the conversation, sized by a horizontal divider, with the rest on a rail at the foot"; `RGT` "the divider moves with the finger DOWN the column…". The code for the stub drag is at `RG:517-531`. **The ticket claims it is "proved in `regions.test.tsx` with measured heights". That is false:** no test anywhere presses a `[data-region-stub]`, and the measured-heights test drags a divider. |
| 3 | Selecting code raises the system edit menu with our verbs; no bubble of ours; never doubled | DONE (web half); native unverified under Brian's waiver | `packages/kit/src/edit-menu.ts:56-76`, `FE:711-733`, and `FE:822` (no bubble while a host stands). `apps/mobile/web/src/native-edit-menu.ts`, `native/tend-shell/ios/TendEditMenu.swift`. Tests: `FET` "where the system's menu carries our verbs, we draw no bubble…", "a second selection on the same lines is the one the verb acts on", "the verbs are withdrawn when the caret leaves the editor…", "with the host taken away the desktop's bubble is what stands again"; `native-edit-menu.test.ts` (3 tests); `tooling/build/mobile-project.test.ts` "our Swift joins the app target's sources, once". |
| 4 | Our items read the same as the desktop bubble | DONE | "Put these lines in the conversation", the carry label, and a disabled Copy link (`FE:722-728`) match the bubble (`FE:856,873-876`). Test as #3. |
| 5 | ~~Demonstrate on a real iPad~~ | N-A (Brian) | "WAIVED (Brian, 2026-09-11) — accepted unverified." The checklist lives in the headers of `TendEditMenu.swift` and `native-edit-menu.ts`. Prioritization row "Runs only Brian can do" lists the DK-06 iOS run. |
| 6 | The lens line is 44px on touch and its dismiss is a tap target; tapping the lens selects and raises the menu | DONE (native unverified) | `FE:100-101`, `FE:351-357` (select plus `view.focus()`, so `owns` holds). `FET` "an iPad's editor wears the touch mark, and the mark is what makes the lens line and its verbs 44px", "a desk's editor does not…". Whether UIKit shows its menu after a programmatic selection is covered only by the waiver. |
| 7 | Open in editor does not appear on iPad | DONE | No "Open in editor" string in `packages/`, `apps/`, `examples/` or `native/`. |
| 8 | Landscape never shows board and file together | DONE | `DS:25,144-150` (`ALTERNATE`, `TABLET_PEERS`). `WDT` "two regions and an edge rail…", "a desk that ARRIVES with three regions is read down to two, and is not edited…". |
| 9 | Evidence at both sizes including one tucked region each | DONE | `backlog/desk/evidence/dk-06-{landscape,landscape-board,portrait,portrait-board}.png` exist. |
| 10 | Revealed: `hidden` was not hidden | DONE | `RG:408-414`. `RGT` "a tucked region is really hidden — not a zero-width one still in the tab order". |
| 11 | Review: edit-menu installer off the served catalogue | DONE | `packages/kit/src/index.ts` has no `edit-menu` export. It is reached by path only. |
| 12 | Review #119: verbs offered for a selection the editor no longer owned | DONE | `FET` "the verbs are withdrawn when the caret leaves the editor, and offered again when it comes back". |
| 13 | Not taken: the row measures its own axis (Split View) | MOVED → DK-11 (built) | `RG` AXIS table plus measured axis; `RGT` describe "the row measures its own box" (7 tests). |
| 14 | Not taken: one `AXIS` table | MOVED → DK-11 (built) | `RG:117-146`. |
| 15 | Not taken: key CodeMirror touch rules on `data-phone`/`data-tablet` instead of a React-toggled class | **Declined, no home** | The agent's call, with a reason ("needs a live check that style-mod substitutes `&`…"). No Brian decision and no ticket. |
| 16 | 2026-09-22 proposed criterion: compile and run on a Mac | N-A (Brian waiver) | As #5. |

**Test files:** `packages/kit/src/regions.test.tsx`, `examples/contexts/brian/contexts/workers/desk/worker-desk.test.tsx`, `packages/kit/src/file-editor.test.tsx`, `packages/kit/src/screen.test.ts`, `apps/mobile/web/src/native-edit-menu.test.ts`, `tooling/build/mobile-project.test.ts`, `packages/renderer/src/shell/Shell.screens.test.tsx`

**Verdict: NOT CLOSABLE (small).** Missing:
- #2: "a rail stub dragged up takes the region slot" has code but no test, although the ticket claims one exists. The same gap applies to DK-01 #4 across the row.
- #15: the declined CodeMirror touch-rule simplification needs Brian's acknowledgement or a home.

The native iOS half is unverified but covered by Brian's explicit waiver.

**Summary:** DK-06 brought the desk to iPad. At 1024 landscape it holds two regions across plus a 44px rail, and the file and board are alternates so they never share the screen. At 834 portrait the same `RegionRow` runs as a column with a horizontal 12px/44px divider and a rail at the foot. DK-11 later made the row measure its own box rather than read the screen. Touch sizing (44px rail, presses and lens line) comes from one screen reading. On iOS the selection verbs are meant to join UIKit's own edit menu through a kit host, with no bubble drawn. That half's Swift has never been compiled, which Brian accepted. The round also caught that tucked regions had never actually been hidden.

---

## Short list

- **DK-01: NOT CLOSABLE.** A remembered or lent tucked conversation never shows the activity dot, and no test pins the dot's derivation. ⌘J is desk-scoped, not global, and composer focus is untested. `usePointerDrag` has no home. Stub drag-out is untested. The evidence is stale after DK-11's floors.
- **DK-02: NOT CLOSABLE.** The agent's trace line in the conversation has no ticket. ⌘L/⌘T are unbound with no home. The shell-wide keymap has no home. The terminal region has no owner.
- **DK-03: NOT CLOSABLE.** The cue's conversation line has no ticket. The bubble covers selected text, visible in the ticket's own evidence (`anchorFor` hangs it above the head line). The `useInView` follow-up has no home. Copy link is inert, and its only home is SS-01, which is slated to close.
- **DK-04: NOT CLOSABLE (one item).** Criterion 5 is partial: no lifted card image under the cursor and no "release to add" affordance, only a copy cursor plus the footprint. The detached-board file-card press is untested.
- **DK-05: CLOSABLE.**
- **DK-06: NOT CLOSABLE (small).** "Rail stub dragged up takes the region slot" is untested, despite the ticket's claim. The declined CodeMirror `data-tablet` simplification has no home or Brian decision. The iOS device run is N-A under Brian's waiver.

## Closing proof — desk tickets DK-07 … DK-12

Tree: `/home/user/tend` at HEAD `3dc46c2a` (main `930caad6` + backlog docs). **The clone is shallow**
(50 commits, root `37d0d5fe`, 2026-09-21), so none of the tickets' own commit SHAs are ancestors
of HEAD. The ones I checked exist as objects on `origin/*` branches (`git log -1` on each works).
Every verdict below therefore comes from reading the code on HEAD. The commit SHAs are only
provenance. Tests were not run. File paths are repo-relative.

Path note: `lib/worker-desk.tsx` has since moved to
`examples/contexts/brian/contexts/workers/desk/worker-desk.tsx`, called `WD` below. It is also
called `WDT` for its test, `worker-desk.test.tsx`. `DA` means
`examples/contexts/brian/contexts/workers/desk/desk-arrangement.ts`.

---

## DK-07 — One desk: the pairing contexts go, the Worker keeps it

| # | Item | Verdict | Evidence |
|---|------|---------|----------|
| 1 | `examples/contexts/brian/contexts/pairing/` deleted in full | DONE | Directory absent (`ls` fails). Commit `696394e1`, merged in PR #105 (`be2315ba`) |
| 2 | `examples/contexts/pairing/tend.view.tsx` and its test deleted | DONE | `examples/contexts/pairing/` is absent |
| 3 | Backend half renamed, not deleted: `examples/contexts/files/` with `filesContext`. The two acceptance suites still build from it | DONE | `examples/contexts/files/{tend.context.ts,backend.ts,types.ts,backend.test.ts}`. `filesContext` is at `tend.context.ts:8`. The suites were renamed to `tests/acceptance/files-actions.test.ts:30,39` and `files-actions-remote.test.ts:111,115`, and both copy from `examples/contexts/files` |
| 4 | `pairing-desk.tsx` → `worker-desk.tsx`, `PairingDesk` → `WorkerDesk`, `data-pairing-desk` → `data-worker-desk`. (`pairing-types` and `pairing-backend` "keep their names") | DONE, and the ticket went further | `WD:233` `export function WorkerDesk`. `WD:1151` `data-worker-desk`. `pairing-types` and `pairing-backend` were renamed anyway, to `examples/contexts/brian/lib/desk-types.ts` and `desk-backend.ts`. No `pairing-types` or `pairing-backend` remains outside `backlog/` |
| 5 | The harness loses the `desk-pairing` state and the `x1files` / `x1region` layouts. `desk-workers` / `x1workers` keeps the drawn tree and the cue | DONE | No `desk-pairing`, `x1files` or `x1region` in `tooling/`, `packages/`, `apps/`, `tests/` or `examples/`. The only mention is a comment signpost at `tooling/visual/src/visual-fixtures.test.ts:322`. The tree is at `tooling/visual/src/visual-fixtures.ts:1674` and the cue (`deskCue`) at `:1960` and `:2037`. The coverage moved to `visual-fixtures.test.ts:325` ("the Worker desk's dispatcher saves at the expected revision…") |
| 6a | `bun run test:ui` and the acceptance suites are green | UNVERIFIED here (not run) | Run the test files listed below |
| 6b | No file outside `backlog/` still says `pairing-desk`, `PairingDesk` or `contexts/pairing` | **PARTIAL** | One file still does: `examples/contexts/brian/docs/pairing-on-workers.md`, with 17 matches, for example `:4`, `:7`, `:14` and `:71`. It opens with a "Superseded in part (DK-07)" banner. The ticket's Comments explain keeping it ("a record, not a stale reference"). That is the agent's own reasoning. No Brian decision is quoted |
| 7 | Open question: the docs in `pairing-on-workers.md` still describe the old shape | Addressed by banner only | Same file, lines 3–10. The body still describes `contexts/pairing/*` |
| 8 | Evidence: light and dark shots of the Worker desk | DONE | `backlog/desk/evidence/dk-07-desk-light.png` and `dk-07-desk-dark.png` exist |
| 9 | Spec review: the ticket's file paths are out of date | Cosmetic, open | The ticket still cites `lib/worker-desk.tsx` |

**Test files:** `tests/acceptance/files-actions.test.ts`, `tests/acceptance/files-actions-remote.test.ts`,
`examples/contexts/files/backend.test.ts`, `tooling/visual/src/visual-fixtures.test.ts`,
`examples/contexts/brian/contexts/workers/desk/worker-desk.test.tsx`.

**Verdict: NOT CLOSABLE (one item).** Criterion 6b fails as written: `examples/contexts/brian/docs/pairing-on-workers.md`
still names `contexts/pairing` and `pairing-desk`. It would close if Brian accepts that doc as an exempt
historical record, or if the old paths are removed from its body.

**Summary.** DK-07 took the desk from three copies to one. It deleted the pairing preview context and
the shipped pairing view. The view's backend half was kept as `examples/contexts/files`, so the file-action
acceptance suites (including SS-01's remote file-custody proof) still have a world to build from. The
shared desk became `WorkerDesk`, and its types and backend were renamed `desk-*`. The visual harness lost
the pairing states but kept the Worker desk's fixtures unchanged. Every later DK ticket builds on this
single desk.

---

## DK-08 — A new Worker opens as a conversation, and the desk remembers what you opened

| # | Item | Verdict | Evidence |
|---|------|---------|----------|
| 1 | A Worker with no remembered desk opens as the conversation alone: no file region, no board, no rail, no listing or board fetch. `useListings` is gated | DONE | `DA` `FIRST_DESK`. `restoreArrangement(undefined)` returns `["chat"]`, per `desk-arrangement.test.ts:26` "a Worker with no remembered desk is a conversation and nothing else". `WDT:2262` "opens as one region — the conversation … nothing asked of the daemon". The `wanted` gate is at `desk/desk-file-tree.tsx:36,73`, and the same gate is on `desk-tree-status.ts:76,91,171,200` |
| 2 | Opening a region (`+`, `⌘P`, the board glyph, an agent's reveal) adds it to the desk and to what is remembered. The reveal goes through the same `openRegion` | DONE | `WD:689` `openRegion`, called at `:521`, `:607`, `:741`, `:1045`, `:1168`, `:1192` and `:1287`. `WDT:2281` "opening a region puts it on the desk and in what is remembered — one blob". `WDT:2314` "the agent's Reveal is a door too…" |
| 3 | Closing and reopening restores the open regions, their **order**, their sizes, what is tucked, and the file | DONE, except the order part is **N-A (superseded)** | Sizes, tucked and file are covered by `desk-arrangement.test.ts:87` and `WDT:2347` "the regions, their order, their shares, what is on the rail and the file all come back", plus `WDT:2374`. **Order:** a later decision reversed the ticket's "order follows `opened`". `DA:123-130` reads: *"The order is the desk's, not the memory's and not the hand's … (Brian, 2026-09-11: 'CodeMirror \| Board \| Chat')"*. A remembered order is now repaired on load, per `desk-arrangement.test.ts:45` and `:97` "the order is the desk's, not the memory's". So the ticket's "Order became real" paragraph and the caption on `dk-08-opened.png` ("stand in the order they were opened") describe superseded behaviour |
| 4 | The memory lives in the daemon, per Worker, on `SessionRecord`. It survives an archive and a restore and moves with the session | DONE (restart is inferred, as the criterion itself says) | Field: `apps/daemon/src/state/state-document.ts:232` `desk?: string`, projected at `:521`. Verb: `apps/daemon/src/transport/procedures.ts:625` `sessions.desk`, and `session-host.ts:2305-2317`. Wire: `packages/protocol/src/client.ts:169,532`. Kit: `packages/kit/src/view.tsx` `RegionProps.sessions[].desk`. Writer: `packages/renderer/src/boards/DeskStage.tsx:300-322`. Tests: `session-host.test.ts:1558` (written and handed back whole) and `:1593` (the desk rides the record through archive and restore); `WDT:2394` "the memory is per Worker"; `board-stream.test.ts:207`; `shared-verbs.test.ts:60`. **Moving context** has no dedicated test; it holds only because the field is on the record |
| 5 | An unrestorable desk opens on what it can and says what it dropped | DONE | Note `data-desk-dropped` at `WD:1254`. Tests: `desk-arrangement.test.ts:127` (no whiteboard), `:142` (unknown region), `:151` (bytes that are not a desk), `:159`, `:169`, `:180`. `WDT:2412` (no whiteboard), `:2432` (workspace gone), `:2458` (file gone or machine unreachable: stays remembered), `:2476` (bytes that are not a desk) |
| 6 | The blob is opaque to core: a `string`, capped at 4096 | DONE | `state-document.ts:240` `SESSION_DESK_MAX_BYTES = 4096`. `expectDesk` at `:994-1004` checks type and length and never parses. Tests: `session-host.test.ts:1579` ("a desk bigger than a desk is refused") and `state-document.test.ts:967` |
| 7 | Only the desk's arrangement is remembered. Keys are exactly `v`, `opened`, `sizes`, `tucked`, `file`, pinned by a test | DONE | `desk-arrangement.test.ts:209` "nothing about the conversation itself is written down" asserts `["file","opened","sizes","tucked","v"]` |
| 8 | Evidence: first open, opened, reopened, plus the dropped desk | DONE | `backlog/desk/evidence/dk-08-first-open.png`, `dk-08-opened.png`, `dk-08-reopened.png` and `dk-08-dropped.png` all exist. Fixtures `desk-workers-remembered` and `desk-workers-dropped` are at `tooling/visual/src/visual-fixtures.ts:2627-2632` |
| 9 | Resolved decision: "the shapes glyph now carries a dot when the session holds a drawing this desk has not opened" | **NOT DONE, no home** | The ticket says: "**This is the one part of this ticket that is decided but unbuilt.**" It is still unbuilt. `RegionProps.sessions[].conversation` (`packages/kit/src/view.tsx:67-100`) has no `boards`. The 2026-09-22 review says "tracked as its own ticket", but **no file under `backlog/` carries it** (a grep for `RegionProps.sessions`, `conversation.boards` and "glyph dot" finds only DK-02 and DK-08) |
| 10 | Comment: `RegionProps.sessions` is a hand-copied narrowing of the wire session, "Worth a ticket that derives the authored shape … by omission" | **NOT DONE, no home** | No backlog file mentions it. The narrowing is still hand-typed at `packages/kit/src/view.tsx:69-100` |
| 11 | Comment: `sessions.desk` is a second user-only verb outside the catalogue; "If a third arrives, the shape is worth naming" | N-A (conditional observation; nothing is owed until a third arrives) | `procedures.ts:625` |
| 12 | Status line reads `ready-for-agent`, which is stale | Housekeeping | The file header |

Provenance: `fd1c4012`, `d974f289`, `0e81c2d7` and `34c0047c` exist (on `origin/claude/dk-08-desk-remembers`), and their subjects name DK-08.

**Test files:** `examples/contexts/brian/contexts/workers/desk/desk-arrangement.test.ts`,
`examples/contexts/brian/contexts/workers/desk/worker-desk.test.tsx`, `apps/daemon/src/sessions/session-host.test.ts`,
`apps/daemon/src/state/state-document.test.ts`, `packages/renderer/src/boards/board-stream.test.ts`,
`packages/renderer/src/client/shared-verbs.test.ts`, `tooling/visual/src/visual-fixtures.test.ts`.

**Verdict: NOT CLOSABLE.** Every checkbox is met, and the "order" part of criterion 3 is superseded by
Brian's 2026-09-11 order ruling. Two items have nowhere to go. (a) The board-glyph "drawing waiting" dot
is decided but unbuilt, and no ticket file exists for it, although the review claims one does. (b) The
RegionProps-by-omission follow-up ("worth a ticket") was never filed. Filing one ticket that covers both
would make this ticket closable. Separately, the ticket body and the `dk-08-opened.png` caption still
describe the superseded arrival order.

**Summary.** A Worker now opens as a conversation alone. Regions arrive only when a person or an agent
opens one, and the tree is not even listed until then. Which regions are open, their shares, what is
tucked and the open file are written as one opaque string (up to 4096 characters) on the session's daemon
record. That string survives reloads, windows, and archive and restore. Core carries it without ever
parsing it. A desk that cannot be restored in full opens on what it can and says what it dropped. The
one piece still unbuilt is the board glyph lighting up for a drawing nobody has opened.

---

## DK-09 — One way in: opening a session opens its desk, everywhere

| # | Item | Verdict | Evidence |
|---|------|---------|----------|
| 1 | `openSession` opens `d:<ctx>/…` in all three placements from every caller | DONE | Shell: `packages/renderer/src/shell/Shell.tsx:965-968` goes through `sessionPlace` to `sessionDeskTab`. A board window: `App.tsx:1332-1335`. Session verbs: `Shell.tsx:1778`. `tab-id.ts:46` `sessionDeskTab`. Callers exist in `examples/ui/session-rows.tsx`, `examples/contexts/brian/contexts/shells/tend.view.tsx` and `DefaultContextView.tsx:125-137`. Tests: `Shell.test.tsx:167`, `:191`; `DefaultContextView.test.tsx` (DK-09 comment at `:94`); `App.detached.test.tsx:414` |
| 2 | A view with no `Desk` renders the session, not a refusal. The note survives only for a key that names nothing | DONE | `packages/renderer/src/boards/DeskStage.tsx:327-363`: `staffed !== null` falls back to `sessionDesk()` on the no-view, failed-bundle and no-`Desk` branches. Tests: `App.test.tsx:1041` "a view with no Desk of its own answers a key naming a session with the session itself", and `:1077` "the note survives for a key that names nothing". Evidence: `dk-09-shell-desk.png` |
| 3 | A desk key may name a session (`session:<id>`) through kit `sessionKey` / `sessionOfKey`. `delivery-workflow` re-exports it. Workers spells the same key | DONE | `packages/kit/src/session-key.ts`. `examples/contexts/delivery-workflow/tend.view.tsx:69-70,256` (`export { sessionKey }`). Workers: `WD:236` `sessionOfKey(props.staged) ?? props.staged`, `workers/tend.view.tsx:382,487`, `workers/profile-visibility.ts:30,106`. Test: `workers/tend.view.test.tsx` (DK-09 comment at `:228`) |
| 4 | The `contexts/prs` `Desk` answers a session key with that session's conversation | DONE | `examples/contexts/brian/contexts/prs/tend.view.tsx:1,29`. `prs/tend.view.test.tsx:68` "a key that names a session is that worker's conversation, not a PR that does not exist", and `:78` |
| 5 | Saved `s:<id>` trees still decode and render. The older desk-key spelling works too | DONE | `tab-id.test.ts:72` "a tab stands for a session as a desk, and as the session tab an older tree holds". `Shell.test.tsx:221` "a pane tree saved before DK-09 still holds its session tab, and still renders it". The old spelling `d:workers/w1` is at `Shell.test.tsx:146`, and `WDT` mounts with a bare id by default. Evidence: `dk-09-saved-session-tab.png` and `dk-09-old-desk-key.png` |
| 6 | Nothing creates a new `s:` tab, pinned by a source-walking test | DONE | `tab-id.test.ts:85` "nothing makes a session tab any more…", which allows only `Shell.tsx`, `tab-id.ts` and `tab-id.test.ts`. The only use in `Shell.tsx` is at `:861`, and it closes a tab rather than making one |
| 7 | `⌘K`, the sidebar and every row land on the same tab. The fallback rows for a context with no presenter go through `sessionDeskTab` | DONE | `palette-index.ts:167,299,322` and `sidebar-model.ts:345,382`. `Shell.test.tsx:191` "the page's own row, the sidebar's row and ⌘K all land on one tab — the session's desk". `palette-index.test.ts:104` expects `d:workers/session:w2`. `sidebar-model.test.ts` (DK-09 comment at `:191`) |
| 8 | Evidence: sidebar row, list row and `⌘K` land on one tab | DONE | `dk-09-list-row.png`, `dk-09-sidebar-row.png`, `dk-09-palette.png` and `dk-09-one-tab.png` all exist |
| 9 | Open question: list what an `s:` tab carried and confirm each piece is reachable on a desk | DONE, with one hole (see 11) | The inventory table is in the ticket. The session surface serves as the fallback at `DeskStage.tsx` `sessionDesk()` |
| 10 | Review finding on #113: a failed view bundle must not take the session with it | DONE | `DeskStage.tsx:334-340`. `App.test.tsx:1053` "a view that will not load does not take the session with it…". Commit `98f5526d` / `dac57ac4` |
| 11 | Comment finding: "`⋯` → Open board is dead on a desk", said to belong to DK-05 or DK-08 | **NOT DONE, no home** | Still dead: the `board` verb at `Shell.tsx:1800-1803` opens the tab and toggles the session pane's sheet, and `WD` never reads sheet state (`grep -i sheet` finds nothing relevant). Neither `05-one-destination.md` nor `08-the-desk-remembers.md` carries it |
| 12 | Comment finding: `RegionView` refuses `stage.open` for a view with no `Desk`. Left "to whoever next reconciles `RegionView`'s `stage.open`" | **NOT DONE, no home** | Still true at `packages/renderer/src/contexts/RegionView.tsx:571-575` (`console.warn … exports no Desk; nothing opens`). No backlog file carries it |
| 13 | The review asks Brian to confirm there is no reason left for `ready-for-human`. Prioritization line 122 lists "a yes on DK-09" as a run only Brian can do | **OPEN — needs Brian** | `backlog/prioritization-2026-09-22.md:60,122,250` |

**Test files:** `packages/renderer/src/shell/tab-id.test.ts`, `packages/renderer/src/shell/Shell.test.tsx`,
`packages/renderer/src/shell/Shell.screens.test.tsx`, `packages/renderer/src/shell/sidebar-model.test.ts`,
`packages/renderer/src/shell/palette-index.test.ts`, `packages/renderer/src/shell/DefaultContextView.test.tsx`,
`packages/renderer/src/shell/App.detached.test.tsx`, `packages/renderer/src/app/App.test.tsx`,
`examples/contexts/brian/contexts/prs/tend.view.test.tsx`, `examples/contexts/brian/contexts/workers/tend.view.test.tsx`,
`examples/contexts/brian/contexts/workers/desk/worker-desk.test.tsx`.

**Verdict: NOT CLOSABLE.** Every acceptance box is met in code. Still missing:
- Brian's explicit yes, because the ticket is filed `ready-for-human` and prioritization B-row 122 asks for it.
- A home for the dead `⋯ → Open board` verb on a view's desk. The ticket names DK-05 or DK-08, but neither carries it.
- A home for `RegionView`'s refusal of `stage.open` when a view has no `Desk`.

**Summary.** DK-09 removed the "session view vs desk" split. Every way of opening a session now opens
`d:<context>/session:<id>`: rows, the sidebar, ⌘K, subagent cards, inbox rows, board windows and chips.
The key comes from the kit's `sessionKey`. A context with no `Desk` of its own, or whose view fails to
load, gets the shell's full session surface instead of a refusal note, so a shell's terminal and the
header's verbs are kept. Older `s:` tabs and old `d:workers/<id>` keys still load, and a test pins that
nothing creates a new `s:` tab. Two of the ticket's own findings are still live and have not been filed.

---

## DK-10 — Half the desk's classes never compile: a `[` in code swallows the rest of the file

| # | Item | Verdict | Evidence |
|---|------|---------|----------|
| 1 | `tailwindCandidatesFrom` extracts `@container/files` and every `@min-[480px]/files:*` from `worker-desk.tsx` as it stands | DONE | The fix is at `apps/daemon/src/contexts/context-view-styles.ts:206-219`: a newline flushes the token and resets the bracket count. **I re-ran the extractor over the real `WD`:** `@container/files`, `@container/desk`, `@min-[480px]/files:flex-row`, `@min-[760px]/files:w-[220px]`, `@max-[1000px]/desk:max-h-[30dvh]` and `@min-[480px]/files:w-[196px]` all come out true. Every `@min-[480px]/files:*` in the file is found, with none missing. Commit `5f9feb50` / `635fb238` |
| 2 | A regression test (fixture) covering an array literal, a generic and an index expression | DONE | `context-view-styles.test.ts:203` "a class written INSIDE an array literal, a generic or an index expression reaches the sheet…" |
| 3 | Arbitrary values still work: `w-[220px]`, `@max-[1000px]/desk:max-h-[30dvh]`, `[&>*]:min-w-0`, a bracketed value with a quote. Say what the counter was for | DONE (one value not pinned by a test) | `w-[220px]` and `30dvh` are asserted at `:231-233`. The quote case is covered by `:237` "quoted punctuation remains valid content…" and `:177` "a bracketed token carrying a brace never reaches the sheet". The rationale is in the code comment at `:207-214` and `:222-224`, and in the ticket. **`[&>*]:min-w-0` is not asserted by any test.** My extractor run finds it intact as one candidate |
| 4 | The built Workers sheet declares `container-name: files` and carries `flex-direction: row`. Evidence at 1440×900 shows the tree beside the editor | DONE (evidence plus fixture test; nothing tests the real built sheet) | The fixture test asserts `container-name: files` and `flex-direction: row` (`:229-230`). `dk-10-beside.png` (viewed) shows the tree beside the editor at 1440. There is also `dk-10-beside-1024.png`. The `packages/renderer/public/fixture-views/brian-workers.js` the ticket cites is not in the tree (it is generated) |
| 5 | Anything the fix reveals gets listed in the comments | DONE | The lens-line overflow is listed and fixed. The narrow-editor case went to DK-06, which closed it with `--tend-lens-max` (`packages/kit/src/file-editor.tsx:94,123-124`) |
| 6 | Comment: re-shoot DK-03's shots | DONE | `backlog/desk/evidence/dk-03-cue-marks.png` (viewed) shows the tree beside the editor |
| 7 | (Outside the ticket's items) `backlog/desk/spec.md:87-89` still describes the bug as live ("Until it lands…") | Doc cleanup, not blocking | `prioritization-2026-09-22.md:61,373` |

**Test files:** `apps/daemon/src/contexts/context-view-styles.test.ts`.

**Verdict: CLOSABLE.** Two gaps do not block. `[&>*]:min-w-0` has no test of its own (I checked it by running the extractor). `spec.md` §DK-10 still describes the bug as live and needs a one-line landing note.

**Summary.** The daemon's Tailwind candidate scanner counted `[`/`]` over the whole file. Any array literal
in ordinary code therefore swallowed every class after it, and in practice that was the 244-line array of
desk regions. A line break now ends the token and resets the depth. Arbitrary values inside a line still
work, and the brace-smuggling guard still applies. For the first time the file region's `@container/files`
layout actually ships, so the tree stands beside the editor past 480px. The one layout fix this exposed
(the lens line) went to DK-06 and was closed there.

---

## DK-11 — The row measures its own box, so a desk that is not the screen lays out honestly

| # | Item | Verdict | Evidence |
|---|------|---------|----------|
| 1 | `RegionRow` takes no `axis` prop and decides across, down or stacked from its measured box | DONE | `packages/kit/src/regions.tsx:211-235`: the props have no `axis`. A `ResizeObserver` is at `:267-277` and the decision at `:288-295`. `data-region-row={axis}` is at `:480`. No `axis=` is passed to a region row anywhere in `examples/` or `packages/` |
| 2 | A wide box stands its regions across, whatever the screen, including a portrait iPad at full width | DONE | `regions.test.tsx:343` "a box wide enough stands them across" and `:349` "a portrait screen does not make a wide box stand down" |
| 3 | A narrow but tall box stands them down: Split View on a landscape iPad | DONE | `regions.test.tsx:358` "a narrow box that is tall enough stands them down — Split View on a landscape iPad" |
| 4 | A box that holds neither stacks and scrolls. The `stacked` prop stays only if the phone needs it, and the docstring says so | DONE | `regions.test.tsx:369` "a box that holds neither floor stacks and scrolls". The prop is kept with a docstring at `regions.tsx:225-233`. `:426` "the phone's stack is a product rule, not a size: measurement alone would stand it down" |
| 5 | Crossing a threshold keeps region identity (no remount, the draft survives) | DONE | `regions.test.tsx:398` "crossing a threshold is a re-render, never a remount: the draft survives both ways" (also `:457`) |
| 6 | No thrashing at a floor, and the observer is not read mid-drag | DONE (the mid-drag half holds by construction, with no test of its own) | `regions.test.tsx:377` "a box sitting exactly on a floor has one answer, and keeps it". `>=` is used throughout (`:293-294`). For mid-drag: the observed element is sized by its parent, and a drag writes `flexGrow` to the children outside React (`:333`). So a divider drag cannot change what is measured, but no test covers it |
| 7 | `Screen.portrait` deleted, or its readers explained | DONE | `packages/kit/src/screen.ts:38` comment: "There is deliberately no `portrait` here". It has no readers left in the desk |
| 8 | The eight `down ? … : …` branches become one `AXIS` table of literal class strings | DONE | `regions.tsx:108-146` `AXIS`, all literals. The remaining `down ?` uses (`:304`, `:309`, `:313`) only pick an `AXIS` entry |
| 9 | Evidence: the same desk and screen in a wide box and a narrow box | DONE | `backlog/desk/evidence/dk-11-wide-box.png` and `dk-11-narrow-box.png` exist. The `x2workersplit` layout is at `tooling/visual/src/visual.tsx:242,403` |
| 10 | Open question: hysteresis? | DONE (answered: not needed, and recorded) | Ticket "Built". `regions.tsx:281-287` |
| 11 | Open question: where the phone lands, and whether `forceStacked` is dead | DONE (answered: kept, pinned by a test) | `regions.test.tsx:426` |
| 12 | Open question: does the two-peer cap still read correctly without `portrait`? | DONE | `desk/desk-standing.ts:72-96`: `capped` is keyed on `tablet`, not `portrait` |
| 13 | Decision taken while building: floors raised to 560·560·280 (Brian, 2026-09-11) | DONE | `WD:196-215` `REGION_MIN = { files: 560, board: 560, plan: 360, chat: 280 }` |
| 14 | `test-dom.ts` gained a `ResizeObserver` that reports the screen as the box | DONE | `examples/contexts/brian/lib/test-dom.ts:47-56` |
| — | iPad desk tests assert the layouts without passing `axis` | DONE | `WDT:2547`, `:2562`, `:2590` "one region above the conversation, sized by a horizontal divider…" |

Provenance: `d7c163bc`, `bd999895` and `520bbad8` (DK-11). The ticket's line citations (`worker-desk.tsx:1307`, `:407`) predate the file move and are stale.

**Test files:** `packages/kit/src/regions.test.tsx`, `examples/contexts/brian/contexts/workers/desk/worker-desk.test.tsx`.

**Verdict: CLOSABLE.** One soft spot: "not read mid-drag" holds by construction and has no dedicated test.

**Summary.** `RegionRow` now measures its own width and height and picks across, down (a sized column) or
a scrolling stack itself. The `axis` prop and `Screen.portrait` are gone, which makes iPad Split View,
Stage Manager and detached windows lay out by the box rather than the screen. To keep DK-06's "portrait
gets a column" rule, Brian raised the desk's width floors to 560/560/280. As a side effect, desktop windows
between 920 and 1400px now run a three-region desk down. The phone keeps a forced stack as a product
rule, and the eight axis ternaries became one table of literal class strings.

---

## DK-12 — A card may name a file that is not on disk, and everyone should know it

| # | Item | Verdict | Evidence |
|---|------|---------|----------|
| 1 | The desk never overrides the card's machine | DONE | `WD:442-444` `reachOf` compares `source.machine` to `session.machine` and never rewrites it. `WDT:1880` "a card naming another machine explains itself, and no read is asked for" |
| 2 | `board.patch` answers, per file card, whether the machine it names is the session's. The patch still applies, and nothing is claimed about the path | DONE | `apps/daemon/src/sessions/session-boards.ts:678` `onThisMachine`. `packages/tend/src/handle.ts:578`. The catalogue text is at `packages/tend/src/catalogue.ts:469` ("ANSWERS {cards?: …}"). Tests: `session-boards.test.ts:858` "the patch answers which file cards name this conversation's machine" (covers add, replace re-judging, and `{}` for a patch without cards); `procedures.test.ts:884`. Commits `5ff70cb8`, `b2c6f72c` |
| 3 | The `tend-board` skill documents the `file` card: its fields, `range`, that `revision` is a fact to compare, that naming something not on disk is allowed, and "look before you point" | DONE (no test pins the text) | `packages/tend/src/agent-guidance.ts:147-174` |
| 4 | An unreachable card is drawn differently in both appearances and says which case it is: not on this machine, or not at this path | DONE | `packages/renderer/src/boards/BoardCanvas.tsx:869-926`: `CardReach`, `REACH_WORD { away: "not on this machine", gone: "not on disk" }`, a dashed outline, and `data-file-card-reach`. `BoardCanvas.test.tsx:1545` "a card the desk cannot open is drawn as one, and says which kind of cannot". Evidence: `dk-12-cards-light.png` and `dk-12-cards-dark.png` |
| 5 | Pressing an unreachable card explains in the desk's own words, with no backend machine sentence, and still opens the file region | DONE | `WDT:1880`, and `WDT:1858` "a card opens the file region when it is not standing" |
| 6 | A reachable card is unchanged, with no new decoration and no extra read | DONE | `BoardCanvas.test.tsx:1564` "with no answer from the desk a card is drawn as reachable — a board decides nothing and reads nothing". `reach === "here"` renders exactly as before (`BoardCanvas.tsx:894-926`) |
| 7a | When the tree changes, the cards and the file explorer follow without a reload, driven by the agent's signal | DONE | The `filesMoved` action is at `examples/contexts/brian/contexts/workers/desk-actions.ts:66-72` (`access: "context"`). The reset is at `WD:659-670`. `WDT:1909` "an agent saying it moved the tree gives a card that would not open its chance back, and lists the folders again". `examples/contexts/brian/lib/desk-backend.test.ts:222` "only an agent says its own tree moved…". That test is a `nativeTest`, skipped off the verified platforms |
| 7b | "The ticket **and the skill** both say plainly that a change made outside Tend is not seen until something next asks" | **PARTIAL** | The ticket says it (Q1 and "Built"). The **`tend-board` skill does not**: `agent-guidance.ts` has no such sentence. It only says "check it out — then say so, and the person's desk picks up the new tree". Only the `filesMoved` action's description says it. That description ("Tend watches no filesystem, so this is the only way the desk hears") is also **now inaccurate**. Later commit `cba74dea` added git-status polling (`examples/contexts/brian/lib/desk-watch.ts`, `desk/desk-tree-status.ts:1-9,66-80`), which also resets written-off cards (`WD:659-670`, `WDT:1969` "git saying the tree moved — a checkout in a terminal — lists the folders again…"). The behaviour now exceeds the criterion, but the text in two places is wrong or missing |
| 8 | Checking reachability has a bounded cost: no N reads per render, no per-card polling of a remote | DONE | `reachOf` is a comparison plus an in-memory set (`WD:437-444`). No I/O. `WDT:1899` covers a failed read that leaves the card openable |
| 9a | Evidence: reachable and unreachable cards side by side, in both appearances | DONE | `backlog/desk/evidence/dk-12-cards-light.png` and `dk-12-cards-dark.png`. Fixture `desk-cards` is at `tooling/visual/src/visual-fixtures.ts:2622-2623` |
| 9b | Evidence: "the same board after the file arrives" | **PARTIAL (not shot)** | The ticket says "Not shot … proved in `worker-desk.test.tsx` instead" (`WDT:1909`). That was the agent's substitution; no Brian waiver is recorded |

Provenance: `5ff70cb8`, `d4ca4102` / `ee5446b1`, and `b2c6f72c` / `122dac87` / `49221cf8`.

**Test files:** `apps/daemon/src/sessions/session-boards.test.ts`, `apps/daemon/src/transport/procedures.test.ts`,
`packages/renderer/src/boards/BoardCanvas.test.tsx`, `examples/contexts/brian/contexts/workers/desk/worker-desk.test.tsx`,
`examples/contexts/brian/lib/desk-backend.test.ts` (platform-gated `nativeTest`).

**Verdict: NOT CLOSABLE (two small items).**
1. Criterion 7b. The `tend-board` skill never says that a change made outside Tend is unseen until something next asks. The `filesMoved` description's "the only way the desk hears" has been wrong since the git poll in `cba74dea`. Both texts need a one-line correction, or Brian should re-scope the item now that polling exists.
2. Criterion 9b. The "after the file arrives" screenshot was replaced by a test without Brian's sign-off.

**Summary.** `board.patch` now answers `{cards: [{id, machine, onThisMachine}]}` for each file card it adds
or replaces, so an agent learns at write time that the person cannot open a card naming another machine.
The patch is still applied. The skill teaches the file card and tells the agent to check a path with its
own shell. The board draws an unreachable card dashed and muted, labelled "not on this machine" or "not on
disk". Pressing it explains in the desk's own words and opens the file region, and reachable cards cost
nothing extra. An agent calling `filesMoved` re-lists the tree and gives written-off cards another chance.
Since this ticket, the desk's git poll also picks up checkouts made outside Tend.

---

## Roll-up

| Ticket | Verdict | Missing |
|---|---|---|
| DK-07 | NOT CLOSABLE | `examples/contexts/brian/docs/pairing-on-workers.md` still says `contexts/pairing` / `pairing-desk`, which breaks criterion 6 as written. Brian can accept it as a record, or the old paths can be removed |
| DK-08 | NOT CLOSABLE | The board-glyph "drawing waiting" dot is decided but unbuilt and has no ticket, although the review claims one. The RegionProps-by-omission follow-up was never filed. The criterion-3 "order" part is superseded by Brian's 2026-09-11 CodeMirror \| Board \| Chat ruling, and the ticket and caption are stale |
| DK-09 | NOT CLOSABLE | Brian's yes (`ready-for-human`, prioritization row 122). `⋯ → Open board` is still dead on a view's desk, with no home. `RegionView` still refuses `stage.open` for a view with no Desk, with no home |
| DK-10 | CLOSABLE | Nothing. Non-blocking: `[&>*]:min-w-0` has no test of its own, and `spec.md` still says the bug is live |
| DK-11 | CLOSABLE | Nothing. "Not read mid-drag" holds by construction, with no test of its own |
| DK-12 | NOT CLOSABLE | The skill lacks "outside changes unseen until next ask", and the `filesMoved` description is stale after the git poll in `cba74dea`. The "after the file arrives" screenshot was replaced by a test without Brian's sign-off |

## Closing proof for ST-11, ST-19, WB-02, WB-03, WB-06 and LD-03

Checked against the tree at HEAD `3dc46c2a` (main `930caad6` plus backlog docs). The clone is
**shallow** (51 commits, grafted at `37d0d5fe`/`a5e0af23`, 2026-09-21). Anything that landed
before that date shows up under the graft commit, not its own sha. Where no landing sha is
visible, the table says so. Nothing was edited and no tests were run.

Summary:

| Ticket | Verdict | Missing |
| --- | --- | --- |
| ST-11 | **NOT CLOSABLE** | The file is 386 lines, not under 150. Validation was never moved to a sibling module. Four keys have no comment, and `index.ts` documents keys too. There is no 4:00 screenshot. The old name is still in the messages. |
| ST-19 | **NOT CLOSABLE** | The README goes into the brief only on a settings refusal (never for a syntax or import failure, and never for a shipped station). The spawn wiring and the repair-program lookup have no tests. The "shipped station with no settings" case is not tested. The ticket text was not updated after the overlay-for-copy decision. Status and README row. |
| WB-02 | **NOT CLOSABLE** (one item) | The ticket names the try-it step as completion evidence, and there is no record of it. The code is complete. |
| WB-03 | **NOT CLOSABLE** (one item) | Same try-it evidence gap as WB-02. The code is complete. |
| WB-06 | **NOT CLOSABLE** (one item) | The "Left open" limitation on multi-diagram reordering has no ticket and no recorded acceptance from Brian. One "Left open" item is out of date because collision-aware placement has since landed. README row. |
| LD-03 | **NOT CLOSABLE** | The default-account decision is not recorded in the ticket, and no Brian ruling exists. The "one Durable Object per home" Later ticket was never filed. |

---

## ST-11: defineContext reads in one screen

### Items

| # | Item (from the ticket) | Verdict | Evidence |
| --- | --- | --- | --- |
| 1 | Outcome: the context shape (id, title, icon, every, arrival, actions, view) lives in its own file | PARTIAL | `packages/tend/src/context-config.ts:148-173` (`StationConfig`) holds id, title, icon, machine, settings, machineOf, loop (whose `every` is at :19-23), inbox, actions, arrival and sessionLifecycle. `view` is not in this file. Views are a separate entry (`present(ctx)`, `packages/renderer/src/contexts/context-presentation.ts`), so "every DSL key there" fails for view. |
| 2 | Outcome: under ~150 lines | **NOT DONE** | `wc -l packages/tend/src/context-config.ts` gives **386**. The file has 34 `if (` statements. The complaint was "oh so many ifs", and they are still next to `defineStation` (:316-365 alone has 15). |
| 3 | Outcome: validation lives elsewhere | **NOT DONE** | `CONFIG_KEYS`/`LOOP_KEYS`/`ACTION_KEYS` (:194-210), `parseEvery` (:212), `expectLoopSection` (:224), `expectActionSection` (:235), `expectActionsSection` (:280), `expectArrivalSection` (:295) and `expectSessionLifecycleSection` (:302) all sit in the same file as the type. Only the small helpers (`speakably`, `refuseUnknownKeys`, `wellFormedName`) come from `refusals.ts`. |
| 4 | AC1: the file holds `ContextSpec` + `defineContext`, every key documented in one comment each | PARTIAL | Type and function are there (`StationConfig` :148, `defineStation` :316, `defineContext` alias :382). **Keys with no field comment:** `title` (:151), `loop` (:165), `actions` (:170), `arrival` (:171), `sessionLifecycle` (:172). Its doc is on the section type at :92-100, not on the key. |
| 5 | AC1: no key is documented anywhere else | **NOT DONE** | The header of `packages/tend/src/index.ts:11-16` documents `id`, `title`, `machine`, `loop`, `actions`, `arrival` and `machine: local/ssh`. It is out of date, too: no settings, icon or inbox. Inside the file, `access` is documented twice and the two disagree: `ActionAccess` (:32-36) says "Absent preserves the narrow `station` reach", and the `access` field (:55-57) says "Absent is `context`". |
| 6 | AC2: validation and normalisation move to a sibling module; `defineContext` calls it once | **NOT DONE** | `defineStation` (:316-365) runs about 15 inline checks and then calls four `expect*Section` helpers from the same file. There is no sibling validation module. |
| 7 | AC3: `index.ts` re-exports; no caller changes | DONE | `packages/tend/src/index.ts` is 61 lines of re-exports (`export * from "./context-config"` at :60) plus the header comment from row 5. The shallow clone does not show the commit that split it out. |
| 8 | AC3: `check-types:core`, `check-deps` and the SDK tests pass | UNVERIFIED (to run) | Scripts are in `package.json:24` (`check-types:core`) and `:30` (`check-deps`). Tests are listed below. |
| 9 | AC4: frame 4:00 of the demo (ST-01) is a screenshot of that file | **NOT DONE** | There is no image under `backlog/stations/evidence/` (only `pr-270/*.png` and two transcripts). ST-01 (`backlog/stations/issues/01-pitch-and-demo.md:43`) lists "4:00 the code, one screen (ST-11)" in its demo order but does not take over the screenshot, and ST-01 is itself open. |
| 10 | Spec-review follow-up: fix the defineContext → defineStation wording | **NOT DONE** | The ticket title and body still say `defineContext`. The refusals inside `defineStation` still say "defineContext needs a configuration object" (:320), "defineContext does not know the key…" (:326) and label unknown keys with `defineContext` (:329). |
| 11 | Spec-review follow-up: flip Status to done | NOT DONE | `Status: ready-for-agent` (:4). `backlog/README.md:54` also says ready-for-agent. |

The spec review (and `prioritization-2026-09-22.md:50,348`) called this "done-or-built". That reads the file's existence as the outcome. It is not: the size, the separate validation module and the "one comment per key, nowhere else" rule are all unmet.

### Tests that prove it
- `packages/tend/src/index.test.ts` (`describe("defineContext")` :302)
- `packages/tend/src/aliases.test.ts` (`"defineContext is the same one call as defineStation"` :40)
- `packages/tend/src/settings.test.ts`
- Commands: `bun run check-types:core` and `bun run check-deps`

### Verdict: NOT CLOSABLE
Missing: rows 2, 3, 5, 6, 9 and 10. Row 1 (view) and row 4 (per-key comments) are partial.

**Summary.** The authoring DSL moved out of the old 1,988-line `index.ts` into `packages/tend/src/context-config.ts`, and `index.ts` is now a 61-line re-export barrel. That solves "search can't find it". The ticket's real goal was a file that reads in one screen, and that is not met: the file is 386 lines, and all the validation still sits beside the type. Several keys have no doc comment, while the barrel's header documents the keys a second time and is out of date. The demo screenshot does not exist, and the primary name `defineStation` is still spelled `defineContext` in its own errors.

---

## ST-19: Fix with an agent

### Items

| # | Item | Verdict | Evidence |
| --- | --- | --- | --- |
| 1 | Outcome/Design: every failing station row in Settings › Stations carries **Fix with an agent** | DONE | `packages/renderer/src/shell/SettingsPage.tsx:422-427` (`fixStation`), `:668,672,686,745,766`. `packages/kit/src/station-settings.tsx:170,201` (icon `sparkles`). Tests: `SettingsPage.test.tsx:990` "a needs-setup row's Fix press spawns the daemon's repair conversation and opens it", and `station-settings.test.tsx` "the sentence in a lost banner, with the agent and Machines hands…". Commit `415afe58`. |
| 2 | Outcome/Design: the station page's `Build failed` frame gains Fix with an agent (icon "sparkles") | PARTIAL | `packages/renderer/src/shell/ContextPage.tsx:230` adds `{ label: "Fix with an agent" }` for `reload-failing` frames, **with no `sparkles` icon**. `Shell.tsx:931-937` opens the session. Test: `ContextPage.test.tsx` "a station that cannot run lends the agent beside Retry when the page's stage carries its settings". |
| 3 | Design: the app opens the session it returns | DONE | `SettingsPage.tsx:424-425`, `Shell.tsx:934-936`. Test `SettingsPage.test.tsx:990` asserts `opened == ["w-fix-alpha"]`. |
| 4 | Design: the daemon holds one repair program (`pi()`); `agentProgram` answers the activation's when one runs, the repair program for `dir:<name>` | DONE in code, **no test** | `apps/daemon/src/contexts/context-hosting.ts:138-140` (`REPAIR_PROGRAM = pi()`), `:936-943`. No test calls `agentProgram` on a gravestone: grep over `*.test.ts` finds only stubs (`agentProgram: () => undefined`). |
| 5 | Design: `stations.repair { name }`, user only, composes the brief, spawns with `cwd` = station directory, returns `{ sessionId }` | DONE in code; **the spawn wiring has no test** | Procedure: `apps/daemon/src/transport/procedures.ts:706-712`. Wiring: `apps/daemon/src/bootstrap/daemon-sidecar.ts:555-562` (`spawnInto(brief.contextId, { conversation: { prompt: brief.brief, cwd: brief.directory } })`). `procedures.test.ts:770` and `:794` stub `stations.repair`, so the sidecar composition that actually spawns with the cwd is never exercised. Client: `shared-verbs.ts:375`, test `shared-verbs.test.ts` "repairs a station by name and answers the session id". Commit `096a3a14`. |
| 6 | Outcome: the first message holds the daemon's refusal | DONE | `context-hosting.ts:3384`. Tests `context-hosting.test.ts:5764,5790,5810`. |
| 7 | Outcome: the first message holds the **file that refused** | PARTIAL | The brief names the directory (`:3380-3382`) and, for a settings refusal, `settings.json` (`:3390`). For a build failure the entry file appears only if the daemon's sentence happens to include it. `:5790` asserts only `toContain("The daemon said: ")`. |
| 8 | Outcome: the settings schema when the refusal was a setting | DONE | `:3389-3392`. Test `:5764` "the repair brief names the refusal, the settings file and the schema". |
| 9 | Outcome/Design: the station's README (when present) | **NOT DONE** for most cases | The README line is nested inside `if (isSettingsFailure && schema !== undefined)` (`:3389-3396`), so a syntax or import failure never gets it. For a shipped station, `holdsReadme(personDirectory)` checks the **overlay**, not the shipped code, so it never finds the bundle's README. Only the settings case is tested (`:5764`). |
| 10 | Design: a session on `dir:<name>` moves to the declared id on first evaluation; the gravestone leaves | DONE | `context-hosting.ts:1693-1697` (`rehomeSessions`), `daemon-sidecar.ts:415`, `session-host.ts:1811` (`moveAllSessions`). Tests: `context-hosting.test.ts:2742` "sessions born under a gravestone come home when the directory first evaluates" (asserts that only `real-now` remains) and `session-host.test.ts:1184` "moveAll carries a gravestone's whole population…". |
| 11 | Design: a shipped station is **Customized first** and the session spawned in the copy | SUPERSEDED (ticket text out of date) | Commit `84419b70` replaced the copy with an overlay. Brian: "my version should just use the native one, accordingly configured". `repairBrief` does `mkdir(personDirectory)` (`:3372`), spawns in the overlay, and the brief names the read-only shipped code (`:3386-3388`). Test `:5835`. The ticket body and AC1 ("the copy for the shipped one") were not updated. The `ContextHost.repairBrief` doc (`:499-502`, "A shipped station refuses until it is customized") is out of date as well. |
| 12 | AC1: a directory with a syntax error spawns a repair session from the press; the brief names the sentence and the file; cwd = directory | PARTIAL | The brief is tested (`:5790`), but that fixture is a bad import (`import { nope } from "tend"`), not a syntax error. The file is not asserted, and nothing tests the spawn with its cwd (row 5). |
| 13 | AC1: a directory with a missing setting, same | PARTIAL | Brief tested (`:5764`) with the directory. The spawn with its cwd is untested. |
| 14 | AC1: a shipped station **with no settings**, same (cwd = its copy, now the overlay) | PARTIAL | `:5835` uses a shipped station whose setting has a default (`default: "me"`). It runs and has no refusal, so the needs-setup case the ticket names ("Workers… needs setup") is not the tested one. Nothing tests the spawn. |
| 15 | AC2: sessions under `dir:<name>` move on first evaluation and the gravestone leaves; a test pins it | DONE | See row 10. |
| 16 | AC3: a running station's refusal banner (settings refusal after Reload) offers the press and spawns into the station itself | DONE (in parts) | The brief answers `contextId: "alpha"` (the running id) with the "refused its settings" line: test `:5810` "the repair brief for a running station says its settings refused". The banner press is tested at kit level (`station-settings.test.tsx`) and in `ContextPage.test.tsx`. No end-to-end test. |
| 17 | AC4: no station code runs; `stations.repair` refuses an agent caller | DONE | `requireUser` at `procedures.ts:707`. Test `procedures.test.ts:794` "stations.repair is the user's alone". Reading the code, `repairBrief` uses only stored state (`activation`/`evaluated`/`refusedSettings`) and the repair program is daemon-owned. |
| 18 | Spec-review follow-up: flip Status (now `in-progress`) | NOT DONE | Line 4. |
| 19 | Spec-review follow-up: add ST-19's missing `backlog/README.md` row | NOT DONE | `grep ST-19 backlog/README.md` finds nothing. |

### Tests that prove it
- `apps/daemon/src/transport/procedures.test.ts`
- `apps/daemon/src/contexts/context-hosting.test.ts`
- `apps/daemon/src/sessions/session-host.test.ts`
- `packages/kit/src/station-settings.test.tsx`
- `packages/renderer/src/shell/SettingsPage.test.tsx`
- `packages/renderer/src/shell/ContextPage.test.tsx`
- `packages/renderer/src/client/shared-verbs.test.ts`

### Verdict: NOT CLOSABLE
Missing:
- The README is added only on settings refusals, and never for shipped stations (row 9).
- Nothing tests the actual spawn (sidecar `repair` → `spawnInto` with cwd) or `agentProgram` returning the repair program for a gravestone (rows 4, 5, 12-14).
- The "shipped station with no settings" case is untested (row 14).
- The brief is not proven to name the failing file for a build failure (row 7).
- The Build failed press has no `sparkles` icon (row 2).
- The ticket text and the `repairBrief` doc comment are still about Customize, not the overlay (row 11).
- Status and README row (rows 18-19).

**Summary.** Any station that cannot run, even one that never evaluated (`dir:<name>`), can now get an agent. Settings › Stations and the station's Build failed frame both carry "Fix with an agent". The press calls the user-only `stations.repair`, which composes a brief from what the daemon knows and spawns a `pi()` conversation in the station's directory. For a shipped station that is the person's overlay, not a copy, per Brian's later ruling. When the directory first evaluates, the repair sessions move to the declared id and the gravestone disappears, and a test pins this. The gaps are in the brief (the README appears only for settings refusals) and in test coverage of the spawn path itself.

---

## WB-02: Place shapes relative to existing shapes

### Items

| # | Item | Verdict | Evidence |
| --- | --- | --- | --- |
| 1 | AC1: `below` and `rightOf` with explicit gap/alignment against a supplied board revision; demonstrated in a representative drawing task | DONE | `examples/board-authoring/relative-placement.ts:16-42` (returns `basedOnRevision`). Tests: `relative-placement.test.ts:10` "places implementation below the plan and verification to its right without changing the board" and `:24` "aligns each side using the supplied current geometry". Also `tests/acceptance/board-authoring.test.ts:11` "copied board helpers work through authored actions and preserve editable geometry". |
| 2 | AC2: place a shape below/right of an existing shape with predictable spacing; the `boardPlace` action; #210 anchors a whole flowchart | DONE (boardPlace itself has no test) | `examples/contexts/brian/lib/board-actions.ts:94-104` (`boardPlace`), `:62-91` (`originOf`, the anchored flowchart). Test `board-actions.test.ts:40` "an anchored diagram lands under the anchor by its own extent, aligned as asked". **No test calls `boardPlace`**, including its refusal of an existing ID (:100). The acceptance test's `place` action has the same logic but is a different action. |
| 3 | AC3: a missing or invalid anchor refuses without partially changing the board (missing, ambiguous, non-box, negative gap, non-finite) | DONE | `relative-placement.ts:19-40`. Tests `relative-placement.test.ts:36` "refuses unavailable, ambiguous or non-box anchors…" and `:47` "refuses invalid spacing, bounds, revisions and overflowing coordinates without mutation". Acceptance test `:103-110` checks a 400 with the board unchanged. |
| 4 | AC4: stored data is ordinary geometry; placement stays outside the daemon | DONE | The helper imports types only (`relative-placement.ts:1`). The daemon sees only `board.patch`. README "Relative placement" (`examples/board-authoring/README.md:8-47`) says placement is one-time. |
| 5 | Availability (#210): shared at `examples/contexts/brian/lib/board-authoring/`, `boardPlace` published by Workers and PRs | DONE | The copy is byte-identical (checked with `cmp`, and pinned by `copies.test.ts` "%s is byte-identical to the published helper"). `examples/contexts/brian/contexts/workers/context.ts:377` and `prs/context.ts:230` spread `...boardActions`. |
| 6 | Availability: "Completion evidence is the try-it step: a new conversation in either context, asked to add a box beside an existing one" | **NOT DONE** (no record) | There is no `backlog/whiteboard/evidence/` directory, and neither the ticket nor any other backlog file records that the try-it was run. |
| 7 | Open questions: never rearrange unrelated shapes; no SDK verb or daemon layout policy; expose through a context action | DONE | Acceptance test `:77-78` checks that plan and note are unchanged. `boardPlace` is a context action with no SDK verb. |
| 8 | Closing pass: flip Status, move the README row to done | NOT DONE | `Status: built — evidence below`. `backlog/README.md:296`. |

### Tests that prove it
- `examples/board-authoring/relative-placement.test.ts`
- `examples/contexts/brian/lib/board-actions.test.ts`
- `examples/contexts/brian/lib/board-authoring/copies.test.ts`
- `tests/acceptance/board-authoring.test.ts` (**only runs with `TEND_ACCEPTANCE=1`**; otherwise it is `test.skip`)

### Verdict: NOT CLOSABLE (only row 6 is missing)
The code is complete. The completion evidence the ticket itself names (the try-it in Workers or PRs) was never recorded. Brian can run it, or accept the acceptance test in its place. Adding a `boardPlace` test would be worthwhile but is not required by an acceptance criterion.

**Summary.** A pure helper, `relativePlacement`, turns "below" or "rightOf" an existing rect, ellipse or diamond, with an explicit gap and alignment, into plain x/y/w/h against a given board revision. It refuses missing, ambiguous or non-box anchors and bad numbers before any patch. Workers and PRs agents use it through the `boardPlace` action, and #210 applies the same rule to anchor a whole flowchart. Nothing is stored as a constraint, and the daemon only ever sees `board.patch`.

---

## WB-03: Convert Mermaid diagrams into editable shapes

### Items

| # | Item | Verdict | Evidence |
| --- | --- | --- | --- |
| 1 | AC1: the documented flowchart subset (labeled nodes, directed edges, branches, cycles), with conversion and later native edits demonstrated | DONE | `examples/board-authoring/mermaid-flowchart.ts:295` (`parseFlowchart`), `:310` (`mermaidFlowchart`). Documented in `examples/board-authoring/README.md:49-…`. Tests: `mermaid-flowchart.test.ts:22` "converts labeled branches and a cycle to editable native nodes and bound arrows", `:95` "keeps a self-cycle visible…" and `:114` "the existing pure board patcher inserts and independently edits the converted drawing". Acceptance test `board-authoring.test.ts:79-102`. |
| 2 | AC2: labels, relationships and placement survive as independently editable native shapes | DONE | Acceptance test `:96-102` edits `review:0:node:A` and `review:0:edge:0` with plain `set` ops. Unit test `:114`. |
| 3 | AC3: unsupported or invalid input refuses clearly without altering the board (edge chains, subgraphs, styles, duplicate edges, ID collisions, oversize, partial reads, script/click) | DONE | Tests `mermaid-flowchart.test.ts:71` "refuses unsupported or incomplete diagrams without altering the destination" (click, style, chain, subgraph, `-.->`, comments, `<script>`), `:84` "refuses ID collisions, partial board reads and oversized diagrams…", `:104` "refuses overlapping duplicate edges…" and `:202` "…one bad diagram refuses them all". Acceptance test `:105-109` covers click and the namespace collision, with a 400 and the board unchanged. |
| 4 | AC4: conversion and layout run outside the daemon; core stores geometry only | DONE | The helper is pure and imports types only. `boardFlowchart` (`board-actions.ts:106-118`) calls `tend.board.patch` once. |
| 5 | Availability (#210): shared copy; `boardFlowchart`/`boardPlace` in Workers and PRs; several diagrams per source as one refusable patch; anchored placement | DONE | `copies.test.ts`, `workers/context.ts:377`, `prs/context.ts:230`. Tests `mermaid-flowchart.test.ts:135` "several diagrams in one source become separate blocks in one refusable patch" and `board-actions.test.ts:72` "several diagrams in one anchored call are one patch…" and `:40`. |
| 6 | Availability: "Completion evidence is the try-it step: a new conversation … asked for a diagram, writes flowchart source and inserts it as native shapes" | **NOT DONE** (no record) | Nothing recorded, and no `backlog/whiteboard/evidence/` exists. |
| 7 | Open questions: the caller selects a new or existing board; insertion keeps unrelated content; no Mermaid SDK verb; other families only through separately demonstrated mappings | DONE | `readDestination` (`board-actions.ts:47-60`) takes an explicit `board`, and an absent board starts at revision 0. Acceptance test `:83` checks every pre-existing shape is still present. `sequenceDiagram` refuses (`:71`). No SDK verb. |
| 8 | Closing pass: Status and README row | NOT DONE | `Status: built — evidence below`, `backlog/README.md:297`. |

### Tests that prove it
- `examples/board-authoring/mermaid-flowchart.test.ts`
- `examples/contexts/brian/lib/board-actions.test.ts`
- `examples/contexts/brian/lib/board-authoring/copies.test.ts`
- `tests/acceptance/board-authoring.test.ts` (requires `TEND_ACCEPTANCE=1`)

### Verdict: NOT CLOSABLE (only row 6 is missing)
Same situation as WB-02: the code is complete, and the try-it completion evidence the ticket names is not recorded.

**Summary.** `mermaidFlowchart` turns a documented subset of Mermaid flowcharts (TD/LR headers; rect, diamond and ellipse nodes; labeled directed edges; branches, cycles and self-cycles; several diagrams per source) into one additions-only `board.patch` of ordinary shapes with namespaced IDs. Unsupported syntax, collisions, partial reads and anything over the bounds refuse before any patch. Workers and PRs agents reach it as `boardFlowchart`, placed at an origin or against an anchor. The shapes it produces are edited like any others, without going back to the source.

---

## WB-06: Editing a drawing through Mermaid

### Items

| # | Item | Verdict | Evidence |
| --- | --- | --- | --- |
| 1 | Outcome: `flowchart-revision.ts` adds two pure helpers, copied into `brian/lib/board-authoring/` | DONE | `examples/board-authoring/flowchart-revision.ts:110` (`flowchartSource`), `:231` (`reviseFlowchart`). The copy is byte-identical (`cmp`, `copies.test.ts`). Commit `bb321d70` (#226). |
| 2 | Outcome: `board-actions.ts` publishes them to Workers and PRs | DONE | `board-actions.ts:120-128` (`boardFlowchartSource`), `:129-140` (`boardFlowchartRevise`), spread in `workers/context.ts:377` and `prs/context.ts:230`. |
| 3 | `flowchartSource`: nodes first, then edges, one header per diagram, direction from the way most arrows run; `unsaid` lists colour, link and hand route | DONE | `flowchart-revision.ts:110-130`. Tests `flowchart-revision.test.ts:36` "the drawing reads back as source, nodes before edges, with what the source cannot say beside it" and `:126` "direction is read from the drawing, so a diagram dragged sideways reads back as LR". |
| 4 | The lens refuses a label it cannot spell, a foreign shape under the namespace, an arrow not joining two of its nodes, and an empty namespace, naming the shape and pointing at `board.patch` | DONE | Test `:137` "the lens refuses to guess: labels it cannot spell, shapes it did not draw, and an empty namespace" covers all four. |
| 5 | `reviseFlowchart`: the smallest patch keyed on node ID and directed pair; what stays keeps position, size, colour, link and route; a changed label or kind is `replace` in place | DONE | Tests `:58` "what stays keeps its hand edits; what changes is replaced in place; what is new lands beside what stays" and `board-actions.test.ts:118` "a revision patches only the difference and keeps the colour of the node it relabels". |
| 6 | Dropped items removed, arrows before nodes | DONE | Test `:91` "what the source drops is removed, arrows before nodes, and the removal is counted". |
| 7 | A new node lands where a fresh layout puts it, shifted by the median offset | DONE | Test `:81` "a new node lands where the layout puts it relative to the nodes that stayed, not at the origin". |
| 8 | A diagram the source gains lands below everything; one it loses is removed whole | DONE | Test `:101`. |
| 9 | An unchanged source gives an empty patch with `unchanged: true` | DONE | Test `:50` "source that says the same thing is an empty patch". Action: `board-actions.ts:136`, test `board-actions.test.ts:109`. |
| 10 | Answers: the pair is named in the catalogue in **both skills** without ranking; the skill says in one line that a renamed ID is a removal plus an addition | DONE | `packages/tend/src/agent-guidance.ts:97-100` (bundled `tend-board`). `examples/contexts/brian/contexts/workers/board-guidance.ts:69,137-142` (the rename line is :141-142). Test `apps/daemon/src/agents/source.test.ts:287` "is written beside the extension, named by the shim, and names the board's contract" (asserts both names at :327-328 and `not.toContain("the only way to change a drawing")` at :350). |
| 11 | Acceptance evidence: the four listed test files exist and cover what the ticket says | DONE | All four exist. The named cases were matched in rows 3-10. Self-cycle around a moved node: `:117`. |
| 12 | Left open 1: direction is inferred, not stored | Behaviour as designed; tested | Test `:126`. The only rationale is the ticket's own "honest reading" line; there is no Brian ruling. |
| 13 | Left open 2: collision-aware placement of new nodes is still open | **Out of date: now DONE** | `flowchart-revision.ts:178-193,256` (`vacantExtent` over `occupied`), `mermaid-flowchart.ts:151`, README "Collision-aware placement" (`examples/board-authoring/README.md:186`). Tests `flowchart-revision.test.ts:156` "new nodes avoid hand-moved survivors, other diagrams and foreign boxes without moving them" and `mermaid-flowchart.test.ts:217` "insertion avoids existing boxes and earlier blocks". The shallow clone does not show the landing commit. |
| 14 | Left open 3: reordering diagrams in a multi-diagram source reads as removals plus additions (no re-indexing) | **OPEN, no home** | No ticket carries it: grepping `backlog/` for reorder/re-index finds only this file. WB-07 covers other helper debts, not this. There is no Brian acceptance. |
| 15 | Closing pass: `backlog/README.md` row still says needs-triage | NOT DONE | `backlog/README.md:300`. |

### Tests that prove it
- `examples/board-authoring/flowchart-revision.test.ts`
- `examples/board-authoring/mermaid-flowchart.test.ts` (the shared layout and `vacantExtent`)
- `examples/contexts/brian/lib/board-actions.test.ts`
- `examples/contexts/brian/lib/board-authoring/copies.test.ts`
- `apps/daemon/src/agents/source.test.ts`

### Verdict: NOT CLOSABLE (only row 14 is missing)
Every deliverable is in place and tested. The one open item: Brian needs to accept the multi-diagram reordering limitation as designed, or it needs a ticket. The "Left open" text should also drop collision-aware placement, which is now done. The README row is bookkeeping.

**Summary.** Mermaid is now a two-way lens on a drawing, and no source is stored anywhere. `boardFlowchartSource` reads the shapes under a namespace back as flowchart source, together with the facts Mermaid cannot express (colours, links, hand-routed arrows). `boardFlowchartRevise` takes the whole new source and patches only the difference, keyed on node ID and directed pair, so hand-moved positions, colours and routes survive a relabel. The reader refuses anything it cannot spell honestly and points to `board.patch`. Both skills list the pair next to the other drawing tools without ranking them.

---

## LD-03: Make the relay a chosen host

### Items

| # | Item | Verdict | Evidence |
| --- | --- | --- | --- |
| 1 | AC1: a host catalogue in `apps/relay/` naming Cloudflare Worker, Bun on Fly or any container, and Bun local, with one deploy command each | DONE | `apps/relay/README.md:58-71` ("Choose a host" table). Commands: `bunx wrangler deploy` / `bun run deploy:worker` (`apps/relay/package.json`), `fly deploy --config apps/relay/fly.toml --dockerfile apps/relay/Dockerfile`, and `apps/relay/run-local.sh` / `bun run relay:local` (root `package.json:32`). |
| 2 | AC1: all passing `relay-suite.ts` | DONE (with caveats) | `relay.test.ts:2713` `runRelaySuite("bun", …)` covers the Bun program behind Fly and local. `worker.test.ts:30` `runRelaySuite("cloudflare worker", …)` and `worker-fenced.test.ts:23` skip explicitly when Wrangler is missing (`worker.test.ts:4`). `run-local.sh` has no test, but `machine-enrollment.test.ts:160` starts the Bun entry with `TEND_RELAY_BIND`. |
| 3 | AC1: the README lists them as a choice, not a recipe | DONE | `apps/relay/README.md:60-65`. Root `README.md:262-267`. |
| 4 | AC2: Settings › Connections verifies a pasted relay URL (hello round trip, version, doors) and reports the result | DONE | Relay hello: `apps/relay/relay-core.ts:749-767` (`version`, `doors`). Daemon read: `apps/daemon/src/phone/relay-link.ts:57-72` (`relayFactsOf`), `:518-519`. UI: `packages/renderer/src/shell/PhoneSettings.tsx:146-151` (facts line), `:88-98` (connected/connecting/failed state), section `aria-label="Connections"` `:285`. Tests: `home-link.test.ts:101` "link-up carries what the relay said it was, and the daemon logs it once", `:127` "an older relay that says neither build nor doors…", `:257` "a relay that never greets fails the hop…", `PhoneSettings.test.tsx:213` "the relay is one field…", and `:232` "the connected relay's build and doors stand in the link line…". The suite checks the hello: `relay-suite.ts:121` "the hello names the relay's build and the doors it offers". |
| 5 | AC2: the daemon logs the relay in use at boot (CS-01) | DONE | `relay-link.ts:77-78` (`relayLinkUpLine`) is logged at `:413`. Tests `home-link.test.ts:101` and `:311` "every successful redial logs its own line…". |
| 6 | AC3: the local Bun host runs with one command on a home or LAN machine and documents the Tailscale case | DONE | `apps/relay/run-local.sh`, `apps/relay/README.md:172-200` (Tailscale bullet `:184`). Bind and public URL: `relay-program.ts:32-40`. |
| 7 | AC4: a privacy note in `README.md` and `apps/relay/README.md` that the relay reads no door and what Workers observability retains | DONE | `README.md:269-274`. `apps/relay/README.md:78-92`. `wrangler.toml:21-22` (`[observability] enabled = true`). |
| 8 | Problem: state that the Worker keeps every home's socket in one Durable Object | DONE | `apps/relay/README.md:96`. |
| 9 | AC5: decide the default's account for launch (Brian's until CD, then Tend-owned) **and record it here** | **NOT DONE** | The ticket file records no decision. `apps/relay/README.md:73` only asserts "the Worker on the Tend account" (`DEFAULT_RELAY_URL = "wss://tend-relay.tend-relay.workers.dev/hosts"`, `relay-link.ts:19`). There is no Brian ruling, and the code cannot show whether the `tend-relay` Cloudflare account is Brian's or Tend-owned. `launch-priorities.md:57` still says "The default relay is Brian's account". |
| 10 | AC5: the Worker expires unauthenticated sockets before launch | DONE | `apps/relay/worker-auth-deadline.ts`, README `:20-31`. Tests `worker-auth-deadline.test.ts` (e.g. "a phase and deadline round-trip and are claimed as pending"). Suite grace via `TEND_RELAY_AUTH_GRACE_MS` (`worker.ts:44,81-83`, `worker.test.ts:25`). |
| 11 | AC5: "one Durable Object per home is a Later ticket" | **NOT DONE** | No such ticket exists: grepping `backlog/` for "Durable Object per home" finds only this file. |
| 12 | Comment 2026-09-16: build stamp `<version>+<commit>` via the Dockerfile build arg and `wrangler deploy --var` | DONE | `apps/relay/Dockerfile:3-5`, `apps/relay/package.json` `deploy:worker`, `worker.ts:39-41,80`, `relay-core.ts:51-56`. |
| 13 | Comment: `doors` names `machine` only where fences and enrollment are both set; `RELAY_DOORS` is protocol vocabulary | DONE | `packages/protocol/src/relay-routes.ts:13-14`, `relay-core.ts:754`. The suite opens named doors and knocks on unnamed ones: `relay-suite.ts:159`. |
| 14 | Closing pass: Status (`ready-for-agent`) and README rows | NOT DONE | Line 4. `backlog/README.md:99`, `backlog/launch-decoupling/spec.md:23`. |

### Tests that prove it
- `apps/relay/relay.test.ts`
- `apps/relay/worker.test.ts` and `apps/relay/worker-fenced.test.ts` (need Wrangler, otherwise they skip explicitly)
- `apps/relay/worker-auth-deadline.test.ts`
- `apps/relay/machine-enrollment.test.ts`
- `apps/relay/deployment.test.ts`
- `apps/daemon/src/phone/home-link.test.ts`
- `packages/renderer/src/shell/PhoneSettings.test.tsx`
- `packages/protocol/src/phone-gateway-wire.test.ts`

### Verdict: NOT CLOSABLE
Missing:
- **Row 9:** Brian's decision on the default account, written into the ticket. The README asserts "Tend account", but nothing in the backlog decides it, and `launch-priorities.md` still says it is Brian's.
- **Row 11:** the promised Later ticket for one Durable Object per home.

Everything built is present and tested.

**Summary.** The relay is now a host you choose. `apps/relay/README.md` offers three shipped hosts (Cloudflare Worker, Bun on Fly or any container, Bun on your own machine including LAN and Tailscale), each with one deploy command. All of them run the same `relay-suite.ts`. A relay's hello now reports its build stamp and the doors it offers. The daemon shows these in Settings › Connections and logs them once at link-up. Both READMEs carry the privacy note: the relay reads no door, and Workers observability keeps a metadata log. Still open are the recorded decision on whose account the default runs on, and the promised Later ticket.

## Closing proof — WC-01, WC-05, WC-07, WC-08, WC-12, UX-09

Tree: `/home/user/tend` at `3dc46c2a` (main `930caad6` + backlog docs). The clone is **shallow** (it starts at `37d0d5fe`), so `git merge-base --is-ancestor` cannot prove that the older feature commits are ancestors of HEAD. The cited shas exist on `origin/*` branches (`git for-each-ref --contains`). Every "DONE" below was checked against the code in the working tree, not just the commit message. No files were edited and no tests were run.

| Ticket | Verdict | What is missing |
| --- | --- | --- |
| WC-01 | **CLOSABLE** (as wontfix/excluded) | nothing. WC-04 still carries the mail-versus-chat clarification. |
| WC-05 | **NOT CLOSABLE** | AC5: the WC-05 change was not landed through the replacement flow by a Worker, and no evidence is recorded in the ticket. Outcome: no `ready` state word on the row. Minor: the ticket never says why Shape 1 was chosen. |
| WC-07 | **NOT CLOSABLE** | Outcome 3 is only partly met: the WC-05 draft itself never landed from the devbox, and the landing Worker never received its receipt (that part moved to WC-11). The `register-owner` burst lead has no home. Minor: no test pins the 16 KB-cap drop. |
| WC-08 | **NOT CLOSABLE** | AC4 (`tend-replacement-review` commits with the entry's subject and body, same digests) is not done in this repo and no other ticket carries it. Outcome 3: the Worker's `contextSource` action drops `latestChange`. The known gap (a remote replacement's own entry reaches the devbox only on the next sync) has no home. |
| WC-12 | **NOT CLOSABLE until one note moves** | All behavior is done. AC4 (the daemon authoring an action-made handle send as the agent) is a follow-up that lives only in this file, so deleting the file loses it. File it elsewhere first. |
| UX-09 | **NOT CLOSABLE** | Code and tests are done. Missing: Fable authorship and the Fable visual-fidelity sign-off (commits are authored "Claude" with no model trailer), an iPad pass (only 1440 and 390 were captured), and committed visual evidence (no `backlog/ui-ux-audit-2026-09-04/evidence/`). |

---

## WC-01 — Assess mailbox capacity for long-lived coordinators

### Brian's recorded exclusion (quoted)

- `backlog/sweep.md:80` (product decisions table): *"| Mail | Agent-to-agent coordination. Make this distinction clearer in the shipped experience/docs; mailbox-capacity changes are excluded from this delivery. | WC-01, WC-04 |"*
- `backlog/decisions.md:17`: *"Proceed through all 53 retained tickets; AG-01 and WC-01 remain excluded."*
- `backlog/workers-collaboration/spec.md:12-13`: *"Mailbox capacity/draining is excluded from this delivery. The historical capacity note below records the existing contract only."* Also line 17: *"this is a design limit, not a newly reproduced bug."*
- `backlog/launch-priorities.md:86`: *"AG-01 and WC-01 are excluded from this delivery."*
- `backlog/README.md:24`: *"AG-01 (non-Pi support) and WC-01 (mailbox capacity) are excluded by Brian."*
- The ticket's own body: *"Brian clarified that mail is agent-to-agent coordination and does not expect capacity to be a concern. Exclude capacity, drain and archival work from this delivery. Preserve current bounded behavior."*
- `backlog/research/2026-09-05-*.md` headers: *"…no non-Pi or mail-capacity work…"*

### Is anything in it still wanted elsewhere?

- **Yes, one part: the mail versus human conversation clarification.** WC-04 (`issues/04-agent-mail-and-human-chat.md`, Status `ready-for-agent`) carries it, and the ticket text names WC-04 as its home.
- The research note's optional *"explicit recipient-owned acknowledge-through-revision operation if Brian wants reusable long-lived mailboxes"* (`research/2026-09-05-runtime.md:196-205`) is conditional on Brian asking for it. He did not, so nothing is owed.
- Nothing else about capacity, draining or archival is wanted.

### Items

| # | Item | Verdict | Evidence |
| --- | --- | --- | --- |
| 1 | Record an observed capacity problem, or establish that none has been reported | N-A (excluded) | Brian's exclusion above. The spec says it is *"a design limit, not a newly reproduced bug"*. |
| 2 | Describe message volume, session lifetime and behavior at the ceiling | N-A (excluded). The ceiling behavior itself is established. | `research/2026-09-05-runtime.md:181`: *"current ceiling behavior is directly established. Reads do not free capacity; archived mail remains readable; kill deletes it; no drain verb exists."* |
| 3 | Record a decision: keep current behavior, or propose a bounded change | DONE (decision = keep current behavior) | sweep.md:80, decisions.md:17. Code still holds the bound: `apps/daemon/src/sessions/session-mail.ts:46-47` (`MAIL_MAX_MESSAGES = 1_000`, `MAIL_MAX_BYTES = 1024*1024`), refusal at `:141-151`. |
| 4 | Create implementation work only if a change is accepted | N-A | No change was accepted, so no work is owed. |
| 5 | Open question: clarify mail versus human conversation | MOVED → WC-04 | `issues/04-agent-mail-and-human-chat.md` |
| 6 | Spec-review proposed AC: check the four boxes against the exclusion and close as wontfix, citing spec.md and decisions.md/launch-priorities.md | DONE by this proof | The citations above. |

**Test files** (they confirm the bounded behavior is preserved): `apps/daemon/src/sessions/session-mail.test.ts` ("a full mailbox refuses further speech rather than dropping it").

**Verdict: CLOSABLE (wontfix/excluded).**

**Summary.** WC-01 delivered a decision, not code. Brian excluded mailbox capacity, draining and archival from this delivery (sweep.md, decisions.md D-list, the workers spec) and asked that the current bounded behavior stay. That behavior is still in the daemon: 1,000 messages or 1 MiB, then a spoken refusal with no silent dropping. The only related want, making mail versus human chat clear, lives in WC-04.

---

## WC-05 — A Worker's PR is self-reviewed before it is undrafted

Implementation lives in `examples/contexts/brian/contexts/prs/`: Shape 1, a `self-review` lane in PRs.

- Built by `5e355683`/`a0d856c6` (the Worker hands over a draft), `30d3d50c`/`085beefa` (snapshot with the self-review route) and `655555b1`/`bfec3fdc`.
- Refined on main by `87802df7` (#286, the self-review is 100% internal) and `930caad6` (#288, it goes back to the author on its own).

### Items

| # | Item | Verdict | Evidence |
| --- | --- | --- | --- |
| 1 | Shape: the first ticket picks one of the two shapes **and says why** | PARTIAL | Shape 1 was picked (ticket comment 2026-09-17; `lanes.ts:127` `selfReviewLane`). No reason is recorded anywhere. |
| 2 | AC1: a draft handed to PRs is not undrafted until a review session that is not its author files `reviewed` with `land: true` **at the current head** | DONE | `lanes.ts:75-83` (`inTend.land` calls `setDraft(false)` only if `pr.gh.isDraft && review.head === pr.gh.head`); `lanes.ts:131` rules; `rules.ts:52-58`. Tests in `prs/ticks.test.ts`: `:848` "a reviewer that never saw the author's reasoning starts on a session of its own…" (`checkout` ≠ author's, `draftsFlipped` = []); `:905` "the author's push restarts the review at the new head… only a review landing there marks the PR ready"; `:935` "a review landing at an older head posts nothing and never marks the draft ready". Worker side: `workers/context.ts:380,404`, pinned by `workers/tend.context.test.ts:264` (opened as a draft, never `gh pr ready`). |
| 3 | AC2a: blocking findings reach the authoring Worker as mail naming the PR and the head | DONE | `store.ts:105-110` `afterSettle` → `deliverReview`; `briefs.ts:84-90` `reviewForAuthor` ("Self-review of PR #N at head abc1234 held…"). Tests: `ticks.test.ts:889`; `:998` (no authoring worker → a fixer starts, briefed with the review). |
| 4 | AC2b: a new head restarts the review | DONE | `rules.ts:53-58` (`isNotSelfReviewedAtHead`, `hasNoDraftAtHead`); `lanes.ts:124` `rereviewBrief`. Test: `ticks.test.ts:905`. |
| 5 | AC2c: the row says `self-review` while the review runs and `fixing` while the author works | DONE | `view.ts:160,234`. Tests: `ticks.test.ts:848,889,905`. |
| 6 | Outcome: the row also shows `ready` | PARTIAL | After the landing the row returns to the ordinary `yours` plate (`ticks.test.ts:931`). No `ready` state word is shown. The desk keeps the landed review as "Self-review · approve" (`desk.tsx:130-140`). |
| 7 | AC3a: Brian can read each self-review on the PR's desk | DONE (the latest review) | `desk.tsx:130-160` `DraftCard` over `row.reviewOnDesk` (a held draft, or the `kept` landing): `memory.ts:28`, `lanes/store.ts` (`Memory.kept`). Tests: `tend.view.test.tsx:763` "a self-review on a PR of mine offers Send to worker instead of Post"; `ticks.test.ts:980` (the landing is kept on the desk). Earlier reviews are only in the ledger (`ledger/prs.jsonl`), not on the desk. |
| 8 | AC3b: …and post one himself | N-A (Brian's ruling) | The ruling of 2026-09-22 in `87802df7`, repeated in `prs/README.md:119-120`: *"a self-review never reaches GitHub but for the undraft"*. Post is refused: `store.ts:172`, test `ticks.test.ts:968`. It was replaced by **Send to worker** (`tend.view.test.tsx:763`, `ticks.test.ts:980`). |
| 9 | AC4: the reviewer's model and effort are the parent's to set (decision J) | DONE | `lanes.ts:79` (`launch: settings.selfReview.{model,thinkingLevel}`); `lib/prs-settings.ts:9,26` (`PRS_SELF_REVIEW_MODEL`/`_THINKING_LEVEL`); `prs/README.md:309-311`. Test: `ticks.test.ts:848` (`model: "acme/reviewer", thinkingLevel: "high"`). Decision J's text is not in the repo; I could not quote it. |
| 10 | AC5: **the change** is made through the replacement flow (`contextSource` → edit → `replaceContext` → Brian's press → `landReplacement`) by a Worker, as the flow's first live use, **recorded as evidence here** | NOT DONE (for this change) | The WC-05 run (2026-09-17, ask `b6b9c930`) was refused at `landReplacement` (WC-07). The ticket says *"The landing goes through the owner's checkout"*. The first devbox landing (2026-09-19, WC-07 log) was a different change (the Workers README, `publication-878ed16f`), and its Worker never heard the receipt: WC-11 is open, and WC-07 itself says the criterion *"is met once the Worker hears the receipt"*. Nothing about it is recorded in WC-05. |
| 11 | Open question: the layout change is a prerequisite | N-A (satisfied) | Replacements were staged and landed afterwards (WC-07 log). |
| 12 | Open question: do nits block the undraft? | DONE (resolved by the landing judgment) | `briefs.ts:12` `SELF_REVIEW_LANDING` plus `lib/landing-judgment.ts` ("Land by default. Hold when…"): the reviewer's own land/hold decides. |
| 13 | Comment: the failing assertion `row(tend, 9)` expecting `isDraft: false` | DONE (gone) | No such assertion remains in `ticks.test.ts`. `draftsFlipped` pins the undraft. |
| 14 | Comment gaps WC-06 and WC-07 | MOVED → WC-06, WC-07 | Separate ticket files. |

**Test files**
- `examples/contexts/brian/contexts/prs/ticks.test.ts`
- `examples/contexts/brian/contexts/prs/tend.view.test.tsx`
- `examples/contexts/brian/contexts/prs/briefs.test.ts`
- `examples/contexts/brian/contexts/prs/sync-behavior.test.ts`
- `examples/contexts/brian/contexts/workers/tend.context.test.ts`

**Verdict: NOT CLOSABLE.** Two things are missing:
- AC5: the WC-05 change was landed from the owner's checkout, not by a Worker through `landReplacement`, and no evidence is recorded in this file. The later devbox landing was a different change, and its Worker never got the receipt (WC-11).
- Row 6: the row never shows a `ready` state.

Row 1 (the reason for choosing Shape 1) is cosmetic. Brian can close the ticket if he accepts either of these as meeting AC5:
- the 2026-09-19 Workers landing, with the receipt half moved to WC-11, or
- the owner-side landing as a waiver.

**Summary.** A Worker now opens its PR as a draft and hands it to PRs, which never undrafts it itself. A separate reviewer session reviews the draft entirely inside Tend, on the model and thinking level set in PRs' settings. Only a clean landing at the current head marks the PR ready. A held review goes straight back to the authoring Worker, or to a fixer started for it if no Worker wrote the PR, and a new push restarts the review. Brian reads the review on the desk and can send it to a worker. Posting a self-review to GitHub was ruled out on 2026-09-22.

---

## WC-07 — A hosted Worker's `landReplacement` is refused by the publication authority

### Items

| # | Item | Verdict | Evidence |
| --- | --- | --- | --- |
| 1 | Outcome 1: every `refused()` in the authority and relay names the check it failed, at least in the refusing daemon's log | DONE | `machines/remote-source-publication-authority.ts:18` `refused = (check: string)` builds *"The source publication authority was refused: ${check}."*. The argument is required, and `grep 'refused()'` finds none. 149 named sites in the authority and 7 in the relay (`remote-source-publication-relay.ts:80-141,219-280`). The origin logs a refused load at `remote-source-publication-relay.ts:303,308`. Tests: `machines/wc05-repro.test.ts:114` "a load from a context this host has not activated is refused with the check named, in the daemon log too" and `:87` (the `no received grant for workers@…` sentence). Commits `4fa51c19`/`72722119`. |
| 2 | Outcome 2a: reproduce the live case against dev-brian's real ledgers, replayed in-process | PARTIAL (a different method was used) | The mechanism was reproduced in-process with the real generation value (`wc05-repro.test.ts:18` `ownerGeneration = "1955758345671806542"`) but synthetic ledgers. The real ledgers were not replayed. The fix was then confirmed live on alpha.39 ("first past the authority", ticket comment 2026-09-18). |
| 3 | Outcome 2b: fix it | DONE | `remote-hosting.ts:102,1315` `publishedGeneration`; `remote-source-publication-relay.ts:224-253,315-317` (`wirePublishedGeneration`; the caller no longer supplies a generation); wired at `bootstrap/daemon-sidecar.ts:461`. Commits `ac0c2bf2`/`17b9700e`. |
| 4 | Outcome 2c: a test pins a hosted Worker's `contexts.load` end to end (peer daemon, provisioned activation, origin admit, relay settle) | DONE | `apps/daemon/src/machines/wc05-repro.test.ts:87` "a hosted context's contexts.load is admitted under the generation the owner issued, though the hosting's own version fingerprint differs from it" (the owner's relay settles and the load returns the receipt). |
| 5 | Outcome 3: **the WC-05 draft** lands through `landReplacement` from the devbox | PARTIAL | The WC-05 draft itself was landed from the owner's machine (the Evidence section). A devbox Worker landing did succeed on 2026-09-19 01:35Z (a Workers README change, `publication-878ed16f`, ai-sharing `52f7b1bf8`). That Worker's `landReplacement` never returned: the receipt was lost across the restart. **The receipt half moved to WC-11** (`issues/11-tool-call-lost-across-restart.md`, which says "the Worker just never heard it"). |
| 6 | Comment (alpha.40): owner directories compared by real path (`isSameDirectory`), pinned by a test with a symlinked contexts root | DONE | `contexts/context-hosting.ts:189-193,2943,3544`. Test: `contexts/context-source-generation.test.ts:989` "replacement preflight knows a remote owner by the directory, not its spelling…". Commits `f03aed01`/`24b8ccbb`. |
| 7 | Comment (alpha.40): the `@ui/*` alias import moved inside `contexts/workers/` | N-A in this repo (a setup change in ai-sharing) | The daemon half is row 8. |
| 8 | Comment (alpha.41): a tree that does not compile is a terminal `invalid-source` refusal, not "pending" forever | DONE | Test: `contexts/context-load.test.ts:647` "a tree that reaches outside itself is refused, not left pending…" (code `invalid-source`, "The source does not build: …"). Commits `dc9d64a3`/`b808ae25`. |
| 9 | Comment (alpha.41): one pending publication no longer blocks the rest of the relay's list | DONE | `remote-source-publication-relay.ts:133`. Test: `machines/remote-source-publication-relay.test.ts:88` "one publication the owner still has pending does not hold the rest of the peer's list…". |
| 10 | Comment (alpha.42): the settlement decoder accepts the receipt's change entry, and the relay drops it only over the 16 KB cap | DONE for the decoder. The cap-drop is **not tested**. | Decoder: `remote-source-publication-protocol.ts:143`, test `remote-source-publication-protocol.test.ts:113` "a completed receipt carries the change entry the owner wrote, whole…". Drop: `remote-source-publication-relay.ts:28-33` `withinSettlementBytes`, used at `:138`. No test references it. Commits `a279efb4`/`2ffcb97a`. |
| 11 | Comment: the `register-owner` bursts in the Mac log are *"a separate transport lead this fix does not touch"* | NOT DONE at this 2026-09-23 pass; now filed as [WC-17](workers-collaboration/issues/17-register-owner-bursts.md) | Hosted-transfer CS-16 mentions `register-owner` unreachable at 19:54 as background only. The later WC-17 ticket carries this lead. |
| 12 | Comment: a build failure is reported as pending; the Worker sees only "pending" | DONE | Same as row 8. |

**Test files**
- `apps/daemon/src/machines/wc05-repro.test.ts`
- `apps/daemon/src/machines/remote-source-publication-relay.test.ts`
- `apps/daemon/src/machines/remote-source-publication-protocol.test.ts`
- `apps/daemon/src/machines/remote-source-publication-authority.test.ts`
- `apps/daemon/src/contexts/context-source-generation.test.ts`
- `apps/daemon/src/contexts/context-load.test.ts`

**Verdict: NOT CLOSABLE.** Missing:
- Outcome 3 as written: the WC-05 draft never landed from the devbox, and no devbox landing has yet returned its receipt to the Worker (that part is carried by WC-11).
- The `register-owner` transport lead had no ticket at this pass; it is now [WC-17](workers-collaboration/issues/17-register-owner-bursts.md).
- Minor: the literal replay of the real ledgers was not done, and no test pins the 16 KB cap-drop.

If Brian accepts the 2026-09-19 Workers landing as the proof of Outcome 3, with the receipt moved to WC-11, the `register-owner` lead was later filed as [WC-17](workers-collaboration/issues/17-register-owner-bursts.md).

**Summary.** A hosted Worker's `landReplacement` was refused because the host looked up its grant under its own fingerprint, which hashes physical paths and so can never match the owner's. The host now resolves the owner-issued generation, and every authority or relay refusal names its check, in the daemon log too. Three more defects turned up on the way and were fixed:
- a symlinked spelling of the owner directory was read as a different owner (alpha.40);
- an unbuildable tree was left pending forever and blocked the queue (alpha.41);
- the settlement protocol refused the new change entry (alpha.42).

A devbox Worker's change then landed end to end on 2026-09-19, but that Worker never heard its receipt (WC-11).

---

## WC-08 — Every in-place context change carries a commit message and leaves a git-styled record

The SDK names were later renamed `contexts.*` → `stations.*` (`stations.history`, `StationChange`, `StationChangeMessage`). Commits: `ee707f50`/`a8c52e42`, then the post-merge review commits `7d8ea689`, `a56261df`.

### Items

| # | Item | Verdict | Evidence |
| --- | --- | --- | --- |
| 1 | AC1a: `replaceContext` without a message, or with an empty subject, is refused with the reason | DONE | Userland: `workers/replacement/context-replacement.ts:83-90` (`message` is required in the schema), `:109-116` `commitMessageOf`. Test: `workers/replacement/context-replacement.test.ts:45` (empty, 73-char and two-line subjects refused; line 81-83 of the file). Daemon/SDK: `packages/tend/src/catalogue.ts:738-743`. Test: `packages/tend/src/index.test.ts:44` "a replace demands a commit subject of at most 72 characters; a create refuses a change message". Test: `context-load.test.ts:343` (a load without `change` is rejected, `/change message/`). |
| 2 | AC1b: a valid message shows the subject in Brian's ask (body one click away) | DONE (the body is shown inline under the subject, not one click away) | `context-replacement.ts:102-105` `replacementQuestion`. Test: `context-replacement.test.ts:45` (`ask.question.startsWith("Replace context workers: <subject>?\n\n<body>")`). |
| 3 | AC2a: after a landing, `contexts.history` answers an entry with session, machine, digests, file delta, subject and body | DONE | `apps/daemon/src/contexts/context-change-log.ts`; the author is stamped via `contexts/context-activation.ts:40` `handleFor(actor)` and `context-hosting.ts:1069`. Tests: `context-load.test.ts:319` "an agent-facing authored action can replace itself…" (author `{kind:"session", id, machine}`, from/to, files, subject); `context-load.test.ts:343` (full entry, newest first, survives a reopen). |
| 4 | AC2b: after a Reload from the app, an entry authored by the user with the file delta | DONE | `context-load.test.ts:343` (`author: {kind:"user"}`, `subject: "Reloaded from disk"`, `added: ["notes.md"]`). |
| 5 | AC3: the entry is visible in the app under the context's History | DONE | `packages/renderer/src/shell/context-history-menu.tsx`; `ContextPage.tsx:7,16,130-170`. Test: `packages/renderer/src/shell/ContextPage.test.tsx:175` "History reads the change log and lists one row per change — date · author · subject · +a ~c −r — and a row opens to the body and the files". |
| 6 | AC4: `tend-replacement-review` commits with the entry's subject and body; the ai-sharing commit and the daemon's entry name the same digests | **NOT DONE** (outside this repo, no home) | The ticket's own comment: *"the `tend-replacement-review` procedure (criterion 4) is in ai-sharing and is not touched here"*. The procedure does not exist in this repo (`grep` finds nothing), and no other ticket carries it. The one manual instance (ai-sharing `52f7b1bf8`, WC-07 log) is not the procedure. |
| 7 | AC5: a hosting daemon answers the same history for a context it hosts | DONE, with a known lag | The owner ships the history with `host.sync` (`machines/remote-contexts.ts:1083`), the host adopts it (`remote-hosting.ts:434`), and `readContextHistory` is wired on every daemon (`bootstrap/daemon-sidecar.ts:407,542`). Tests: `context-change-log.test.ts:67` "a hosting daemon adopts the owner's shipped history whole…"; `:81`; `machines/remote-hosting.test.ts:1328` "a history the host cannot write refuses the transfer before the tree lands…". **Open gap from the ticket's comment, unhomed:** *"a remote replacement's own entry reaches its devbox with the next sync"*. |
| 8 | Outcome 3a: `contexts.source` answers the latest entry beside the digest | DONE (daemon/SDK) | `packages/tend/src/handle.ts:324` `latestChange`. Test: `context-load.test.ts:343` (`loads.source(...).latestChange`). |
| 9 | Outcome 3b: "…so a Worker drafting sees what last changed" | **NOT DONE (userland)** | The Worker's `contextSource` action returns `{contextId, destinationName, sourceDigest, directory, files}` and drops `latestChange` (`context-replacement.ts:145-157`). `grep latestChange examples/` finds nothing. |
| 10 | Shape: bounded log, keeping the last N and the first | DONE | `context-change-log.ts` (first entry plus last 200, bounded subject/body/paths). Tests: `context-change-log.test.ts:22,52`. |
| 11 | Shape: log written in the same commit as the activation | DONE, by a different mechanism | Written at each activating return, and repaired on retry by the recovery path (ticket comment). Test: `context-load.test.ts:373` "a replacement admitted before change messages existed still opens…". |
| 12 | Shape: the skill tells the Worker to write it as a commit message; the Workers board shows the subject on the ask row | DONE | `workers/tend-guidance.ts`, `workers/README.md` ("commit message"); the ask's question starts with the subject (row 2). |
| 13 | Open question: does `create` demand a message? | DONE (decided: a create refuses one) | `catalogue.ts:743`; `index.test.ts:44`. |
| 14 | Open question: should the owner commit the change itself? | N-A | The ticket: *"the ADR keeps the commit outside the daemon; this ticket keeps that"*. |
| 15 | Comment: a new author kind `{kind:"context", id}` | DONE (documented extension) | `handle.ts:233-238`. |

**Test files**
- `apps/daemon/src/contexts/context-change-log.test.ts`
- `apps/daemon/src/contexts/context-load.test.ts`
- `apps/daemon/src/contexts/context-hosting.test.ts`
- `apps/daemon/src/machines/remote-hosting.test.ts`
- `apps/daemon/src/machines/remote-source-publication-protocol.test.ts`
- `packages/tend/src/index.test.ts`
- `packages/renderer/src/shell/ContextPage.test.tsx`
- `examples/contexts/brian/contexts/workers/replacement/context-replacement.test.ts`

**Verdict: NOT CLOSABLE.** Missing:
- AC4, the review procedure's mechanical commit (ai-sharing, no ticket).
- Outcome 3b: the Worker's `contextSource` should return `latestChange`. This is a one-line userland change.
- A home for the known "own entry reaches the devbox on the next sync" lag.

**Summary.** Every in-place replacement now needs a commit-style message: a subject of at most 72 characters and a body. The SDK decoder refuses a replace without one and a create with one. The daemon keeps a bounded git-style log per context. Each entry has when, who (the session and machine, the user, or the context), the from and to digests, the files added, changed and removed, and the message; a Reload from disk records "Reloaded from disk". The log is answered by `stations.history`, shipped to hosting daemons with each sync, and shown under the context's ⋯ as History. What remains is outside the daemon: the ai-sharing review procedure should take its commit text from the entry, and the Worker's `contextSource` action does not yet show the last change.

---

## WC-12 — A background Worker that reported by queue mail still triggers "came to rest without reporting"

Commit `7c99d00a` (on main HEAD history), shipped in alpha.43/44 (`224b672e`, `bddb6308`).

### Items

| # | Item | Verdict | Evidence |
| --- | --- | --- | --- |
| 1 | AC1: `message` with `delivery: "queue"` from a background Worker to its own supervisor stamps `reportedToSupervisorAt`, cleared with the rest cycle (`withoutRestCycle`) | DONE | `examples/contexts/brian/contexts/workers/context.ts:394-399`; `lib/roster-entry.ts:98`; `lib/roster-shape.ts:230`; `lib/supervisor-mail.ts:127-131`. Tests: `contexts/workers/tend.context.test.ts:374` "message: a background Worker's queue mail to its own supervisor stamps the rest cycle's report; a session standing in its workflow, or a steer, stamps nothing"; `lib/supervisor-mail.test.ts:106` "the stamp goes with the rest cycle once the lane works again". |
| 2 | AC2: `scanRests` counts the entry reported when the stamp stands, or when the mailbox holds agent-authored mail (the old rule is kept) | DONE | `lib/supervisor-mail.ts:96,164-178`. Tests: `supervisor-mail.test.ts:68` (stamp → reported); `:131` "a report the lane's own session mailed the supervisor directly still counts with no stamp". |
| 3 | AC3: test: a Worker messages its supervisor by queue and rests; the supervisor gets one completion mail saying "reported and returned"; the same Worker resting with no message still gets "came to rest without reporting" | DONE (see note) | `supervisor-mail.test.ts:68` "…rests as reported — the success envelope, never the without-reporting alarm" and `:88` "the same lane with no stamp and no agent mail keeps the alarm". Note: by design (`supervisor-mail.ts:313-319`, *"The Worker's own durable mail is the success envelope"*), the reported case sends no extra daemon mail. The supervisor's one mail is the Worker's own report, and the roster result reads "Worker reported and returned.". The test is split across the context test (the stamp) and the supervisor-mail test (the scan); there is no single end-to-end test. |
| 4 | AC4: follow-up noted, not done: the daemon could author a handle send made inside an agent-called action as that agent | DONE as a note, **but unhomed** | Still true in code: `apps/daemon/src/sessions/session-host.ts:2607` sends as `{kind:"context", contextId}`. No other backlog file mentions it (grep). **Deleting WC-12 loses it.** |
| 5 | Outcome: the recovery line for a genuine silent rest is unchanged | DONE | `supervisor-mail.ts:101-110`; test `:88`. |

**Test files**
- `examples/contexts/brian/lib/supervisor-mail.test.ts`
- `examples/contexts/brian/contexts/workers/tend.context.test.ts`

**Verdict: NOT CLOSABLE as-is. It becomes CLOSABLE once the AC4 follow-up is filed elsewhere.** All behavior is done. The only missing thing is a home for that follow-up.

**Summary.** A background Worker's queue report to its supervisor goes through the station's handle, so the daemon authors it as the context and the rest scan never recognized it. Every reporting Worker therefore drew a false "came to rest without reporting" alarm. The `message` action now stamps the Worker's roster entry when it queue-mails its own supervisor, and the stamp is cleared when the Worker starts working again. The rest scan treats the stamp, or the old agent-authored mail, as a report, so the Worker's own mail is the success envelope and a truly silent rest still raises the alarm. The deeper fix, having the daemon author such sends as the agent, is only noted.

---

## UX-09 — Recover visibly from a failed context view

Commits (9 September): `86ffa2cb`/`e63475c1`/`de27448b` (a failed view named in the header's state slot), `43290d4c`/`e67ebace`/`f09069d6` (review fixes; the failure lifted to the rail), `9b66b70d`/`11564c34`/`c8a187d8` (focus kept through recovery; the five cases proved). All are authored "Claude <noreply@anthropic.com>" with no model trailer.

### Items

| # | Item | Verdict | Evidence |
| --- | --- | --- | --- |
| 1 | AC1a: **Fable** implements the final TDA-01 proposal | UNVERIFIED | The commit author is "Claude" with no model trailer, so it cannot be shown that Fable wrote it (D-04 is Brian's fixed requirement). |
| 2 | AC1b: Fable verifies visual fidelity under the shared delivery contract (compare with the proposal at reference sizes; light/dark, phone, iPad, desktop; hand to Codex review) | **NOT DONE (no evidence)** | The commit says *"Captured in Chromium at 1440 and 390"*, but no screenshot is committed (`backlog/ui-ux-audit-2026-09-04/` has no `evidence/`). No Fable comparison or sign-off is recorded. The contract is `research/2026-09-05-fable-design-audit.md:33-47`. "address review" commits exist, but the reviewer is not named. |
| 3 | AC2a: distinguish a render crash, an import/build failure and a real runtime failure | DONE | `packages/renderer/src/contexts/RegionView.tsx` (`fetch`/`module`/`crash`, and the frame shares the slot). Tests: `RegionView.test.tsx:718,779,863,959`. |
| 4 | AC2b: keep usable fallback/last-good views, sessions, take-over and safe actions; use the header-state treatment, not a banner | DONE | Tests: `RegionView.test.tsx:899` "Use default view settles…", `:1030` "the failure stands in the header slot the shell lends, above a region that keeps working", `:565` "an old pair keeps running and dispatching until an explicit reload publishes its replacement". `packages/kit/src/panes.tsx` `HeaderState`; `panes.test.tsx:157`. |
| 5 | AC3: details and recovery work on touch, keyboard and assistive tech; labels match the real operation; pending and refusal visible; no duplicate presses; focus kept | DONE (in jsdom) | Tests: `packages/kit/src/panes.test.tsx:22,36,58,108,131,140,174,195,209`; `RegionView.test.tsx:742,807,863,928`; `ContextPage.test.tsx:145`. Nothing was run on real touch hardware or a screen reader. |
| 6 | AC4: clear recovered cues; ignore errors from replaced bundles; keep fingerprint/revision reload acknowledgement; never restart unrelated work or persist a client render failure as daemon state | DONE | Tests: `RegionView.test.tsx:845` "a standing failure is reported for the rail's cue and forgotten with its recovery", `:55` "a later owner revision retries a failed import at the same fingerprint", `:74` "a late previous owner's import cannot replace the current owner or its fallback", `:622`; `Shell.test.tsx:1254` "a crashed view turns the section's dot red…; Retry that draws clears it". The failure is renderer-local only (RegionView state). |
| 7 | AC5a: verify the crash, failed load, retry, new bundle/draw and retained last-good cases | DONE (behavior tests plus a harness) | `RegionView.test.tsx:717-1054`; `Shell.test.tsx:1304` "an authored reload that fixes the view clears the slot and the cue…", `:1344` "daemon loss while a view failure stands is said once…". Visual harness states: `tooling/visual/src/visual-fixtures.ts:2603-2611…` (`view-fetch-failed`, `view-invalid`, `view-crashed`, `view-fetch-retried`, `view-crashed-again`, `view-reload-fixed`, `view-crashed-daemon-lost`, each with a `-dark` twin); test `visual-fixtures.test.ts:400`. |
| 8 | AC5b: …in both appearances on **phone/iPad/desktop** | **PARTIAL** | Desktop 1440 and phone 390, light and dark, per the commit message only. **No iPad width.** No committed images. `success.md:104-111` requires iPad and phone emulators, and says browser resizing is not native evidence. |
| 9 | Integration: coordinate with UX-06, CFG-04 and CA-03; one owner integrates Shell | DONE (Shell cue integrated) | `43290d4c` ("lift the failure to the rail"); `Shell.test.tsx:1254`. |

**Test files**
- `packages/renderer/src/contexts/RegionView.test.tsx`
- `packages/renderer/src/shell/Shell.test.tsx`
- `packages/renderer/src/shell/ContextPage.test.tsx`
- `packages/kit/src/panes.test.tsx`
- `tooling/visual/src/visual-fixtures.test.ts`

**Verdict: NOT CLOSABLE.** The behavior is complete and well tested. The evidence gate is not met:
- Fable authorship and a Fable visual-fidelity sign-off against TDA-01 are not recorded.
- There is no iPad pass and no phone or iPad emulator pass.
- No screenshot is committed under `backlog/*/evidence`.

Closing needs either that evidence or Brian's explicit waiver.

**Summary.** A failed context view no longer shows a raw sentence. It stands in the page header's single state slot as a named failure: a bundle that did not load (Retry), a module that is not a component (Reload), or a crash (Retry), each with "Use default view". The sessions underneath keep working, and a red dot appears on the rail. Pending and refused presses are visible, a busy verb cannot be pressed twice, and focus moves to the region heading or the page title when the slot clears. Failures from replaced bundles are ignored, and a daemon loss is said once at the shell. The visual proof exists only as harness states, described in commit messages as captured at desktop and phone widths. No images are committed, there was no iPad pass, and no Fable sign-off is recorded.

*2026-09-23: there is no Inbox on main. The native surface was removed on 2026-09-13 (`0830cbb9`), and Brian removed the concept from the backlog. The Inbox references above are history; see [IR-01](inbox-revisit/issues/01-a-place-for-what-needs-you.md).*
