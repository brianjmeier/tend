# Backlog prioritization — 2026-09-22

A proposal for Brian to re-rank, made at `930caad` (main, 2026-09-22) from a spec
review of every ticket file. Each open ticket was read against the code and
git history, and each one now carries `Difficulty:`, `Model:` and `Effort:`
lines plus a dated "spec review" entry under its `Comments` that lists stale
facts, definition gaps and proposed acceptance criteria. No `Status:` line was
changed; proposed statuses are in the tables below and on each ticket.

It supersedes the ordering of [launch priorities](launch-priorities.md)
(2026-09-16) where the two disagree; that page keeps its reasoning.

**2026-09-23:** Brian moved all Sonnet and Haiku assignments to Opus 5.5 (Fable 5.1 for SS-01, SS-04 and CFG-01). The tables below are updated; the effort level is unchanged. The "haiku closing batch" became an Opus proof pass: it checks each close-now ticket against every acceptance criterion before any file is deleted.

**2026-09-23 (no Inbox):** Brian: there is no Inbox on main; the concept is removed from the backlog ([IR-01](inbox-revisit/issues/01-a-place-for-what-needs-you.md), decisions.md). Rows below that assume an Inbox are history. B12's ruling holds only as "a failed station action shows where it happened", and its 7-day history and "Needs you" default are void. HR-03 is now "A failed station action shows where it happened" (ready-for-agent, no longer waiting on Brian). HR-02 is "Answer a request on every device, where it appears". SDK-04 is life marks only (M). The `sessions/inbox.ts` serialization in the overlap table no longer applies: that file is residue to delete.

