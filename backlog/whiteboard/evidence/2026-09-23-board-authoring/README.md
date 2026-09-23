# Board authoring in tend/kit: evidence, 2026-09-23

Branch `claude/board-authoring-in-tend`. Covers ST-08, SDK-09, WB-07, WB-10 and
WB-11. The tickets live on the backlog branch; the notes at the end are for
recording on them there.

The terminal captures `01`–`06` are bun 1.4.2 runs at `edfb29d5`; `07`–`10` are
the live check at `d08d71b9` (last section). The drawings are the
kit helpers' output, applied with the daemon's own `applyBoardPatch` and
rendered by `boardToImage`, which is the image an agent reads. They show that
the helpers run from `tend/kit` and produce ordinary shapes. They are **not**
proof that the flowchart helper's output reads well: `drawing-01` and
`drawing-07` show the known label defect (BD-27), and the skill's own worked
example misranks its second root (BD-24). See "Known helper defects" below.

**Merge blocker (D-04).** This branch changes renderer code that Fable did
not write. It must not merge until Fable has reviewed those changes and fixed
the defect listed under "For Fable", or Brian has explicitly accepted the
breach. See "For Fable (D-04)".

## What is proven, and what is still open

| Ticket | AC | Status | Proof |
|---|---|---|---|
| WB-10 | 1: an unknown id refuses, lists the boards as `id ("name")` | proven | `01-wb10-session-boards.png` |
| WB-10 | 2: an explicit create starts a board; a create for an existing id refuses; `startBoard` sends create | proven | `01`, `02-wb10-delta-and-canvas.png` |
| WB-10 | 3: restore still works | proven | `01` |
| WB-10 | 4: the delta prints `board <id> "<name>" @<rev>` | proven | `02` |
| WB-10 | 5: the guidance drops "an unknown board id creates" and says how to create | proven | `03-wb11-guidance-tests.png`, `04-wb11-shipped-skill.png` |
| WB-10 | 6: live proof with a real agent on "Board 1" | proven | `07-live-wb10-wb11-transcript.png`, `08-live-person-box.png`, `09-live-next-beside-on-person-board.png`, `10-live-wb02-turn.webm` |
| WB-11 | 1: the guidance names the placement call as the catalogue lists it, and says when to prefer it | **not met as written** (see Deviations): the guidance names `actions.<station>.boardPlace`, a placeholder, and says when to prefer it; the Claude Code half is open | `03`, `04` |
| WB-11 | 2: a station with board actions and no guidance of its own still leads to placement | proven | `06-st08-acceptance.png` |
| WB-11 | 3: live proof with a real non-pi agent | shown with Claude behind a pi-protocol bridge; the run on Tend's own Claude Code adapter is open | `07`, `09`, `10` |
| ST-08 | 1: every station gets the actions without declaring them | **deviation** (see below) | n/a |
| ST-08 | 2: example copies deleted; helpers use `fitBoxToText`, `BOARD_MAX_SHAPES`, `boardShapeBounds` | proven | `06`, `05-st08-kit-tests.png` |
| ST-08 | 3: descriptions no longer say "context" to the agent | proven | `packages/kit/src/board-authoring/board-actions.ts` |
| ST-08 | 4: the tests run against the kit; the copies test is deleted | proven | `05` |
| ST-08 | 5: docs corrected | proven | `docs/board-authoring.md` |
| SDK-09 | 1: tests pass "unchanged" against the kit | **deviation** (see below) | `05` |
| SDK-09 | 2: workers and prs drop `board-authoring/*` from their reach | proven | `05` (`board-authoring-reach.test.ts`) |
| SDK-09 | 3: the kit export is on the surface table | proven | `packages/protocol/src/context-view-surface.ts` |
| WB-07 | the four re-derivations are gone | proven | `05`, `06`, `drawing-02-lr-one-long-label.png` |

## Deviations

- **ST-08 AC1, under Brian's 2026-09-23 kit ruling.** The helpers live in
  `tend/kit` and are opt-in. A station has them only when it spreads
  `boardActions`. Tend mounts nothing on its own, because mounting kit
  actions into every station would give a kit component a Tend code path.
  In the example profile, Workers and PRs spread them; Shells, Tunnels,
  Retrospective and Backlog do not. So the one skill every agent gets is
  conditional. It tells the agent to look with `tend tools | grep board`, to use
  `actions.<station>.boardPlace` when the catalogue lists it, and to place
  with `board.patch` when it does not. The `board.patch` catalogue entry says
  the same. The rule "agents draw on their own board, users must name a
  session" is `readDestination` in the kit, not core.
