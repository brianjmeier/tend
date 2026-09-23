# Board authoring in tend/kit: evidence, 2026-09-23

Branch `claude/board-authoring-in-tend`. Covers ST-08, SDK-09, WB-07, WB-10 and
WB-11. The tickets live on the backlog branch; the notes at the end are for
recording on them there.

The terminal captures are bun 1.4.2 runs at `edfb29d5`. The drawings are the
kit helpers' output, applied with the daemon's own `applyBoardPatch` and
rendered by `boardToImage`, which is the image an agent reads.

## What is proven, and what is still open

| Ticket | AC | Status | Proof |
|---|---|---|---|
| WB-10 | 1: an unknown id refuses, lists the boards as `id ("name")` | proven | `01-wb10-session-boards.png` |
| WB-10 | 2: an explicit create starts a board; a create for an existing id refuses; `startBoard` sends create | proven | `01`, `02-wb10-delta-and-canvas.png` |
| WB-10 | 3: restore still works | proven | `01` |
| WB-10 | 4: the delta prints `board <id> "<name>" @<rev>` | proven | `02` |
| WB-10 | 5: the guidance drops "an unknown board id creates" and says how to create | proven | `03-wb11-guidance-tests.png`, `04-wb11-shipped-skill.png` |
| WB-10 | 6: live proof with a real agent on "Board 1" | **open** | not run |
| WB-11 | 1: the guidance names the placement call as the catalogue lists it, and says when to prefer it | proven for `TEND_BOARD_SKILL` (pi); **open** for Claude Code | `03`, `04` |
| WB-11 | 2: a station with board actions and no guidance of its own still leads to placement | proven | `06-st08-acceptance.png` |
| WB-11 | 3: live proof with a real non-pi agent | **open** | not run |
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
- **`<station>` stays a placeholder.** `TEND_BOARD_SKILL` is one file,
  written once per daemon and passed to pi with `--skill`, so it cannot carry
  a station's id. Rendering it per station would need a per-launch skill,
  which is a change to the agent-program contract. The skill says in one
  sentence what `<station>` stands for and where the agent reads it. The
  tests assert on the shipped text; they do no substitution of their own.
- **SDK-09 AC1, "unchanged".** `copies.test.ts` pinned the two example copies
  to each other. ST-08 AC4 deletes the copies, and the test goes with them.
  `board-actions.test.ts` runs against the kit with only its import path
  changed.
- **WB-11, "the builder decides whether to wait".** It did not wait for a
  fixed Tend call. The kit ruling means there will never be one: the call is
  always `actions.<station>.boardPlace`. The guidance names that form now.

## Open items

- **Live proofs, WB-10 AC6 and WB-11 AC3.** Neither has been run. WB-11 AC3
  needs a non-pi agent program, and main builds only pi
  (`packages/tend/src/agents.ts`). It waits on SDK-03 and the Claude Code
  adapter (`agent-programs`).
- **WB-11 AC1, the Claude Code half.** It cannot be asserted on main for the
  same reason. When the adapter lands, it should hand over the same
  `TEND_BOARD_SKILL` bytes, and the assertion goes beside `source.test.ts`.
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
- **Follow-up, pre-existing.** On a short vertical edge from a diamond, the
  label ends up away from its arrow: "yes" under Publish in
  `drawing-01-decision-loop.png`, and at the top in `drawing-07-revised.png`.
  The cause is `boardArrowLabel` together with the helper's 70px rank gap.
  The same defect is in the earlier audit, so it predates this branch.
- **Unrelated failure on main.** `tests/acceptance/spawn-from-shape.test.ts`
  expects `goal` from the Workers `boardIntake`. Since `8f121184` (SDK-08),
  the intake returns `prompt`.

## Notes to record on the tickets (backlog branch)

- ST-08: AC1 is met as opt-in under the 2026-09-23 kit ruling (see
  Deviations). ACs 2–5 are proven here.
- SDK-09: AC1 is read as "against the kit, copies test deleted with the
  copies" (ST-08 AC4).
- WB-07: closes with ST-08; the four re-derivations are gone.
- WB-10: ACs 1–5 are proven; AC6 (live) is open.
- WB-11: did not wait for ST-08 (see Deviations). ACs 1 (pi) and 2 are
  proven; the Claude Code half of AC1 and AC3 (live) are open.