**Scales.** Difficulty: XS (under an hour) · S (half a day) · M (1–2 days) ·
L (several days, cross-package) · XL (split first). Model: Haiku 4.5 for
mechanical closing and doc passes, Sonnet 5 for bounded well-specified code,
Opus 5.5 for daemon runtime, concurrency, protocol, security and design work,
Fable 5.1 for frontend and visual work (the repo's convention), Brian where a
credential, device or decision is needed. Effort is the reasoning level to run
the implementing agent at.

**2026-10-04 (current design focus):** Brian prioritized the [UI/IA audit proposals and discussion](ui-audit-2026-10-04/priorities.md), starting with Day settings prototypes. [Tendy](tendy-companion/spec.md) remains deferred with its POC preserved. This updates the design work order.

## Summary

- **Counts.** There are 147 ticket files. 16 are already done and 24 more can close now in one haiku closing batch, which makes 40 done. That leaves **107 open tickets in 109 rows**, because AG-01 is split into three, one per program.
  - By tier: **19 P0, 18 P1, 53 P2, 19 P3**.
  - By proposed status: 61 ready-for-agent, 25 needing re-triage or a re-spec, 6 in review through a PR, 5 in progress, 6 ready-for-human, 4 needs-info, 2 paused.
  - Two reconciliations with the per-ticket review. The review marked REL-02 done, but #230's merge gates are unmet, so REL-02 stays open and is not in the close-now count. CH-01 is also not closed: its ticket reads ready-for-agent and all three criteria are unchecked, so it goes to re-triage at P2.
- **CI is down across the whole repo.** Every Actions job on main (930caad) and on every PR fails about 3 s after it starts, with no logs. No PR can land until Brian checks Actions billing or runners. This is the top decision.
- **Lane 0 has started but cannot land as written.** Brian typed about 15 reversals on #231 on 2026-09-20/21. *Correction, 2026-09-23:* a full read of every thread counts 38 asks, and #282's head f7a51d03 already carries 25 of them, 7 partly; 6 are not done and 8 contradictions remain. The rework is now running on #282 itself. One of them, "providers own permission policy", contradicts the 2026-09-16 Lane 0 rule "never bypass". Adapter PRs #239 and #241 contradict it in the other direction. The plan: rework #231, rebase #233, #239, #241 and #242 on it, and land all of it through #282 as one PR.
- **Lane A (2026-09-16) has mostly landed or moved into PRs.**
  - Landed: LD-03 is built (close it). The LD-02 docs half is done.
  - Partly landed: CH-01 has kit exports and the 2026-09-14 ADR, but none of its criteria are checked. It needs re-triage.
  - Moved into PRs: the LD-02 first-run check (#233) and REL-02's second slice (#230). REL-02 is still open because #230's merge gates are unmet.
  - SDK-05 cannot close: its last criterion stays false until SDK-01 exists.
- **New since 2026-09-16:**
  - Stations gained ST-17 to ST-20. ST-11 and ST-19 are built. ST-06's claimed switch is not in the tree.
  - CS-11 to CS-16 were filed. CS-15 records Brian's ruling that the daemon hosting a session revives it.
  - The desk round (DK-01 to DK-13) is all built.
  - WC-05, WC-07, WC-08 and WC-12 all landed.
- **Top 3 this week:**
  1. Brian restores Actions and records the provider/permission ruling. Then merge #287 and #285.
  2. Land #230 (REL-02): merge main in, fix the two contention tests, measure one run.
  3. Rework #231 (SDK-03) to Brian's reversals so #282 becomes the single Lane 0 landing PR, with CS-15 next as the rebase prerequisite for #239.

## Close now

> **2026-09-23 — the proof pass overturned most of this list.** An Opus check of every item in each ticket found only **WC-01, DK-05, DK-10 and DK-11** closable. The other 20 each have open items: follow-ups with no ticket, items that need Brian's acceptance, missing evidence, and in ST-11, ST-19, DK-01, DK-03 and WC-08 unbuilt behavior. The evidence is in [the closing proof](closing-proof-2026-09-23.md). No ticket has been deleted.

Each of these is a haiku closing pass at low effort: flip the status, update the README row, cite the evidence.

| ID | Evidence |
| --- | --- |
| ST-11 | `defineStation` and the whole DSL are in `packages/tend/src/context-config.ts`, and index.ts only re-exports. Fix the ticket's name to defineStation. |
| ST-19 | `stations.repair`, gravestone rehoming and `moveAll`, with tests (096a3a1, 415afe5). |
| DK-01 | Every box checked, PR #108 findings fixed with a regression suite, evidence rendered. |
| DK-02 | PR #109 findings fixed, evidence rendered. Move the "trace line in conversation" item to a new ticket. |
| DK-03 | Built with evidence. The same residual (a context posting a line to the conversation) goes to that new ticket. |
| DK-04 | Built with evidence; the word "pin" is removed from the product. |
| DK-05 | Merged in c283e70a. |
| DK-06 | Built. The compiled-iOS run goes on the physical checklist, marked "not run". |
| DK-07 | Built. Update the path to `contexts/workers/desk/worker-desk.tsx`. |
| DK-08 | Merged in fd1c4012, d974f289, 0e81c2d7 and 34c0047c. |
| DK-09 | Built (`packages/kit/src/session-key.ts`), and no open decision was found. Close when Brian confirms. |
| DK-10 | Extractor fix in 5f9feb50. Update the desk spec's prose, which still calls the bug live. |
| DK-11 | Built with evidence. |
| DK-12 | Built with evidence. |
| WC-01 | Close as excluded: Brian's exclusion stands and the decision is the deliverable. |
| WC-05 | 5e355683/a0d856c6, refined in 87802df7 and 930caad6. |
| WC-07 | Fixes through alpha.42, pinned by `machines/wc05-repro.test.ts`. |
| WC-08 | `context-change-log.ts`, the History menu and `contexts.history`. |
| WC-12 | 7c99d00a, shipped in alpha.43/44. The follow-up is already noted in the ticket. |
| UX-09 | RegionView recovery, and the "recovering a failed view" tests cover all five cases. |
| LD-03 | Relay README host catalogue, the relay-link hello-verify, the Tend-account default and the privacy note. |
| WB-02 | `boardPlace` below/rightOf is tested and published. |
| WB-03 | `boardFlowchart` is tested and published. |
| WB-06 | bb321d70 (#226) plus four test files. The README row still says needs-triage. |

The same batch should also fix the index:
- Add README rows for CS-11, CS-14, DK-13 and CH-08 (all done), and for ST-19, ST-20, CS-12, CS-13, CS-15, WC-12, SDK-10 and CFG-05.
- CS-06 is marked done but criterion 4 is unchecked: check it or reopen.
- Fix the two "Rank 2" rows in the Stations spec.
- LD-07 reads ready-for-agent in the launch-decoupling spec; it should be needs-info. (Moot: LD-07 closed 2026-09-23.)
- The workers spec's ticket list is missing WC-06 to WC-11, the HR spec is missing HR-03, and the CS spec is missing CS-16.
- Add "Blocked by: SS-02" to WC-04's header, which says "none" even though its criteria route SS-02's submitted review.

## Open PRs

| PR | Tickets | Recommended action | Blocker |
| --- | --- | --- | --- |
| #287 | none (near DK-03) | Brian merges once CI runs; no ticket needed. | B1 |
| #285 | none | Brian merges once CI runs. Merge before #230, which touches `file-editor.test.tsx`. | B1 |
| #230 | REL-02 | Merge main in and resolve the 3 conflicts (`test-shards.test.ts`, `relay.test.ts`, `package.json`). Fix the 2 contention tests and do one measured run under 5 min. | B1, conflicts |
| #231 | SDK-03 | Substantial rework to code the ~15 reversals. Do not merge. Put the reversal list on SDK-03 as its acceptance criteria. | B2, B1 |
| #233 | LD-02 | Small rework: dropdown only, no global warning. Keep the probe-reaping fix. | #231 |
| #239 | AG-01a | Rework after #231: drop `CLAUDE_CONFIG_DIR` and rebase on CS-15. | #231, CS-15, B2 |
| #241 | AG-01b | Rework after #231: drop the forced `approvalPolicy` and re-record fixtures from a real Codex binary. | #231, #239, B2 |
| #242 | AG-01c | Rework after #231: code the 3 answered questions and ask the 3 that are still open. | #231, B2 |
| #282 | SDK-03, LD-02, AG-01a/b/c | Hold. Rebuild it from the reworked stack and run the full gate, then Brian merges. After that, close #231, #233, #239, #241 and #242 as superseded. | all of the above, B1 |

## Decisions Brian owes

| # | Decision | Unblocks | Suggested default |
| --- | --- | --- | --- |
| B1 | Restore GitHub Actions: check the billing/spending limit or runner availability. | Every merge: #287, #285, #230, #282 (REL-02, SDK-03, AG-01a/b/c, LD-02), and all future PRs. | Check it today and raise the Actions spending limit. |
| B2 | Record that the 2026-09-20/21 provider reversals supersede Lane 0's "never bypass": providers own permission policy, and Tend never overrides provider setup. | SDK-03, AG-01a, AG-01b, AG-01c, LD-02, SDK-02, #282 | Accept as typed. Add D-20 to decisions.md. Adapters pass the user's provider config through untouched and surface a provider's own prompt as a Tend request. |
| B3 | WF-01 scope: does the generic delivery-coordinator example count as "the PR case"? | WF-01, WF-02, WC-02, WF-03, WF-04, WF-05 | Yes for the example. A real-PR pilot follows as a separate check. |
| B4 | ST-03: what goes in the stock launch. | LD-02 page scope, ST-05, ST-06, ST-07, CA-02, CB-01 placement | Take the spec's text: natives all on, Workers fixed, no contexts root, no install, detach or switches. The second launch gets no separate name. |
| B5 | SS-01: close it as done via DK-03, or keep it as an umbrella? | SS-01, SS-02, SS-04, WB-04 | Close it. The conversation-post gap goes to the new desk ticket. |
| B6 | ST-17: which repositories the spike runs over (ZDR). | ST-17, then ST-13 step 2, ST-14, ST-16 | Tend's own repositories only. |
| B7 | Sign the ST-12 ADR. | ST-13, ST-15, ST-18 | Accept the inline draft verbatim into `docs/adr/`. |
| B8 | REL-01: signing credentials and the first tag. | REL-01, LD-01, REL-04 (and LD-02's download step) | No default: it needs his Apple, App Store Connect and Android accounts. Do it this week. |
| B9 | Lift AG-01's exclusion and split it per program. | AG-01a, AG-01b, AG-01c | Yes. Edit decisions.md and success.md, which still say "excluded". |
| B10 | Where the board helpers live: kit or SDK? | ST-08, SDK-09, WB-07 | `tend/kit`, as the architecture round recommended. |
| B11 | CFG-05: forward credentials from the Mac, or provision each host? | CFG-05, ST-16, ST-17's provider path | Each host is provisioned on its own for launch. |
| B12 | HR-03: are failures admitted to Inbox, how long is history kept, and what is the default filter? | HR-03, HR-02 polish | Failed invocations become caller diagnostics only. 7-day history. Default filter "Needs you". |
| B13 | ST-02: confirm the word "Station". | ST-02, the LD-04 rename, landing the `claude/base-stations` branch | Station, which is already shipped. |
| B14 | SDK-10: land `claude/sdk-10-core-not-config` or redo the audit? | SDK-10, filing SDK-11 to SDK-13 | Redo the audit on main using the branch's table as input. Don't merge the branch: it has unrelated deletions. |
| B15 | WB-04: keep excerpt bytes, or preview the current lines with a stale flag? | WB-04, SS-05 | Preview plus the stale flag, which is the 2026-09-10 leaning. |
| B16 | CH-04 and CH-05: which surfaces are still wanted? | CH-04, CH-05 | Defer both until after the stock launch. Close CH-05 if the desk covers it. |
| B17 | LD-07: how a remote machine gets a durable seal. | LD-07b (already built on a branch) | Phone to remote with no Mac is unsupported at launch. Record that in LD-05 and land LD-07b. **Decided 2026-09-23, not the default:** "Automatic". LD-07b had already landed in #201, so LD-07 (closed 2026-09-23) is closed, and the work is [LD-10](launch-decoupling/issues/10-phone-reaches-machines-mac-off.md). |
| B18 | SDK-08: does the receiver use the ordinary loop, or a new arrival section? | SDK-08 | The ordinary loop, as the userland version does. |
| B19 | WC-06: which of the three shapes for running a draft's tests? | WC-06 | An agent drafts the tradeoff table first; lean towards the daemon running the tests. |
| B20 | CS-12: target ceiling and scope. | CS-12 | REL-02's 7-minute ceiling, with test-level fixes only. |
| B21 | UX-10: resume or not, and what to do with the 3 unmerged leaf branches. | UX-10, UX-11 | Stay paused. An agent lists what the branches contain. |
| — | Runs only Brian can do. | CS-08, CS-15, DK-06, DK-09, EFF-05 | CS-08 Linux timing, the CS-15 `systemctl restart` proof, the DK-06 iOS run, a yes on DK-09, and EFF-05's hardware gates. |

## Execution plan (2026-09-23)

Brian's rulings of 2026-09-23 are in [decisions](decisions.md):
- Local CI is the gate until the repository is public.
- At most 10 open PRs; each merges when green: local CI, an adversarial review, /simplify, and visual proof.
- A default is taken only when it is isolated and easy to reverse; otherwise the work waits.
- The board is a priority.

**B1** (Actions) will not be fixed before the repository is public. **B2**, **B9** and **B13** are answered. **B4** (ST-03) is decided: a stock launch of Workers, Pull requests and Tunnels, with customization as a beta.

| Order | Work | PRs | Notes |
| --- | --- | --- | --- |
| In flight | #230 REL-02 (fast suite) | 1 | Opus plus Fable, under Brian's test rules. |
| In flight | #282 agent programs: SDK-03, AG-01 a/b/c, LD-02 | 1 | #231, #233, #239, #241 and #242 close as superseded when it lands. |
| In flight | Close-now gaps: desk, stations, workers, UX-09 | 4 | The live checks (DK-09, WB-02/03, WC-05, WC-07) run on the headless app. Ran 2026-09-23: DK-09, WB-03, WC-05 and AG-01 pass. WB-02 reopens, and WC-07's literal case fails; see 1a and 1b. |
| Filed 2026-09-23 | Board project audit and spec | — | [`backlog/board/`](board/spec.md): BD-01–52, evidence in `board/evidence/2026-09-23-audit/`. |
| 1 | Board tickets, in spec order | 2–3 at a time | Continuous: direct manipulation, then agent drawings, then Pencil and ink. |
| 1a | [WB-10](whiteboard/issues/10-unknown-board-id-refuses.md): `board.patch` to an unknown board id refuses instead of creating a board | 1 | Launch-relevant, from the 2026-09-23 live check: a real agent drew on a new board named like the person's, and nobody could see it. Opus 5.5, medium. [WB-11](whiteboard/issues/11-agents-find-board-placement.md) (agents find `boardPlace`) follows it, or folds into ST-08. |
| 1b | [WC-18 (formerly WC-13)](workers-collaboration/issues/18-captured-source-settings-ambiguous.md): the captured build resolves `./settings` beside `settings.json` | 1 | Launch-relevant, from the 2026-09-23 live check: it blocks every Workers replacement, local or hosted. XS, Opus 5.5, low. |
| 2 | ST-08 with SDK-09 and WB-07 (board authoring into `tend/kit`) | 1 | Board-adjacent. B10 default: `tend/kit`, one import path to change. |
| 3 | CS-15, then CS-13 | 2 | Revival after a restart; the Claude Code adapter builds on it. |
| 4 | LD-04, LD-05 | 1 | Docs and strings a stranger reads. |
| 4b | [LD-10](launch-decoupling/issues/10-phone-reaches-machines-mac-off.md): a phone reaches any remote machine with the Mac off | 1–2 | Launch work, per Brian's "Automatic" ruling (B17). Opus 5.5, xhigh. The D038 precondition comes first, because the native launcher shares one origin across the home and its machines. If it cannot be one PR: LD-10a (enrollment and key sync), then LD-10b (phone failover). |
| 5 | CH-02, then WC-11 | 2 | In-flight work across a shutdown or restart. |
| 6 | ST-12 ADR | 1 | Default: the inline draft as written. It is a document, so it is easy to amend. |
| 7 | HR-03, then HR-01, then ST-04 | 3 | HR-03's default (B12) is behind one admission rule: failures become caller diagnostics, history is kept 7 days, the default filter is "Needs you". |
| 8 | SDK-01, then SDK-05, SDK-06, SDK-02, SDK-07 | 5 | SDK generality. |
| 9 | WF-01/02 re-spec, then WC-02; ST-17, ST-13, ST-15 | — | ST-17's default (B6): Tend's own repositories only. |
| Waits for Brian | REL-01, LD-01, REL-04 (credentials; not before public), ST-16, UX-10, CH-04/05/06 | — | |

## Ranked backlog

**2026-09-23: Brian made the board a priority.** The [Board project](board/spec.md) (BD-01–52) sits above rank 1 as one P0/P1 block, in the spec's order: direct manipulation, then agent drawings, then Pencil and ink, with foundations first. Two lanes run from day one. The Fable lane is the renderer, starting with BD-05, whose BD-02 dependency is for its frame proof only. The Opus lane is `packages/boards` and the helpers, starting with BD-23; only the helper-layout tickets wait for ST-08 (rank 22). BD-22, BD-29, BD-35 and BD-48 wait for Brian's answers, and BD-52 is his run of the Pencil probe. The ranks below this block are unchanged.

**2026-09-23, later: full Mermaid on the board** ([decisions](decisions.md)). BD-53–58 go after the board waves running now (direct manipulation D3; agent drawings P2 and P3) and ahead of the rest of the board queue. BD-53 comes first: every Mermaid type as a diagram shape, at P1, with a labelled placeholder in the agent's image. The rest are P2. BD-58 gives arrows a head at each end and a dash. Then come the native conversions: BD-54 (ER), BD-56 (state), BD-57 (mindmap) and BD-55 (class, after BD-58). The table below lists them as M1–M6. Brian's follow-up rulings answered all three of their questions.

| Board order | ID | Title | Tier | Diff | Model | Effort | Blocked by | Why here |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| M1 | [BD-53](board/issues/53-mermaid-diagram-shapes.md) | Every Mermaid diagram type renders on the board as one diagram shape | P1 | M–L | opus (part A may be fable) | high | ST-08 (kit action only) | Brian's Mermaid ruling: after the running waves, ahead of the rest of the queue. |
| M2 | [BD-58](board/issues/58-arrow-ends-and-dash.md) | Arrows and lines take a head at each end and an optional dash | P2 | M | opus (canvas and control may be fable) | high | — | Brian's follow-up ruling; BD-54's dashes and BD-55's relations need it. |
| M3 | [BD-54](board/issues/54-mermaid-er-native.md) | `erDiagram` converts to native shapes | P2 | M | opus | medium | BD-53, BD-58 (dashes only) | Mermaid; the first native type, and it generalises WB-06's read-back. |
| M4 | [BD-56](board/issues/56-mermaid-state-native.md) | `stateDiagram-v2` converts to native shapes | P2 | M | opus | medium | BD-53, BD-54 | Mermaid. |
| M5 | [BD-57](board/issues/57-mermaid-mindmap-native.md) | `mindmap` converts to native shapes | P2 | S | opus | medium | BD-53, BD-54 | Mermaid. |
| M6 | [BD-55](board/issues/55-mermaid-class-native.md) | `classDiagram` converts to native shapes | P2 | M | opus | high | BD-53, BD-54, BD-58 | Mermaid; its relations use BD-58's ends and dash. |
| 1 | [BD-01](board/issues/01-harness-mounts-once.md) | The visual harness mounts the app once | P0 | S | opus | low | — | Foundation: every keyboard proof on the board is wrong until the harness mounts once. |
| 2 | [BD-05](board/issues/05-drag-renders-what-moved.md) | A drag re-renders what moved, not the whole board | P0 | M | fable | high | BD-02 (frame proof only) | Foundation and an audit blocker: live drags, hover and wet ink all need it. Starts day one; BD-02 gates only its frame proof. |
| 3 | [BD-02](board/issues/02-board-proof-script.md) | One script proves a board change with a mouse, a finger and a Pencil | P0 | M | fable | medium | BD-01 | Foundation: the desk, iPad and Pencil drivers and the timing helper every board PR uses. Sized M; each ticket ports its own "before". |
| 4 | [BD-03](board/issues/03-tool-letters-switch-tools.md) | Tool letters switch tools; a keypress never replaces a shape's text | P0 | S | fable | low | BD-01 | Direct manipulation; an audit blocker. |
| 5 | [BD-04](board/issues/04-opens-in-select.md) | The board opens in Select; a still mouse or finger press picks, and a double-click edits, in any tool | P0 | S | fable | medium | — | Direct manipulation. The pen is exempt in an ink tool. |
| 6 | [BD-07](board/issues/07-shift-resize-keeps-aspect.md) | Shift while resizing keeps the aspect ratio | P0 | S | fable | low | — | Direct manipulation. |
| 7 | [BD-10](board/issues/10-hit-areas-in-screen-pixels.md) | Hit areas are measured in screen pixels, and handles are finger-sized | P0 | S | fable | medium | — | Direct manipulation. The screen-pixel conversion that BD-08, BD-09 and BD-06's iPad proof need, so it goes early. |
| 8 | [BD-06](board/issues/06-live-move-and-connectors.md) | Moving and resizing show the real shape, and its arrows follow every frame | P0 | M | fable | high | BD-05; BD-10 (iPad proof only) | Direct manipulation; an audit blocker. |
| 9 | [BD-08](board/issues/08-arrow-endpoint-handles.md) | Arrows can be re-pointed: endpoint handles and a bind-target highlight | P0 | M | fable | high | BD-05, BD-10 | Direct manipulation. |
| 10 | [BD-09](board/issues/09-snapping-and-guides.md) | Snapping and alignment guides when moving, resizing and creating | P0 | M | fable | high | BD-06, BD-10 | Direct manipulation. |
| 11 | [BD-11](board/issues/11-double-tap-edits.md) | A double-tap edits a shape's text on touch | P0 | S | fable | medium | — | Direct manipulation. |
| 12 | [BD-13](board/issues/13-lasso-selection.md) | A Lasso tool selects by loop and drags what it selected | P0 | M | fable | medium | — | Direct manipulation. The Lasso tool is the pen's way to select and move (BD-45 needs it). |
| 13 | [BD-12](board/issues/12-text-editor-keys.md) | The text editor selects its text, Enter adds a line, and a double-click on empty sheet writes text | P1 | S | fable | low | — | Direct manipulation. |
| 14 | [BD-14](board/issues/14-marquee-stays-linear.md) | Marquee and hit tests stay linear in the number of shapes | P1 | S | fable | medium | — | Direct manipulation. |
| 15 | [BD-15](board/issues/15-nudges-coalesce.md) | A burst of nudges is one undo step | P1 | S | fable | low | — | Direct manipulation. |
| 16 | [BD-16](board/issues/16-clipboard.md) | Copy, cut and paste shapes, within a board and across boards | P1 | M | fable | medium | — | Direct manipulation. |
| 17 | [BD-17](board/issues/17-alt-drag-and-restack.md) | Alt-drag duplicates, and the bracket keys restack | P1 | S | fable | medium | — | Direct manipulation. |
| 18 | [BD-18](board/issues/18-context-menu.md) | A context menu on right-click and long-press | P1 | M | fable | medium | BD-16, BD-17, BD-44 | Direct manipulation. Shares BD-44's touch model. |
| 19 | [BD-20](board/issues/20-island-touch-and-placement.md) | The selection island is finger-sized on iPad and keeps clear of the board's own chrome | P1 | S | fable | medium | — | Direct manipulation. |
| 20 | [BD-21](board/issues/21-keyboard-zoom-and-presets.md) | Keyboard zoom, and zoom presets that keep the view's centre | P1 | S | fable | low | — | Direct manipulation. |
| 21 | [BD-40](board/issues/40-distinct-board-colours.md) | Board colours stay distinct in dark mode, and selection has its own colour | P1 | S | fable | medium | — | Direct manipulation: the selection token that BD-19's hover ring and BD-08's halo use. |
| 22 | [BD-19](board/issues/19-hover-outline.md) | The shape under the pointer is outlined in Select | P1 | S | fable | low | BD-05, BD-10, BD-40 | Direct manipulation. After BD-40, whose selection token it draws in. |
| 23 | [BD-22](board/issues/22-groups.md) | Groups: should the board keep them? | P1 | M | opus | medium | — | Direct manipulation; waits for Brian's answer. |
| 24 | [BD-23](board/issues/23-drawing-scorecard.md) | A geometric scorecard gates agent drawings (the machine half of ST-09) | P0 | M | opus | high | — | Foundation for agent drawings; the machine half of ST-09. Scores the committed fixtures, so it needs no ST-08. |
| — | [ST-08](stations/issues/08-board-authoring-is-tends.md) | Board authoring is Tend's | P1 | M | opus | medium | — | Stations; gates only the helper-layout tickets (BD-24–26, BD-30, BD-31), not BD-23, BD-27 or BD-28. |
| 25 | [BD-27](board/issues/27-edge-labels-on-their-arrow.md) | Edge labels stay on their arrow and clear of each other | P0 | M | opus | high | BD-23 | Agent drawings. `packages/boards` only, so it starts after BD-23 without ST-08. |
| 26 | [BD-24](board/issues/24-sources-on-first-rank.md) | Every source node starts on the first rank, and a join sits below all its parents | P0 | S | opus | medium | ST-08, BD-23 | Agent drawings; an audit blocker. First after ST-08; points the scorecard's generator at `tend/kit`. |
| 27 | [BD-25](board/issues/25-boxes-sized-to-labels.md) | Boxes are sized to their own labels, with compact gaps | P0 | S | opus | medium | BD-24 | Agent drawings. |
| 28 | [BD-26](board/issues/26-layered-layout.md) | Parents sit centred over their children, and crossings are reduced | P0 | M | opus | high | BD-25 | Agent drawings; an audit blocker. |
| 29 | [BD-28](board/issues/28-ports-and-separate-channels.md) | Arrows spread along a side and never share a trunk | P1 | M | opus | high | BD-23 | Agent drawings. `packages/boards` only, so it starts after BD-23 without ST-08. |
| 30 | [BD-29](board/issues/29-one-connector-style.md) | An arrow keeps one connector style: flowchart arrows stay elbowed | P1 | M | opus | high | BD-23 | Agent drawings; waits for Brian's answer. |
| 31 | [BD-30](board/issues/30-lenient-mermaid.md) | The flowchart reader accepts the Mermaid agents actually write | P1 | M | opus | medium | ST-08 | Agent drawings. |
| 32 | [BD-31](board/issues/31-beside-avoids-everything.md) | "Beside" avoids every shape on the board, ink included | P1 | S | opus | medium | ST-08 | Agent drawings. |
| 33 | [BD-32](board/issues/32-reveal-agent-additions.md) | What an agent adds is revealed where the person is looking | P1 | M | fable | high | — | Agent drawings. |
| 34 | [BD-33](board/issues/33-wrap-long-flows.md) | A long flow wraps into rows so a diagram reads at Fit | P1 | S | opus | medium | BD-26 | Agent drawings. |
| 35 | [BD-34](board/issues/34-real-glyph-widths.md) | Board text measures real glyph widths and balances its lines | P1 | M | opus | high | — | Agent drawings. Decides one font (Geist) for the canvas and the image. |
| 36 | [BD-35](board/issues/35-box-label-sizes.md) | Box labels take a size | P1 | S | opus | medium | — | Agent drawings; waits for Brian's answer. |
| 37 | [BD-36](board/issues/36-guidance-checks-content.md) | The board guidance asks agents to check content, not repair layout, and flowcharts take a title | P1 | S | opus | medium | BD-24, BD-26, BD-27, BD-28 | Agent drawings. |
| 38 | [BD-37](board/issues/37-subgraph-frames.md) | `subgraph … end` draws a titled frame around its nodes | P2 | S | opus | medium | BD-30, BD-26 | Agent drawings; polish. |
| 39 | [BD-38](board/issues/38-incremental-revision.md) | Revising a flowchart keeps the drawing's lines straight | P2 | S | opus | medium | BD-26 | Agent drawings; polish. |
| 40 | [BD-39](board/issues/39-one-file-card-face.md) | The file card looks the same in the agent's image and on the canvas | P2 | S | fable | medium | — | Agent drawings; polish. |
| 41 | [BD-41](board/issues/41-solid-ink.md) | Ink is drawn solid while the pen is down | P0 | S | fable | low | — | Apple Pencil and ink. |
| 42 | [BD-42](board/issues/42-pencil-device-probe.md) | A Pencil probe page reports what Safari gives the board | P0 | S | opus | medium | — | Foundation for ink: the probe page Brian runs in BD-52. |
| 43 | [BD-52](board/issues/52-pencil-probe-runs.md) | Brian runs the Pencil probe on his iPad, before and after the ink work | P0 | S | opus | low | BD-42; second run BD-43, BD-44, BD-45 | Brian's checkpoint: Safari facts on his iPad set the ink thresholds; the second run checks the result. |
| 44 | [BD-43](board/issues/43-wet-ink-layer.md) | Wet ink is drawn outside React, from every coalesced sample | P0 | M | fable | high | BD-05, BD-41 | Apple Pencil and ink; an audit blocker. |
| 45 | [BD-44](board/issues/44-palm-rejection.md) | A resting palm never marks the sheet or pans it | P0 | S | fable | medium | — | Apple Pencil and ink. |
| 46 | [BD-45](board/issues/45-pen-keeps-its-tool.md) | The Pencil keeps its own tool, and fingers navigate | P0 | M | fable | high | BD-04, BD-08, BD-13 | Apple Pencil and ink. The pen inks in an ink tool and selects with Lasso; its slot starts on Pencil. |
| 47 | [BD-46](board/issues/46-safari-touch-safety.md) | Safari cannot scroll, zoom or call out the page from the board's chrome | P1 | S | fable | low | — | Apple Pencil and ink. |
| 48 | [BD-47](board/issues/47-eraser-sweeps.md) | The eraser catches a fast swipe and shows its reach | P1 | S | fable | medium | — (soft: BD-10, BD-43) | Apple Pencil and ink. |
| 49 | [BD-48](board/issues/48-pressure-per-point.md) | Paths keep the pen's pressure per point | P1 | M | opus | high | — | Apple Pencil and ink; waits for Brian's answer. |
| 50 | [BD-49](board/issues/49-variable-width-ink.md) | Ink renders as a smooth, variable-width outline on the canvas and in the agent's image | P1 | M | fable | high | BD-43, BD-48 | Apple Pencil and ink. |
| 51 | [BD-50](board/issues/50-pencil-hover-mark.md) | Pencil hover shows the ink's colour and width, or the eraser's reach | P2 | S | fable | low | — | Apple Pencil and ink; polish. |
| 52 | [BD-51](board/issues/51-agents-read-ink.md) | Agents read the person's ink by what it touches | P2 | S | opus | medium | — | Apple Pencil and ink; polish. |

| Rank | ID | Title | Tier | Diff | Model | Effort | Blocked by | Why here |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | SDK-03 | Pluggable agent transport | P0 | L | opus | xhigh | B1, B2 | Heads Lane 0. PR #231: code ~15 reversals; ticket status is stale. |
| 2 | CS-15 | Hosting daemon revives what it stopped | P0 | L | opus | high | — | Brian's ruling; #239 must rebase on it; OTA updates keep agents alive. |
| 3 | AG-01a | Claude Code adapter (split of AG-01) | P0 | M | opus | high | SDK-03, CS-15, B2, B9 | First program. PR #239: drop CLAUDE_CONFIG_DIR. |
| 4 | AG-01b | Codex adapter (split of AG-01) | P0 | M | opus | high | AG-01a, B2, B9 | Second program. PR #241: drop forced approvalPolicy; real-binary fixtures. |
| 5 | AG-01c | OpenCode adapter over ACP (split of AG-01) | P0 | M | opus | high | SDK-03, B2, B9 | Third program. PR #242: code 3 answers, ask 3. |
| 6 | LD-02 | Getting-started for a stranger | P0 | S | opus | medium | SDK-03 | Docs half done. PR #233: rework to dropdown-only. |
| 7 | REL-02 | Alpha gate in minutes | P0 | M | opus | high | B1 | PR #230: resolve conflicts, fix 2 contention tests, measure. The review's "done" is stale. |
| 8 | LD-04 | Personal vocabulary out of core | P0 | XS | opus | low | — | Small remainder after #228; strings a stranger reads. |
| 9 | LD-05 | Generalize Mac/devbox roles | P0 | S | opus | medium | — | Doc change; specs still cite brian-setup paths. |
| 10 | CH-02 | Drain in-flight turn on shutdown | P0 | M | opus | high | #282 merged | Launch subset; conversation-host, so after Lane 0 lands. |
| 11 | REL-01 | Signing credentials | P0 | L | human | high | B8 | Every install waits; only Brian's accounts. |
| 12 | LD-01 | First signed release | P0 | L | human | high | REL-01 | No alpha tag exists; the stranger's download. |
| 13 | REL-04 | In-app updates | P0 | L | human | high | REL-01 | Updater built; N→N+1 proof needs key, public repo, two tags. |
| 14 | ST-12 | Determinism-line ADR | P0 | XS | human | low | B7 | Stations #1; signing gates ST-13/15/18. |
| 15 | ST-03 | Stock vs customizable launch | P0 | S | human | medium | B4 | Stations #2; sets LD-02's scope and the second launch. |
| 16 | ST-02 | The name | P0 | XS | opus | low | B13 | Record shipped "Station"; LD-04 rides on it. |
| 17 | HR-03 | Failures shown where they happened (was: Inbox flooded by action failures) | P0 | M | human | high | B12 | Stranger's first Inbox; agent builds the day after the decision. |
| 18 | CS-08 | Reap worker processes | P0 | XS | human | low | — | Built; only the Linux timing on dev-brian remains. |
| 19 | LD-07 (closed 2026-09-23) | Drop relay page door | — | — | — | — | — | Closed: the daemon half landed in #201. The follow-on is LD-10. |
| 20 | CS-13 | Boot revive outlives handover | P1 | S | opus | medium | CS-15 | Follows CS-15; narrow Outcome to Mac-hosted sessions. |
| 21 | SDK-02 | Conversation verbs opaque to the program | P1 | L | opus | high | SDK-03 | Lane 0 follow-through: non-pi programs use the same verbs. |
| 22 | ST-08 | Board authoring is Tend's | P1 | M | opus | medium | B10 | Stations #3; subtracts example code; absorbs SDK-09. |
| 23 | WB-07 | Board helpers re-derive boards | P1 | XS | opus | low | ST-08 | Closes into ST-08 by construction. |
| 24 | SDK-09 | Board verbs in the kit | P1 | S | opus | low | B10 | Duplicates ST-08; merge into it. |
| 25 | SDK-01 | Await progress, idempotent spawn key | P1 | L | opus | high | #282 merged | Stations #4; ends pi-file parsing; unblocks SDK-05. |
| 26 | SDK-05 | Names are authored text | P1 | XS | opus | low | SDK-01 | Last criterion false until the spawn key exists; closing comment wrong. |
| 27 | SDK-06 | Durable per-context store | P1 | L | opus | high | — | Stations #5; four hand-rolled stores become one. |
| 28 | WF-01 | Collaboration via ordinary contexts | P1 | S | opus | high | B3 | Re-spec against delivery-coordinator; WC-02 waits on it. |
| 29 | WF-02 | Recoverable moves and spawns | P1 | S | opus | medium | WF-01, B3 | Re-spec; delivery-workflow already implements recovery. |
| 30 | WC-02 | Delegation across contexts | P1 | S | opus | high | WF-01, WF-02 | Stations #6; decides which delegation verbs Tend owns. |
| 31 | ST-01 | Pitch sentence and demo | P1 | S | human | medium | ST-03 | Stations #10; fix the defineContext reference to defineStation. |
| 32 | HR-01 | Authored requests, reliable replies | P1 | L | opus | high | #282 merged | Ahead of ST-17/13: the quick reply needs it. |
| 33 | ST-04 | Quick reply | P1 | M | fable | medium | HR-01 | Launch-flagged beyond-chat feature; Fable writes it (D-04). |
| 34 | ST-17 | Jev ledger spike | P1 | M | opus | high | B6 | Plumbing exists in poc/; run and report on the ticket. |
| 35 | ST-13 | Default decided face | P1 | L | opus | high | ST-12; ST-16 (step 2 only) | Step 1 uses no model; can start once the ADR is signed. |
| 36 | ST-15 | Typed verdict tools | P1 | M | opus | high | ST-12 | Stations #17; fold into the ADR's consequences if small. |
| 37 | WC-11 | Tool call across restart wedges session | P1 | L | opus | xhigh | re-spec, CH-02 | High-value runtime wedge; same ground as CH-02/CS-15. |
| 38 | SDK-07 | Validate read | P2 | M | opus | medium | — | Lane C lead; ST-07's install gate; deletes builder's compiler copy. |
| 39 | CS-16 | Hosted transfer refused once | P2 | M | opus | high | re-spec | Real flake on landings; cause is one of ~15 throw sites. |
| 40 | WC-09 | Worker in a node is away | P2 | M | opus | high | — | Roster orphans sub-workers; spec complete. |
| 41 | WC-10 | Vanished worker is a departure | P2 | S | opus | medium | — | Small not-found case in lane-naming.ts. |
| 42 | CFG-04 | Respect authored names/attention | P2 | M | fable | medium | — | Unblocks HR-02; sort-by-state still in sidebar-model. |
| 43 | HR-02 | Requests across devices | P2 | M | fable | medium | HR-01, CFG-04 | In progress; Stations parks it after ST-04. |
| 44 | CFG-03 | User-owned guidance | P2 | S | opus | medium | — | Unblocks SS-05, CA-04, WF-05. |
| 45 | CFG-01 | No-fork conversation presentation | P2 | S | fable | medium | re-spec | Seam landed 2026-09-14; reconcile remaining Fable proposals. |
| 46 | CH-01 | Kit promotion of chat components | P2 | S | opus | medium | re-spec | Kit `chat.tsx`/`conversation.tsx` exports and the 2026-09-14 ADR exist, but all 3 criteria are unchecked. Verify the pinned props against CFG-01, then close or narrow. |
| 47 | CFG-02 | Pi extension interpretation | P2 | L | opus | high | — | CFG-01 blocker cleared; unstarted; after the stock launch. |
| 48 | CFG-05 | Provider credentials seam | P2 | L | opus | high | B11 | Four credential paths become one; the forwarding question comes first. |
| 49 | SDK-04 | Icon and tone, not workflow words | P2 | L | opus | medium | — | Generality; serialize with other inbox.ts work. |
| 50 | SDK-08 | Durable context-to-context request | P2 | L | opus | high | B18 | A new SDK verb that needs a ruling first. |
| 51 | SDK-10 | Core vs user configuration | P2 | XL | opus | xhigh | B14 | Audit sits on an unmerged branch; split before build. |
| 52 | EFF-06 | Effect-native pi client | P2 | M | opus | high | #282 merged | Rewrites the file #231 makes the reference adapter. |
| 53 | CS-09 | Refused stream says why | P2 | M | opus | high | — | Diagnosability; not on the launch path. |
| 54 | CS-10 | Running workers resume after reset | P2 | XL | opus | xhigh | CS-15, re-spec | Shape depends on CS-15; header understates the dependency. |
| 55 | CS-12 | Full suite in minutes | P2 | L | opus | medium | REL-02, B20 | Overlaps REL-02; re-measure after #230, then narrow or close. |
| 56 | TEL-01 | Signal contract, one trace | P2 | L | opus | high | — | EFF-01 blocker satisfied; nothing built yet. |
| 57 | TEL-02 | Resource/lifecycle signals | P2 | L | opus | high | TEL-01 | Follows TEL-01. |
| 58 | TEL-03 | Capture and local viewer | P2 | L | opus | high | TEL-01 | Follows TEL-01. |
| 59 | CB-02 | Workers create and use contexts | P2 | L | opus | high | — | In-place replace shipped; creation and remote publication remain. |
| 60 | CB-01 | Context via agent session | P2 | S | opus | low | ST-03 | Largely shipped; verify empty Home and devices, then close. |
| 61 | CA-01 | Authoring friction audit | P2 | S | opus | medium | — | Sets the scope of CA-02 to CA-04. |
| 62 | CA-03 | Preview arbitrary contexts | P2 | M | opus | high | CA-01 | The builder's preview path; second-launch authoring. |
| 63 | CA-02 | Editable examples | P2 | M | fable | medium | CA-01, ST-03 | Stations parks it: the natives ST-05 detaches. |
| 64 | CA-04 | Teach context authoring | P2 | S | opus | medium | CA-02, CA-03 | Last link of the authoring chain. |
| 65 | CA-05 | Sections born in their own words | P2 | S | opus | medium | — | Fully specified refactor; relabel ready-for-agent. |
| 66 | WF-03 | Relationships and movement view | P2 | M | fable | medium | WF-01 | delivery-workflow's view already does most of it; re-spec. |
| 67 | WF-04 | Steer via context controls | P2 | S | opus | medium | WF-02, WF-03 | Pause/Resume already exists; re-spec. |
| 68 | WF-05 | Teach agents to evolve contexts | P2 | L | opus | high | WF-01, CB-01, CA-04, CFG-03 | End of the authoring chain. |
| 69 | WC-03 | Remaining live checks | P2 | S | opus | medium | — | Decide which live behaviors still need proof. |
| 70 | WC-06 | Draft tests before the press | P2 | M | opus | high | B19 | Only a docs workaround has shipped. |
| 71 | SS-01 | Files beside a session | P2 | S | fable | low | B5 | DK-03 covers it; close and move the residual. |
| 72 | SS-04 | Human code contributions | P2 | S | fable | low | B5 | DK-03's editor ships most of it; verify the TSX LSP proof. |
| 73 | SS-02 | Diff comments | P2 | M | fable | medium | SS-01 | Unblocks WC-04. |
| 74 | WC-04 | Agent mail vs human chat | P2 | M | fable | medium | SS-02 | Data split exists (D-06); presentation remains. Its criteria route SS-02's review, so it follows SS-02 (the ticket header's "none" is stale). |
| 75 | SS-03 | Browser beside a session | P2 | L | opus | high | re-spec | Transport already decided in the spec; the ticket should cite it. |
| 76 | WB-01 | Spawn from a shape | P2 | S | fable | medium | — | Backend proven; device parity check only. |
| 77 | WB-04 | File ranges on the board | P2 | M | fable | high | SS-01, B15 | Still names the superseded evidence kind. |
| 78 | WB-05 | Browser snapshots on the board | P2 | L | opus | high | SS-03 | Retention policy undecided; low value. |
| 79 | UX-04 | Home, empty and populated | P2 | M | fable | medium | — | Verify against the real Context Builder entry point. |
| 80 | UX-06 | Status clarity | P2 | M | fable | high | — | UX-09 done; frontend work goes to Fable (D-04). |
| 81 | UX-05 | Identity in dense navigation | P2 | M | fable | medium | — | TDA-14 landed; narrow to what remains. |
| 82 | UX-01 | Touch controls | P2 | M | fable | medium | — | Unimplemented Lane C work. |
| 83 | UX-02 | Software keyboard | P2 | M | fable | medium | — | Needs a device, or accept simulator-only evidence. |
| 84 | UX-03 | Pairing and recovery | P2 | M | fable | medium | — | The physical camera check stays on the checklist. |
| 85 | UX-07 | Keyboard and assistive navigation | P2 | L | fable | high | — | UX-07-1 landed; the remaining paths are open. |
| 86 | UX-08 | Type, hierarchy, contrast | P2 | L | fable | high | — | Nine shared-system proposals unimplemented. |
| 87 | ST-06 | Native switches in Settings | P2 | M | fable | medium | ST-03 | Claimed build is absent; second launch. |
| 88 | ST-05 | Two doors, detach | P2 | S | fable | medium | ST-03, CA-02 | Second launch; the rename to Customize landed. |
| 89 | ST-10 | Context with no agent | P2 | M | opus | high | — | Proof of SDK generality; after the stock launch. |
| 90 | CH-03 | Fork and branch tree | P2 | M | fable | medium | #231 rework | Overlaps #231's "branch from an earlier message" reversal. |
| 91 | ST-07 | Install from URL | P3 | L | opus | high | SDK-07, ST-06, re-spec | Second launch; three open questions. |
| 92 | ST-14 | Honest eval set | P3 | M | opus | medium | ST-17 | Parked behind ST-17. |
| 93 | ST-18 | Rules proposed, not written | P3 | L | opus | high | ST-12, ST-14 (fixtures) | Stations #14. ST-14's ledger and presses are its fixture source, and ST-14 is parked, so it follows ST-14. |
| 94 | ST-16 | Inference endpoint | P3 | L | human | high | ST-17, CFG-05 | Needs info: hosting, model, budget. |
| 95 | ST-20 | Compose in memory | P3 | L | opus | high | — | Brian: "ok as a follow-up". |
| 96 | ST-09 | Drawing vs typing benchmark | P3 | M | opus | high | — | For when the board is next touched. |
| 97 | EFF-04 | Session/stream orchestration | P3 | M | opus | high | — (EFF-02 done) | The two remaining criteria (custody/ordering preservation, overload/disconnect verification) sit alongside final-phase PERF work. |
| 98 | EFF-05 | Finish the runtime model | P3 | L | opus | high | EFF-04, TEL-01/02, hardware | Remaining gates are device checks and final-phase work. |
| 99 | PERF-01 | Harness and baseline | P3 | L | opus | high | — | Final phase (D-08); reuse tooling/benchmarks. |
| 100 | PERF-03 | Load and stress | P3 | L | opus | high | PERF-01 | Final phase. |
| 101 | PERF-04 | Soak and recovery | P3 | L | opus | high | PERF-01 | Final phase. |
| 102 | PERF-02 | Persistence growth / SQLite | P3 | L | opus | xhigh | PERF-01, PERF-03 | Final-phase research. |
| 103 | PERF-05 | Regression reports | P3 | M | opus | medium | PERF-01 | Final phase. |
| 104 | UX-10 | Leaf loader | P3 | L | human | high | B21 | Paused by Brian 2026-09-14. |
| 105 | UX-11 | Blender workflow notes | P3 | S | opus | low | — | Paused together with UX-10. |
| 106 | CH-04 | Transcript extension surfaces | P3 | XS | human | low | CFG-02, B16 | Waiting on triage (Lane D). |
| 107 | CH-05 | Floating chat windows | P3 | XS | human | low | B16 | Waiting on triage; the desk has shipped. |
| 108 | CH-06 | Remove a queued prompt | P3 | XS | human | low | pi upstream | Needs info on pi's upstream. |
| 109 | SS-05 | Visual pairing skills | P3 | L | opus | high | CFG-03, SS-01–04, WB-04/05 | Waiting on triage and six tickets. |

**Where this deviates from the 2026-09-16 ranking:**
- **REL-02:** stays first in Lane A, but the work is now "land #230", not "build". The per-ticket review marked it done. That is stale, because #230 still has conflicts and failing contention tests, so it stays open.
- **LD-03:** leaves Lane A. It is built, so it closes.
- **CH-01:** leaves Lane A for P2 re-triage. The kit exports and the ADR exist, but the ticket is still ready-for-agent with no criterion checked, so it does not close.
- **SDK-05:** drops from Lane A #7 to P1, after SDK-01. Its last criterion cannot be true without the spawn key.
- **LD-02:** now follows SDK-03, because #233 is stacked on #231.
- **CS-15:** enters P0 (it was filed after 2026-09-16). It is Brian's revive ruling and a rebase requirement for #239.
- **ST-12, ST-03, ST-02:** enter P0. Stations was unplaced on 2026-09-16, and these three decide the stock launch.
- **ST-02:** moves ahead of Stations #3 to #8. It only records a shipped word, and LD-04 rides on it.
- **HR-01, ST-04:** move ahead of ST-17, ST-13 and ST-18. ST-04 is the one launch-flagged beyond-chat feature, and ST-13/ST-18 wait on other tickets anyway.
- **ST-18:** moves from Stations #14 to P3, right after ST-14. It needs ST-14's ledger as its fixture source, and ST-14 stays parked.
- **WC-04:** now follows SS-02, because its criteria route SS-02's submitted review.
- **DK-09:** leaves Lane B. It is built and no human decision was found, so it closes when Brian confirms.
- **AG-01:** leaves Lane D. Lane 0 overrides the exclusion (Brian needs to record that, B9).
- **WF-01, WF-02:** move from Lane C to P1, as re-spec only. Stations #6 (WC-02) waits on them.
- **CS-13, SDK-02, WC-11:** move from Lane C to P1. They directly follow CS-15 and SDK-03, and are the same runtime ground as CH-02.

## Waves

Each wave has at most 2 code assignments, per the success.md cap. Haiku passes, docs work and Brian's items run alongside.

| Wave | Goal | Build (≤2) | Alongside | Gate |
| --- | --- | --- | --- | --- |
| W0 | Brian clears the decisions that stall everything. | — | B1, B2, B9, B3, B4, B6, B7, B8, B12, B13, B17; CS-08 timing; start the ST-01 draft | none |
| W1 | Unjam CI and land the gate. | REL-02 (#230: test-shards, package.json, relay test, 2 contention tests) ‖ SDK-03 (#231 rework on its branch: daemon conversations/transport, protocol) | Brian merges #287, then #285, then #230 rebases. Haiku closing batch (backlog/** only). LD-04 (strings, comments). | B1, B2 |
| W2 | Revival and first run on the reworked transport. | CS-15 (session-host revive) ‖ LD-02 (#233, rebased) | LD-05 (backlog specs); ST-02 record (concepts.md) | W1 SDK-03 |
| W3 | The first and third adapters. | AG-01a (#239, rebased on CS-15) ‖ AG-01c (#242) | Brian's CS-15 `systemctl` proof | W2 |
| W4 | Close Lane 0 as one landing PR. | AG-01b (#241, stacked on #239) ‖ CS-13 (Mac boot sweep) | Rebuild #282 and run the full gate. Brian merges it; close the 5 superseded PRs. | W3 |
| W5 | Launch-path runtime and Inbox. | CH-02 (conversation-host drain) ‖ HR-03 (inbox.ts admission) | LD-07b had already landed (#201); LD-10 per B17. LD-01 and REL-04 run as soon as REL-01 lands. WC-11 re-spec. | #282 merged, B12 |
| W6 | The first Stations subtractions. | ST-08 with SDK-09 merged in (board authoring into tend/kit) ‖ SDK-01 (await and spawn key) | WB-07 close (haiku); WF-01/WF-02 re-spec (ticket comments only); ST-01 (Brian) | B10 |
| W7 | Names, store, restart wedge. | SDK-06 (state document store) ‖ WC-11 (action-call recovery) | SDK-05 (worker-launch displayName); ST-17 spike (poc/ only, report) | SDK-01, CH-02 |
| W8 | Delegation and a program-neutral surface. | WC-02 (worker-delegation lib) ‖ SDK-02 (public conversation verbs) | — | WF-01/02 re-spec, SDK-01 |
| W9 | The quick reply's substrate, and verdicts. | HR-01 (inbox, action results) ‖ ST-15 (prs station tools) | — | ST-12 signed, SDK-02 |
| W10 | Beyond chat. | ST-04 (Fable, renderer pop-over) ‖ ST-13 step 1 (default face) | — | HR-01, ST-12 |

## Spec work before build

| Ticket | The one question that unblocks it |
| --- | --- |
| SDK-03 | Which of the ~15 reversals are acceptance criteria, and is the PR body's §9.26 close-on-send dead? |
| AG-01a/b/c | For each program, what does "never override provider setup" mean for its config directory and approval policy? (B2) |
| WC-11 | After a restart, what is the re-readable result of an in-flight call: replay it, fail it with a reason, or ask the agent? |
| CS-10 | Does the interruption notice live in the daemon (a generic fact) or in the Workers station, once CS-15 lands? |
| CS-16 | Which throw site refuses the first transfer? Make each `refused()` name its check, as WC-07 did, then reproduce. |
| CS-12 | Once #230 lands, what does the full suite still owe beyond REL-02's shards? (B20) |
| ST-06 | Did the switch ever land, and does the stock cut still want switches? (B4) |
| ST-07 | Does an installed station run on a remote machine from the Mac's copy, or from its own pin? |
| ST-16 | Self-hosted inference or an approved provider, which model, and what budget? |
| SDK-10 | Land the branch's audit, or redo it on main? (B14) |
| SDK-05 | Correct the wrong closing comment and add "Blocked by: SDK-01". Is the join key really gone once the spawn key ships? |
| CFG-01 | Which of the eight Fable conversation proposals are still unbuilt after the 2026-09-14 landing? |
| CH-01 | Do the kit's `chat.tsx`/`conversation.tsx` exports and the 2026-09-14 ADR already meet all three criteria (components moved, CFG-01 props pinned, no visual change)? If so, check the boxes and close it. |
| CB-01 | What remains beyond the empty-Home entry point and device triggering? |
| SS-01, SS-04 | Close via DK-03, with the conversation-post gap moved to a new ticket? (B5) |
| SS-03 | Which authenticated-site fixture? The ticket must also cite the transport the spec already decided. |
| WF-01 to WF-05 | Does delivery-coordinator count as the PR case? (B3) Then log its evidence on each ticket. |
| WB-04 | Keep excerpt bytes, or preview plus a stale flag? (B15) |
| WB-05 | What size and lifetime bound applies to retained snapshots? |
| SS-05 | Is pi still the only program, now that Lane 0 exists? |
| CH-04, CH-05 | Which surfaces are wanted before launch? (B16) |
| CH-06 | Has pi upstream shipped queue removal? |

## Splits, duplicates and conflicts

| Kind | Tickets | Finding | Action |
| --- | --- | --- | --- |
| Conflict | Lane 0 (2026-09-16), #231, #239, #241 | "Never bypass" vs. "providers own permission policy". #239's CLAUDE_CONFIG_DIR and #241's forced approvalPolicy each contradict one ruling or the other. | B2: record the later ruling and strip both overrides. |
| Conflict | decisions.md, success.md, AG-01 | "AG-01 excluded" vs. Lane 0 and three adapter PRs. | B9: lift the exclusion. |
| Split | AG-01 | One ticket, three programs, three PRs. | AG-01a Claude Code (#239), AG-01b Codex (#241), AG-01c OpenCode (#242). |
| Conflict | REL-02 review vs. #230 | The reviewer read REL-02 as done from main, but #230's merge gates are unmet. | Keep it open and out of the close-now count; land #230. |
| Conflict | CH-01 evidence vs. ticket | Kit exports and the 2026-09-14 ADR exist, but the ticket is ready-for-agent with all criteria unchecked. | Don't close it. Re-triage against the criteria as written (rank 46). |
| Duplicate | CS-12, REL-02 | Both are about making the test suite fast. | Re-measure after #230, then narrow CS-12 to what's left or close it. |
| Duplicate | SDK-09, ST-08, WB-07 | The same boardPlace/boardFlowchart move. | Merge SDK-09 into ST-08; WB-07 closes when ST-08 lands. |
| Duplicate | SS-01, SS-04, DK-03 | The desk editor ships most of both. | B5: close them. File one ticket, "a context posts a line to the conversation", which also covers DK-02/DK-03's residual. |
| Duplicate risk | WF-01 to WF-05, delivery-coordinator/-workflow | Prior art that no ticket mentions. | Log it on each ticket before any agent picks one up. |
| Overlap | CH-03, #231 | "Branch from an earlier message" is one of the reversals. | Take CH-03's UI after #231 settles the data model. |
| Overlap | CH-02, WC-11, CS-15, CS-10, CS-13 | All are about in-flight work and revival across a restart. | One owner at a time: CS-15, then CS-13, then CH-02, then WC-11, then CS-10 (implementation-passes hotspot). |
| Overlap | EFF-06, #231 | `pi-rpc-client.ts` becomes the reference adapter in #231. | EFF-06 goes after #282. |
| Overlap | HR-01, HR-02, HR-03, WC-04, SDK-04 | All touch `sessions/inbox.ts`. | Serialize: HR-03, then HR-01, then HR-02/SDK-04, then WC-04. |
| Stale claim | ST-06 | "Built in PR B", but the code is absent. | Reopen and re-spec (see above). |
| Stale claim | SDK-05 | The closing comment is false: `worker-launch.ts:365` still prefixes the key. | Correct it and add the SDK-01 blocker. |
| Stale header | CS-10, CS-13, TEL-01, CFG-02, WC-04, ST-18 | CS-10 says "Blocked by: none" but depends on CS-15. CS-13's Outcome is wider than its comment. TEL-01 (EFF-01) and CFG-02 (CFG-01) have blockers that are already cleared. WC-04 says "none" but its criteria need SS-02. ST-18 lists only ST-12, but it takes its fixtures from ST-14. | Fix in the haiku batch. |
| Split | SDK-10 | XL across three phases. | Split into the audit, one ticket per feature move, and a primitives batch (refile SDK-11 to SDK-13 on main). |
| Split | UX-10 | Art direction vs. mechanical migration. | UX-10a (Brian, paused) and UX-10b (migrating the 31 sites, Fable). |
| Split | LD-02 | Docs are done; the first-run check is in #233. | Close LD-02a (docs); LD-02b is #233. |
| Narrow | UX-05, UX-07, WB-01, CB-01 | Slices have landed (TDA-14, UX-07-1, the backend flow, the builder). | Narrow each ticket to what remains. |
| Backfill | Desk file explorer (cba74dea) | Git-aware tree, fuzzy ⌘P and highlighting shipped with no ticket. | File a done ticket for traceability. #287 and #285 need no ticket. |
| Unmerged branches | ST-02, SDK-10, UX-10 | `claude/base-stations`, `claude/sdk-10-core-not-config` and 3 leaf branches. | Decide in B13, B14 and B21; don't fast-forward any of them blindly. |

## Model and effort mix

| Model | P0 | P1 | P2 | P3 | Open total |
| --- | --- | --- | --- | --- | --- |
| opus | 11 | 16 | 31 | 14 | 72 |
| fable | 0 | 1 | 22 | 0 | 23 |
| human | 8 | 1 | 0 | 5 | 14 |

| Effort | low | medium | high | xhigh |
| --- | --- | --- | --- | --- |
| Open rows | 14 | 37 | 53 | 5 (SDK-03, WC-11, SDK-10, CS-10, PERF-02) |
| Close now | 24 | — | — | — |

**Scheduling.** The critical path is Brian, not model spend: 8 of the 19 P0 rows are his, and B1 and B2 alone gate 7 P0 rows. No close-now ticket is deleted until an Opus proof shows every acceptance criterion done, with the tests that pin it run. Keep xhigh for the runtime tickets only. Per D-04, renderer work inside an Opus row goes to Fable. Most of the Fable load is P2 UX and second-launch work, so it can queue behind Lane 0 without idling. Nothing in P3 should get Opus time until the stock launch ships.

## Feature-level spec notes

### stations
- The Stations spec/backlog gives no hint that the naming decision in ST-02 has effectively already been made and substantially shipped: packages/tend/src/context-config.ts:316 defines `defineStation` as the primary export with `defineContext` kept only as a deprecated alias (line 382), and Settings already uses the tab label "Stations" (packages/renderer/src/shell/SettingsPage.tsx:45). A further, more complete rename (StationConfig/StationProps/tend.station.ts/stations.* RPC prefix, commit 45848740) sits on the unmerged remote branch origin/claude/base-stations. None of this is recorded in backlog/concepts.md as ST-02 requires, so the ticket reads as open when the practical decision has already been taken and partly executed.
- ST-11 (defineContext reads in one screen) is effectively done already: packages/tend/src/context-config.ts holds the whole DSL type set and defineStation/defineContext with per-key documentation, and packages/tend/src/index.ts just re-exports. Status should move from ready-for-agent toward done, with only a terminology correction (defineContext -> defineStation).
- ST-19 (Fix with an agent) is fully built and tested (daemon commit 096a3a1, renderer commit 415afe5): apps/daemon/src/transport/procedures.ts `stations.repair`, apps/daemon/src/contexts/context-hosting.ts gravestone rehoming, apps/daemon/src/sessions/session-host.ts `moveAll`, and matching tests in procedures.test.ts, context-hosting.test.ts and session-host.test.ts. It should close as done rather than sit at in-progress.
- ST-06's 2026-09-20 comment claiming the native on/off switch and `stations.json` were 'Built in PR B' does not match the current tree: packages/renderer/src/shell/SettingsPage.tsx (lines 598-694) shows only Configure/Customize/Open presses for shipped stations, a `shipped` chip (not the ticket's `native`/`native · core`/`native · needs Linear` taxonomy), and no switch or `stations.json` anywhere in the daemon. The later hosting/rename work (commit e7baf19, and the #270 slices for ST-19) appears to have superseded or never actually landed that switch. This matters because ST-07 is blocked on ST-06 being real.
- backlog/stations/spec.md's ranked table has two rows both stamped "Rank 2" (ST-19 and ST-03) — likely a copy artifact from re-ranking, worth a quick fix but not a blocking issue.
- poc/dynamic-station already contains a working Jev client and decider (jev-client.ts, jev-decider.ts, jev-decider.test.ts) that ST-17 will reuse; ST-17's own results table (the actual replay output) has not yet been produced despite the plumbing existing.

Index mismatches:

- backlog/README.md's Stations table lists only ST-01 through ST-18; ST-19 (backlog/stations/issues/19-fix-with-an-agent.md, Status: in-progress) and ST-20 (backlog/stations/issues/20-compose-in-memory.md, Status: needs-triage) have no row in backlog/README.md at all, even though both are ranked inside backlog/stations/spec.md's table (ST-19 at rank 2, ST-20 under Parked).
- backlog/README.md's descriptive line for Stations still reads 'the eighteen Stations tickets ST-01–18 filed 2026-09-18/19' — stale now that ST-19 and ST-20 (filed 2026-09-21) bring the project to twenty ticket files.
- backlog/launch-priorities.md's Stations note ('a Stations project exists — sixteen new tickets (ST-01–16)... plus fifteen adopted ones') predates ST-17/18/19/20 and undercounts both the new tickets (18, not 16, once ST-17/18 are included) and now 20 with ST-19/20; it was written 2026-09-16, before the 2026-09-18/19/21 filings, and has not been refreshed since.

### core-stability
- Ranking context (backlog/launch-priorities.md line 15/17) says CS-01–07 are done and CS-08 had no index row as of 2026-09-16; that snapshot is stale in the opposite direction now — CS-08 does have a row, but CS-11–15 (filed 2026-09-21, after that priorities doc) never got one.
- backlog/core-stability/spec.md Evidence line ties the whole feature to the 2026-09-09 audit (six read-only scouts) and frames it as CS-01–07 plus PERF-04/TEL-03 cross-refs; CS-08 through CS-16 are all later, individually-filed incidents (2026-09-11 through 2026-09-22) that the spec never folds in — the feature file is effectively two eras (the audit's seven, and eight ad hoc incident tickets) glued under one status table.

Index mismatches:

- backlog/README.md core-stability table lists only CS-01–10 and CS-16; ticket files CS-11 (issues/11-agent-hears-the-refusal.md), CS-12 (issues/12-full-suite-in-minutes.md), CS-13 (issues/13-boot-revive-outlives-the-handover.md), CS-14 (issues/14-remote-spawn-waits-for-the-agent.md) and CS-15 (issues/15-the-hosting-daemon-revives-what-it-stopped.md) exist on disk with no README row at all — not even a status mismatch, they are simply absent from the index.
- backlog/core-stability/spec.md's own ranked table (which does carry CS-11–15) has no row for CS-16 (issues/16-hosted-transfer-refused-once-per-change.md), filed 2026-09-22, same day as this review.
- backlog/core-stability/spec.md's 'Shape' prose only narrates CS-01–CS-07's sequencing; it says nothing about CS-08–CS-16, so the spec no longer describes the feature's current scope (9 of 16 tickets, including two 'done' ones, are outside its narrative).

### desk
- backlog/desk/spec.md's 'Relationship to other features' section still calls the shared module `lib/pairing-desk.tsx` / `lib/worker-desk.tsx` and the authored context `examples/contexts/brian/contexts/workers/`, `lib/worker-desk.tsx`. The file has since moved (station rename + desk split, #269-274, landed 2026-09-21 per commit cba74dea) to `examples/contexts/brian/contexts/workers/desk/worker-desk.tsx`; `git log` confirms the old path has no history after the move. Several DK tickets' own file citations (DK-01 §'What building it changed', DK-11's line-number citations into `worker-desk.tsx`) are keyed to the pre-move file and will not match current line numbers.
- A substantial unticketed feature landed in this cluster's territory after DK-13: commit cba74dea ('the file explorer follows git, ⌘P finds anywhere — files · symbols · content — and files wear their own grammar', evidence in backlog/desk/evidence/2026-09-21-file-explorer/) adds git-status-aware tree rows, a fuzzy file/symbol/content finder in ⌘P, and per-language syntax highlighting — none of which is described by any DK-01..13 ticket. It builds directly on DK-02's ⌘P door and DK-10/DK-11's tree layout. Worth either backfilling a ticket for it (so the README/spec reflect what shipped) or noting in spec.md that this ground extends past the original DK round.
- backlog/desk/spec.md's scope note about DK-10 (a compiler bug in `apps/daemon/src/contexts/context-view-styles.ts` swallowing classes inside array literals) is now stale: DK-10 landed the fix (commit 5f9feb50/635fb238) and its own ticket file records the fix and evidence. The spec.md prose still describes the bug as live ('Until it lands, the file region's side-by-side layout is dead code...') without a note that it landed, unlike DK-06's and DK-11's sections which were updated with landing notes.
- DK-03's one unmet acceptance criterion (a line posted into the conversation naming the agent's cue) and DK-02's identical open item ('the agent opening a file... leaves a trace line in the conversation') are both explicitly the same unresolved gap — 'a way for a context to post to a conversation' — and neither ticket, nor any other ticket found in this cluster, owns building that channel. If the whole desk round is to be closed out, this residual gap needs an explicit home (a new ticket) so it isn't silently lost when DK-02/DK-03 close as done.

Index mismatches:

- backlog/desk: DK-13 (backlog/desk/issues/13-a-session-desk-tab-leaves-with-the-session.md, Status: done, created 2026-09-21) has no row in backlog/README.md's desk table — the table stops at DK-12.
- backlog/desk: DK-01, DK-02, DK-05, DK-08 carry Status: ready-for-agent in both the ticket files and backlog/README.md, but every acceptance box in each is checked, each has rendered evidence, and each is confirmed merged on main by git log (bd695b89/a0086db8 DK-01; 39fb1d3c/84538e72 DK-02; c283e70a DK-05; fd1c4012/d974f289/0e81c2d7/34c0047c DK-08). Both the ticket Status: lines and the README rows are stale — launch-priorities.md's Lane C note ('the desk remainder ... read built in their files too — a closing pass') already flags this for DK-01/02/05/08.
- backlog/desk: DK-09 carries Status: ready-for-human in the file and in README, and launch-priorities.md Lane B repeats it verbatim ('Ready-for-human as filed'), but the ticket body says 'Built', all acceptance boxes are checked, two PR review rounds (#113 and a follow-up) are recorded as fixed, and the implementation (sessionKey/sessionOfKey) is present in packages/kit/src/session-key.ts. No open decision for Brian is stated anywhere in the ticket. This reads like the same stale-Status pattern as DK-01/02/05/08 rather than a genuine human-blocker, but flagging rather than overriding launch-priorities.md's explicit classification since no contradicting ruling was found.

### workers+inbox
- workers-collaboration/spec.md is a post-hoc 'questions to revisit' note, not a spec with problem/outcome/acceptance-criteria shape for WC-06 through WC-12 — those five bug/feature tickets aren't mentioned in the spec body at all (see index mismatch above), so the feature-level spec is stale relative to the actual ticket set.
- launch-priorities.md (2026-09-16) still lists WC-02-04/HR-01-02 as open Lane C work and doesn't yet know about WC-05/07/08 landing or WC-12 being filed/fixed (both postdate 2026-09-16); its lane placements for the workers-collaboration and human-requests clusters are the most stale part of that page.
- backlog/decisions.md D-06 ('Inbox is agent -> human attention; Mail is agent <-> agent') is already fully reflected in code (apps/daemon/src/sessions/inbox.ts's Reply/failed-launch split) — WC-04 and HR-02's remaining work is presentation/audit polish on top of an already-decided and partly-built distinction, not a decision still to make.

Index mismatches:

- WC-12 (backlog/workers-collaboration/issues/12-reported-by-mail-still-alarms.md, Status: in-progress) has no row in backlog/README.md — the Workers-collaboration table (README.md lines 309-319) runs WC-01 through WC-11 only. WC-12 is also fully merged (commit 7c99d00a `fix(brian/workers): ... (WC-12)`, folded into the alpha.43/alpha.44 changelog commits 224b672e/bddb6308), so the missing row is doubly wrong: absent, and stale relative to the file's own in-progress line.
- backlog/workers-collaboration/spec.md's '## Tickets' list jumps from WC-05 straight to WC-12, omitting WC-06, WC-07, WC-08, WC-09, WC-10 and WC-11 even though all six are filed, have README rows, and (WC-06/09/10/11) are still open work. A reader following the spec's own ticket list would miss six of twelve tickets in the feature.
- backlog/human-requests/spec.md's '## Tickets' list shows only HR-01 and HR-02; HR-03 (filed 2026-09-09, and per launch-priorities.md 'high for launch') has no row there, though it is correctly indexed in backlog/README.md.

### sdk+agents+builder
- Cluster-wide: SDK-generality tickets (01–09) are unusually well-specified — each states problem/outcome/interface-as-code/acceptance criteria per the audit's own convention ('the interface change as code... those are the product requirements'). Gaps found were about reality drift, not missing definition.
- SDK-05's 2026-09-16 closing comment is factually wrong and should be corrected, not just 'confirmed': it claims 'a reviewer confirms no shipped example still encodes a key into displayName' but examples/contexts/brian/lib/worker-launch.ts:365 still builds displayName as `boundedDisplayName(workerIdentity(slot), goalTitle(entry.goal))` — i.e. still prefixes `worker:<slot>` onto the name, alongside the new `subtitle`. This is because worker-projection.ts:170 and worker-identity.ts still use the name as the crash-safe join key pending SDK-01's real idempotency key. SDK-05 is transitively blocked by SDK-01, which its own 'Open questions' section already says in prose but the 'Blocked by:' header field never states.
- CB-01 is much further along than its `ready-for-agent` status suggests: the shell's `add-context` action calls `newContext(here)` (packages/renderer/src/shell/Shell.tsx:1083), and `examples/contexts/context-builder/` is a full, tested (2,640 lines incl. tend.context.test.ts, tend.view.test.tsx) copy-owned template implementing interview → template copy → preview (compile.ts) → `contexts.load` activation, plus a documented packaged-source recovery script. Most acceptance criteria appear satisfied; what's unverified from static reading is the empty-Home entry point and phone/iPad triggering the same daemon-side flow (UX-04 coordination) and whether CB-02's worker-facing sharing criterion is met.
- CB-02's comment log stops at 2026-09-05 with three staged partial proofs (local create, local replace with `expectedContextId`/`expectedSourceDigest`, and an isolated two-process remote round-trip) and explicitly says CB-02 'remains open' each time. But by 2026-09-21 the shipped Workers station (examples/contexts/brian/contexts/workers/) ships a real, documented, in-production `contextSource`/`replaceContext`/`landReplacement` skill (tend-guidance.ts) that lands source changes through `tend.contexts.load` behind one human press — i.e. a worker-initiated in-place context replace is real and shipped, not just isolated-backend-proven. This is closer to CB-02's ask than the ticket's own comments reflect, though it is self-replacement of the running context rather than creating a wholly new context from nothing, and CB-02's remote devbox→Mac publication, move/spawn continuation, and phone/iPad-observed workflow criteria were not found implemented.
- SDK-10 is the most stale ticket in the cluster: on `main` at 930caad it is still Phase-1-not-started (just the audit plan and a set of unconfirmed candidate classifications). But an unmerged branch `origin/claude/sdk-10-core-not-config` contains a completed 458-line audit table (commit 6d8d8bcd), five ranked batches of feature/primitive moves already executed (workflow board+diagram to kit, session-rename/open-outside/search-fields/group-by moved, ~1,150+ lines relocated), a snapshot-size fix, and three new tickets (SDK-11 ledger, SDK-12 bounded command, SDK-13 managed clone) that don't exist as files in this checkout. That branch also has large unrelated deletions (test-shards.ts, rail-peek.ts) suggesting it may be diverged/stale itself and needs reconciliation, not blind merging. Recommend triage: either land that branch's audit+batches (superseding this ticket's Phase 1) or explicitly determine the branch was abandoned and redo the audit fresh.
- AG-01 is superseded in direction (not just detail) by launch-priorities.md's 'Lane 0' (added 2026-09-16, ahead of Lane A): Brian already chose the order (Claude Code, then Codex, then OpenCode), the boundary (Tend `request` events, never bypassed permission prompts; CLI+guidance file, MCP later) and named SDK-03 as the prerequisite path, plus an explicit orchestration script not yet started. AG-01's acceptance criteria ('select and document the first program') describe a decision Brian has already made; the ticket file itself is silent about Lane 0 and still frames program selection as open.

Index mismatches:

- SDK-10 (backlog/sdk-generality/issues/10-core-not-user-config.md) has no row in backlog/README.md's SDK generality table, which lists only SDK-01–09. The ticket file exists, is filed, cross-referenced from launch-priorities.md's Stations note, and has substantial follow-on work (SDK-11/12/13 filed in commit messages) — but is invisible from the index.

### ux+perf
- ui-ux-audit-2026-09-04/spec.md's device inventory ("an iPhone 17 Pro is booted and several iPad targets are installed") is a point-in-time snapshot from 2026-09-04/05; the spec itself flags this ('Temporary setup and installed build facts must be rechecked rather than assumed current') so it is not stale per se, but every UX ticket that cites simulator/device availability should re-verify before use.
- launch-priorities.md (2026-09-16) places UX-01–09 in Lane C ('ready, not on the launch path') and PERF-01–05 plus UX-10/11 in Lane D ('final phase, paused, excluded'). None of the ui-ux-audit or performance cluster is launch-critical by Brian's own ranking; tickets should not be treated as blocking 'a stranger installs and runs Tend'.
- UX-09 (context-view recovery / TDA-01) is fully implemented and tested (RegionView.tsx, RegionView.test.tsx 'recovering a failed view' block, commits e63475c1/de27448b/9b66b70d/11564c34 'prove the five cases') but its Status: line and the README row both still read ready-for-agent — this is stale relative to the code, not an index mismatch (file and README agree with each other, just not with reality).
- UX-05 and UX-07 each have one已-landed slice (UX-05-1/TDA-14 'gone links keep their name', UX-07-1 'one overlay focus contract', commit ac8c294d) that the ticket files do not mention; the remaining acceptance criteria in both tickets are still open, so this is partial completion evidence rather than staleness of the whole ticket.
- performance/spec.md's 'Existing evidence' section does not mention that a narrow performance harness already exists in the tree (tooling/benchmarks/{streaming.ts,mobile-streaming-performance.test.ts}, packages/renderer/src/sessions/mobile-conversation-performance.test.tsx, .github/workflows/streaming-performance.yml). That harness only covers mobile byte-budget/latency regression gates for conversation opening/board contention, not the broad end-to-end baseline (cold start, warm switch, board gestures, CPU/memory, reconnect, config activation) PERF-01 asks for — real but partial prior art that PERF-01 should build on/reuse rather than starting from nothing.

### chat+config
- docs/adr/2026-09-14-conversation-composition.md (commit 27c8a4d4, on main, dated 2026-09-14) states 'implemented scoped CFG-01/CH-01 composition and widgets; awaiting review' and packages/kit/src/{chat.tsx,conversation.tsx} already export Composer, ComposerFooter and DefaultConversationFooter/Activity/InitialLoading/Widget plus a ConversationPresentation authoring contract — yet backlog/README.md, backlog/launch-priorities.md (Lane A #8 for CH-01, Lane C for CFG-01) and both tickets' Status: lines still read ready-for-agent as if no work had started. This is the single biggest staleness finding in this cluster.
- backlog/configuration/spec.md's 'Names, ordering and child display' evidence row cites packages/renderer/src/sessions/names.ts's JOIN_KEY_NAME convention as current; that stripping logic no longer exists in names.ts (it now holds only shortMachine/shortModel) — superseded by SDK-05's removal of the join-key parser (launch-priorities.md Lane A #7: 'one criterion left to confirm, then close'). The sort-by-state complaint in the same row (sidebar-model.ts) still holds at line ~549 (`rows.sort((a,b) => rankOf(a) - rankOf(b))`), just at a different line number than the audit cited.
- CFG-02's Blocked-by: CFG-01 is now satisfied in the tree (CFG-01's composition surface landed 2026-09-14) but option-cards.ts still hardcodes pi-ask-user recognition directly — no 'selected integration' module exists yet, so the actual CFG-02 work has not started despite its blocker clearing.

Index mismatches:

- backlog/README.md's Chat surface table has no row for CH-08 (backlog/chat-surface/issues/08-attachment-during-run-queues.md, Status: done, created 2026-09-21) — the table stops at CH-07.
- backlog/README.md's Configuration table has no row for CFG-05 (backlog/configuration/issues/05-provider-credentials.md, Status: ready-for-agent, created 2026-09-20) — the table stops at CFG-04.
- backlog/README.md's preamble count ('12 done', 'WB-02/03 and DK-.. await closing') predates CH-08 (done) and CFG-05 (filed 2026-09-20/21); the '117 open of 131 ticket files' recount is now stale by at least these two files.

### launch+release+telemetry
- launch-decoupling/spec.md's own ticket table lists LD-07 as "ready-for-agent" while backlog/README.md and the ticket file's own Status: line both say "needs-info" (spec.md line 27 vs README.md line 103 vs issues/07-drop-page-door.md line 5). The spec table is stale and should read needs-info. (LD-07 closed 2026-09-23.)
- telemetry/spec.md is well-formed and still accurately describes an unbuilt feature: no OpenTelemetry, tracing, or telemetry infrastructure exists anywhere in apps/, packages/, or tooling/ (the only hit for "telemetry" in the tree is examples/contexts/brian/lib/github-telemetry.ts, an unrelated example context, not Tend's own instrumentation). The spec's note to resolve EFF-01 before committing to telemetry runtime infrastructure is now satisfied — EFF-01 is done and chose adoption — so TEL-01 is functionally unblocked even though its Blocked-by line still points at EFF-01.
- releases/ has no spec.md; both REL-02 and REL-04 say "Spec: none" honestly. docs/releases.md serves as the living reference and is itself accurate and current: it already documents the updater mechanism REL-04 built (tauri-plugin-updater, the eight-key manifest, the updates channel) and the credentials REL-01 still needs, matching the code.
- launch-decoupling/spec.md and backlog/README.md both undercount how much of this cluster is actually built: LD-03 (relay host catalogue, verify step, privacy note, default-account decision) and REL-02 (test:gate, tooling/test-shards.ts, injected-clock discipline) are fully present in the tree with no outstanding acceptance items, yet both still carry ready-for-agent. A closing pass on LD-03 and REL-02 (verifying the remaining details below) would shrink the open-ticket count before any further ranking.

Index mismatches:

- launch-decoupling/spec.md ticket table: LD-07 shown as ready-for-agent, should be needs-info (matches README.md and the ticket file).

### board+sheets
- backlog/README.md line 20 already flags DK-03/04/06/07/10-12 and WB-02/03 as reading "built" and awaiting closing -- my read confirms this for WB-02/03 (evidence files present) but the note omits WB-06, which also reads "built" in its own file (backlog/whiteboard/issues/06-mermaid-round-trip.md Status: built -- evidence below) and has landed in commit bb321d70 (#226, 2026-09-22). README's summary line and its WB-06 table row (needs-triage) both need updating.
- session-sheets/spec.md and whiteboard/spec.md's governing motivation (session-sheets/motivation.md) is still accurate and unmodified by later decisions; concepts.md/decisions.md D-01/D-05 are consistent with what SS/WB tickets assume. No spec-level rewrite needed for either feature spec.
- SS-01's own ticket file already documents (2026-09-09 section) that three of its criteria are superseded by the desk redesign and that DK-03 owns the file surface -- but the desk work has gone much further than that note captures. DK-03 (built, with screenshot evidence at 1440x900) shipped: direct file editing, LSP completion status, the selection bubble with one verb + copy-link overflow, the composer chip with saved/unsaved provenance, the agent's cue as wash/lens-line/ruler-tick, and removed the old Ask/Edit/Pin/Copy-link/Open-in-editor verb bar entirely. SS-01's checkboxes (file tree, line numbers/find, distinguishing agent cue from user selection, Ask/Edit send-as-context, Copy link/Open in editor) are almost all resolved by DK-03's landed work, under different names ('bubble' not 'Ask/Edit', 'lens line' not a verb bar). The ticket has not been rewritten to reflect this and remains status ready-for-agent with unchecked boxes describing a world DK-03 already replaced.
- SS-04 (human code contributions / LSP editor) is marked ready-for-agent with no landing commits found under an SS-04-tagged commit message, yet packages/kit/src/file-editor.tsx (referenced directly by DK-03's evidence at lib/desk-backend.ts:16-19) already implements exactly what SS-04 asks for: CodeMirror autocompletion wired to a real LSP-style completion source, a saved/dirty word, and revision-checked save (words.saved.tone, 'conflicted' state visible in the header). This landed as part of the DK-03 desk build (commit history for 'the pin rewrite, the one-desk ticket' era, 2026-09-10) without SS-04's ticket file being updated or its criteria checked off. SS-04 is stale, not merely 'ready'.
- Neither whiteboard/spec.md nor session-sheets/spec.md is a 'project' the way stations/spec.md is; ranking context in launch-priorities.md places SS-01-05 and WB-01/04-07 together in 'Lane C' (not directly quoted here but consistent with the file's Lane groupings) as a bundle behind the runtime/primitive proofs -- this cluster's tickets have real interdependency (SS-01 underlies SS-02/04/WB-04, SS-03 underlies WB-05) which the tickets state explicitly via Blocked-by; that graph is accurate and should be preserved in any re-ranking.

Index mismatches:

- backlog/README.md Whiteboard table (line 300) lists WB-06 as 'needs-triage', but backlog/whiteboard/issues/06-mermaid-round-trip.md's own Status: line reads 'built — evidence below' and the ticket's own body is a complete build report (helpers, tests, commit bb321d70/#226). This is a straightforward status mismatch to fix mechanically.
- backlog/README.md's summary sentence at line 20 ('DK-03/04/06/07/10–12 and WB-02/03 read "built" in their files and await closing') omits WB-06, which also reads 'built' in its file. Minor omission in the same summary line WB-06's row mismatch belongs to.

### effect+authoring+workflow
- Major cross-cluster gap: examples/contexts/delivery-workflow and examples/contexts/delivery-coordinator (commits fcfd47d6/ed5c87ec 'add local delivery continuation and pause controls', 8e4371fb/e6d5b7fc 'let the delivery move action take an already-active destination by id', plus fix commits) already implement almost everything WF-01's two required examples ask for: a create-then-move continuation (create/move actions), a spawn/report chunked-build path with per-chunk claims, a Pause/Resume admission control with per-target abort reporting, and a full Map+List authored view (tend.view.tsx, 1195 lines) showing session trees, admission state and claim status. delivery-coordinator's own README states in plain text: 'It advances bounded WF-01/WF-02/WF-05 and WC-02 policy proofs. It does not complete those parent tickets or the real provider, PR, visual or device pilots.' Yet none of WF-01.md, WF-02.md, WF-03.md, WF-04.md or WF-05.md mention these directories anywhere, and every acceptance box in all five tickets is still unchecked. An agent picking up WF-01/02/05 today would very likely duplicate this fixture instead of extending/closing it. This is not 'done' (the example is explicitly bounded: no real GitHub PR, no real device/phone proof, no live board integration per frontend-contract.md), but it is a substantial undocumented head start that should be logged as a Comment on WF-01, WF-02 and WF-05 and used as the starting point rather than re-derived from the spec.
- CA-05 is unusually well-specified for a needs-triage ticket: it includes exact target code (verified against packages/tend/src/context-config.ts, which still has expectLoopSection/expectActionSection/speakably exactly as described), named test line pins, and a resolved design disagreement with Brian recorded in-ticket. It reads as ready-for-agent in substance; the needs-triage label looks stale relative to its own content.
- EFF-04/EFF-05's remaining open criteria (native/device gates, PERF-03/04 fixture reuse, TEL-01/02 alignment) are still genuinely blocked, not stale: PERF-01/03/04 and TEL-01/02/03 are all still Status: ready-for-agent (unstarted) as of this commit, so EFF-04 criterion 5 and EFF-05 criterion 7 correctly remain open rather than closeable now.

Index mismatches:

- None found in this cluster: every EFF/CA/WF ticket's file Status: line matches its backlog/README.md row (EFF-01/02/03 done, EFF-04/05/06 ready-for-agent, CA-01–04 ready-for-agent, CA-05 needs-triage, WF-01–05 ready-for-agent). EFF-06 and CA-05 do have README rows (both present), contrary to what an incomplete grep might suggest.

## Appendix — every ticket

| ID | Title | Status → proposed | Spec | Rank | Difficulty | Model | Effort |
| --- | --- | --- | --- | --- | --- | --- | --- |
| [CH-01](chat-surface/issues/01-kit-promotion.md) | Promote the chat components to the kit with pins | ready-for-agent → needs-triage — kit exports and the 2026-09-14 ADR exist; check the three criteria, then close or narrow | done-or-built | 46 | S | Opus 5.5 | medium |
| [CH-02](chat-surface/issues/02-drain-on-shutdown.md) | Drain an in-flight turn on daemon shutdown | ready-for-agent → ready-for-agent | minor-gaps | 10 | M | Opus 5.5 | high |
| [CH-03](chat-surface/issues/03-fork-tree-ui.md) | Fork and branch tree in the transcript | ready-for-agent → ready-for-agent | minor-gaps | 90 | M | Fable 5.1 | medium |
| [CH-04](chat-surface/issues/04-extension-surfaces.md) | Extension surfaces in the transcript: widgets, highlighting, bash | needs-triage → needs-triage | major-gaps | 106 | XS | Brian (human) | low |
| [CH-05](chat-surface/issues/05-floating-windows.md) | Floating chat windows | needs-triage → needs-triage | major-gaps | 107 | XS | Brian (human) | low |
| [CH-06](chat-surface/issues/06-queue-removal.md) | Remove a queued prompt | needs-info → needs-info | major-gaps | 108 | XS | Brian (human) | low |
| [CH-07](chat-surface/issues/07-skill-trace.md) | Print a skill load as its own trace, not a file read | done → done | done-or-built | — | XS | Opus 5.5 | low |
| [CH-08](chat-surface/issues/08-attachment-during-run-queues.md) | An attachment sent during a run is queued, not refused | done → done | done-or-built | — | XS | Opus 5.5 | low |
| [AG-01](cli-first-citizen/issues/01-first-non-pi-agent.md) | Support a first agent program beyond Pi | needs-triage → in-progress — un-exclude and split per program; PRs #239/#241/#242 open | stale | 3–5 | L | Opus 5.5 | high |
| [CFG-01](configuration/issues/01-no-fork-configuration.md) | Customize conversation presentation without a fork | ready-for-agent → needs-triage | stale | 45 | S | Opus 5.5 | medium |
| [CFG-02](configuration/issues/02-pi-extension-integrations.md) | Make Pi extension interpretation configurable | ready-for-agent → ready-for-agent | minor-gaps | 47 | L | Opus 5.5 | high |
| [CFG-03](configuration/issues/03-user-owned-guidance.md) | Make agent guidance selectable and user-owned | ready-for-agent → ready-for-agent | minor-gaps | 44 | S | Opus 5.5 | medium |
| [CFG-04](configuration/issues/04-authored-presentation-facts.md) | Respect authored names, navigation and attention | ready-for-agent → ready-for-agent | minor-gaps | 42 | M | Fable 5.1 | medium |
| [CFG-05](configuration/issues/05-provider-credentials.md) | Provider credentials: one seam, every host | ready-for-agent → ready-for-agent | minor-gaps | 48 | L | Opus 5.5 | high |
| [CA-01](context-authoring/issues/01-authoring-friction.md) | Audit and measure context-authoring friction | ready-for-agent → ready-for-agent | minor-gaps | 61 | S | Opus 5.5 | medium |
| [CA-02](context-authoring/issues/02-editable-examples.md) | Ship editable examples that fit Tend across surfaces | ready-for-agent → ready-for-agent | minor-gaps | 63 | M | Fable 5.1 | medium |
| [CA-03](context-authoring/issues/03-context-preview.md) | Preview arbitrary contexts across layouts and states | ready-for-agent → ready-for-agent | minor-gaps | 62 | M | Opus 5.5 | high |
| [CA-04](context-authoring/issues/04-authoring-guidance.md) | Teach and verify context authoring for humans and agents | ready-for-agent → ready-for-agent | minor-gaps | 64 | S | Opus 5.5 | medium |
| [CA-05](context-authoring/issues/05-rules-not-ifs.md) | A context's sections are born or refuse in their own words | needs-triage → ready-for-agent | complete | 65 | S | Opus 5.5 | medium |
| [CB-01](context-builder/issues/01-context-builder.md) | Create a context through an agent session | ready-for-agent → ready-for-agent | minor-gaps | 60 | S | Opus 5.5 | low |
| [CB-02](context-builder/issues/02-worker-created-contexts.md) | Let authorized workers create and immediately use contexts | ready-for-agent → ready-for-agent | minor-gaps | 59 | L | Opus 5.5 | high |
| [CS-01](core-stability/issues/01-diagnostics-and-fatal-errors.md) | Persist daemon diagnostics and survive fatal errors | done → done | done-or-built | — | S | Opus 5.5 | low |
| [CS-02](core-stability/issues/02-error-model-rules.md) | Make the error model mechanical in Effect and Rust | done → done | done-or-built | — | S | Opus 5.5 | low |
| [CS-03](core-stability/issues/03-connection-deadlines-and-states.md) | Put a deadline on every connection wait and name the states | done → done | done-or-built | — | S | Opus 5.5 | low |
| [CS-04](core-stability/issues/04-version-skew.md) | Order build versions and refuse silent downgrade | done → done | done-or-built | — | S | Opus 5.5 | low |
| [CS-05](core-stability/issues/05-state-document-versioning.md) | Version and quarantine the state document | done → done | done-or-built | — | S | Opus 5.5 | low |
| [CS-06](core-stability/issues/06-consolidate-idioms.md) | Consolidate the stability idioms into shared modules | done → done | done-or-built | — | XS | Opus 5.5 | low |
| [CS-07](core-stability/issues/07-fault-harness.md) | Fault-injection harness for reconnect and restart | done → done | done-or-built | — | S | Opus 5.5 | low |
| [CS-08](core-stability/issues/08-worker-process-reaping.md) | Reap the processes a worker leaves behind | ready-for-human → ready-for-human | minor-gaps | 18 | XS | Brian (human) | low |
| [CS-09](core-stability/issues/09-stream-refusal-carries-its-reason.md) | A refused stream object says why, instead of reading as a dead socket | ready-for-agent → ready-for-agent | minor-gaps | 53 | M | Opus 5.5 | high |
| [CS-10](core-stability/issues/10-work-resumes-after-reset.md) | Every Worker that was running is working again after a reset | needs-triage → needs-triage | major-gaps | 54 | XL | Opus 5.5 | xhigh |
| [CS-11](core-stability/issues/11-agent-hears-the-refusal.md) | An agent hears the daemon's sentence, not "Tend's agent tools are unavailable." | done → done | done-or-built | — | XS | Opus 5.5 | low |
| [CS-12](core-stability/issues/12-full-suite-in-minutes.md) | The full suite answers in minutes, not half an hour | needs-triage → needs-triage | major-gaps | 55 | L | Opus 5.5 | medium |
| [CS-13](core-stability/issues/13-boot-revive-outlives-the-handover.md) | The boot sweep's revive outlives the remote handover | needs-triage → needs-triage | minor-gaps | 20 | S | Opus 5.5 | medium |
| [CS-14](core-stability/issues/14-remote-spawn-waits-for-the-agent.md) | A remote spawn or revive waits for the agent to stand, not five seconds | done → done | done-or-built | — | XS | Opus 5.5 | low |
| [CS-15](core-stability/issues/15-the-hosting-daemon-revives-what-it-stopped.md) | The hosting daemon revives what it stopped: an update needs no client | ready-for-agent → ready-for-agent | complete | 2 | L | Opus 5.5 | high |
| [CS-16](core-stability/issues/16-hosted-transfer-refused-once-per-change.md) | A hosted context's first transfer after a source change is refused without a reason | needs-triage → needs-triage | major-gaps | 39 | M | Opus 5.5 | high |
| [DK-01](desk/issues/01-peer-regions.md) | Size and tuck the desk's regions; retire the layout presets | ready-for-agent → done | done-or-built | — | S | Opus 5.5 | low |
| [DK-02](desk/issues/02-open-a-region.md) | Open a file with no board, and give every region a door | ready-for-agent → done | done-or-built | — | S | Opus 5.5 | low |
| [DK-03](desk/issues/03-file-surface.md) | The file is an editor: a selection bubble, and the agent's cue as a mark | built — evidence below → done | done-or-built | — | S | Opus 5.5 | low |
| [DK-04](desk/issues/04-cards-are-a-drag.md) | Drag a selection, or a whole file, onto the board | built — evidence below → done | done-or-built | — | M | Opus 5.5 | low |
| DK-05 (closed 2026-09-23) | One destination from the Worker row, and the stage methods it deletes | ready-for-agent → done | done-or-built | — | S | Opus 5.5 | low |
| [DK-06](desk/issues/06-ipad.md) | The desk on iPad, both orientations | built — evidence below → done | minor-gaps | — | XS | Brian (human) | low |
| [DK-07](desk/issues/07-one-desk.md) | One desk: the pairing contexts go, the Worker keeps it | built — evidence below → done | done-or-built | — | S | Opus 5.5 | low |
| [DK-08](desk/issues/08-the-desk-remembers.md) | A new Worker opens as a conversation, and the desk remembers what you opened | ready-for-agent → done | done-or-built | — | M | Opus 5.5 | low |
| [DK-09](desk/issues/09-one-way-in.md) | One way in: opening a session opens its desk, everywhere | ready-for-human → done | done-or-built | — | S | Brian (human) | low |
| DK-10 (closed 2026-09-23) | Half the desk's classes never compile: a `[` in code swallows the rest of the file | built — evidence below → done | done-or-built | — | S | Opus 5.5 | low |
| DK-11 (closed 2026-09-23) | The row measures its own box, so a desk that is not the screen lays out honestly | built — evidence below → done | done-or-built | — | M | Opus 5.5 | low |
| [DK-12](desk/issues/12-a-card-can-name-what-is-not-there.md) | A card may name a file that is not on disk, and everyone should know it | built — evidence below → done | done-or-built | — | M | Opus 5.5 | low |
| [DK-13](desk/issues/13-a-session-desk-tab-leaves-with-the-session.md) | A session's desk tab leaves with the session | done → done | done-or-built | — | XS | Opus 5.5 | low |
| [EFF-01](effect-runtime/issues/01-supervisor-and-decision.md) | Convert the remote supervisor and decide adoption | done → done | done-or-built | — | XS | Opus 5.5 | low |
| [EFF-02](effect-runtime/issues/02-runtime-and-supervision.md) | Establish daemon runtime ownership and integrate supervision | done → done | done-or-built | — | XS | Opus 5.5 | low |
| [EFF-03](effect-runtime/issues/03-context-lifetimes.md) | Migrate context activation and managed work | done → done | done-or-built | — | XS | Opus 5.5 | low |
| [EFF-04](effect-runtime/issues/04-session-and-stream-lifetimes.md) | Migrate session, terminal and stream orchestration | ready-for-agent → in-progress (5 of 6 criteria closed per 2026-09-09 comment; 2 remain genuinely open) | minor-gaps | 97 | M | Opus 5.5 | high |
| [EFF-05](effect-runtime/issues/05-complete-runtime-decision.md) | Finish the chosen runtime model and remove transitional machinery | ready-for-agent → in-progress (3 of 7 criteria closed per 2026-09-09 comment; 4 remain, several blocked on native/device or TEL) | minor-gaps | 98 | L | Opus 5.5 | high |
| [EFF-06](effect-runtime/issues/06-effect-native-pi-client.md) | An Effect-native pi client: the child as an acquired resource | ready-for-agent → ready-for-agent | complete | 52 | M | Opus 5.5 | high |
| [HR-01](human-requests/issues/01-authored-request-reply.md) | Prove authored human requests and reliable replies | ready-for-agent → ready-for-agent | minor-gaps | 32 | L | Opus 5.5 | high |
| [HR-02](human-requests/issues/02-requests-surface.md) | Answer a request on every device, where it appears (was: Resolve human requests across devices) | ready-for-agent → in-progress | minor-gaps | 43 | M | Fable 5.1 | medium |
| [HR-03](human-requests/issues/03-failures-where-they-happen.md) | A failed station action shows where it happened (was: Stop flooding the human inbox with action failures) | needs-triage → needs-triage | minor-gaps | 17 | M | Brian (human) | high |
| [LD-01](launch-decoupling/issues/01-first-release.md) | Cut and verify the first signed release | ready-for-human → ready-for-human (blocked) | complete | 12 | L | Brian (human) | high |
| [LD-02](launch-decoupling/issues/02-getting-started.md) | Desktop getting-started for a stranger | ready-for-agent → in-progress — PR #233 open (last criterion), rework after #231 | minor-gaps | 6 | S | Opus 5.5 | medium |
| [LD-03](launch-decoupling/issues/03-relay-posture.md) | Make the relay a chosen host, like the terminal | ready-for-agent → done | done-or-built | — | XS | Opus 5.5 | low |
| [LD-04](launch-decoupling/issues/04-personal-vocabulary.md) | Remove personal vocabulary and stale versions from core and docs | ready-for-agent → ready-for-agent (small remainder) | minor-gaps | 8 | XS | Opus 5.5 | low |
| [LD-05](launch-decoupling/issues/05-machine-roles.md) | Generalize the Mac/devbox roles the backlog assumes | ready-for-agent → ready-for-agent | minor-gaps | 9 | S | Opus 5.5 | medium |
| [LD-06](launch-decoupling/issues/06-chat-surface-tickets.md) | Bring the chat-surface arc into the backlog | done → done | done-or-built | — | XS | Opus 5.5 | low |
| LD-07 (closed 2026-09-23) | Drop the relay's browser page door | needs-info → closed | — | — | M | Brian (human) | high |
| [PERF-01](performance/issues/01-responsiveness-baseline.md) | Build the benchmark harness and first end-to-end baseline | ready-for-agent → ready-for-agent | minor-gaps | 99 | L | Opus 5.5 | high |
| [PERF-02](performance/issues/02-persistence-growth.md) | Evaluate persistence growth and the case for SQLite | ready-for-agent → ready-for-agent | minor-gaps | 102 | L | Opus 5.5 | xhigh |
| [PERF-03](performance/issues/03-load-and-stress.md) | Build configurable load and stress scenarios | ready-for-agent → ready-for-agent | minor-gaps | 100 | L | Opus 5.5 | high |
| [PERF-04](performance/issues/04-soak-and-recovery.md) | Add soak and recovery testing | ready-for-agent → ready-for-agent | minor-gaps | 101 | L | Opus 5.5 | high |
| [PERF-05](performance/issues/05-reports-and-findings.md) | Report regressions and turn findings into backlog tickets | ready-for-agent → ready-for-agent | minor-gaps | 103 | M | Opus 5.5 | medium |
| [REL-01](releases/issues/01-configure-release-credentials.md) | Configure signing credentials and verify the first release | ready-for-human → ready-for-human | complete | 11 | L | Brian (human) | high |
| [REL-02](releases/issues/02-fast-alpha-gate.md) | The alpha gate runs in minutes, not half an hour | ready-for-agent → in-progress — shards on main; PR #230 carries the rest, with conflicts and Brian's merge gates open | minor-gaps | 7 | M | Opus 5.5 | high |
| [REL-04](releases/issues/04-app-updates.md) | Update Tend without manually replacing the app | in-progress → in-progress | minor-gaps | 13 | L | Brian (human) | high |
| [SDK-01](sdk-generality/issues/01-await-and-spawn-key.md) | Await a conversation's progress, and an idempotent spawn key | ready-for-agent → ready-for-agent | complete | 25 | L | Opus 5.5 | high |
| [SDK-02](sdk-generality/issues/02-opaque-conversation-verbs.md) | Conversation verbs opaque to the program | ready-for-agent → ready-for-agent | complete | 21 | L | Opus 5.5 | high |
| [SDK-03](sdk-generality/issues/03-agent-program-transport.md) | AgentProgram is pluggable: the transport contract | ready-for-agent → in-progress — PR #231/#282 open, rework on Brian's 2026-09-20/21 decisions before merge | minor-gaps | 1 | L | Opus 5.5 | xhigh |
| [SDK-04](sdk-generality/issues/04-life-marks.md) | Life marks carry a tone and a word, not workflow words (Inbox half dropped 2026-09-23) | ready-for-agent → ready-for-agent | complete | 49 | L | Opus 5.5 | medium |
| [SDK-05](sdk-generality/issues/05-names-are-text.md) | Names are authored text: delete the join-key parser and the personal examples | ready-for-agent → ready-for-agent | stale | 26 | XS | Opus 5.5 | low |
| [SDK-06](sdk-generality/issues/06-context-store.md) | A durable per-context store | ready-for-agent → ready-for-agent | complete | 27 | L | Opus 5.5 | high |
| [SDK-07](sdk-generality/issues/07-validate-read.md) | A validate read for context source | ready-for-agent → ready-for-agent | complete | 38 | M | Opus 5.5 | medium |
| [SDK-08](sdk-generality/issues/08-inter-context-requests.md) | A durable request from one context to another | needs-triage → needs-triage | minor-gaps | 50 | L | Opus 5.5 | high |
| [SDK-09](sdk-generality/issues/09-board-authoring-verbs.md) | Board-authoring verbs in the kit | needs-triage → needs-triage | complete | 24 | S | Opus 5.5 | low |
| [SDK-10](sdk-generality/issues/10-core-not-user-config.md) | What belongs to Tend's core, not to a user's configuration | needs-triage → needs-triage | stale | 51 | XL | Opus 5.5 | xhigh |
| [SS-01](session-sheets/issues/01-file-sheets.md) | Show and discuss files beside a session | ready-for-agent → needs-triage (rewrite against DK-03's landed behavior before further agent work) | stale | 71 | S | Opus 5.5 | low |
| [SS-02](session-sheets/issues/02-diff-review.md) | Highlight and comment on diffs | ready-for-agent → ready-for-agent | minor-gaps | 73 | M | Fable 5.1 | medium |
| [SS-03](session-sheets/issues/03-browser-sheets.md) | Show and inspect browser pages beside a session | ready-for-agent → ready-for-agent | major-gaps | 75 | L | Opus 5.5 | high |
| [SS-04](session-sheets/issues/04-human-code-contributions.md) | Write code and discuss it through the board | ready-for-agent → needs-triage (verify against DK-03's landed editor, then close or narrow) | stale | 72 | S | Opus 5.5 | low |
| [SS-05](session-sheets/issues/05-visual-pairing-skills.md) | Teach and verify visual pairing through agent skills | needs-triage → needs-triage | major-gaps | 109 | L | Opus 5.5 | high |
| [ST-01](stations/issues/01-pitch-and-demo.md) | The pitch sentence and the five-minute demo | ready-for-human → ready-for-human | minor-gaps | 31 | S | Brian (human) | medium |
| ST-02 (closed 2026-09-23) | The name: choose it | needs-info → needs-info (record an already-shipped decision) | stale | 16 | XS | Opus 5.5 | low |
| ST-03 (decided 2026-09-23) | Two launches: stock first, customizable second | ready-for-human → ready-for-human | minor-gaps | 15 | S | Brian (human) | medium |
| [ST-04](stations/issues/04-quick-reply.md) | Answer a worker where you are: the quick reply | ready-for-agent → ready-for-agent (blocked, unchanged) | minor-gaps | 33 | M | Fable 5.1 | medium |
| [ST-05](stations/issues/05-two-doors.md) | Two doors on first run / detach | ready-for-agent → ready-for-agent — remaining scope only (first-run door, open questions) | minor-gaps | 88 | S | Fable 5.1 | medium |
| [ST-06](stations/issues/06-native-switches.md) | Native contexts are switches in Settings | ready-for-agent → ready-for-agent — reopen; the claimed build regressed or never fully landed | stale | 87 | M | Fable 5.1 | medium |
| [ST-07](stations/issues/07-install-from-url.md) | Install a context from a URL | needs-triage → needs-triage | major-gaps | 91 | L | Opus 5.5 | high |
| [ST-08](stations/issues/08-board-authoring-is-tends.md) | Board authoring is Tend's | ready-for-agent → ready-for-agent | complete | 22 | M | Opus 5.5 | medium |
| [ST-09](stations/issues/09-drawing-benchmark.md) | Is a drawing better than typing: a benchmark for agent diagrams | ready-for-agent → ready-for-agent | minor-gaps | 96 | M | Opus 5.5 | high |
| [ST-10](stations/issues/10-no-agent-context.md) | A context that holds no agent | ready-for-agent → ready-for-agent | minor-gaps | 89 | M | Opus 5.5 | high |
| [ST-11](stations/issues/11-define-context-one-screen.md) | defineContext reads in one screen | ready-for-agent → done | done-or-built | — | XS | Opus 5.5 | low |
| [ST-12](stations/issues/12-determinism-line-adr.md) | The determinism line: an ADR for models in stations | ready-for-human → ready-for-human | complete | 14 | XS | Brian (human) | low |
| [ST-13](stations/issues/13-words-only-improver.md) | A context without a view: the default decided face | ready-for-agent → ready-for-agent (blocked, unchanged) | minor-gaps | 35 | L | Opus 5.5 | high |
| [ST-14](stations/issues/14-honest-eval-set.md) | An honest eval set | ready-for-agent → ready-for-agent (parked behind ST-17, unchanged) | complete | 92 | M | Opus 5.5 | medium |
| [ST-15](stations/issues/15-typed-verdict-tools.md) | Typed verdict tools | needs-triage → needs-triage | minor-gaps | 36 | M | Opus 5.5 | high |
| [ST-16](stations/issues/16-inference-endpoint.md) | A first-party inference endpoint for the daemon | needs-info → needs-info | major-gaps | 94 | L | Brian (human) | high |
| [ST-17](stations/issues/17-jev-ledger-spike.md) | Jev spike: replay the prs ledger's landings through the six hold criteria | ready-for-agent → in-progress — scaffolding exists, spike not yet run and reported | minor-gaps | 34 | M | Opus 5.5 | high |
| [ST-18](stations/issues/18-rules-proposed-not-written.md) | Rules proposed, not written | ready-for-agent → ready-for-agent (blocked, unchanged) | minor-gaps | 93 | L | Opus 5.5 | high |
| [ST-19](stations/issues/19-fix-with-an-agent.md) | Fix with an agent: a station that cannot run still gets one | in-progress → done | done-or-built | — | XS | Opus 5.5 | low |
| [ST-20](stations/issues/20-compose-in-memory.md) | A shipped station composed in memory, not on disk | needs-triage → needs-triage | complete | 95 | L | Opus 5.5 | high |
| [TEL-01](telemetry/issues/01-contract-and-traced-interaction.md) | Define shared signals and trace one complete interaction | ready-for-agent → ready-for-agent | minor-gaps | 56 | L | Opus 5.5 | high |
| [TEL-02](telemetry/issues/02-resource-and-lifecycle-signals.md) | Instrument resources, queues, failures and lifecycle transitions | ready-for-agent → ready-for-agent (blocked) | minor-gaps | 57 | L | Opus 5.5 | high |
| [TEL-03](telemetry/issues/03-configurable-capture-and-inspection.md) | Deliver configurable capture and diagnostic inspection | ready-for-agent → ready-for-agent (partially blocked) | minor-gaps | 58 | L | Opus 5.5 | high |
| [UX-01](ui-ux-audit-2026-09-04/issues/01-touch-targets.md) | Verify touch controls on mobile | ready-for-agent → ready-for-agent | minor-gaps | 82 | M | Fable 5.1 | medium |
| [UX-02](ui-ux-audit-2026-09-04/issues/02-software-keyboard.md) | Verify composer and terminal with the software keyboard | ready-for-agent → ready-for-agent | minor-gaps | 83 | M | Fable 5.1 | medium |
| [UX-03](ui-ux-audit-2026-09-04/issues/03-pairing-recovery.md) | Verify pairing, scanning and recovery | ready-for-agent → ready-for-agent | minor-gaps | 84 | M | Fable 5.1 | medium |
| [UX-04](ui-ux-audit-2026-09-04/issues/04-home-entry.md) | Verify Home with empty and populated workspaces | ready-for-agent → ready-for-agent | minor-gaps | 79 | M | Fable 5.1 | medium |
| [UX-05](ui-ux-audit-2026-09-04/issues/05-dense-navigation.md) | Verify session identity in dense navigation | ready-for-agent → ready-for-agent | minor-gaps | 81 | M | Fable 5.1 | medium |
| [UX-06](ui-ux-audit-2026-09-04/issues/06-status-clarity.md) | Verify process, activity and connection status | ready-for-agent → ready-for-agent | minor-gaps | 80 | M | Fable 5.1 | high |
| [UX-07](ui-ux-audit-2026-09-04/issues/07-keyboard-accessibility.md) | Verify keyboard and assistive navigation | ready-for-agent → ready-for-agent | minor-gaps | 85 | L | Fable 5.1 | high |
| [UX-08](ui-ux-audit-2026-09-04/issues/08-type-and-hierarchy.md) | Verify hierarchy, type scaling and contrast | ready-for-agent → ready-for-agent | minor-gaps | 86 | L | Fable 5.1 | high |
| [UX-09](ui-ux-audit-2026-09-04/issues/09-context-view-recovery.md) | Recover visibly from a failed context view | ready-for-agent → done | done-or-built | — | XS | Opus 5.5 | low |
| [UX-10](ui-ux-audit-2026-09-04/issues/10-leaf-loader.md) | Improve the leaf animation and use it as Tend's shared loader | ready-for-agent (paused by Brian 2026-09-14) → ready-for-agent (paused) | minor-gaps | 104 | L | Brian (human) | high |
| [UX-11](ui-ux-audit-2026-09-04/issues/11-blender-workflow-learnings.md) | Capture reusable Blender workflow learnings | ready-for-agent (later) → ready-for-agent (later) | minor-gaps | 105 | S | Opus 5.5 | low |
| [WB-01](whiteboard/issues/01-spawn-from-shape.md) | Start a session from a whiteboard shape | ready-for-agent → ready-for-agent (narrowed to device/parity verification only) | minor-gaps | 76 | S | Fable 5.1 | medium |
| [WB-02](whiteboard/issues/02-relative-placement.md) | Place shapes relative to existing shapes | built — evidence below → done | done-or-built | — | XS | Opus 5.5 | low |
| [WB-03](whiteboard/issues/03-mermaid-to-shapes.md) | Convert Mermaid diagrams into editable shapes | built — evidence below → done | done-or-built | — | XS | Opus 5.5 | low |
| [WB-04](whiteboard/issues/04-file-evidence-cards.md) | Pin file ranges onto a board | ready-for-agent → ready-for-agent | major-gaps | 77 | M | Fable 5.1 | high |
| [WB-05](whiteboard/issues/05-page-evidence-cards.md) | Pin browser snapshots onto a board | needs-triage → needs-triage | major-gaps | 78 | L | Opus 5.5 | high |
| [WB-06](whiteboard/issues/06-mermaid-round-trip.md) | Editing a drawing through Mermaid, not only creating one with it | built — evidence below → done | done-or-built | — | XS | Opus 5.5 | low |
| [WB-07](whiteboard/issues/07-board-helper-reuse.md) | The board helpers re-derive what the boards package already knows | needs-triage → needs-triage | complete | 23 | XS | Opus 5.5 | low |
| WC-01 (closed 2026-09-23) | Assess mailbox capacity for long-lived coordinators | needs-info → wontfix | done-or-built | — | XS | Opus 5.5 | low |
| [WC-02](workers-collaboration/issues/02-cross-context-delegation.md) | Clarify delegation across contexts | ready-for-agent → ready-for-agent | minor-gaps | 30 | S | Opus 5.5 | high |
| [WC-03](workers-collaboration/issues/03-remaining-live-checks.md) | Identify remaining live collaboration checks | ready-for-agent → ready-for-agent | minor-gaps | 69 | S | Opus 5.5 | medium |
| [WC-04](workers-collaboration/issues/04-agent-mail-and-human-chat.md) | Clarify agent mail and human conversation | ready-for-agent → ready-for-agent | minor-gaps | 74 | M | Fable 5.1 | medium |
| [WC-05](workers-collaboration/issues/05-self-review-before-undraft.md) | A Worker's PR is self-reviewed before it is undrafted | ready-for-agent → done | done-or-built | — | S | Opus 5.5 | low |
| [WC-06](workers-collaboration/issues/06-draft-tests-run-somewhere.md) | A context draft's tests run before the press | ready-for-agent → ready-for-agent | minor-gaps | 70 | M | Opus 5.5 | high |
| [WC-07](workers-collaboration/issues/07-hosted-worker-landing-refused.md) | A hosted Worker's landReplacement is refused by the publication authority | ready-for-human → done | done-or-built | — | S | Opus 5.5 | low |
| [WC-08](workers-collaboration/issues/08-context-change-record.md) | Every in-place context change carries a commit message and leaves a git-styled record | ready-for-agent → done | done-or-built | — | XS | Opus 5.5 | low |
| [WC-09](workers-collaboration/issues/09-workflows-on-sub-workers.md) | A Worker standing in a workflow node is away, not departed: sub-workers keep their supervisor and their node | ready-for-agent → ready-for-agent | complete | 40 | M | Opus 5.5 | high |
| [WC-10](workers-collaboration/issues/10-departed-worker-naming-frame.md) | A Worker gone between the glance and the read is a departure, not a naming failure on Workers' frame | ready-for-agent → ready-for-agent | complete | 41 | S | Opus 5.5 | medium |
| [WC-11](workers-collaboration/issues/11-tool-call-lost-across-restart.md) | A Worker's tool call in flight across a daemon restart wedges the session | ready-for-agent → ready-for-agent | major-gaps | 37 | L | Opus 5.5 | xhigh |
| [WC-12](workers-collaboration/issues/12-reported-by-mail-still-alarms.md) | A background Worker that reported by queue mail still triggers 'came to rest without reporting' | in-progress → done | done-or-built | — | XS | Opus 5.5 | low |
| [WF-01](workflow-visualization/issues/01-workflow-model.md) | Prove visible collaboration using ordinary contexts | ready-for-agent → needs-triage (re-scope against existing delivery-workflow/delivery-coordinator evidence before continuing) | stale | 28 | S | Opus 5.5 | high |
| [WF-02](workflow-visualization/issues/02-stage-entry-and-routing.md) | Make authored moves and spawns recoverable | ready-for-agent → needs-triage (same evidence-reconciliation gap as WF-01) | stale | 29 | S | Opus 5.5 | medium |
| [WF-03](workflow-visualization/issues/03-live-workflow-map.md) | Show context relationships and session movement | ready-for-agent → needs-triage (evidence-reconciliation gap) | stale | 66 | M | Fable 5.1 | medium |
| [WF-04](workflow-visualization/issues/04-workflow-steering.md) | Steer sessions through context-defined controls | ready-for-agent → needs-triage (evidence-reconciliation gap) | stale | 67 | S | Opus 5.5 | medium |
| [WF-05](workflow-visualization/issues/05-authoring-and-retention.md) | Teach agents to compose and evolve contexts | ready-for-agent → needs-triage (blocked on CB-02/CA-04/CFG-03, and should reconcile delivery-workflow evidence) | major-gaps | 68 | L | Opus 5.5 | high |