- **`<station>` stays a placeholder. This does not meet WB-11 AC1 as
  written, and needs Brian's decision.** AC1 asks that the guidance name the
  placement call "exactly as the catalogue lists it". The guidance names
  `actions.<station>.boardPlace`, and the agent substitutes its station's id.
  `TEND_BOARD_SKILL` is one file, written once per daemon and passed to pi
  with `--skill`, so it cannot carry a station's id. The skill says in one
  sentence what `<station>` stands for and where the agent reads it, and the
  tests assert on the shipped text. The acceptance test substitutes
  `drawing` itself before comparing with the catalogue, so it proves the form
  matches, not that the agent is handed the exact name.
  Two ways to close it, both Brian's call:
  1. accept the placeholder as a deviation. The live run below is the
     evidence that it works: the agent found `actions.board-live.boardPlace`
     through `tend tools` and used it; or
  2. render the skill per launch with the station id filled in. The daemon
     knows the station at spawn (`conversation-host.ts` `spawnInto`), but the
     skill reaches pi through `pi()`'s fixed `files` and through the PATH
     shim's daemon-wide skill directory (`apps/daemon/src/agents/source.ts`).
     Both would change, and so would the agent-program contract that SDK-03
     is about to redesign. Under the defaults ruling this is not easy to
     reverse, so it waits for Brian rather than being built here.
  WB-11 stays open until one of these is chosen.
- **SDK-09 AC1, "unchanged".** `copies.test.ts` pinned the two example copies
  to each other. ST-08 AC4 deletes the copies, and the test goes with them.
  `board-actions.test.ts` runs against the kit with only its import path
  changed.
- **WB-11, "the builder decides whether to wait".** It did not wait for a
  fixed Tend call. The kit ruling means there will never be one: the call is
  always `actions.<station>.boardPlace`. The guidance names that form now.

## Open items

- **WB-11 AC1, the placeholder.** Needs Brian's decision (see Deviations).
- **WB-11 AC1, the Claude Code half, and AC3 on Tend's own adapter.** Main
  builds only pi (`packages/tend/src/agents.ts`); the Claude Code adapter is
  SDK-03 / `agent-programs` (#282). When it lands, it should hand over the
  same `TEND_BOARD_SKILL` bytes, the assertion goes beside `source.test.ts`,
  and the live run below is repeated on it.
- **For Fable (D-04).** This branch has renderer changes that no frontend
  reviewer has seen:
  - `BoardCanvas.tsx`: the `create` decision in `patch`
  - `board-commands.ts`: `startBoard` sends `create`
  - `board-delta.ts`: the id-and-name line and summary parsing
  - their tests

  WB-10 needs all of them: without `create`, the person's "new board" is
  refused. They need Fable's review, and there is one known defect to fix:
  - **Defect.** `create` is sent only while no patch to that board id has
    been sent. `pending` is never pruned on success. So if a wanted board
    (for example `pr:3075`) is dropped while the canvas stays mounted, the
    next stroke is refused with "holds no board". Two views drawing the first
    stroke on the same wanted board also race: the second is refused with
    "already holds". Both need a renderer-side fix, for example a retry that
    swaps `create` on those two refusals, or a separate "start if missing"
    form for a wanted board.
  - Verified in review on `d08d71b9`: `BoardCanvas.tsx` `patch` computes
    `create = standing === undefined && inFlight.length === 0`, and the only
    `setPending((held) => held.filter(...))` is in the `.catch`; `.then`
    never prunes. `wanted` is recomputed whenever
    `boards[initialBoardId] === undefined`, so it comes back after a drop.
    Before WB-10 both cases worked, because an unknown id created. The
    refusal the person then sees is a sentence written for agents. No
    `BoardCanvas` test covers drop-then-redraw or the two-viewer race; both
    need one.
  - This review pass did not touch these files (D-04). The fix, the tests,
    and the review of the three changes above are Fable's.
- **Known helper defects, pre-existing and ticketed.** This branch moves the
  flowchart helper; it does not change what it draws. What a person sees from
  the two most ordinary flowcharts is still wrong:
  - **Edge labels leave their arrow: BD-27** (P0,
    `backlog/board/issues/27-edge-labels-on-their-arrow.md`). "yes" sits under
    Publish with a leader through it in `drawing-01-decision-loop.png`, and
    above "Receive request" in `drawing-07-revised.png`. The cause is
    `boardArrowLabel` in `packages/boards/src/board-layout.ts`, which treats
    another route's diagonal segments as whole bounding boxes, together with
    the helper's 70px gap.
  - **A second root is pushed to the bottom: BD-24** (P0,
    `backlog/board/issues/24-sources-on-first-rank.md`). The tend-board skill's
    own worked example (`tests` and `logs` both feeding `who handles it?`)
    draws "logs: stays up" as the last box, with its arrow climbing back into
    the diamond. The cause is `ranksOf` seeding roots one at a time with a
    global depth, and `vacantExtent` pushing only down in TD. An agent that
    follows the skill word for word produces a picture the person cannot read
    as intended.
  - **Boxes sized to the longest label: BD-25** (P0,
    `backlog/board/issues/25-boxes-sized-to-labels.md`), blocked by BD-24.
  This branch delivers ST-08, which is what BD-24 is blocked on. BD-24, BD-25
  and BD-27 now land once, in `packages/kit/src/board-authoring/`.
- **Unrelated failure on main.** `tests/acceptance/spawn-from-shape.test.ts`
  expects `goal` from the Workers `boardIntake`. Since `8f121184` (SDK-08),
  the intake returns `prompt`.

## Notes to record on the tickets (backlog branch)

- ST-08: AC1 is met as opt-in under the 2026-09-23 kit ruling (see
  Deviations). ACs 2–5 are proven here. Landing it unblocks BD-24 (and BD-25
  behind it); BD-24, BD-25 and BD-27 now change the helpers in `tend/kit`.
  The helpers' drawings still show those defects.
- SDK-09: AC1 is read as "against the kit, copies test deleted with the
  copies" (ST-08 AC4).
- WB-07: closes with ST-08; the four re-derivations are gone.
- WB-10: ACs 1–6 are proven (AC6 live, below). The renderer half needs
  Fable's review and the `create` defect fixed before merge (D-04).
- WB-11: stays open. AC2 is proven. AC1 is not met as written: the
  placeholder needs Brian's acceptance or a per-launch skill. AC3 is shown
  with Claude behind a pi-protocol bridge; the run on Tend's Claude Code
  adapter, and the Claude Code half of AC1, wait on SDK-03.

## Live check: a real agent on "Board 1" (WB-10 AC6, WB-11 AC3)

Run on 2026-09-23 at `d08d71b9`, in an isolated daemon started from this
branch's source (own `HOME`, XDG and state directories under the session
scratchpad; `~/.config/tend` untouched), with the desktop renderer in a
browser tab (the live harness from the runbook), driven by Playwright.

- **Station.** `board-live`, `local({terminal: zellij(), agent: pi()})`,
  spreads `boardActions` from `tend/kit`, and has no board guidance of its
  own (no Workers `board-guidance.ts`).
- **The agent.** Main builds only pi, and pi has no model key in this
  container. On the daemon's `PATH` only, `pi` was a scratch bridge: the
  acceptance suite's fake pi for the RPC surface, with every turn answered by
  the `claude` CLI (sonnet). It reads each `--skill` path Tend hands pi
  (`tend-board`, `tend-pairing`) and appends that text to Claude's system
  prompt, so the agent got exactly the guidance pi gets. Claude could run only
  `tend …` commands. Credentials: per decisions.md (2026-09-23, "Live
  checks"), only `ANTHROPIC_BASE_URL` and the path of the session's token
  file were passed to the daemon's environment; nothing was copied, and no
  capture contains either.
- **Steps.** A new conversation; the person opened its board ("Board 1",
  started through the renderer's `startBoard`, now with `create`) and drew
  one box (`08-live-person-box.png`). The person sent the WB-02 prompt, "add
  a box labelled Next to the right of the existing box", through the
  composer, which appended the board delta.
- **Result.** The delta named the board `board b-84dnty "Board 1" @3`. The
  agent ran `tend tools`, then
  `tend call actions.board-live.boardPlace --input
  '{"board":"b-84dnty",…,"anchor":"s-bvdin6","relation":"rightOf",…}'`. "Next"
  landed right of the person's box, on the person's board, and the
  conversation still holds one board (`09-…png`, `07-…png`, the video
  `10-live-wb02-turn.webm`). The control, the exact command from the WB-02
  failure (`"board":"Board 1"`), now refuses and lists
  `b-84dnty ("Board 1")`, and the board is unchanged (`07`, `live-wb10.txt`).
- **What it does not prove.** The bridge is not Tend's Claude Code adapter.
  The conversation's tool rows show each call twice; that is the bridge's
  event stream, not Tend. The agent's first four calls were Claude Code's own
  `ToolSearch`, which found nothing; they are not Tend calls.
