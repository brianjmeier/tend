import { endsBoard } from "./ends-fixture"
import { presentFixtureStation } from "./presentation-fixtures"
/**
 * The board states the visual harness can put on screen —
 * `visual.html?state=<name>` renders one without a daemon anywhere near.
 *
 * Fixtures speak the new wire exactly: facts, opaque draws, frames. Every
 * dark twin is the same world in the other appearance, so a state and its
 * `-dark` sibling can be compared like-for-like.
 */

import type { BoardRecord, BoardShape } from "../../../packages/boards/src/board-geometry"
import { boardTable } from "../../../packages/kit/src/board-authoring/board-table"
import type { BoardComment } from "../../../packages/boards/src/board-comments"
import { applyOpsLocally } from "../../../packages/renderer/src/boards/apply-ops"
import { boxOf } from "../../../packages/renderer/src/boards/board-comment-layout"
import type { BoardOp } from "../../../packages/tend/src/index"
import type { AgentPolicyChange, AgentPolicyHost, AgentPolicyListing, AgentStationProgram } from "../../../packages/protocol/src/agents-wire"
import type {
  FakeTendClient,
  FakeTendClientOptions,
  TendBoardArchivePort,
  TendBoardCommentsPort,
  TendArchivedSession,
  TendBoardStation,
  TendStationRequest,
  TendBoardMachinePin,
  TendChatPort,
  TendAttachmentPort,
  TendClientState,
  TendSessionMessage,
  TendSessionVerbsPort,
  TendSettings,
  TendStation,
  TendStationCatalog,
} from "../../../packages/protocol/src/client"
import { LOCAL_BUILD_SKEW_ISSUE } from "../../../apps/desktop/src/tauri-client"
import { S2_DRAWS } from "../../../packages/renderer/src/shell/s2-draws.generated"
import type {
  FilesListEntry,
  DeskReveal,
} from "../../../examples/stations/brian/lib/desk-types"
import type { BacklogDrawLike, DrawnRow } from "../../../examples/stations/brian/stations/backlog/presentation"
import type { RetrospectiveDraw } from "../../../examples/stations/brian/stations/retrospective/view"
import { BACK_PRESS as DAY_BACK_PRESS, NO_CORNER as NO_DAY_CORNER, NOT_DOUBLED as DAY_NOT_DOUBLED, type DayDrawLike, type DrawnBlock as DayBlock, type DrawnChild as DayChild, type DrawnCorner as DayCorner, type DrawnLater as DayLater, type DrawnLog as DayLog, type DrawnLogLine as DayLogLine, type DrawnName as DayName, type DrawnNorth as DayNorth, type DrawnProposal as DayProposal, type DrawnDayProposal as DayProposalDrawn, type DrawnWorker as DayWorker, type DrawnWrapUp as DayWrapUp, type DrawnNeed as DayNeed, type DrawnNeedGroup as DayNeedGroup, type DrawnNeedStation as DayNeedStation, type DrawnNight as DayNight, type DrawnTonight as DayTonight, type Hop as DayHop } from "../../../examples/stations/brian/stations/day/presentation"
import { NO_CALENDAR_SCREEN } from "../../../examples/stations/brian/stations/day/calendar/screen"
import { drawnReachOf } from "../../../examples/stations/brian/stations/day/assistant-reach"
import type { StationActionListing } from "../../../packages/tend/src/handle"
import type { PrsDrawLike } from "../../../examples/stations/brian/stations/prs/presentation"
import { decisionOf, type Checks as PrChecks, type PrReading, type Row as PrRow } from "../../../examples/stations/brian/stations/prs/view"
import { HELD_SECTION, PR_BOARD } from "../../../examples/stations/brian/stations/prs/memory"
import type { StationRender } from "../../../packages/kit/src/station-view"
import { grepFiles } from "../../../examples/stations/brian/lib/grep-output"

/* The generated draws are pinned to 2026-09-03T12:00Z; the pages print ages
   against the clock, so every ISO instant inside them slides to now. */
const S2_DRAWS_AT = Date.parse("2026-09-03T12:00:00Z")
const slidTimes = <T,>(value: T, delta: number): T => {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(value)) {
    const at = Date.parse(value)
    return (Number.isNaN(at) ? value : new Date(at + delta).toISOString()) as T
  }
  if (Array.isArray(value)) return value.map((each) => slidTimes(each, delta)) as T
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([key, each]) => [key, slidTimes(each, delta)])) as T
  }
  return value
}
const s2Draws = slidTimes(S2_DRAWS, Date.now() - S2_DRAWS_AT)

/* The prs board as the view-model publishes it since PR-01 and the redesign
   (rulings 1, 4, 7, 9, 12, 14, 15): every row carries the plate it files
   under, a market row its obligation (`group`) and Later rows their fold,
   Brian's rows their Next (the row's word), the gates' tones and whether
   the press stands visible, the switches their own facts and the read its
   age. The generated draw predates those fields (its generator lives in
   the ai-sharing setup); until it is regenerated the fixture lays them
   over it — the group read back off the row's own word, which is the same
   precedence the view-model ranks by, the plate from the group as
   `PLATE_OF_GROUP`, and Brian's rows by hand from the facts the generated
   steps already print (build brief 17). */
type S2MarketGroup = "asked" | "re-review" | "volunteers" | "waiting" | "with-author" | "drafts"
const marketGroupOfWord = (word: string, draft: boolean): S2MarketGroup =>
  draft ? "drafts"
    : word.startsWith("asked you") ? "asked"
      : word.startsWith("re-review due") ? "re-review"
        : word.startsWith("needs volunteers") ? "volunteers"
          : word.startsWith("waiting on") ? "waiting"
            : "with-author"
const filingOfGroup = (group: S2MarketGroup): { plate: string; laterGroup: string | null } =>
  group === "asked" || group === "re-review" ? { plate: "needsYou", laterGroup: null }
    : group === "volunteers" ? { plate: "volunteers", laterGroup: null }
      : { plate: "later", laterGroup: group }
/* The row's word leads with its obligation under Needs you alone (ruling 8;
   ledger 314): the generated words all lead with it, so the fixture keeps
   the clause on the asked and re-review rows and drops it elsewhere, where
   the plate or the fold says it. */
const OBLIGATION_LEAD = /^(asked you|re-review due|needs volunteers|waiting on others|with their author|draft)( · |$)/
const marketWordOf = (word: string, group: S2MarketGroup): string =>
  group === "asked" || group === "re-review" ? word : word.replace(OBLIGATION_LEAD, "")
const plated = <Row,>(rows: readonly Row[], plate: string): (Row & { plate: string })[] => rows.map((row) => ({ ...row, plate }))
type S2Tone = "bad" | "warn" | "ok" | "none"
type S2Step = { readonly id: string; readonly label: string; readonly state: string; readonly tone?: string; readonly facts: readonly { readonly text: string; readonly tone?: string }[]; readonly hand: string | null }
/* The four gates' tones in landing order laid over the generated steps
   (the generator wrote none); a hand on the moving step where one is given. */
const toned = (steps: readonly S2Step[], tones: readonly S2Tone[], hand: { readonly step: string; readonly line: string } | null = null): S2Step[] =>
  steps.map((step, index) => ({ ...step, tone: tones[index] ?? "none", hand: hand !== null && hand.step === step.id ? hand.line : step.hand }))
/* Brian's rows as the view-model files them (rulings 2, 7, 9): the plate,
   the Next as the word in its tone, the rest of the failing gates, the
   press — Fix where work is owed, Auto merge where the PR is ready — and
   whether it stands visible. */
type S2Mine = {
  plate: "needsYou" | "yours" | "later"
  next: string | null
  nextThen?: string[]
  tones: S2Tone[]
  tone?: "critical" | "warning" | "positive" | null
  press?: { kind: "fix" | "merge"; label: string; action: string } | null
  visible?: boolean
  laterGroup?: string | null
  word?: string
}
const S2_MINE: Readonly<Record<number, S2Mine>> = {
  3119: { plate: "needsYou", next: "fix CI — ADR Approval Gate", tones: ["bad", "none", "ok", "warn"], tone: "critical", press: { kind: "fix", label: "Fix", action: "fix" }, visible: true },
  3075: { plate: "needsYou", next: "rebase onto main — conflict", nextThen: ["answer @alanpog's change request", "fix CI — ADR Approval Gate"], tones: ["bad", "bad", "bad", "none"], tone: "critical", press: { kind: "fix", label: "Fix", action: "fix" }, visible: true },
  3131: { plate: "yours", next: "ready to merge", tones: ["ok", "none", "ok", "warn"], tone: null, press: null, visible: false, word: "ready · lands after #3075" },
  3080: { plate: "yours", next: "ready to merge", tones: ["ok", "ok", "ok", "none"], tone: null, press: { kind: "merge", label: "Auto merge", action: "merge" }, visible: true },
  3307: { plate: "yours", next: "ready to merge", tones: ["ok", "ok", "ok", "none"], tone: null, press: { kind: "merge", label: "Auto merge", action: "merge" }, visible: true },
  3311: { plate: "later", laterGroup: "drafts", next: null, tones: ["none", "none", "none", "none"], tone: null, press: null, visible: false, word: "draft" },
  3310: { plate: "later", laterGroup: "drafts", next: null, tones: ["none", "none", "none", "none"], tone: null, press: null, visible: false, word: "draft" },
}
const mineRow = <Row extends { readonly pr: number; readonly glance: { readonly verb?: unknown }; readonly steps: readonly S2Step[]; readonly ctas?: readonly { readonly kind: string }[] }>(row: Row): Row => {
  const mine = S2_MINE[row.pr]
  if (mine === undefined) return { ...row, plate: "yours", laterGroup: null, nextThen: [] as string[] }
  const press = mine.press === null || mine.press === undefined ? null : { ...mine.press, input: { pr: row.pr } }
  return {
    ...row,
    plate: mine.plate,
    laterGroup: mine.laterGroup ?? null,
    next: mine.next,
    nextThen: mine.nextThen ?? [],
    steps: toned(row.steps, mine.tones),
    glance: { ...row.glance, word: mine.word ?? mine.next ?? "", tone: mine.tone ?? null, verb: press ?? row.glance.verb ?? null, verbVisible: mine.visible === true },
    /* The row's presses carry the redesign's labels (rulings 9, 17). */
    ctas: (row.ctas ?? []).map((cta) => (cta.kind === "fix" ? { ...cta, label: mine.plate === "needsYou" ? "Fix" : "Watch" } : cta.kind === "merge" ? { ...cta, label: "Auto merge" } : cta)),
  }
}
/* The one lane the generated draw runs (#3268): its gates' tones, the
   worker's own line in the hand on the step it moves through (ruling 26),
   and the lane's word. */
const S2_FIX_HAND = { step: "rebase", line: "rebasing onto main, one conflict left in registry.sql" }
const s2PrsBoard = {
  ...s2Draws.prs,
  errors: [] as string[],
  yourCall: plated(s2Draws.prs.yourCall, "needsYou"),
  reviewing: plated(s2Draws.prs.reviewing, "working"),
  fixing: s2Draws.prs.fixing.map((row) => ({
    ...row,
    plate: "working",
    next: "rebase onto main — conflict",
    nextThen: [] as string[],
    steps: toned(row.steps, ["ok", "ok", "bad", "none"], S2_FIX_HAND),
    glance: { ...row.glance, word: "fixing · conflict fold 2 of 3", verbVisible: false },
  })),
  yours: s2Draws.prs.yours.map(mineRow),
  market: s2Draws.prs.market.map((row) => {
    const group = marketGroupOfWord(row.glance.word, false)
    return { ...row, group, alsoAsked: [] as string[], ...filingOfGroup(group), glance: { ...row.glance, word: marketWordOf(row.glance.word, group), verbVisible: group === "asked" || group === "re-review" } }
  }),
  /* Drafts, Brian's and the market's, file under Later's drafts fold (rulings 4, 5). */
  draftPrs: s2Draws.prs.draftPrs.map((row) =>
    row.rowKind === "yours"
      ? mineRow(row as Parameters<typeof mineRow>[0])
      : { ...row, group: "drafts", plate: "later", laterGroup: "drafts", glance: { ...row.glance, word: "draft", verbVisible: false } },
  ),
  switchFacts: { reviewing: { on: false, wouldStart: [] as number[] }, fixing: { on: true, queued: 2, running: [3268] } },
  readAge: "2m ago" as string | null,
  readStale: false,
  status: [] as string[],
}

/* One market row per obligation for `state=prs-market` (PR-01): the verb by
   group — Review where asked or wanted, Re-review where Brian's review went
   stale, Open where the PR waits on others or sits with its author. The word
   is what the view-model prints under a plate (ruling 8; ledger 314): under
   Needs you the obligation leads it — `asked you · CI + CodeRabbit at head`,
   a bare `asked you` — elsewhere the next fact or nothing, never the
   plate's own name. `alsoAsked` names the other reviewers GitHub asks, for
   the desk's `@mariana also asked` (ruling 22). */
const s2MarketRow = (
  pr: number,
  title: string,
  author: string,
  waitingHours: number,
  group: S2MarketGroup,
  word: string,
  verb: "review" | "re-review" | "open",
  alsoAsked: string[] = [],
): Record<string, unknown> => {
  const base = s2Draws.prs.market[0]!
  const press = verb === "open" ? { kind: "open", label: "Open" } : { kind: verb, label: verb === "review" ? "Review" : "Re-review", action: verb, input: { pr } }
  return {
    ...base,
    pr,
    url: `https://github.com/example-org/monorepo/pull/${pr}`,
    title,
    head: { author, initials: author.slice(0, 2).toUpperCase(), waitingHours },
    glance: { ...base.glance, word, verb: press, verbVisible: group === "asked" || group === "re-review" },
    target: { kind: "sha", sha: `${pr}a1b2c`.slice(0, 7) },
    waitingHours,
    alsoAsked,
    ctas: verb === "open" ? [{ kind: "review", label: "Review", action: "review", input: { pr } }] : [press],
    group,
    ...filingOfGroup(group),
  }
}
const s2MarketBoard = {
  ...s2PrsBoard,
  switches: { reviewing: false, fixing: false },
  market: [
    s2MarketRow(3473, "feat(ingest): stream CCI fingerprints through the queue", "tiago", 31, "asked", "asked you · CI + CodeRabbit at head", "review", ["mariana"]),
    s2MarketRow(3419, "fix(auth): refresh the session before the reset link expires", "alanpog", 9, "asked", "asked you", "review"),
    s2MarketRow(3394, "refactor(pipeline): one fingerprint per processing unit", "mariana", 52, "re-review", "re-review due · you reviewed 9f3e2a1 · head moved", "re-review"),
    s2MarketRow(3303, "feat(devservers): least-privilege sandbox-secret access", "tiago", 21, "volunteers", "CI + CodeRabbit at head", "review"),
    s2MarketRow(3388, "chore(ci): split the e2e matrix by product", "kaio", 14, "volunteers", "", "review"),
    s2MarketRow(3351, "feat(gc): matter intake form v2", "mariana", 40, "waiting", "CI + CodeRabbit at head", "open"),
    s2MarketRow(3220, "feat(auth): add reset-email deliverability diagnostics", "alanpog", 47, "with-author", "", "open"),
    s2MarketRow(3341, "fix(pl): bellwether export loses the plaintiff's county", "kaio", 26, "with-author", "", "open"),
    s2MarketRow(3402, "docs(adr): workspace scoping for the GC portfolio", "tiago", 5, "with-author", "you reviewed 4c1d0e7", "open"),
  ],
  /* The pills' facts (ruling 14): Reviewing off would start three (the
     artboard's), Fixing off holds three queued — nothing running while the
     switch is off but the one lane Brian pressed himself. */
  switchFacts: { reviewing: { on: false, wouldStart: [3473, 3394, 3419] }, fixing: { on: false, queued: 3, running: [] as number[] } },
}
/* state=prs-desk-3473; layout=g4desk3473 opens the market PR's desk (ruling
   22, build brief 14): the obligation card, a read-only ledger with the CI
   and Review facts the market read holds, and the size line under it —
   the one fact the desk reads on its own, laid here as if read. */
const s2MarketDeskBoard = {
  ...s2MarketBoard,
  market: s2MarketBoard.market.map((row) =>
    row.pr === 3473
      ? {
          ...row,
          ci: { state: "passing", failing: [] },
          steps: [
            { id: "ci", label: "CI", state: "hollow", tone: "ok", facts: [{ text: "✓ green", tone: "positive" }, { text: "13 checks" }], hand: null },
            { id: "review", label: "Review", state: "hollow", tone: "warn", facts: [{ text: "asked · @brianjmeier, @mariana" }, { text: "CodeRabbit approved" }], hand: null },
            { id: "rebase", label: "Rebase", state: "hollow", tone: "none", facts: [{ text: "tiago/cci-stream-queue → main" }], hand: null },
            { id: "land", label: "Land", state: "hollow", tone: "none", facts: [], hand: null },
          ],
          size: { files: 14, additions: 412, deletions: 88, commits: 3 },
        }
      : row,
  ),
}

const STATIONS_DIRECTORY = "/Users/sample/.config/tend/stations"

const settings = (appearance: TendSettings["appearance"]): TendSettings => ({
  appearance,
  stationsDirectory: STATIONS_DIRECTORY,
})

const listed = (stations: readonly TendStation[]): Promise<TendStationCatalog> =>
  Promise.resolve({ directory: STATIONS_DIRECTORY, stations })

const session = (
  id: string,
  displayName: string,
  alive = true,
): TendBoardStation["sessions"][number] => ({
  id,
  displayName,
  alive,
  machine: "local",
  terminal: "zellij",
  mail: { revision: 0, count: 0 },
  card: { station: null, agent: null },
})

const station = (
  id: string,
  title: string,
  sessions: TendBoardStation["sessions"],
  frame: TendBoardStation["frame"] = null,
): TendBoardStation => ({
  id,
  title,
  updatedRevision: 0,
  draw: null,
  view: null,
  pendingVersion: null,
  sessions,
  frame,
})

const populatedStations: readonly TendBoardStation[] = [
  station("pr-babysitters", "PR Babysitters", [
    session("sess-15", "PR #15 · registro auth"),
    session("sess-16", "PR #16 · netlify move"),
    session("sess-18", "PR #18 · emotion picker", false),
  ]),
  station("workers", "Workers", [
    session("sess-w1", "TICKET-114 · wheel focus ring"),
    session("sess-w2", "TICKET-118 · journal export"),
  ]),
  {
    ...station("planner", "Planner", []),
    /* A sectioned draw, so the rail and the columns both show the default
       view's project plates — the fold the sections carry is part of what
       the harness must let a browser pass press. */
    draw: {
      sections: [
        {
          label: "Notification system",
          items: [
            { key: "N-1", title: "[1] Notification architecture" },
            { key: "N-2", title: "[5C] Notification top bar" },
          ],
        },
        {
          label: "Metrics Q&A",
          items: [{ key: "M-1", title: "One-time data pull" }],
        },
      ],
    },
  },
]

const pendingStations: readonly TendBoardStation[] = populatedStations.map(
  (entry, index) =>
    index === 0
      ? { ...entry, pendingVersion: { fingerprint: "pending-pair" } }
      : entry,
)

const framedStations: readonly TendBoardStation[] = [
  station(
    "pr-babysitters",
    "PR Babysitters",
    [session("sess-15", "PR #15 · registro auth")],
    { kind: "loop-failing", detail: "poll: gh timeout after 20s" },
  ),
  station("shared", "shared", [], {
    kind: "duplicate-id",
    detail: 'Directories alpha and beta both declare "shared".',
  }),
  station("dir:fresh-typo", "fresh-typo", [], {
    kind: "reload-failing",
    detail:
      'The station could not be built: No matching export in "tend" for import "nope"',
  }),
  station(
    "workers",
    "Workers",
    [session("sess-w1", "TICKET-114 · wheel focus ring")],
    {
      kind: "station-unavailable",
      detail: 'No directory declares "workers" anymore.',
    },
  ),
  station("remote", "Remote", [], {
    kind: "provisioning",
    detail: "Uploading the Tend daemon to dev-brian…",
  }),
]

/* The default card with both slots speaking (§9): the station's draw in
   print, the agent's in the hand, chips in their tones — plus one foreign
   shape the default card must ignore rather than crash on, and a dead card
   whose revive affordance shows. */
const cardStations: readonly TendBoardStation[] = [
  station("pr-babysitters", "PR Babysitters", [
    {
      ...session("sess-15", "PR #15 · registro auth"),
      card: {
        station: {
          title: "babysitting: CI green, review pending",
          chips: ["ci passed", "2 threads open"],
          tone: "active",
        },
        agent: { title: "waiting on CodeRabbit — poking it again in 5m" },
      },
    },
    {
      ...session("sess-16", "PR #16 · netlify move"),
      card: {
        station: { chips: ["merge conflict"], tone: "warning" },
        agent: { title: "rebasing onto main, one conflict left" },
      },
    },
    {
      ...session("sess-18", "PR #18 · emotion picker", false),
      card: {
        station: { title: "the terminal lost this one", tone: "critical" },
        agent: null,
      },
    },
  ]),
  station("workers", "Workers", [
    {
      ...session("sess-w1", "TICKET-114 · wheel focus ring"),
      card: {
        /* A shape some other card owns — the default card renders nothing
           for it. */
        station: { headline: "never printed", severity: 9 },
        agent: {
          title: "writing tests",
          chips: ["3 of 5 passing"],
          tone: "neutral",
        },
      },
    },
  ]),
]

/* The default card's mail affordances (§9): one card carrying unread mail
   whose drawer holds all three author voices, one card with a single unread
   line, and one whose mailbox has never been spoken to. Open the drawer from
   the card's mail button — the bodies come from this fixture's client
   options, never from the snapshot. */
const mailStations: readonly TendBoardStation[] = [
  station("workers", "Workers", [
    {
      ...session("sess-w1", "TICKET-114 · wheel focus ring"),
      mail: { revision: 4, count: 4 },
      card: {
        station: { title: "review requested", chips: ["4 messages"] },
        agent: { title: "waiting on your call about the ring offset" },
      },
    },
    {
      ...session("sess-w2", "TICKET-118 · journal export"),
      mail: { revision: 1, count: 1 },
      card: { station: null, agent: { title: "exporting the last month" } },
    },
    session("sess-w3", "TICKET-121 · idle since Tuesday", false),
  ]),
]

const mailbox: readonly TendSessionMessage[] = [
  {
    id: "msg-1",
    revision: 1,
    from: { kind: "user" },
    body: "Use the 3px ring — the 2px one disappears on the dark theme.",
    createdAt: "2026-08-12T09:14:00.000Z",
    meta: { delivery: "queue" },
  },
  {
    id: "msg-2",
    revision: 2,
    from: { kind: "agent", sessionId: "sess-w1" },
    body: "Got it. Bumping the ring and re-running the focus tests.",
    createdAt: "2026-08-12T09:15:20.000Z",
    meta: { delivery: "queue" },
  },
  {
    id: "msg-3",
    revision: 3,
    from: { kind: "station", stationId: "workers" },
    body: "Reviewer sess-w4 finished; its notes are on the board.",
    createdAt: "2026-08-12T09:31:02.000Z",
    meta: { delivery: "queue", via: { stationId: "workers" }, tags: ["rest-notice"] },
  },
  {
    id: "msg-4",
    revision: 4,
    from: { kind: "agent", sessionId: "sess-w1" },
    body: "Tests are green — want me to open the PR, or hold?",
    createdAt: "2026-08-12T09:44:47.000Z",
    meta: { delivery: "queue" },
  },
]

/* A crowded board, and the width rule running down it: every third station
   is a resting history — no session alive in it — so the wide columns and
   the ordinary ones stand side by side to be compared. */
const denseStations: readonly TendBoardStation[] = Array.from(
  { length: 6 },
  (_, stationIndex) => {
    const resting = stationIndex % 3 === 2
    return station(
      `station-${stationIndex}`,
      resting
        ? `Station ${stationIndex + 1}, resting`
        : `Station ${stationIndex + 1}`,
      Array.from({ length: 5 + (stationIndex % 3) }, (_, sessionIndex) =>
        session(
          `sess-${stationIndex}-${sessionIndex}`,
          `Session ${sessionIndex + 1} of a busy station`,
          !resting && sessionIndex % 4 !== 3,
        ),
      ),
    )
  },
)

/* A planner conversation holding a whiteboard — the S0 experience: open
   its card and the stage splits, the drawing beside the chat. Labelled
   rects, two arrows, an ellipse, a freehand path, one shape linked to a
   worker on the snapshot, one selected. */
const conversationGlance = (
  status: "idle" | "running" | "waiting",
): NonNullable<TendBoardStation["sessions"][number]["conversation"]> => ({
  program: "pi",
  status,
  revision: 3,
  epoch: 1,
  pendingRequests: status === "waiting" ? 1 : 0,
  model: "litellm/gpt-5.6-sol",
})

const whiteboardStations: readonly TendBoardStation[] = [
  station("planner", "Planner", [
    {
      ...session("sess-plan", "Notifications rollout"),
      conversation: {
        ...conversationGlance("idle"),
        boards: {
          plan: {
            name: "rollout",
            revision: 4,
            shapes: [
              { id: "intake", kind: "rect", x: 40, y: 60, w: 160, h: 56, text: "intake\nparse the feed" },
              { id: "rank", kind: "rect", x: 300, y: 60, w: 160, h: 56, text: "rank\nby project" },
              { id: "deliver", kind: "ellipse", x: 560, y: 48, w: 180, h: 80, text: "deliver\ntop bar" },
              { id: "a1", kind: "arrow", from: "intake", to: "rank", text: "then" },
              { id: "a2", kind: "arrow", from: "rank", to: "deliver" },
              { id: "worker", kind: "rect", x: 300, y: 200, w: 160, h: 56, text: "rank worker", link: { session: "sess-w1" } },
              { id: "a3", kind: "arrow", from: "rank", to: "worker" },
              { id: "note", kind: "text", x: 40, y: 220, text: "model: sol, thinking high" },
              { id: "gate", kind: "diamond", x: 40, y: 300, w: 160, h: 80, text: "green?" },
              { id: "gate-line", kind: "line", from: "gate", to: "worker" },
              {
                id: "scribble",
                kind: "path",
                points: [
                  { x: 560, y: 200 }, { x: 580, y: 180 }, { x: 610, y: 210 }, { x: 640, y: 176 },
                  { x: 670, y: 214 }, { x: 700, y: 184 },
                ],
              },
              /* An arrow to a shape the board no longer holds: draws nothing. */
              { id: "dangling", kind: "arrow", from: "deliver", to: "gone" },
              /* A link whose session left the snapshot: the last name seen
                 (here never seen — the id), greyed, and `gone`. */
              { id: "old", kind: "rect", x: 560, y: 300, w: 160, h: 56, text: "first reviewer", link: { session: "sess-r9" } },
              /* A Mermaid diagram (BD-53): its source, drawn on the screen. */
              { id: "flow", kind: "mermaid", x: 800, y: 48, w: 360, h: 240, source: "sequenceDiagram\n  title Patch flow\n  Agent->>Daemon: board.patch\n  Daemon-->>Agent: revision\n" },
            ],
            selection: ["rank"],
          },
          scratch: { revision: 1, shapes: [] },
        },
      },
    },
    /* No boards yet: the stage shows the one control that starts one. */
    { ...session("sess-fresh", "Metrics Q&A"), conversation: conversationGlance("idle") },
  ]),
  station("workers", "Workers", [
    {
      ...session("sess-w1", "TICKET-114 · rank worker"),
      conversation: {
        ...conversationGlance("running"),
        /* The agent's own hand line, long enough to be cut inside the box. */
        statusLine: "ranking 212 items by project — 40% through the feed, two duplicates folded",
      },
    },
    session("sess-w2", "TICKET-118 · journal export"),
  ]),
]

/* The BD-58 board (every head at each end, the dash, a class sketch's
   relations) in the planner's conversation, so a board proof opens it
   through the sidebar as it opens the whiteboard: one layout for the
   desk and the iPad, one for a phone's column. */
const endsStations = (layout: "desktop" | "phone"): readonly TendBoardStation[] =>
  whiteboardStations.map((station) => ({
    ...station,
    sessions: station.sessions.map((each) =>
      each.id !== "sess-plan" || each.conversation === undefined
        ? each
        : { ...each, conversation: { ...each.conversation, boards: { plan: { ...endsBoard(layout), name: "ends" } } } },
    ),
  }))

/* A running conversation with a queue: the agent is mid-answer, one steer
   waits for the next tool call, one follow-up for the settle — the rows
   below the live work say "sent, not read" without a daemon. */
const queuedStations: readonly TendBoardStation[] = [
  station("planner", "Planner", [
    { ...session("sess-plan", "Notifications rollout"), conversation: conversationGlance("running") },
  ]),
]
/* The wire's conversation snapshot, in Tend's reading vocabulary: items
   with roles and parts, the program's description and chips. A fixture
   says only what a snapshot says. */
type FixtureItem = { role: "user" | "agent" | "tool" | "note"; parts: unknown[] }
const userItem = (text: string): FixtureItem => ({ role: "user", parts: [{ kind: "text", text }] })
const say = (text: string, thinking?: string): FixtureItem => ({
  role: "agent",
  parts: [...(thinking === undefined ? [] : [{ kind: "thinking", text: thinking }]), { kind: "text", text }],
})
const call = (id: string, name: string, args: Record<string, unknown>, text = "", thinking?: string): FixtureItem[] => [
  {
    role: "agent",
    parts: [
      ...(thinking === undefined ? [] : [{ kind: "thinking", text: thinking }]),
      ...(text === "" ? [] : [{ kind: "text", text }]),
      { kind: "tool", callId: id, name, input: args, state: "running" },
    ],
  },
  { role: "tool", parts: [{ kind: "tool", callId: id, name, state: "done", output: "ok" }] },
]
const compactionNote = (summary: string): FixtureItem => ({ role: "note", parts: [{ kind: "note", text: summary, note: "compaction" }] })
const fixtureProgram = (model: { value: string; label: string }, models: { value: string; label: string }[], levels: string[], level: string) => ({
  label: "pi",
  settings: [
    { id: "model", label: "Model", kind: "choice", value: model.value, worn: true, options: models },
    { id: "effort", label: "Thinking", kind: "choice", value: level, worn: true, options: levels.map((each) => ({ value: each, label: each })) },
    { id: "compact", label: "Compact the context", kind: "action" },
    { id: "fork", label: "Branch before a message", kind: "action" },
  ],
  commands: [{ id: "model", label: "/model", description: "Pick a model" }],
  /* The model and the effort are the settings above, never chips. */
  chips: [],
})
const snapshotOf = (facts: {
  status: string
  items: FixtureItem[]
  pendingRequests?: unknown[]
  queue?: { mode?: string; message: string }[]
  program: ReturnType<typeof fixtureProgram>
  chips?: { id?: string; label: string; value: string }[]
  revision?: number
}) => ({
  epoch: 1,
  revision: facts.revision ?? 1,
  draft: "",
  status: facts.status,
  busy: null,
  items: facts.items.map((item, index) => (item.role === "user" ? { item, cursor: `entry-${index}` } : { item })),
  pendingRequests: facts.pendingRequests ?? [],
  statusLine: null,
  chips: facts.chips ?? facts.program.chips,
  widgets: [],
  queue: facts.queue ?? [],
  modes: [{ id: "steer", label: "Steer the current turn" }, { id: "followUp", label: "After this turn", queued: true }],
  program: facts.program,
  exit: null,
})
const solProgram = fixtureProgram({ value: "litellm/gpt-5.6-sol", label: "GPT-5.6 Sol" }, [{ value: "litellm/gpt-5.6-sol", label: "GPT-5.6 Sol" }], ["low", "high"], "high")
const chatVerbs = {
  transcript: () => Promise.resolve({}),
  draft: () => Promise.resolve(),
  prompt: () => Promise.resolve(),
  fork: () => Promise.resolve({ cancelled: false, text: "" }),
  abort: () => Promise.resolve(),
  respond: () => Promise.resolve(),
  configure: () => Promise.resolve(),
  programs: () => Promise.resolve({ currentProgram: "", programs: [] }),
} satisfies Omit<TendChatPort, "subscribe">

const queuedChat: TendChatPort = {
  subscribe: (_id, handlers) => {
    queueMicrotask(() => {
      handlers.onLine({ kind: "hello", epoch: 1 })
      handlers.onLine({
        kind: "snapshot",
        state: snapshotOf({
          status: "running",
          items: [
            userItem("draw the rollout plan for notifications"),
            say("Starting from the intake: the feed parser is the first box, ranking the second."),
          ],
          queue: [
            { mode: "steer", message: "also check the tests before you rank" },
            { mode: "followUp", message: "then bump the version and install" },
          ],
          program: solProgram,
        }),
      })
      handlers.onLine({
        kind: "progress",
        revision: 2,
        event: { kind: "delta", delta: { part: 0, op: "open", body: { kind: "text", text: "" } } },
      })
      handlers.onLine({
        kind: "progress",
        revision: 3,
        event: { kind: "delta", delta: { part: 0, op: "append", text: "Reading the feed module now to size the parser box" } },
      })
    })
    return () => {}
  },
  ...chatVerbs,
}

/* A compacted conversation keeps the durable turns on the stream while the
   transcript folds everything before the summary behind its usual earlier
   control. This fixture exists for browser QA of both halves of that seam. */
const compactedStations: readonly TendBoardStation[] = [
  station("planner", "Planner", [
    {
      ...session("sess-compact", "Cycle 26 priorities"),
      conversation: conversationGlance("idle"),
    },
  ]),
]
const compactedChat: TendChatPort = {
  subscribe: (_id, handlers) => {
    queueMicrotask(() => {
      handlers.onLine({ kind: "hello", epoch: 1 })
      handlers.onLine({
        kind: "snapshot",
        state: snapshotOf({
          status: "idle",
          items: [
            userItem("Keep the archive reversible and use the existing board controls."),
            say("I mapped the board lifecycle and the existing stage affordances."),
            compactionNote("The board lifecycle now distinguishes hiding a board from archiving it. The remaining task is to preserve conversation history across compaction."),
            say("The compacted context is visible here, with the earlier turns still available above."),
          ],
          program: solProgram,
        }),
      })
    })
    return () => {}
  },
  ...chatVerbs,
}

/* A conversation the harness can stage: the stream says hello and settles
   idle, so the chat prints beside the drawing without a daemon. */
const settledChat: TendChatPort = {
  subscribe: (_id, handlers) => {
    queueMicrotask(() => {
      handlers.onLine({ kind: "hello", epoch: 1 })
      handlers.onLine({ kind: "snapshot", state: snapshotOf({ status: "idle", items: [], program: solProgram }) })
    })
    return () => {}
  },
  ...chatVerbs,
}

/* The Stage 2 shell's world (page 1 Main / Stations / Drag / Palette): the
   five stations the drawings name, on dev-brian and local, with the
   sessions the sidebar lists — states as drawn — and a Pull requests
   region draw carrying twelve PRs, one with a fix lane on it. */
const s2Session = (
  id: string,
  displayName: string,
  status: "idle" | "running" | "waiting" | "exited",
  extra: Partial<TendBoardStation["sessions"][number]> = {},
): TendBoardStation["sessions"][number] => ({
  ...session(id, displayName, status !== "exited"),
  machine: "dev-brian",
  conversation: {
    ...conversationGlance(status === "exited" ? "idle" : status),
    model: "moonshot/Kimi K3",
    ...(status === "exited" ? { status: "exited" as const } : {}),
  },
  ...extra,
})

/* The stations' real views, built by `bun run tooling/visual/fixture-views.ts` into
   ui/public/fixture-views (throwaway, never committed): the harness renders
   the Workers / Pull requests / … pages the daemon would serve. A missing
   build falls back to the default interior wearing the failure. */
const fixtureView = (id: string): { readonly view: NonNullable<TendBoardStation["view"]> } => ({
  view: { href: `/fixture-views/${id}.js`, fingerprint: `fixture-${id}` },
})
export const fetchFixtureView = (href: string): Promise<string> =>
  fetch(href).then((response) => (response.ok ? response.text() : Promise.reject(new Error(`${href}: ${response.status}`))))

/* The dynamic station's one decided face (`poc/dynamic-station`), saved by
   hand across its eight fixture worlds: the plates a person would expect,
   the words and reasons their facts already hold, one press each. The
   harness draws it under `layout=j1decided`; nothing else in the app
   reaches it. */
export const DECIDED_RENDER: StationRender = {
  plates: [
    { label: "Needs you", rowIds: ["pr-3473", "pr-3260", "pr-3512", "pr-3546"] },
    { label: "Working", rowIds: ["pr-3462"] },
    { label: "Landed", rowIds: ["pr-3261"] },
    { label: "Later", rowIds: ["pr-3600", "pr-3467"] },
  ],
  rows: {
    "pr-3473": {
      state: "needs",
      word: "needs you",
      name: "feat(relay): the tunnel keeps its own name",
      second: "reviewer-beta asked you 3h ago",
      attention: 3,
      needsYou: 0.95,
      lead: { verb: "review", label: "Review" },
    },
    "pr-3260": {
      state: "broken",
      word: "broken",
      name: "fix(board): the ledger reads its own bound",
      second: "CI red · unit / kit, check-types",
      attention: 3,
      needsYou: 0.9,
      lead: { verb: "fix", label: "Fix" },
    },
    "pr-3512": {
      state: "needs",
      word: "needs you",
      name: "feat(prs): claims close when the review lands",
      second: "a reviewer asked for changes",
      attention: 3,
      needsYou: 0.65,
      lead: { verb: "ask", label: "Ask" },
    },
    "pr-3546": {
      state: "broken",
      word: "broken",
      name: "fix(ota): the updater reads its own manifest",
      second: "e2e / updater",
      attention: 3,
      needsYou: 0.6,
      lead: { verb: "fix", label: "Fix" },
    },
    "pr-3462": {
      state: "working",
      word: "working",
      name: "feat(desk): the composer keeps its lead slot",
      second: "a worker is reviewing it now",
      attention: 1,
      needsYou: 0.1,
      lead: { verb: "open", label: "Open" },
    },
    "pr-3261": {
      state: "settled",
      word: "landed",
      name: "chore(deps): bun 1.4.2",
      second: "one-line version bump, tests green",
      attention: 0,
      needsYou: 0.05,
      lead: { verb: "open", label: "Open" },
    },
    "pr-3600": {
      state: "resting",
      word: "resting",
      name: "spike(kit): a second dot size",
      second: "yours, not open yet",
      attention: 0,
      needsYou: 0.05,
      lead: { verb: "wait", label: "Wait" },
    },
    "pr-3467": {
      state: "resting",
      word: "resting",
      name: "docs: the setup mirror, in order",
      second: "a reviewer approved it",
      attention: 0,
      needsYou: 0.1,
      lead: { verb: "open", label: "Open" },
    },
  },
}

export const DECIDED_AGES: Readonly<Record<string, string>> = {
  "pr-3473": "3h",
  "pr-3260": "5h",
  "pr-3512": "9h",
  "pr-3546": "12h",
  "pr-3462": "2h",
  "pr-3261": "1h",
  "pr-3600": "40h",
  "pr-3467": "30h",
}

/* The drawn sheet (gen_board.py sheet(), page 1 Board): six boxes, the
   arrows, a note, and the card linked to the rank worker — in the
   artboard's own pixels, so the harness camera at 1:1 (visual.tsx) lays
   it where the drawing has it. The person's selection is the first box;
   `shell-presence` hands the diamond to the agent instead. */
const s2Board = (selectedBy: "user" | { readonly session: string }): NonNullable<TendBoardStation["sessions"][number]["conversation"]>["boards"] => ({
  proof: {
    name: "diagram-proof",
    revision: 7,
    selection: selectedBy === "user" ? ["b1"] : ["d1"],
    selectedBy,
    shapes: [
      { id: "a1", kind: "arrow", from: { x: 232, y: 236 }, to: { x: 520, y: 270 }, points: [{ x: 262, y: 236 }, { x: 262, y: 292 }, { x: 520, y: 292 }], route: "hand", color: "accent", text: "contradicts" },
      { id: "a2", kind: "arrow", from: { x: 160, y: 292 }, to: { x: 360, y: 470 } },
      { id: "a3", kind: "arrow", from: { x: 596, y: 292 }, to: { x: 400, y: 470 } },
      { id: "a4", kind: "arrow", from: { x: 380, y: 545 }, to: { x: 380, y: 640 } },
      { id: "a5", kind: "arrow", from: { x: 478, y: 700 }, to: { x: 560, y: 612 }, color: "muted", text: "because" },
      { id: "b1", kind: "rect", x: 68, y: 182, w: 168, h: 114, text: "tests: the daemon restarts on SIGTERM and the supervisor re-arms the watchdog every time" },
      { id: "b2", kind: "rect", x: 300, y: 182, w: 160, h: 96, text: "supervisor" },
      { id: "b3", kind: "rect", x: 520, y: 190, w: 152, h: 80, text: "logs: stays up" },
      { id: "d1", kind: "diamond", x: 292, y: 462, w: 176, h: 76, text: "who handles the signal?" },
      { id: "b4", kind: "rect", x: 296, y: 640, w: 176, h: 62, text: "supervisor swallows it", color: "accent" },
      { id: "c1", kind: "rect", x: 500, y: 520, w: 200, h: 96, text: "rank by project", link: { session: "c-rank" } },
      { id: "t1", kind: "text", x: 70, y: 528, text: "model: sol, thinking high", color: "muted" },
    ],
  },
  scratch: { name: "scratch", revision: 1, shapes: [] },
})

const SESSION_CLOCK = Date.now()

/** The session clocks the drawing prints (page 1's ages), slid to now. */
const since = (minutes: number): { createdAt: string; lastActiveAt: string } => ({
  createdAt: new Date(SESSION_CLOCK - minutes * 60_000).toISOString(),
  lastActiveAt: new Date(SESSION_CLOCK - Math.min(minutes, 3) * 60_000).toISOString(),
})

/* PR #289: an agent's HTML page on the board, and the person's comments on
   it (D1–D4). The page is long enough to scroll inside its box and wears
   hover styles of its own; its colours are inherited from the sheet's
   tokens so it reads in both appearances. Drawn beside a box, an arrow and
   a note, at 1:1 in the harness camera. */
const HTML_COMMENTS_PAGE = `<style>
  body{font-family:Geist,Inter,system-ui,sans-serif;padding:22px 24px 36px;max-width:440px;margin:0}
  .kicker{font:600 11px/1 ui-monospace,Menlo,monospace;letter-spacing:.12em;text-transform:uppercase;opacity:.6}
  h1{font-size:31px;line-height:1.05;margin:12px 0 8px;letter-spacing:-.02em}
  p.lede{font-size:15px;line-height:1.5;opacity:.75;margin:0 0 18px}
  .steps{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:0 0 22px}
  .step{border:1px solid rgba(128,128,128,.28);border-radius:10px;padding:14px;transition:transform .12s,box-shadow .12s;cursor:default}
  .step:hover{transform:translateY(-2px);box-shadow:0 8px 24px rgba(0,0,0,.14)}
  .step.accent{background:rgba(56,127,75,.12)}
  .step .n{font:500 22px/1 ui-monospace,Menlo,monospace;opacity:.55}
  .step h2{font-size:15px;margin:10px 0 6px}
  .step p{font-size:12.5px;line-height:1.45;margin:0;opacity:.7}
  a.cta{display:inline-block;background:#387f4b;color:#fff;padding:11px 16px;border-radius:8px;text-decoration:none;font-weight:600;font-size:14px}
  a.cta:hover{background:#2f6b3f}
  section.more{margin-top:30px;border-top:1px solid rgba(128,128,128,.28);padding-top:22px}
  section.more h2{font-size:20px;margin:0 0 8px}
  section.more p{font-size:14px;line-height:1.55;opacity:.75;margin:0 0 12px}
  ul.list{padding-left:18px;font-size:14px;line-height:1.6;opacity:.8}
  ul.list li:hover{opacity:1;text-decoration:underline}
  footer{margin-top:30px;font-size:12px;opacity:.55}
</style>
<div class="kicker">Field notes / a quieter workspace</div>
<h1 id="headline">Good ideas need room.</h1>
<p class="lede" id="lede">A shared place to collect your thoughts, shape your next step, and make something together.</p>
<div class="steps">
  <div class="step" id="step-1"><div class="n">01</div><h2>Gather the pieces</h2><p>Notes, sketches, and a little space to think.</p></div>
  <div class="step accent" id="step-2"><div class="n">02</div><h2>Find a direction</h2><p>Turn a rough idea into the next useful step.</p></div>
  <div class="step" id="step-3"><div class="n">03</div><h2>Ask for a hand</h2><p>Leave a note where it matters; the agent answers there.</p></div>
  <div class="step" id="step-4"><div class="n">04</div><h2>Ship the small thing</h2><p>One page, one board, one message.</p></div>
</div>
<a class="cta" id="cta" href="https://example.org/start">Start a workspace →</a>
<section class="more" id="why">
  <h2>Why a page on a board?</h2>
  <p>A drawing says where things go; a page says what they look like. The board keeps both beside each other, so a comment on a heading and a comment on an arrow arrive in the same batch.</p>
  <p>Scroll this page inside its box. Drag it, and the whole page moves with the box. Under the Comment tool, press an element to say something about it.</p>
  <ul class="list" id="list">
    <li>Nothing here runs: no scripts, no links, no forms.</li>
    <li>The page keeps its own styles and its hover states.</li>
    <li>The sheet lends it its colours, so it reads in the dark too.</li>
  </ul>
</section>
<section class="more" id="next">
  <h2>What happens next</h2>
  <p>Send the batch and the agent reads every comment by its id — the element's selector and the words it showed ride along — then replies or resolves each one on the board.</p>
</section>
<footer id="footer">Drawn by the design agent · revision 4</footer>`

const HTML_COMMENTS_SHAPES: BoardRecord["shapes"] = [
  { id: "landing", kind: "html", x: 300, y: 64, w: 490, h: 400, html: HTML_COMMENTS_PAGE },
  { id: "calm", kind: "rect", x: 48, y: 200, w: 176, h: 84, text: "A calmer place\nto work together", color: "green" },
  { id: "a1", kind: "arrow", from: "calm", to: "landing" },
  { id: "draft-note", kind: "text", x: 48, y: 120, text: "first draft", color: "muted" },
  { id: "caption", kind: "text", x: 300, y: 500, text: "HTML lives alongside your shapes\nand arrows." },
]
const htmlCommentsAt = (minutes: number): string => new Date(Date.now() - minutes * 60_000).toISOString()
/* The seeded comments: a draft on the headline, a sent one on the box with
   the agent's reply, a resolved one on the lede. */
const HTML_COMMENTS_SEEDED: readonly BoardComment[] = [
  {
    id: "bc-seed-1", target: { shape: "landing", element: { selector: "#headline", text: "Good ideas need room." }, at: { x: 340, y: 120 }, box: { x: 300, y: 64, w: 490, h: 400 } },
    author: "user", body: "Make this heading shorter — five words at most.", state: "draft", revision: 4, createdAt: htmlCommentsAt(3),
  },
  {
    id: "bc-seed-2", target: { shape: "calm", at: { x: 136, y: 242 }, box: { x: 48, y: 200, w: 176, h: 84 } },
    author: "user", body: "Rename this to Parse — it feeds the page.", state: "sent", revision: 4, createdAt: htmlCommentsAt(40), sentAt: htmlCommentsAt(35), to: "w-extract",
    replies: [{ author: { session: "w-extract" }, body: "Renamed and re-linked the arrow. Want the caption to follow?", at: htmlCommentsAt(30) }],
  },
  {
    id: "bc-seed-3", target: { shape: "landing", element: { selector: "#lede", text: "A shared place to collect your thoughts, shape your next step, and make something together." }, at: { x: 400, y: 190 }, box: { x: 300, y: 64, w: 490, h: 400 } },
    author: "user", body: "Trim the lede to one sentence.", state: "resolved", revision: 3, createdAt: htmlCommentsAt(90), sentAt: htmlCommentsAt(85), to: "w-extract",
    replies: [{ author: { session: "w-extract" }, body: "Trimmed.", at: htmlCommentsAt(80) }], resolvedAt: htmlCommentsAt(78), resolvedBy: { session: "w-extract" },
  },
]
const htmlCommentsBoard = (comments: readonly BoardComment[]): BoardRecord => ({
  name: "Landing page review",
  revision: 4,
  shapes: [...HTML_COMMENTS_SHAPES],
  ...(comments.length === 0 ? {} : { comments: [...comments] }),
})
/* The shell's stations with Extract's boards replaced by the review board,
   so the board layouts (s2board, t1session, m5sheet) open it. */
const htmlCommentsStations = (comments: readonly BoardComment[]): readonly TendBoardStation[] =>
  s2Stations.map((held) =>
    held.id !== "workers"
      ? held
      : {
          ...held,
          sessions: held.sessions.map((session) =>
            session.id !== "w-extract" || session.conversation === undefined
              ? session
              : { ...session, conversation: { ...session.conversation, boards: { review: htmlCommentsBoard(comments) } } },
          ),
        },
  )

const s2Stations: readonly TendBoardStation[] = [
  {
  ...station("workers", "Workers", [
    s2Session("w-demo", "Demo Deep-Link Comment Selection", "idle", since(5 * 60)),
    s2Session("w-simplify", "Simplify Deep-Linked Comment Selection", "idle", since(3 * 60)),
    s2Session("w-extract", "Extract Sprint Grooming Action Items", "idle", {
      ...since(2 * 60),
      conversation: {
        ...conversationGlance("idle"),
        model: "moonshot/Kimi K3",
        boards: s2Board("user"),
      },
    }),
    s2Session("w-previews", "Previews V2 Prototyping Reuse", "running", since(14)),
    s2Session("w-assess", "Assess Deadline Notifications Scope", "waiting", since(41)),
    s2Session("w-invest", "Investigate Missing Tend Workers", "exited", since(3 * 24 * 60)),
    /* Extract's background workers: tethered on the wire (parentId,
       ledger 18 a) as the roster names them (page 1). */
    s2Session("c-rank", "rank worker", "running", {
      ...since(14),
      parentId: "w-extract",
      conversation: { ...conversationGlance("running"), model: "moonshot/Kimi K3", thinkingLevel: "xhigh", statusLine: "ranking by project now" },
    }),
    s2Session("c-deadline", "deadline worker", "waiting", {
      ...since(41),
      parentId: "w-extract",
      /* The hand narrates its own work; the QUESTION is its own fact
         (ledger 127), and the effort rides beside the model (223). */
      conversation: { ...conversationGlance("waiting"), model: "moonshot/Kimi K3", thinkingLevel: "xhigh", statusLine: "reading the two scopes", question: "two scopes for THE-4335 — which one?" },
    }),
    s2Session("c-spike", "spike worker", "exited", { ...since(3 * 60), parentId: "w-extract" }),
  ]),
  /* The roster as the Workers station publishes it (s2-draws.generated.ts). */
  draw: s2Draws.workers,
  ...fixtureView("workers"),
  },
  {
    ...station("prs", "Pull requests", [s2Session("lane-3268", "fix lane · round 3", "running", since(22))]),
    ...fixtureView("prs"),
    /* The prs view-model's board, as the station publishes it (s2-draws.generated.ts). */
    draw: s2PrsBoard,
  },
  { ...station("planner", "Planner", []), ...fixtureView("planner") },
  { ...station("shells", "Shells", []), ...fixtureView("shells") },
  { ...station("toolwrights", "Toolwrights", []), ...fixtureView("toolwrights") },
]

/* The written `notes` station has a station, so the Stations sheet can
   photograph its needs-setup standing and the daemon's sentence (S3). */
const stationsBoard: readonly TendBoardStation[] = [
  ...s2Stations,
  station("notes", "Notes", []),
]

/* The drawn conversations (page 1 Main and Subagents), one stream per
   session: what each transcript holds, and the ask the needs-you session
   waits on. A tool call ends an agent turn, so the prose · trace · prose
   rhythm of the drawing is several agent items. */
const s2Transcripts: Readonly<Record<string, { readonly status: string; readonly items: FixtureItem[]; readonly pendingRequests?: unknown[] }>> = {
  "day-THE-4402": {
    status: "waiting",
    items: [userItem("Prototype the focus-group view."), say("The worker rows now fit on one Day clock. Please review the crowded arrangement and tell me what to adjust.")],
  },
  "day-THE-4398": {
    status: "waiting",
    items: [userItem("Untangle intake."), say("I found two possible intake rules. Which one should the team use?")],
  },
  "w-extract": {
    status: "idle",
    items: [
      userItem("Check today's sprint grooming on Fireflies and pull the action points that were on my plate."),
      ...call("t1", "read", { path: "~/.pi/agent/skills/fireflies/SKILL.md" }, "I'll load the Fireflies skill to get your meeting data.", "Which skill covers Fireflies?"),
      ...call("t2", "mcp", { server: "fireflies", tool: "get_transcripts" }),
      say(
        [
          "Connected — today's **Sprint Grooming** (71 min, Tiago).",
          "",
          "#### 3 confirmed, 2 Fireflies missed",
          "",
          "**1. Clean up notification telemetry.** Tiago (10:09): *“clean up the telemetry stuff…”*",
          "",
          "**2. Missed — retention / cascading-deletion spike.** A research spike starting at the Org entity.",
          "",
          "**Net: Fireflies caught 3 of 5.** Telemetry cleanup, the retention spike, Linear project cleanup, the lifecycle breakdown, Jackson's first-run list.",
          "",
          "The full list is in [sprint-grooming.md](/home/brian/notes/sprint-grooming.md:12); the meeting page is on [Fireflies](https://app.fireflies.ai/view/sprint-grooming).",
        ].join("\n"),
      ),
    ],
  },
  "w-assess": {
    status: "idle",
    items: [
      userItem("Scope THE-4335 — accept net-new Deadline notifications. Keep it small."),
      ...call("t1", "read", { path: "apps/dashboard/lib/notification-center/focus.ts" }, "", "Where do deadlines enter the dashboard?"),
      ...call("t2", "bash", { command: "rg -n 'deadline' apps/pred-eng/src | head -40" }),
      say("Two honest scopes for THE-4335 — pick one. I lean A: B is the lifecycle project Tiago wants broken out separately."),
    ],
    pendingRequests: [
      {
        requestId: "ask-1",
        kind: "select",
        options: [
          { value: "emit", label: "Emit only — pred-eng emits idempotent source events; the dashboard ignores them until THE-4398 lands. ~1 day." },
          { value: "deliver", label: "Emit + deliver — also the per-case subscription table and the first delivery path. ~3 days, touches RLS." },
        ],
        lean: "emit",
      },
    ],
  },
  "w-simplify": {
    status: "idle",
    items: [
      userItem("Simplify the deep-linked comment selection — keep the behaviour."),
      say("Read the selection hook and the two callers; the fold state can move into the hook."),
      compactionNote("Selection lives in one hook; both callers read it. Twelve files touched, tests green, nothing pushed yet."),
      userItem("Push it."),
      say("Pushed the simplification, 12 files."),
    ],
  },
  "w-extract-delegating": {
    status: "running",
    items: [
      userItem("Split the supervisor work: one worker ranks the boxes, one scopes THE-4335. Keep going yourself on the summary."),
      ...call("t1", "tend", { command: "actions.workers.delegate", input: { role: "background", goal: "rank the boxes" } }, "", "Two background workers, then the summary here."),
      ...call("t2", "tend", { command: "actions.workers.delegate", input: { role: "background", goal: "scope THE-4335" } }),
      say("Delegated both. I'll keep the summary here and fold their results in when they return."),
      say("Meanwhile the summary: Fireflies caught 3 of 5 action items; the two it missed are the retention spike and Jackson's first-run list."),
    ],
  },
  "c-rank": {
    status: "running",
    items: [
      userItem("rank the boxes"),
      ...call("t1", "read", { path: "apps/daemon/src/bootstrap/daemon-supervisor.ts" }),
      say("Ranking by project now. Notifications is the biggest risk: three of the five boxes depend on the supervisor swallowing the signal."),
    ],
  },
  "c-deadline": {
    status: "idle",
    items: [userItem("scope THE-4335"), say("Two honest scopes — pick one. I lean A.")],
    pendingRequests: [{ requestId: "ask-2", kind: "select", options: [{ value: "emit", label: "Emit only — ~1 day" }, { value: "deliver", label: "Emit + deliver — ~3 days, touches RLS" }], lean: "emit" }],
  },
  "c-spike": {
    status: "exited",
    items: [userItem("the SIGTERM spike"), say("The SIGTERM test went green; two files changed. Report above.")],
  },
}
const kimiProgram = fixtureProgram(
  { value: "moonshot/kimi-k3", label: "Kimi K3" },
  [
    { value: "moonshot/kimi-k3", label: "Kimi K3" },
    { value: "litellm/gpt-5.6-sol", label: "GPT-5.6 Sol" },
    { value: "anthropic/claude-fable-5.1", label: "Claude Fable 5.1" },
  ],
  ["off", "low", "medium", "high", "xhigh"],
  "xhigh",
)
/* The drawn subagents page uses Extract's delegating transcript. */
const s2Chat = (extractTranscript: string): TendChatPort => ({
  subscribe: (id, handlers) => {
    const transcript = s2Transcripts[id === "w-extract" ? extractTranscript : id]
    queueMicrotask(() => {
      handlers.onLine({ kind: "hello", epoch: 1 })
      handlers.onLine({
        kind: "snapshot",
        state: snapshotOf({
          status: transcript?.status ?? "idle",
          items: transcript?.items ?? [],
          pendingRequests: transcript?.pendingRequests ?? [],
          program: kimiProgram,
          chips: [{ id: "context", label: "context", value: "41.2k / 1m (4%)" }, { label: "cost", value: "$0.12" }],
        }),
      })
    })
    return () => {}
  },
  ...chatVerbs,
})

/* The Subagents drawing: Extract runs with three background workers on
   the Workers roster (the station draw), each a session of its own. */
const s2PresenceStations: readonly TendBoardStation[] = s2Stations.map((entry) =>
  entry.id !== "workers"
    ? entry
    : {
        ...entry,
        sessions: entry.sessions.map((held) =>
          held.id !== "w-extract" || held.conversation === undefined
            ? held
            : { ...held, conversation: { ...held.conversation, statusLine: "rewording the question", boards: s2Board({ session: "w-extract" }) } },
        ),
      },
)

const s2SubagentStations: readonly TendBoardStation[] = s2Stations.map((entry) =>
  entry.id !== "workers"
    ? entry
    : {
        ...entry,
        sessions: [
          ...entry.sessions
            .filter((session) => !session.id.startsWith("c-"))
            .map((session) =>
              session.id === "w-extract" ? s2Session("w-extract", "Extract Sprint Grooming Action Items", "running", since(2 * 60)) : session,
            ),
          s2Session("c-rank", "rank worker", "running", {
            ...since(14),
            conversation: { ...conversationGlance("running"), model: "moonshot/Kimi K3", thinkingLevel: "xhigh", statusLine: "ranking by project now" },
          }),
          s2Session("c-deadline", "deadline worker", "waiting", {
            ...since(41),
            conversation: { ...conversationGlance("waiting"), model: "moonshot/Kimi K3", thinkingLevel: "xhigh", statusLine: "reading the two scopes", question: "two scopes for THE-4335 — which one?" },
          }),
          s2Session("c-spike", "spike worker", "exited", since(3 * 60)),
        ],
        draw: {
          summary: { live: 2, resting: 0, returned: 1, pending: 0, failed: 0, departed: 0, archived: 0, migratedConversations: 0 },
          groups: [],
          ungrouped: [],
          cleanupFailures: [],
          workers: [
            { slot: "slot-extract", sessionId: "w-extract", role: "frontline", origin: "user", supervisor: null, root: "slot-extract", depth: 0, goal: "Extract Sprint Grooming Action Items", state: "running" },
            { slot: "slot-rank", sessionId: "c-rank", role: "background", origin: "agent", supervisor: "w-extract", root: "slot-extract", depth: 1, goal: "rank the boxes", state: "running", createdAt: new Date(Date.now() - 14 * 60_000).toISOString() },
            { slot: "slot-deadline", sessionId: "c-deadline", role: "background", origin: "agent", supervisor: "w-extract", root: "slot-extract", depth: 1, goal: "scope THE-4335", state: "running", createdAt: new Date(Date.now() - 41 * 60_000).toISOString() },
            {
              slot: "slot-spike",
              sessionId: "c-spike",
              role: "background",
              origin: "agent",
              supervisor: "w-extract",
              root: "slot-extract",
              depth: 1,
              goal: "the SIGTERM spike",
              state: "returned",
              createdAt: new Date(Date.now() - 4 * 3_600_000).toISOString(),
              outcome: { at: new Date(Date.now() - 3 * 3_600_000).toISOString(), summary: "the SIGTERM test went green · 2 files · report folded above" },
            },
          ],
        },
      },
)

/* TDA-14: links whose session has left. The roster still calls 'first
   reviewer' running but the snapshot no longer holds c-review, and the
   sheet has a card linked to it: the child card prints the goal it had and
   `gone`; the board's card prints its own text and `gone`, no name line,
   no ↗ — never the join key. */
const goneLinkStations: readonly TendBoardStation[] = s2SubagentStations.map((entry) => {
  if (entry.id !== "workers") return entry
  const draw = entry.draw as { readonly workers: readonly unknown[] }
  const reviewer = {
    slot: "slot-review",
    sessionId: "c-review",
    role: "background",
    origin: "agent",
    supervisor: "w-extract",
    root: "slot-extract",
    depth: 1,
    goal: "first reviewer",
    state: "running",
    createdAt: new Date(Date.now() - 3 * 24 * 3_600_000).toISOString(),
  }
  /* The drawn sheet, hand-authored above: both halves stand. */
  const boards = s2Board("user")!
  const proof = boards.proof!
  return {
    ...entry,
    sessions: entry.sessions.map((session) =>
      session.id !== "w-extract" || session.conversation === undefined
        ? session
        : {
            ...session,
            conversation: {
              ...session.conversation,
              boards: {
                ...boards,
                proof: {
                  ...proof,
                  shapes: [...proof.shapes, { id: "c2", kind: "rect", x: 68, y: 400, w: 176, h: 62, text: "first reviewer", link: { session: "c-review" } }],
                },
              },
            },
          },
    ),
    draw: { ...(draw as object), workers: [...draw.workers, reviewer] },
  }
})

/* Session-owned stations: the Extract Worker owns two stations — Review,
   with a reviewer working inside it, and Build, holding nothing yet. The
   sidebar nests them under Extract's row (`working · Review`, `idle ·
   Build`); ⌘K lists them as `Extract … › Review`; and the drawn sheet's
   card on the reviewer prints `working · Review` on its state line. */
const ownedStations: readonly TendBoardStation[] = [
  ...s2SubagentStations.map((entry) => {
    if (entry.id !== "workers") return entry
    const boards = s2Board("user")!
    const proof = boards.proof!
    return {
      ...entry,
      sessions: entry.sessions.map((session) =>
        session.id !== "w-extract" || session.conversation === undefined
          ? session
          : {
              ...session,
              conversation: {
                ...session.conversation,
                boards: {
                  ...boards,
                  proof: {
                    ...proof,
                    shapes: [...proof.shapes, { id: "c2", kind: "rect" as const, x: 68, y: 380, w: 200, h: 96, text: "review the diff", link: { session: "c-review" } }],
                  },
                },
              },
            },
      ),
    } satisfies TendBoardStation
  }),
  {
    ...station("review", "Review", [
      s2Session("c-review", "reviewer", "running", {
        ...since(9),
        subtitle: "Kimi K3 · xhigh",
        conversation: { ...conversationGlance("running"), model: "moonshot/Kimi K3", thinkingLevel: "xhigh", statusLine: "reading the diff against the brief" },
      }),
    ]),
    ownerSessionId: "w-extract",
  },
  { ...station("build", "Build", []), ownerSessionId: "w-extract" },
]

/* ————— a workflow on the orchestrator's board (workers/workflows) ————— */

/* The Extract Worker orchestrates three stages it drew and defined, each a
   station it owns, each starting sub-Workers on its own program: Research
   ran on Claude Code and finished (green, linked to the Worker who did it),
   Build runs on Codex with a second Worker on OpenCode chipped under the box
   (accent, both tappable), Review waits on Pi (muted). The arrow Research →
   Build was taken with its handoff (green); Build → Review is drawn, not yet
   taken. The frame, its caption and the orchestrator card are Workers' own.
   `layout=w1workflow` opens Extract's desk with the board beside its words. */
const WF_OWNER = "w-extract"
/* sessionHash("w-extract") and sessionHash("c-build-2") — workers/workflows/workflow-record.ts; the harness has no node:crypto. */
const WF_HASH = "7e99cda9"
const WF_CHIP = `wf-${WF_HASH}-build-dfdcfd74`
const wfMinutes = (minutes: number): string => new Date(FIXTURE_NOW - minutes * 60_000).toISOString()
const wfProgram = (program: string, label: string, model: string, thinkingLevel: string) => ({ program, programLabel: label, model, thinkingLevel })
const wfSessions = {
  research: s2Session("c-research", "name the seams", "idle", {
    ...since(24),
    conversation: { ...conversationGlance("idle"), ...wfProgram("claude-code", "Claude Code", "anthropic/claude-opus-5", "high") },
  }),
  build: s2Session("c-build", "wire the notifier", "running", {
    ...since(9),
    conversation: { ...conversationGlance("running"), ...wfProgram("codex", "Codex", "openai/gpt-6-sol", "medium"), statusLine: "wiring the notifier into focus.ts" },
  }),
  fixtures: s2Session("c-build-2", "write the fixtures", "running", {
    ...since(4),
    conversation: { ...conversationGlance("running"), ...wfProgram("opencode", "OpenCode", "opencode-go/deepseek-v4.1-flash", "low"), statusLine: "three fixtures left" },
  }),
}
const wfBoardShapes: BoardRecord["shapes"] = [
  { id: `wf-${WF_HASH}-frame`, kind: "rect", x: 40, y: 172, w: 800, h: 216, color: "muted" },
  { id: `wf-${WF_HASH}-caption`, kind: "text", x: 52, y: 178, text: "wheel fix", color: "muted", size: "s" },
  { id: "b1", kind: "rect", x: 68, y: 200, w: 200, h: 96, text: "Research", color: "green", link: { session: "c-research" } },
  { id: "b2", kind: "rect", x: 340, y: 200, w: 200, h: 96, text: "Build", color: "accent", link: { session: "c-build" } },
  { id: "b3", kind: "rect", x: 612, y: 200, w: 200, h: 96, text: "Review", color: "muted" },
  { id: WF_CHIP, kind: "rect", x: 340, y: 304, w: 200, h: 56, color: "accent", link: { session: "c-build-2" } },
  { id: "a1", kind: "arrow", from: "b1", to: "b2", route: "auto", text: "findings", color: "green" },
  { id: "a2", kind: "arrow", from: "b2", to: "b3", route: "auto", text: "diff" },
  { id: `wf-${WF_HASH}-owner`, kind: "rect", x: 40, y: 412, w: 184, h: 64, text: "orchestrator", color: "muted", link: { session: WF_OWNER } },
]
const WF_DESK = '{"v":1,"opened":["board","chat"],"sizes":{"board":5,"chat":4},"tucked":[]}'
const workflowBoardStations = (): readonly TendBoardStation[] => {
  const workers = s2SubagentStations.find((entry) => entry.id === "workers")!
  const orchestrating = (session: TendBoardStation["sessions"][number]): TendBoardStation["sessions"][number] =>
    session.id !== WF_OWNER || session.conversation === undefined
      ? session
      : {
          ...session,
          desk: WF_DESK,
          conversation: {
            ...session.conversation,
            status: "running",
            statusLine: "Build is on it; Review waits for the diff",
            boards: { proof: { name: "wheel fix", revision: 7, selection: [], selectedBy: "user", shapes: wfBoardShapes } },
          },
        }
  const node = (id: string, title: string, sessions: TendBoardStation["sessions"]): TendBoardStation => ({ ...station(`wf-${WF_HASH}-${id}`, title, sessions), ownerSessionId: WF_OWNER })
  return [
    {
      ...workers,
      sessions: workers.sessions.map(orchestrating),
      draw: { ...(workers.draw as object), files: { [WF_OWNER]: { root: WORKERS_DESK_ROOT.name, label: WORKERS_DESK_ROOT.label, lsp: { kind: "on" } } } },
      ...fixtureView("brian-workers"),
    },
    ...s2SubagentStations.filter((entry) => entry.id !== "workers"),
    node("research", "Research", [{ ...wfSessions.research, createdAt: wfMinutes(24) }]),
    node("build", "Build", [wfSessions.build, wfSessions.fixtures]),
    node("review", "Review", []),
  ]
}

/* WB-04 (X4 Board cards): the drawn sheet with a file range pinned beside
   the first box and an arrow from the box to the card — the card wears its
   path:from–to and machine · root, never the bytes. The note moves down
   under the card, out of the arrow's way. */
const evidenceCardStations: readonly TendBoardStation[] = s2Stations.map((entry) => {
  if (entry.id !== "workers") return entry
  const boards = s2Board("user")!
  const proof = boards.proof!
  return {
    ...entry,
    sessions: entry.sessions.map((session) =>
      session.id !== "w-extract" || session.conversation === undefined
        ? session
        : {
            ...session,
            conversation: {
              ...session.conversation,
              boards: {
                ...boards,
                proof: {
                  ...proof,
                  selection: [],
                  shapes: [
                    ...proof.shapes.map((shape) => (shape.id === "t1" && shape.kind === "text" ? { ...shape, y: 680 } : shape)),
                    {
                      id: "e1",
                      kind: "file",
                      x: 68,
                      y: 556,
                      w: 250,
                      h: 72,
                      source: { machine: "dev-brian", root: "dashboard", path: "lib/notification-center/focus.ts" },
                      range: { from: 127, to: 130 },
                      revision: "4f2c9e1884c7d65b9f86d0812a3e5c7d4b6a8f90e1c2d3a4b5c6d7e8f9012345",
                    },
                    { id: "a6", kind: "arrow", from: "b1", to: "e1", color: "muted", text: "the gate" },
                    /* DK-04: the same card without a range — the agent's
                       direction of pointing, a whole file. */
                    {
                      id: "f1",
                      kind: "file",
                      x: 330,
                      y: 570,
                      w: 160,
                      h: 40,
                      source: { machine: "dev-brian", root: "dashboard", path: "lib/notification-center/prefetch.ts" },
                    },
                    { id: "a7", kind: "arrow", from: "e1", to: "f1", color: "muted" },
                    /* DK-12: the same kind of card, naming a machine this
                       Worker is not on. It is a fair thing to point at —
                       the agent meant it — and the desk draws it as
                       something that will not open rather than letting it
                       fail under the hand. */
                    {
                      id: "g1",
                      kind: "file",
                      x: 330,
                      y: 636,
                      w: 250,
                      h: 72,
                      source: { machine: "laptop", root: "dashboard", path: "lib/notification-center/gc-case.ts" },
                      range: { from: 40, to: 52 },
                    },
                  ],
                },
              },
            },
          },
    ),
  }
})

/* Page 5 G7/G8: a shell in the Shells station — no conversation, so its
   pane is the terminal. `shell-terminal` attaches and prints the drawn
   scrollback; `shell-terminal-lost` meets the refusing transport. */
const s2TerminalStations: readonly TendBoardStation[] = s2Stations.map((entry) =>
  entry.id !== "shells"
    ? entry
    : {
        ...entry,
        sessions: [
          { ...session("sh-zsh", "zsh · ~/dev/michiadas"), machine: "brian@dev-brian", ...since(12) },
        ],
      },
)
const SCROLLBACK = [
  "brian@dev-brian ~/dev/michiadas % git status -sb",
  "## claude/stage2-redesign...origin/claude/stage2-redesign [ahead 3]",
  " M tend/packages/renderer/src/shell/Shell.tsx",
  " M tend/packages/kit/src/rows.tsx",
  "?? tend/ui/src/sheet/",
  "brian@dev-brian ~/dev/michiadas % bun test ui/",
  "bun test v1.3.0 (a1b2c3d)",
  "",
  " 412 pass",
  " 0 fail",
  " Ran 412 tests across 61 files. [4.21s]",
  "brian@dev-brian ~/dev/michiadas % ",
]
const scrollbackAttachment: TendAttachmentPort = {
  attach: async ({ onEvent }) => {
    queueMicrotask(() => {
      const bytes = [...new TextEncoder().encode(SCROLLBACK.join("\r\n"))]
      onEvent({ kind: "chunk", bytes })
    })
  },
  write: async () => {},
  resize: async () => {},
  detach: async () => {},
}

/* G8: the scrollback lands, then the attach fails — the banner over the
   dimmed board, the tab's dot and the word red 'lost' (ledger 247). */
const lostAttachment: TendAttachmentPort = {
  attach: async ({ onEvent }) => {
    const bytes = [...new TextEncoder().encode(SCROLLBACK.join("\r\n"))]
    onEvent({ kind: "chunk", bytes })
    onEvent({ kind: "failed", issue: { code: "attachment-unavailable", message: "The relay to dev-brian closed." } })
  },
  write: async () => {},
  resize: async () => {},
  detach: async () => {},
}

const s2Pins: readonly TendBoardMachinePin[] = [
  { stationId: "workers", pinned: "dev-brian", declared: "dev-brian" },
  { stationId: "prs", pinned: "dev-brian", declared: "dev-brian" },
  { stationId: "planner", pinned: "dev-brian", declared: "dev-brian" },
  { stationId: "shells", pinned: "dev-brian", declared: "dev-brian" },
  { stationId: "toolwrights", pinned: "local", declared: "local" },
]

const FIXTURE_NOW = Date.now()

const ready = (
  stations: readonly TendBoardStation[],
  appearance: TendSettings["appearance"] = "light",
  machinePins: readonly TendBoardMachinePin[] = [],
): TendClientState => ({
  status: "ready",
  settings: settings(appearance),
  snapshot: { revision: 7, stations, machinePins },
})

const ago = (minutes: number): string => new Date(FIXTURE_NOW - minutes * 60_000).toISOString()

/* ————— the desk's drawn workspace (X1 Files) ————— */

/* The tree the Worker desk stands on (state=desk-workers; layout=x1workers
   opens it): the file actions are answered from an in-memory tree modelled
   on the X1 Files drawing — one root, the LSP on, and the agent's cue
   pointing at the race that drawing highlights. Nothing touches a disk. */

/** The Worker whose clone the drawn tree stands as. */
const WORKERS_DESK_ROOT = { name: "worker:s-extract", label: "monorepo · main" } as const
const DESK_FOCUS_PATH = "apps/dashboard/lib/notification-center/focus.ts"
/** focus.ts as the drawing prints it: lines 118–148 verbatim, the rest
 *  authored so the file reads as a real module above the highlighted race. */
const DESK_FOCUS_TS = `/**
 * Thread-scoped notification focus: the gate between a deep link landing
 * in the dashboard and the card it names being selected on screen.
 *
 * A notification carries an href and a thread id. The href resolves to a
 * workspace route; the route owns a thread index (fetched, cached, and
 * refreshed on its own clock); the thread names a card the notification
 * center may or may not have mounted yet. Focus fires only when all three
 * agree, and it never fires on a card that is not there.
 */

import type { WorkspaceRouteId } from '../workspace/routes'
import { parseWorkspaceRoute } from '../workspace/routes'

export type NotificationThreadStatus = 'open' | 'paused' | 'resolved'

export interface NotificationThread {
  readonly id: string
  readonly cardId: string
  readonly status: NotificationThreadStatus
  readonly updatedAt: number
}

/** A route's cached index of threads, keyed both ways. */
export interface NotificationThreadIndex {
  readonly byId: ReadonlyMap<string, NotificationThread>
  readonly byCard: ReadonlyMap<string, NotificationThread>
  /** When the index was last confirmed against the server. */
  readonly freshAt: number
}

/** What a deep link asks for: the route it points into and the thread. */
export interface NotificationIntent {
  readonly href: string
  readonly threadId: string
  readonly source: 'push' | 'email' | 'in-app'
}

export interface SelectOptions {
  readonly reveal: 'before-content' | 'center' | 'none'
}

/**
 * The surface the focus logic reads and writes: the index per route, the
 * fetch state per route, and which cards are mounted. Kept as an interface
 * so the notification center and its tests can hand different ones in.
 */
export interface NotificationFocusSurface {
  threadIndex(scope: WorkspaceRouteId): NotificationThreadIndex | undefined
  isFetching(scope: WorkspaceRouteId): boolean
  isMounted(cardId: string): boolean
  select(threadId: string, options: SelectOptions): void
}

/** How long a cached index is trusted without a status check. */
export const INDEX_FRESHNESS_MS = 30_000

/** The reveal a deep link asks for when it lands: the card's header in
 *  view and the content below it free to scroll, so a long thread does
 *  not open at its tail. */
export const DEEP_LINK_REVEAL: SelectOptions = { reveal: 'before-content' }

/**
 * The route a deep link points into, or null when the href is not one of
 * ours (an external link, a malformed one, a route we no longer serve).
 */
export function resolveWorkspaceRouteId(href: string): WorkspaceRouteId | null {
  let url: URL
  try {
    url = new URL(href, 'https://dashboard.local')
  } catch {
    return null
  }
  const route = parseWorkspaceRoute(url.pathname)
  if (route === undefined) return null
  return route.id
}

/** Whether an index is fresh enough to be believed without a status check. */
export function isIndexFresh(index: NotificationThreadIndex, now: number = Date.now()): boolean {
  return now - index.freshAt < INDEX_FRESHNESS_MS
}

/**
 * The thread a deep link names, when the surface already holds it. This
 * does not consult fetch state: callers that need to know whether the
 * index can be trusted go through isThreadScopedNotificationFocusReady.
 */
export function findDeepLinkedThread(
  surface: NotificationFocusSurface,
  intent: NotificationIntent,
): NotificationThread | undefined {
  const scope = resolveWorkspaceRouteId(intent.href)
  if (scope === null) return undefined
  return surface.threadIndex(scope)?.byId.get(intent.threadId)
}

/**
 * Which card a thread would land on, for the callers that scroll a list
 * into place before the focus fires (the mobile shell, the print view).
 */
export function cardForThread(
  surface: NotificationFocusSurface,
  intent: NotificationIntent,
): string | undefined {
  const thread = findDeepLinkedThread(surface, intent)
  if (thread === undefined) return undefined
  return surface.isMounted(thread.cardId) ? thread.cardId : undefined
}

/**
 * Whether the focus may fire now. Every early return here is a case the
 * deep link once got wrong in production: a route we do not serve, an
 * index that has not arrived, an index that is cached but being refreshed,
 * a thread the index does not hold, a paused thread whose fetch only looks
 * settled, and a card the notification center has not mounted.
 */
export function isThreadScopedNotificationFocusReady(
  surface: NotificationFocusSurface,
  intent: NotificationIntent,
): boolean {
  const scope = resolveWorkspaceRouteId(intent.href)
  if (scope === null) return false
  const index = surface.threadIndex(scope)
  if (index === undefined) return false

  // A cached index that is fresh-but-stale still defeats the
  // deep link: the card the notification points at may not be
  // in it yet. Wait for status freshness before selecting.
  if (surface.isFetching(scope)) return false

  const thread = index.byId.get(intent.threadId)
  if (thread === undefined) return false
  if (thread.status === 'paused') {
    // paused fetches look settled to the caller — treat them
    // as unsettled or the focus fires on an empty card
    return false
  }
  return surface.isMounted(thread.cardId)
}

export function selectDeepLinkedCard(
  surface: NotificationFocusSurface,
  intent: NotificationIntent,
): void {
  if (!isThreadScopedNotificationFocusReady(surface, intent)) return
  surface.select(intent.threadId, { reveal: 'before-content' })
}
`

/* The drawn tree, root to leaf: apps › dashboard › lib › comments and
   notification-center, then test, pred-eng, src. Folders are derived from
   the paths in this order, so the listing lands as the drawing has it. */
const deskFiles = new Map<string, { text: string; generation: number }>(
  (
    [
      ["apps/dashboard/lib/comments/comment-thread.ts", "export type CommentThread = { readonly id: string; readonly cardId: string; readonly resolved: boolean }\n"],
      ["apps/dashboard/lib/comments/mention-composer.ts", "export const MENTION_PATTERN = /@([a-z0-9_-]+)/gi\n"],
      [DESK_FOCUS_PATH, DESK_FOCUS_TS],
      [
        "apps/dashboard/lib/notification-center/gc-case-focus-surface.ts",
        "import type { NotificationFocusSurface } from './focus'\n\n/** The GC case list as a focus surface: one route, one mounted list. */\nexport function gcCaseFocusSurface(): NotificationFocusSurface {\n  throw new Error('not wired in this fixture')\n}\n",
      ],
      [
        "apps/dashboard/lib/notification-center/notification-deep-link-prefetch.ts",
        "import { resolveWorkspaceRouteId, type NotificationIntent } from './focus'\n\n/** Warm the thread index for a deep link before the route mounts. */\nexport function prefetchDeepLink(intent: NotificationIntent): void {\n  const scope = resolveWorkspaceRouteId(intent.href)\n  if (scope === null) return\n  void scope\n}\n",
      ],
      ["test/focus.test.ts", "import { test } from 'bun:test'\n\ntest.todo('a paused thread does not fire the focus')\n"],
      ["pred-eng/deadline-events.ts", "export type DeadlineEvent = { readonly caseId: string; readonly dueAt: string }\n"],
      ["src/index.ts", "export {}\n"],
    ] as const
  ).map(([path, text]) => [path, { text, generation: 0 }]),
)

/** A 64-hex revision the example's backend would accept, from the text and
 *  the number of saves — so a save bumps it and a re-read agrees. */
const deskRevision = (text: string, generation: number): string => {
  let out = ""
  for (let seed = 0; seed < 8; seed++) {
    let hash = (0x811c9dc5 ^ Math.imul(seed + 1, 0x9e3779b1) ^ generation) >>> 0
    for (let index = 0; index < text.length; index++) {
      hash ^= text.charCodeAt(index)
      hash = Math.imul(hash, 0x01000193) >>> 0
    }
    out += hash.toString(16).padStart(8, "0")
  }
  return out
}
const deskFocusLine = (line: number): string => DESK_FOCUS_TS.split("\n")[line - 1] ?? ""
const deskListing = (folder: string): FilesListEntry[] | null => {
  const prefix = folder === "" ? "" : `${folder}/`
  const held = [...deskFiles].filter(([path]) => path.startsWith(prefix))
  if (folder !== "" && held.length === 0) return null
  const directories: string[] = []
  const files: FilesListEntry[] = []
  for (const [path, file] of held) {
    const rest = path.slice(prefix.length)
    const slash = rest.indexOf("/")
    if (slash < 0) files.push({ name: rest, kind: "file", bytes: new TextEncoder().encode(file.text).length })
    else if (!directories.includes(rest.slice(0, slash))) directories.push(rest.slice(0, slash))
  }
  return [...directories.map((name): FilesListEntry => ({ name, kind: "directory" })), ...files]
}

/** The harness's file backend: the four file actions a desk dispatches,
 *  answered from the tree above for one station and one root name (the
 *  pairing example's `project`, or a Worker's `worker:<slot>` — the same
 *  drawn tree standing as that Worker's clone); anything else is refused
 *  in a sentence. */
const filesDispatcher =
  (owner: { readonly stationId: string; readonly root: { readonly name: string; readonly label: string } }) =>
  async (stationId: string, action: string, input: object): Promise<object> => {
    if (stationId !== owner.stationId) throw new Error(`The harness answers the ${owner.stationId} station's actions only, not ${stationId}.${action}.`)
    const named = input as Record<string, unknown>
    const root = typeof named.root === "string" ? named.root : ""
    const path = typeof named.path === "string" ? named.path : ""
    const file = deskFiles.get(path)
    const fileAnswer = (held: { text: string; generation: number }) => ({ revision: deskRevision(held.text, held.generation), text: held.text })
    switch (action) {
      case "filesList": {
        if (root !== owner.root.name) throw new Error(`The file root "${root}" is not configured.`)
        const entries = deskListing(path)
        if (entries === null) throw new Error(`There is no folder at ${path} under ${owner.root.label}.`)
        return { root, path, entries, truncated: false, limit: 200 }
      }
      case "filesRead": {
        if (root !== owner.root.name) throw new Error(`The file root "${root}" is not configured.`)
        if (file === undefined) throw new Error(`There is no file at ${path} under ${owner.root.label}.`)
        return fileAnswer(file)
      }
      case "filesSave": {
        if (root !== owner.root.name) throw new Error(`The file root "${root}" is not configured.`)
        if (file === undefined) throw new Error(`There is no file at ${path} under ${owner.root.label}.`)
        if (typeof named.text !== "string") throw new Error("A save needs text.")
        if (named.expectedRevision !== deskRevision(file.text, file.generation)) return { kind: "conflict", saved: fileAnswer(file) }
        file.text = named.text
        file.generation += 1
        return { kind: "saved", revision: deskRevision(file.text, file.generation) }
      }
      case "filesComplete":
        return { version: typeof named.version === "number" ? named.version : 0, items: [] }
      /* A New worker draft's clone and session are made behind its desk;
         the harness never lands one, so the desk stays as the press left it. */
      case "newWorker":
      case "prestart":
        return new Promise<object>(() => {})
      /* What git would say of the drawn tree: on a feature branch, the
         focus file edited, a test untracked — so the eyebrow, the marks and
         ⌘P's Changed section have something to draw. */
      case "filesStatus":
        return {
          kind: "git",
          branch: "brian/notification-focus",
          head: "9f2c1e7a4b3d5e6f708192a3b4c5d6e7f8091a2b",
          changes: [
            { path: DESK_FOCUS_PATH, kind: "modified", staged: false },
            { path: "apps/dashboard/lib/notification-center/focus.test.ts", kind: "untracked", staged: false },
          ],
          truncated: false,
          fingerprint: "harness-desk-1",
        }
      case "filesIndex":
        return { paths: [...deskFiles.keys()].sort(), truncated: false, source: "git" }
      case "filesGrep":
        return grepFiles([...deskFiles].map(([held, file]) => [held, file.text] as const), typeof named.query === "string" ? named.query : "")
      case "filesSymbols": {
        const query = typeof named.query === "string" ? named.query.toLowerCase() : ""
        const known = [
          { name: "focusNotification", kind: "function", path: DESK_FOCUS_PATH, line: 118, column: 16 },
          { name: "NotificationThread", kind: "interface", path: DESK_FOCUS_PATH, line: 17, column: 17 },
          { name: "NotificationThreadIndex", kind: "interface", path: DESK_FOCUS_PATH, line: 25, column: 17 },
        ]
        return { symbols: known.filter((symbol) => symbol.name.toLowerCase().includes(query)), truncated: false }
      }
      default:
        throw new Error(`The ${owner.stationId} harness answers the desk's file actions; not "${action}".`)
    }
  }

/* The agent's cue on the focus session: the four highlighted lines of the
   race, in the agent's own words, at the revision it read. */
const deskCue: DeskReveal = {
  root: WORKERS_DESK_ROOT.name,
  path: DESK_FOCUS_PATH,
  range: { start: { line: 127, column: 0 }, end: { line: 130, column: deskFocusLine(130).length } },
  note: "this is the race",
  revision: deskRevision(DESK_FOCUS_TS, 0),
  at: ago(3),
  by: "agent",
}

/* ————— the PR desk: Brian's Pull requests view (examples/stations/brian) ————— */

/* state=prs-desk; layout=g4desk opens #3075's desk (PR-05, PR-06). The
   generated draw predates the desk's Next line, the step tones and the kept
   report, so the fixture lays them over Brian's row for #3075 the way the
   view-model reads them from these facts: CI failing on the ADR gate, three
   approvals at head, a conflict with main, auto merge armed. The Next is the
   first failing predicate (nextStepOf: the conflict, before CI), each hollow
   mark wears its gate's tone (armed Land reads ok — the gates above say why
   it has not landed), and the last fold's needs-brian report stands as the
   first card after the ledger, the conversation folded under it. */
const S2_DESK_BRANCH = "brian/the-4289-foundation-workspace-document-registry"
const S2_DESK_SHA = "d5965a5f0c3b8e2a41d7f9c6b0e1a2d3c4f5a6b7"
const s2DeskRow3075 = {
  plate: "needsYou",
  glance: { dot: "bad", word: "rebase onto main — conflict", verb: { kind: "fix", label: "Fix", action: "fix", input: { pr: 3075 } }, tone: "critical", verbVisible: true },
  steps: [
    { id: "ci", label: "CI", state: "hollow", tone: "bad", facts: [{ text: "✕ ADR Approval Gate", tone: "error" }, { text: "12 of 13 green" }, { text: "2h ago" }], hand: null },
    { id: "review", label: "Review", state: "hollow", tone: "bad", facts: [{ text: "changes requested · @alanpog", tone: "error" }, { text: "CodeRabbit approved" }, { text: "approved ×1" }], hand: null },
    { id: "rebase", label: "Rebase", state: "hollow", tone: "bad", facts: [{ text: `${S2_DESK_BRANCH} → main` }, { text: "conflict", tone: "error" }], hand: null },
    { id: "land", label: "Land", state: "hollow", tone: "none", facts: [{ text: "auto merge off" }], hand: null },
  ],
  ci: { state: "failing", failing: ["ADR Approval Gate"], ageHours: 2, total: 13, passed: 12 },
  landing: { kind: "plain" },
  next: "rebase onto main — conflict",
  nextThen: ["answer @alanpog's change request", "fix CI — ADR Approval Gate"],
  fixReport: {
    verdict: "needs-brian",
    summary: "Rebased onto main; two of the three conflicts in registry.sql were mechanical and are resolved. The third is the workspace_documents RLS policy — main rewrote it in #3040 and #3131 rewrites it again on top of this branch. I kept the branch unpushed until you say which policy wins.",
    questions: ["Keep this PR's workspace_documents policy, or take #3131's and let it land first?"],
    fold: "conflict fold · attempt 1",
    sha: S2_DESK_SHA,
    verified: true,
    at: new Date(FIXTURE_NOW - 3 * 3_600_000).toISOString(),
    sessionId: "lane-3075",
  },
  ctas: [
    { kind: "fix", label: "Fix", action: "fix", input: { pr: 3075 } },
  ],
}
const s2DeskBoard = {
  ...s2PrsBoard,
  yours: s2PrsBoard.yours.map((row) => (row.pr === 3075 ? { ...row, ...s2DeskRow3075 } : row)),
}
const s2DeskStations: readonly TendBoardStation[] = s2Stations.map((entry) => (entry.id === "prs" ? { ...entry, draw: s2DeskBoard } : entry))

/* ————— the Worker desk: Brian's Workers view (examples/stations/brian) ————— */

/* state=desk-workers; layout=x1workers opens the Extract Worker's desk: the
   Stage 2 world whose Workers station wears Brian's own view
   (fixture-views/brian-workers.js, built by fixture-views.ts from
   examples/stations/brian/stations/workers/tend.view.tsx) and whose draw is
   the roster's projection plus the desk facts that station folds in
   (docs/pairing-on-workers.md): one `files` entry for the Extract Worker —
   its managed clone standing as the drawn tree, the LSP on — and the
   agent's cue on it. Brian's view scopes its rows by the example's profile
   selection (profile/selection.json), Work since the live sync: every
   session on `local` is hidden, so the sessions keep the devbox the Stage 2
   world pins the station to (`dev-brian`), and the desk stands. */

/** When this fixture's filings were last seen — a stamp, never a clock. */
const WORKERS_FILED_AT = "2026-09-10T09:00:00.000Z"
const brianWorkersStation: TendBoardStation = {
  ...s2Stations[0]!,
  draw: {
    ...(s2Draws.workers as object),
    files: { "w-extract": { root: WORKERS_DESK_ROOT.name, label: WORKERS_DESK_ROOT.label, lsp: { kind: "on" } } },
    reveal: { "w-extract": deskCue },
    /* The page filed (folders, decided): the station's own record, as its
       draw carries it — two folders, the Workers in them, and the grouping
       the sidebar follows. The harness holds these bytes and reads no field
       of them; the view and the sidebar do. */
    folders: {
      grouping: "folder",
      folders: [
        { id: "f-deadline", label: "Deadline notifications" },
        { id: "f-deep", label: "Deep links" },
        { id: "f-previews", label: "Previews" },
      ],
      filed: {
        "s-extract": { folder: "f-deadline", place: 0, lastSeen: WORKERS_FILED_AT },
        "s-assess": { folder: "f-deadline", place: 1, lastSeen: WORKERS_FILED_AT },
        "s-demo": { folder: "f-deep", place: 0, lastSeen: WORKERS_FILED_AT },
        "s-simplify": { folder: "f-deep", place: 1, lastSeen: WORKERS_FILED_AT },
      },
      sort: { "f-deadline": "manual", "f-deep": "manual", "f-previews": "manual" },
    },
  },
  ...fixtureView("brian-workers"),
}
const s2WorkersDeskStations: readonly TendBoardStation[] = [brianWorkersStation, ...s2Stations.slice(1)]

/* state=backlog; layout=b1backlog stands Brian's Backlog page up (the view
   built by fixture-views.ts from examples/stations/brian/stations/backlog/
   tend.view.tsx as `brian-backlog`), layout=b2ticket the desk of THE-4335.
   The draw is the one the station publishes: every row a situation — an
   ask to Brian, a held spec, a build held for Open, a builder on it,
   a build the builder landed with its PR chip and its reason, a spec the
   worker landed with its reason, a sub-issue under its root, a mute — the
   two lanes' modes (off · on), the saved filter and its choices, the
   read's age. */
const BACKLOG_READ_AT = FIXTURE_NOW - 12 * 60_000
const backlogRow = (over: Partial<DrawnRow> & Pick<DrawnRow, "id" | "title" | "status" | "plate" | "headline">): DrawnRow => ({
  url: `https://linear.app/the/issue/${over.id}`, project: "Tend", parent: null, priority: "medium", state: "resting", stacked: [],
  isMine: true, isMuted: false, isBlocked: false, blockedBy: [], ageHours: 5, pending: null, actionError: null,
  headlineTone: "none", press: null, isSpecced: true, changedSinceSpec: false, landing: null,
  question: null, draft: null, instruction: null, sessions: {}, session: null, whyNot: { spec: [], start: [] },
  refs: [], ask: null, wait: null, body: "", cycle: 42, spec: null,
  ...over,
})
const backlogSession = (id: string, running: boolean) => ({ id, running, checkout: "", startedAt: BACKLOG_READ_AT, lastActiveAt: BACKLOG_READ_AT })
const backlogDraw: BacklogDrawLike = {
  rows: [
    backlogRow({ id: "THE-4335", title: "Deadline notifications: the scope", status: "inProgress", plate: "now", priority: "urgent", state: "needs", headline: "Asks you · Two scopes for the notifications — which one?", headlineTone: "warn", press: "answer", question: "Two scopes for the notifications — which one?", sessions: { spec: backlogSession("spec-4335", false), start: backlogSession("builder-4335", true) }, ask: { id: "ask-4335", from: "builder-4335", question: "Two scopes for the notifications — which one?", kind: "select", options: ["The narrow one", "The wide one"] }, body: "Notify the owner before a deadline lands. Two scopes were discussed: per ticket, or per project.", spec: { body: "## Spec\nOne notifier per project, fed by the board stream; a per-ticket subscription is a follow-up.", at: new Date(BACKLOG_READ_AT - 2 * 3_600_000).toISOString() }, ageHours: 1 }),
    backlogRow({ id: "THE-4290", title: "Ship the ticket desk", status: "inReview", plate: "now", priority: "high", headline: "Built · #212 · two files, tests green", headlineTone: "ok", landing: { heldFor: [], by: "start", stamp: "def456", land: true, why: "two files, tests green" }, refs: [{ kind: "pr", id: "#212", url: "https://github.com/acme/repo/pull/212" }], sessions: { start: backlogSession("builder-4290", false) }, ageHours: 3 }),
    backlogRow({ id: "THE-4312", title: "Stream the board over the socket", status: "inProgress", plate: "now", priority: "high", state: "working", headline: "Building", headlineTone: "ok", sessions: { start: backlogSession("builder-4312", true) }, ageHours: 2 }),
    backlogRow({ id: "THE-4301", title: "Split the queue into lanes", status: "inProgress", plate: "now", priority: "high", state: "needs", headline: "Spec ready · held: 6 open questions for the reporter", headlineTone: "warn", press: "post", isSpecced: false, draft: { kind: "spec", body: "## Spec\nOne queue per lane, the reaper on each.", land: false, why: "6 open questions for the reporter" } as DrawnRow["draft"], landing: { heldFor: [], by: "spec", stamp: "abc123", land: false, why: "6 open questions for the reporter" }, sessions: { spec: backlogSession("spec-4301", false) }, ageHours: 4 }),
    backlogRow({ id: "THE-4320", title: "Rename the relay", status: "inProgress", plate: "now", priority: "medium", headline: "Specced · one-line rename, the ticket named the file", press: "start", landing: { heldFor: [], by: "spec", stamp: "abc789", land: true, why: "one-line rename, the ticket named the file" }, ageHours: 9 }),
    backlogRow({ id: "THE-4321", title: "The relay's decoder", status: "inProgress", plate: "now", priority: "medium", parent: "THE-4320", state: "working", headline: "Building", headlineTone: "ok", sessions: { start: backlogSession("builder-4321", true) }, ageHours: 6 }),
    backlogRow({ id: "THE-4318", title: "Sent back by its builder", status: "inProgress", plate: "now", priority: "low", headline: "Back to spec", headlineTone: "warn", press: "spec", isSpecced: false, instruction: "The builder sent the ticket back to Spec with questions:\n- Which relay?", ageHours: 26 }),
    backlogRow({ id: "THE-4330", title: "Tidy the harness's fixtures", status: "inProgress", plate: "now", priority: "none", headline: "No spec", press: "spec", isSpecced: false, ageHours: 12 }),
    backlogRow({ id: "THE-4277", title: "Fold the sidebar under the subject", status: "prioritized", plate: "next", priority: "high", state: "needs", headline: "Build ready · held: touches the auth middleware", headlineTone: "warn", press: "open", landing: { heldFor: [], by: "start", stamp: "abc123", land: false, why: "touches the auth middleware" }, sessions: { start: backlogSession("builder-4277", false) }, ageHours: 30 }),
    backlogRow({ id: "THE-4266", title: "Retire Planner", status: "prioritized", plate: "next", priority: "medium", headline: "No spec", press: "spec", isSpecced: false, ageHours: 50 }),
    backlogRow({ id: "THE-4250", title: "A refused start", status: "prioritized", plate: "next", priority: "low", state: "broken", headline: "Specced", press: "start", actionError: "no seat free on dev-brian", ageHours: 70 }),
    backlogRow({ id: "THE-4102", title: "A ticket nobody read", status: "backlog", plate: "later", priority: "none", project: "Relay", headline: "No spec", press: "spec", isSpecced: false, ageHours: 300 }),
    backlogRow({ id: "THE-4001", title: "Not this quarter", status: "backlog", plate: "notNow", priority: "low", headline: "Not now", press: "unmute", isMuted: true, isSpecced: false, ageHours: 900 }),
  ],
  switches: { speccing: "on", starting: "off" },
  sources: ["Linear · THE"],
  filter: {
    current: [{ assignee: "me", status: ["triage", "backlog", "prioritized", "inProgress", "inReview"] }, { cycle: "current", status: ["triage", "backlog", "prioritized", "inProgress", "inReview"] }],
    isDefault: true,
    choices: { assignees: [{ id: "alan", name: "alan" }, { id: "mariana", name: "mariana" }], cycles: [{ number: 41, relative: "previous" }, { number: 42, relative: "current", starts: "2026-09-08", ends: "2026-09-21" }, { number: 43, relative: "next" }], projects: ["Tend", "Relay"] },
    listed: 48, cost: "fast",
  },
  readAge: 12 * 60_000,
  restingUntil: null,
  /* The refinement prep (DAY-03, `layout=b3refinement`): Sprint Grooming tomorrow, two projects Brian put in it, each with its agent; a question open, a split and a move waiting for Post. */
  refinement: {
    publishedAt: BACKLOG_READ_AT,
    meeting: { title: "Sprint Grooming", start: FIXTURE_NOW + 26 * 3_600_000, end: FIXTURE_NOW + 27 * 3_600_000 },
    presenter: { sessionId: "refinement-presenter", isAlive: true },
    isFollowedUp: false,
    projects: [
      {
        name: "Notifications", agent: { sessionId: "refinement-notifications", isAlive: true },
        summary: { specced: 2, speccing: 1, none: 1, open: 1, proposed: 2, split: 1 },
        tickets: [
          { key: "THE-4335", title: "Deadline notifications: the scope", spec: "specced", blockedBy: [], questions: [], assignee: "Brian", proposals: [] },
          { key: "THE-4340", title: "Digest of what changed overnight", spec: "speccing", blockedBy: ["THE-4335"], questions: ["Daily or weekly by default?", "Does Alan's team read it too?"], assignee: "Alan", proposals: ["spec"] },
          { key: "THE-4341", title: "Mute a project's notifications", spec: "specced", blockedBy: [], questions: [], assignee: "Mariana", proposals: ["split", "assign"] },
          { key: "THE-4344", title: "Notification settings page", spec: "none", blockedBy: [], questions: [], assignee: "", proposals: [] },
        ],
      },
      {
        name: "Relay", agent: { sessionId: "refinement-relay", isAlive: true },
        summary: { specced: 0, speccing: 0, none: 2, open: 0, proposed: 1, split: 0 },
        tickets: [
          { key: "THE-4102", title: "A ticket nobody read", spec: "none", blockedBy: [], questions: [], assignee: "Brian", proposals: ["move"] },
          { key: "THE-4110", title: "Relay reconnect backoff", spec: "none", blockedBy: [], questions: [], assignee: "", proposals: [] },
        ],
      },
    ],
  },
}
const backlogStations: readonly TendBoardStation[] = [
  ...s2Stations,
  {
    ...station("backlog", "Backlog", [
      s2Session("spec-4335", "THE-4335 · spec", "idle", since(2 * 60)),
      s2Session("spec-4301", "THE-4301 · spec", "idle", since(4 * 60)),
    ]),
    draw: backlogDraw,
    ...fixtureView("brian-backlog"),
  },
]

/* state=retrospective-friction; layout=r1retro stands the Retrospective's page up (the view built by fixture-views.ts from examples/stations/brian/stations/retrospective/tend.view.tsx as `brian-retrospective`) on a run Day asked on Workers' friction (DAY-06): why it was asked, its findings, the change its worker staged behind the Allow — beside last week's run on the landing ledgers. */
const RETRO_AT = new Date(FIXTURE_NOW - 40 * 60_000).toISOString()
const retrospectiveDraw: RetrospectiveDraw = {
  runs: [
    {
      id: "friction-rp-tidy", at: RETRO_AT, session: "retro-friction-1", state: "reported",
      findings: [
        { id: "friction-rp-tidy:f0", question: 8, subject: "Tidy · file", what: "A new folder cannot be filed into in the same tidy", since: "fr-2, fr-5: Workers refused the folder both times; the assistant made it first by hand", severity: "high", discussion: null },
        { id: "friction-rp-tidy:f1", question: 8, subject: "Tidy · rename", what: "A rename is refused when the folder's name differs only in case", since: "fr-7: refused once", severity: "low", discussion: null },
      ],
      edits: [], facts: [{ tags: ["tend", "workers", "tidy"], sentence: "Workers applies a tidy's folder steps in the order given, so a new folder must come before the files filed into it." }],
      friction: { station: "workers", title: "Workers", why: "Filing into a new folder took two tidies twice this week", records: 3,
        improvements: [{ askId: "ask:fold", stationId: "workers", subject: "File into a folder made in the same tidy", why: "Answers finding 1: tidy-requests applies newFolder steps before file steps. Workers' tidy tests pass, one added." }] },
    },
    { id: "run-2026-09-15T10:00:00.000Z", at: "2026-09-15T10:00:00.000Z", session: "retro-landing", state: "reported", findings: [], edits: [], facts: [] },
  ],
  window: { from: "2026-09-08T10:00:00.000Z", to: "2026-09-14T10:00:00.000Z" },
}
const retrospectiveStations: readonly TendBoardStation[] = [
  ...s2Stations,
  { ...station("retrospective", "Retrospective", [s2Session("retro-friction-1", "Retrospective · workers friction", "idle", since(40))]), draw: retrospectiveDraw, ...fixtureView("brian-retrospective") },
]


/* state=day (+ day-norths · day-crowded · day-noon · day-back · day-cut · day-empty · day-group · day-group-resized · day-late · day-gap · day-undo · day-undone · day-undo-refused · day-later · day-parked · day-planned · day-filing · day-repo · day-repo-attached · day-starting · day-start-refused · day-planned-worker · day-back-burner · day-back-burner-asks · day-wrap-up · day-wrapped · day-wrap-skipped · day-wrap-up-default · day-log · day-log-sunday · day-afk · day-afk-back · day-proposed · day-proposed-filing · day-proposed-agreed · day-needs · day-night); layout=d1day
   stands Brian's Day page up (the view built by fixture-views.ts from
   examples/stations/brian/stations/day/tend.view.tsx as `brian-day`). The
   draw is the one the station will publish once the projection lands: the
   rail over the working hours of Monday 21 September 2026 in Buenos Aires,
   Brian's blocks with their tickets inside, the workers' blocks with their
   workers inside, the two beside the plan, every word the design drew. The
   scenes are the same day at 10:12, 11:40 (eleven workers), 12:00 and
   13:34, the morning after three cuts by hand (day-cut: a project, a
   ticket by its id, a line of text, as the daemon draws a block it has
   just been handed — no press, nothing behind ⋯ yet — with an hour of
   empty time at noon to drag across), and the first-run empty day; the
   Tend north stands over each but
   the empty day, and day-norths stands two scopes' norths side by side.
   Every scene carries the items Backlog publishes (A3b) — the source's
   label is data, so it may say Linear here and nowhere in Day's code;
   day-stale is the morning with that projection 42 minutes old.
   day-group is day-cut after Wire the cut was dragged over Close the loop
   (A4): the two stand as one band over both, each row carrying its own
   two edges (A4b); day-group-resized is the same morning just after Wire
   the cut's start was carried to 15:00, the two apart again and the corner
   naming the resize with Undo; day-late holds a block that
   runs past the rail's end, and its daemon refuses a move that would carry
   the hidden edge further off it; day-gap is the Sunday Madrid's clocks go
   forward, its rail seven hours across the shift, and its daemon refuses a
   move into the hour that does not happen. day-undo is day-cut just after
   Close the loop was dragged to 14:00, the corner naming the move with
   Undo (A3a; the Suggestion stands its eight seconds, longer under the
   pointer); day-undone is the same morning after ⌘Z, the corner offering
   Redo; day-undo-refused is ⌘Z the calendar refused — the move stands,
   its row says why, and the corner offers Undo again.
   Later stands under every scene but the first run (A5): a project
   counting its tickets done, a ticket by its key, an idea parked at 09:48;
   day-later is the morning again, for `ui=more:<row>` to open a row's ⋯;
   day-parked is just after Park on the block in progress, day-planned just
   after Plan on Retire Planner, day-filing after File as a ticket on the
   idea (filing) beside one Backlog refused. Each row's ⋯ offers Plan with a
   worker (A7), waiting on a repository where the row places none.
   day-starting is the morning just after Start on Close the loop (A7): it
   reads Starting…, its Start gone and Delegate waiting; day-start-refused is
   Workers' refusal standing on it, Start back; day-planned-worker is just
   after Plan with a worker on Retire Planner. day-back-burner is the
   morning at 10:40 after Back-burner on Backlog intake at 10:12 (A8): off
   the clock, at the foot with the decoder, Bring back to lead;
   day-back-burner-asks is the morning with the decoder needing Brian,
   lifted to the head of the foot and counted. Every scene stands the Wrap
   up band at 16:00 (A9); day-wrap-up is the afternoon at 15:40 naming the
   closure list, day-wrapped just after the press, day-wrap-skipped after
   Skip tonight, day-wrap-up-default the band under the rail at 17:00.
   Log stands folded beside Later under every scene (A10): day-log is the
   morning for `ui=log` to open it — the morning's own events, oldest
   first — `ui=log-more:<line>` to open a line's ⋯ and
   `ui=log-filter:<filter>` to choose a filter that holds none yet;
   day-log-sunday is the same morning after a press on the earlier day.
   day-afk is noon just after the AFK rail was flipped on (A13): the band
   above the lanes with Back, `ui=more:doubled` opening its ⋯; day-afk-back
   is 13:34 just after Back, the rail off and the band gone.
   day-proposed is 10:40 just after the worker on Close the loop proposed
   Tend's north and suggested a ticket (A2a): the proposal under the north
   with ✓, `ui=more:p-loop` opening its ⋯ and `ui=edit-proposal:p-loop`
   pressing Edit behind it so the line stands open in place;
   day-proposed-filing is just after File the ticket, day-proposed-agreed
   just after ✓ at 10:45 — the north at revision 2, the log saying so.
   `ui=carry:<block>:<px>` over any of them
   holds a block carried <px> down (negative: up), `ui=stretch:<block>:<px>`
   its end edge, and `ui=drop:<block>:<px>` lets it go there so what the
   daemon answers shows.
   `ui=more:header` over any of them opens Day's own ⋯ in the header and
   `ui=day-settings` the settings sheet behind its Settings (A6);
   `ui=north` over any of them opens the empty north line + adds (A2);
   `ui=cut&typed=day` opens the cut's name with the matches listed under it,
   `ui=north&typed=in` the north's project name with its matches. */
const DAY_ZONE = "America/Argentina/Buenos_Aires"
/** A wall time on that Monday, as an instant: Buenos Aires is three hours behind UTC. */
const dayAt = (time: string): number => Date.parse(`2026-09-21T${time}:00-03:00`)
const DAY_RAIL = { start: dayAt("09:00"), end: dayAt("17:00"), hours: 8 }
const DAY_HOURS = ["09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00"]
/* A6: the audit's six behind a block's ⋯, the ones a later story owns disabled naming what is missing; A7: Start and Delegate to a worker live. */
const DELEGATE_ITEM = { label: "Delegate to a worker", action: "delegate" }
const BLOCK_MENU = [
  { label: "Later", action: "later" },
  { label: "Re-plan", action: "replan", reason: "Re-planning by keyboard is not built: a drag on the block moves it, a drag on its edge resizes it." },
  DELEGATE_ITEM,
  { label: "Open the ticket", action: "openTicket", href: "https://linear.app/the/issue/THE-4402" },
  { label: "Open in Calendar", action: "openCalendar", reason: "The calendar is not built yet (slice 3)." },
  { label: "Drop", action: "drop", danger: true },
]
const START_PRESS = { action: "start", label: "Start", icon: "bolt" } as const
const WORKER_MENU = [{ label: "Back-burner", action: "backBurner" }, { label: "Open the session", action: "openSession" }, { label: "Open the ticket", action: "openTicket" }]
const BRING_BACK_PRESS = { action: "bringBack", label: "Bring back", icon: "arrow_ur" } as const
const FOOT_MENU = [{ label: "Open the session", action: "openSession" }, { label: "Open the ticket", action: "openTicket" }]
const dayTicket = (id: string, title: string, state: DayChild["state"]): DayChild => ({ id, title, state, word: "", age: "" })
const dayBlock = (id: string, title: string, from: string, to: string, over: Partial<DayBlock> = {}): DayBlock => ({
  id, title, span: { start: dayAt(from), end: dayAt(to) }, spanLabel: `${from} – ${to}`, state: "resting", word: "", headline: "", headlineTone: "none", chips: [], age: "", press: null, menu: BLOCK_MENU, children: [],
  ...over,
})
const dayWorker = (id: string, title: string, over: Partial<DayWorker> = {}): DayWorker => ({
  id, title, standing: "working", needsYou: false, edges: [], children: [],
  span: null, spanLabel: "", state: "working", word: "", headline: "", headlineTone: "none", chips: [], age: "", press: null, menu: [],
  ...over,
})
const dayWorkerBlock = (id: string, title: string, from: string, to: string, over: Partial<DayWorker> = {}): DayWorker =>
  dayWorker(id, title, { span: { start: dayAt(from), end: dayAt(to) }, spanLabel: `${from} – ${to}`, edges: [dayAt(from), dayAt(to)], createdAt: dayAt(from), chips: ["monorepo"], menu: WORKER_MENU, ...over })
const asksYou = (id: string, title: string, age: string): DayWorker => dayWorker(id, title, { sessionId: `day-${id}`, needsYou: true, state: "needs", word: "needs you", age })
const besideThePlan: DayWorker[] = [
  dayWorker("review-3268", "Review #3268", { standing: "outside", word: "outside", age: "22m", createdAt: dayAt("09:50"), press: { action: "adopt", label: "Adopt", icon: "plus" }, menu: FOOT_MENU }),
  dayWorker("decoder", "Speed up the board decoder", { standing: "back-burner", word: "back-burner", age: "3d", createdAt: dayAt("09:00") - 3 * 86_400_000, press: BRING_BACK_PRESS, menu: FOOT_MENU }),
]
const TEND_NORTH: DayNorth = { scope: { kind: "project", id: "p-tend", name: "Tend" }, line: "One working station flow, end to end.", agreedLabel: "agreed 09:05", revision: 1 }
const SHARING_NORTH: DayNorth = { scope: { kind: "repo", id: "ai-sharing", name: "ai-sharing" }, line: "Mirror Day into the setup once it holds a whole morning.", agreedLabel: "agreed Sun 20 Sep", revision: 3 }
const DAY_SOURCE = "Linear · THE"
const DAY_PROJECT_CHIP = `Project · ${DAY_SOURCE}`
const dayName = (kind: DayName["kind"], id: string, key: string, title: string): DayName => ({ kind, id, key, title, lead: kind === "project" ? DAY_PROJECT_CHIP : key })
const DAY_NAMES: readonly DayName[] = [
  dayName("project", "p-day", "", "Bring the Day station to life"),
  dayName("project", "p-intake", "", "Backlog intake"),
  dayName("ticket", "THE-4401", "THE-4401", "Agree on the smallest useful scope"),
  dayName("ticket", "THE-4402", "THE-4402", "Prototype the focus-group view"),
  dayName("ticket", "THE-4403", "THE-4403", "Walk through one complete day"),
  dayName("ticket", "THE-4398", "THE-4398", "Untangle the intake flow"),
  dayName("ticket", "THE-4405", "THE-4405", "Decode the board stream"),
  dayName("ticket", "THE-4410", "THE-4410", "Wire the cut into the day"),
]
const PARK_ITEM = { label: "Park", action: "park" }
const DROP_ITEM = { label: "Drop", action: "drop", danger: true }
const PLAN_WITH_WORKER = { label: "Plan with a worker", action: "planWithWorker" }
const NO_PLACE_FOR_WORKER = { ...PLAN_WITH_WORKER, reason: "Start needs a repository." }
const LATER_MENU = [PARK_ITEM, PLAN_WITH_WORKER, DROP_ITEM]
const dayLater = (id: string, title: string, over: Partial<DayLater> = {}): DayLater => ({
  id, title, span: null, spanLabel: "", state: "resting", word: "", headline: "", headlineTone: "none", chips: [], age: "", press: { action: "plan", label: "Plan", icon: "clock" }, menu: LATER_MENU,
  ...over,
})
const DAY_LATER: readonly DayLater[] = [
  dayLater("l-storage", "Storage cleanup follow-ups", { chips: [DAY_PROJECT_CHIP], word: "2 of 6" }),
  dayLater("l-4266", "Retire Planner", { chips: ["THE-4266"], menu: [PARK_ITEM, PLAN_WITH_WORKER, { label: "Open the ticket", action: "openTicket", href: "https://linear.app/the/issue/THE-4266" }, DROP_ITEM] }),
  dayLater("l-layout", "A richer station layout", { word: "parked 09:48", menu: [PARK_ITEM, NO_PLACE_FOR_WORKER, { label: "File as a ticket", action: "file" }, DROP_ITEM] }),
]
/* A9: the Wrap up band at 16:00 as the design draws it, across both lanes, naming the closure list — the decoder, three days on the back burner. */
const DAY_WRAP_MENU = [{ label: "Skip tonight", action: "skipTonight" }, { label: "Change the time", action: "settings" }, { label: "Open last night's report", action: "openReport", reason: "Reports are not built yet (B9)." }]
const DAY_WRAP_UP: DayWrapUp = {
  span: { start: dayAt("16:00"), end: dayAt("17:00") }, isOnRail: true, timeLabel: "16:00", state: "resting",
  headline: "1 to close · 1 on the back burner, 3 days · writes the log", press: { action: "wrapUp", label: "Wrap up", icon: "sunset" }, menu: DAY_WRAP_MENU,
}
/* A10: Log, the record — the morning's own events from Day's store, oldest first, each line's ⋯ opening what it refers to where it still stands; Sunday behind it one press away. */
const OPEN_REFERS = { label: "Open what it refers to", action: "openRefers" }
const dayLogLine = (key: string, timeLabel: string, what: string, opens: DayLogLine["menu"][number]): DayLogLine => ({ key, timeLabel, what, settlement: "", menu: [opens] })
const logOpens = (kind: "block" | "later" | "north", id: string) => ({ ...OPEN_REFERS, opens: { kind, id } })
const dayLogFilters = (count: number, day: string): DayLog["filters"] => [
  { value: "all", label: `all ${count}`, empty: `Nothing is logged on ${day}.` },
  { value: "answered", label: "answered 0", empty: `Nothing answered on ${day}.` },
  { value: "held", label: "held 0", empty: `Nothing held on ${day}.` },
  { value: "declined", label: "declined 0", empty: `Nothing declined on ${day}.` },
  { value: "nothing needed", label: "nothing needed 0", empty: `Nothing settled as nothing needed on ${day}.` },
]
const DAY_LOG_LINES: readonly DayLogLine[] = [
  dayLogLine("1", "09:05", "north agreed · Tend · One working station flow, end to end.", logOpens("north", "project:p-tend")),
  dayLogLine("2", "09:12", "block cut · Bring the Day station to life · 09:00 – 11:30", logOpens("block", "b-day")),
  dayLogLine("3", "09:48", "parked · A richer station layout", logOpens("later", "l-layout")),
  dayLogLine("4", "09:50", "block cut · Close the loop · 13:00 – 15:00", logOpens("block", "b-loop")),
  dayLogLine("5", "10:02", "block dropped · Tidy the old notes", { ...OPEN_REFERS, reason: "It is no longer in the day or in Later." }),
  dayLogLine("6", "10:05", "undone · moved Close the loop to 14:00", logOpens("block", "b-loop")),
]
const DAY_LOG: DayLog = {
  count: DAY_LOG_LINES.length, day: "2026-09-21", dayLabel: "Mon 21 Sep", filters: dayLogFilters(DAY_LOG_LINES.length, "Mon 21 Sep"), lines: DAY_LOG_LINES,
  earlier: { day: "2026-09-20", label: "Earlier day · Sun 20 Sep" }, later: { day: "", label: "Later day", reason: "This is today." },
}
const DAY_SUNDAY_LINES: readonly DayLogLine[] = [
  dayLogLine("s1", "18:40", "north agreed · ai-sharing · Mirror Day into the setup once it holds a whole morning.", { ...OPEN_REFERS, reason: "That north is no longer on the page." }),
  dayLogLine("s2", "19:10", "block cut · Split the retry ladder · 19:00 – 20:00", { ...OPEN_REFERS, reason: "It stands on Sun 20 Sep: the page draws today." }),
  dayLogLine("s3", "21:00", "wrapped up · 1 to Later · 0 to the log", { ...OPEN_REFERS, reason: "This line names nothing to open." }),
  dayLogLine("s4", "21:00", "to Later · Split the retry ladder", { ...OPEN_REFERS, reason: "It is no longer in the day or in Later." }),
]
const DAY_LOG_SUNDAY: DayLog = {
  ...DAY_LOG, day: "2026-09-20", dayLabel: "Sun 20 Sep", filters: dayLogFilters(DAY_SUNDAY_LINES.length, "Sun 20 Sep"), lines: DAY_SUNDAY_LINES,
  earlier: { day: "", label: "Earlier day", reason: "Nothing is logged before Sun 20 Sep." }, later: { day: "2026-09-21", label: "Later day · Mon 21 Sep" },
}
const dayScene = (time: string, blocks: readonly DayBlock[], workers: readonly DayWorker[], norths: readonly DayNorth[] = [TEND_NORTH], later: readonly DayLater[] = DAY_LATER): DayDrawLike => ({
  day: { label: "Mon 21 Sep", now: dayAt(time), nowLabel: time, rail: DAY_RAIL, hours: DAY_HOURS },
  zone: DAY_ZONE,
  calendar: NO_CALENDAR_SCREEN,
  calendarMode: "read-only",
  retiredCalendarWrites: 0,
  repositories: ["tend", "monorepo", "ai-sharing", "michiadas"],
  goals: [],
  norths,
  proposals: [],
  goalProposals: [],
  sources: ["Google Calendar", DAY_SOURCE],
  names: DAY_NAMES,
  afk: "off",
  doubled: DAY_NOT_DOUBLED,
  catchUp: { waiting: [], answered: [], nothingNeeded: 0 },
  blocks,
  later,
  workers,
  wrapUp: DAY_WRAP_UP,
  corner: NO_DAY_CORNER,
  log: DAY_LOG,
})
const dayMorning = dayScene("10:12", [
  dayBlock("b-day", "Bring the Day station to life", "09:00", "11:30", {
    state: "working", headline: "In progress · 1 of 3 tickets done", chips: [DAY_PROJECT_CHIP], press: { action: "park", label: "Park", icon: "square" },
    children: [dayTicket("THE-4401", "Agree on the smallest useful scope", "settled"), dayTicket("THE-4402", "Prototype the focus-group view", "working"), dayTicket("THE-4403", "Walk through one complete day", "resting")],
  }),
  dayBlock("b-loop", "Close the loop", "13:00", "15:00", { word: "flexible", headline: "Answer what came back · get the first flow working · stop at useful", press: START_PRESS }),
], [
  dayWorkerBlock("read-path", "Day station read path", "09:00", "12:00", { headline: "Building · 2 workers · 1 needs you", headlineTone: "warn", children: [asksYou("THE-4402", "Prototype the focus-group view", "3h"), dayWorker("THE-4405", "Decode the board stream", { age: "41m" })] }),
  dayWorkerBlock("intake", "Backlog intake", "11:00", "13:00", { headline: "Building · 1 worker · nothing asked", headlineTone: "ok", children: [dayWorker("THE-4398", "Untangle the intake flow", { age: "12m" })] }),
  ...besideThePlan,
])
const dayCrowded = dayScene("11:40", [
  dayBlock("b-read", "Close the read path", "09:00", "12:00", {
    state: "working", headline: "In progress · 2 of 4 tickets done", chips: [DAY_PROJECT_CHIP], press: { action: "park", label: "Park", icon: "square" },
    children: [dayTicket("THE-4390", "Agree the read shape", "settled"), dayTicket("THE-4391", "Name the projection's fields", "settled"), dayTicket("THE-4393", "Draw the crowded lane", "working"), dayTicket("THE-4394", "Walk one complete day", "resting")],
  }),
  dayBlock("b-rules", "Review the intake rules", "12:30", "14:00", { headline: "Two answers waiting · both from the intake block", press: START_PRESS }),
], [
  dayWorkerBlock("read-path", "Day station read path", "09:00", "12:00", { headline: "Building · 4 workers · 1 needs you", headlineTone: "warn", chips: [DAY_PROJECT_CHIP], children: [asksYou("THE-4402", "Prototype the focus-group view", ""), dayWorker("THE-4405", "Decode the board stream"), dayWorker("THE-4406", "Wire day.read into the station"), dayWorker("THE-4411", "Fixtures for the day view")] }),
  dayWorkerBlock("intake", "Backlog intake", "11:00", "13:00", { headline: "Building · 3 workers · 1 needs you", headlineTone: "warn", children: [asksYou("THE-4398", "Untangle intake", "12m"), dayWorker("THE-4399", "Rules for duplicates", { age: "41m" }), dayWorker("THE-4400", "Ticket shapes", { age: "8m" })] }),
  dayWorkerBlock("retry", "Delivery retry ladder", "11:30", "14:00", { headline: "Building · 2 workers · nothing asked", headlineTone: "ok", children: [dayWorker("THE-4421", "Retry under one invocation", { age: "6m" }), dayWorker("THE-4422", "Epoch rule tests", { age: "3m" })] }),
  ...besideThePlan,
])
const dayNoon = dayScene("12:00", [
  { ...dayMorning.blocks[0]!, state: "settled", headline: "Done · 3 of 3 tickets done", headlineTone: "ok", press: null, children: dayMorning.blocks[0]!.children.map((ticket) => ({ ...ticket, state: "settled" as const })) },
  dayMorning.blocks[1]!,
], [
  dayWorkerBlock("read-path", "Day station read path", "09:00", "12:00", { headline: "Building · 2 workers · nothing asked", headlineTone: "ok", children: [dayWorker("THE-4402", "Prototype the focus-group view", { age: "2m" }), dayWorker("THE-4405", "Decode the board stream", { age: "1h" })] }),
  dayMorning.workers[1]!,
  ...besideThePlan,
])
const dayBack = dayScene("13:34", [
  dayNoon.blocks[0]!,
  { ...dayMorning.blocks[1]!, state: "working", headline: "In progress · 1 answered · 2 to read", press: { action: "park", label: "Park", icon: "square" } },
], [
  dayWorkerBlock("read-path", "Day station read path", "09:00", "12:00", { standing: "done", state: "settled", headline: "Done · #3301 merged", headlineTone: "ok", chips: ["monorepo", "#3301"], children: [], menu: FOOT_MENU }),
  dayWorkerBlock("intake", "Backlog intake", "11:00", "13:00", { headline: "Building · 1 worker · 1 needs you", headlineTone: "warn", children: [asksYou("THE-4398", "Untangle the intake flow", "24m")] }),
  ...besideThePlan,
])
const dayCut = dayScene("10:12", [
  dayMorning.blocks[0]!,
  dayBlock("b-4410", "Wire the cut into the day", "11:30", "12:00", { chips: ["THE-4410"], headline: "Not started", menu: [] }),
  dayBlock("b-loop", "Close the loop", "13:00", "15:00", { headline: "Not started", menu: [] }),
], dayMorning.workers)
/* DAY-09: the rail of an empty day runs from the hour of now to the end of the working hours. */
const dayEmpty: DayDrawLike = { ...dayScene("10:12", [], [], [], []), day: { label: "Mon 21 Sep", now: dayAt("10:12"), nowLabel: "10:12", rail: { start: dayAt("10:00"), end: dayAt("17:00"), hours: 7 }, hours: DAY_HOURS.slice(1) }, wrapUp: { ...DAY_WRAP_UP, headline: "writes the log" } }
const dayGroup = dayScene("10:12", [
  dayCut.blocks[0]!,
  dayCut.blocks[2]!,
  dayBlock("b-4410", "Wire the cut into the day", "14:30", "15:30", { chips: ["THE-4410"], headline: "Not started", menu: [] }),
], dayMorning.workers)
const DAY_LATE_REFUSAL = "Review the intake rules would end at 18:30, off the rail: a drag moves an edge only where the rail shows it (09:00 – 17:00)."
const dayLate = dayScene("10:12", [
  dayMorning.blocks[0]!,
  dayBlock("b-late", "Review the intake rules", "16:00", "18:00", { headline: "Not started", menu: [] }),
], dayMorning.workers)
/* The Sunday the clocks go forward in Madrid (02:00 becomes 03:00): the rail
   from 01:00 to 09:00 draws seven hours across the shift, as the daemon draws
   a day the clocks skip an hour of, and a block carried into the hour that
   does not happen is refused with the daemon's reason. */
const DAY_GAP_REFUSAL = "02:30 does not happen on 2026-03-29 in Europe/Madrid: the clocks go forward 60 minutes."
const gapAt = (time: string): number => Date.parse(`2026-03-29T${time}:00+02:00`)
const dayGap: DayDrawLike = {
  ...dayScene("04:12", [
    { ...dayBlock("b-early", "Review the intake rules", "03:30", "05:00", { headline: "Not started", menu: [] }), span: { start: gapAt("03:30"), end: gapAt("05:00") } },
  ], []),
  zone: "Europe/Madrid",
  day: { label: "Sun 29 Mar", now: gapAt("04:12"), nowLabel: "04:12", rail: { start: Date.parse("2026-03-29T01:00:00+01:00"), end: gapAt("09:00"), hours: 7 }, hours: ["01:00", "03:00", "04:00", "05:00", "06:00", "07:00", "08:00"] },
}
const DAY_UNDO_AT = dayAt("10:12")
const DAY_MOVED = "moved Close the loop to 14:00"
const DAY_UNDO_PRESS: DayCorner["press"] = { action: "undo", label: "Undo", icon: "chevron_l" }
const DAY_GROUP_RESIZED = "resized Wire the cut into the day to 15:00 – 15:30"
const dayGroupResized: DayDrawLike = {
  ...dayGroup,
  blocks: [dayGroup.blocks[0]!, dayGroup.blocks[1]!, dayBlock("b-4410", "Wire the cut into the day", "15:00", "15:30", { chips: ["THE-4410"], headline: "Not started", menu: [] })],
  corner: { key: `act:${DAY_UNDO_AT}`, words: DAY_GROUP_RESIZED, reason: "", press: DAY_UNDO_PRESS },
}
const DAY_REFUSED = "Google refused the write."
const dayLoopAt = (from: string, to: string, over: Partial<DayBlock> = {}): DayBlock => dayBlock("b-loop", "Close the loop", from, to, { headline: "Not started", menu: [], ...over })
const dayUndo: DayDrawLike = {
  ...dayCut,
  blocks: [dayCut.blocks[0]!, dayCut.blocks[1]!, dayLoopAt("14:00", "16:00")],
  corner: { key: `act:${DAY_UNDO_AT}`, words: DAY_MOVED, reason: "", press: DAY_UNDO_PRESS },
}
const dayUndone: DayDrawLike = {
  ...dayCut,
  corner: { key: `undo:${DAY_UNDO_AT}`, words: `undone · ${DAY_MOVED}`, reason: "", press: { action: "redo", label: "Redo", icon: "chevron_r" } },
}
const dayUndoRefused: DayDrawLike = {
  ...dayUndo,
  blocks: [dayCut.blocks[0]!, dayCut.blocks[1]!, dayLoopAt("14:00", "16:00", { headline: `Not started · ${DAY_REFUSED}`, headlineTone: "warn" })],
  corner: { key: `undo:${DAY_UNDO_AT}`, words: `${DAY_MOVED} · not undone`, reason: DAY_REFUSED, press: DAY_UNDO_PRESS },
}
/* A5: the morning just after Park on the block in progress, just after Plan on Retire Planner, and after File as a ticket on the idea. */
const dayParked: DayDrawLike = {
  ...dayMorning,
  blocks: [dayMorning.blocks[1]!],
  later: [...DAY_LATER, dayLater("b-day", "Bring the Day station to life", { chips: [DAY_PROJECT_CHIP], word: "1 of 3 · parked 10:12" })],
  corner: { key: `act:${DAY_UNDO_AT}`, words: "parked Bring the Day station to life at 10:12", reason: "", press: DAY_UNDO_PRESS },
}
const dayPlanned: DayDrawLike = {
  ...dayMorning,
  blocks: [dayMorning.blocks[0]!, dayBlock("l-4266", "Retire Planner", "11:30", "12:30", { chips: ["THE-4266"], headline: "Not started" }), dayMorning.blocks[1]!],
  later: [DAY_LATER[0]!, DAY_LATER[2]!],
  corner: { key: `act:${DAY_UNDO_AT}`, words: "planned Retire Planner 11:30 – 12:30", reason: "", press: DAY_UNDO_PRESS },
}
const dayFiling: DayDrawLike = {
  ...dayMorning,
  later: [
    DAY_LATER[0]!,
    DAY_LATER[1]!,
    { ...DAY_LATER[2]!, word: "parked 09:48 · filing", menu: [PARK_ITEM, NO_PLACE_FOR_WORKER, DROP_ITEM] },
    dayLater("l-retry", "Split the retry ladder", { word: "parked Sun 20 Sep", headline: "Linear is not answering.", headlineTone: "warn", menu: DAY_LATER[2]!.menu }),
  ],
}
/* A7a: the morning with a block named by words, which resolves no repository: its second line says Start needs a repository in amber, its Start waits on the same words, and its ⋯ offers the repositories Workers manages beside Delegate; day-repo-attached is the same morning just after Attach chose tend. */
const NEEDS_REPOSITORY = "Start needs a repository"
const ATTACH_ITEM = { label: "Attach a repository", action: "attach", choice: { field: "repository", options: ["monorepo", "ai-sharing", "michiadas", "tend"].map((name) => ({ value: name, label: name })) } }
const UNLINKED_MENU = BLOCK_MENU.filter((item) => item.action !== "openTicket")
const UNPLACED_MENU = [...UNLINKED_MENU.slice(0, 3), ATTACH_ITEM, ...UNLINKED_MENU.slice(3)]
const dayNotes = (over: Partial<DayBlock>): DayBlock => dayBlock("b-notes", "Tidy the intake notes", "11:30", "12:30", over)
const dayRepo: DayDrawLike = {
  ...dayMorning,
  blocks: [dayMorning.blocks[0]!, dayNotes({ headline: `Not started · ${NEEDS_REPOSITORY}`, headlineTone: "warn", press: { ...START_PRESS, reason: `${NEEDS_REPOSITORY}.` }, menu: UNPLACED_MENU }), dayMorning.blocks[1]!],
}
const dayRepoAttached: DayDrawLike = {
  ...dayRepo,
  blocks: [dayMorning.blocks[0]!, dayNotes({ headline: "Not started", press: START_PRESS, menu: UNLINKED_MENU }), dayMorning.blocks[1]!],
  corner: { key: `act:${DAY_UNDO_AT}`, words: "attached tend to Tidy the intake notes", reason: "", press: DAY_UNDO_PRESS },
}
/* A7: the morning just after Start on Close the loop — Starting…, its Start gone and Delegate waiting while Workers is asked; the refusal Workers answered with, Start back; and the morning just after Plan with a worker on Retire Planner. */
const STARTING_MENU = BLOCK_MENU.filter((item) => item.action !== "openTicket").map((item) => (item.action === "delegate" ? { ...item, reason: "A worker is already starting for this block." } : item))
const dayLoopStarting = dayBlock("b-loop", "Close the loop", "13:00", "15:00", { word: "flexible", headline: "Starting…", menu: STARTING_MENU })
const dayStarting: DayDrawLike = { ...dayMorning, blocks: [dayMorning.blocks[0]!, dayLoopStarting] }
const dayStartRefused: DayDrawLike = {
  ...dayMorning,
  blocks: [dayMorning.blocks[0]!, { ...dayLoopStarting, headline: "Not started · Workers refused: The repository is not managed here: nowhere.", headlineTone: "warn", press: START_PRESS, menu: BLOCK_MENU.filter((item) => item.action !== "openTicket") }],
}
const dayPlannedWorker: DayDrawLike = {
  ...dayPlanned,
  blocks: [dayMorning.blocks[0]!, dayBlock("l-4266", "Retire Planner", "11:30", "12:30", { chips: ["THE-4266"], headline: "Starting…", menu: STARTING_MENU }), dayMorning.blocks[1]!],
  corner: NO_DAY_CORNER,
}
/* A8: the morning at 10:40, Backlog intake set on the back burner at 10:12 — off the clock, at the foot with the decoder, Bring back to lead; and the morning with the decoder back-burner needing Brian, lifted to the head of the foot. */
const dayBackBurner: DayDrawLike = {
  ...dayScene("10:40", dayMorning.blocks, [
    dayMorning.workers[0]!,
    dayWorker("intake", "Backlog intake", { standing: "back-burner", word: "back-burner", age: "28m", createdAt: dayAt("11:00"), chips: ["monorepo"], press: BRING_BACK_PRESS, menu: FOOT_MENU }),
    ...besideThePlan,
  ]),
}
const dayBackBurnerAsks: DayDrawLike = {
  ...dayMorning,
  workers: dayMorning.workers.map((row) => (row.id === "decoder" ? { ...row, needsYou: true, state: "needs" as const, word: "needs you" } : row)),
}
/* A9: the afternoon at 15:40 — Bring the Day station to life done, Close the loop ended unbegun — the band naming the closure list; day-wrapped just after the press at 16:00 (Close the loop to Later, the done block filed to the log, the corner naming it with Undo); day-wrap-skipped after Skip tonight; day-wrap-up-default with the time left at the end of the working hours, the band under the rail. */
const dayWrapUp = dayScene("15:40", [
  dayNoon.blocks[0]!,
  { ...dayMorning.blocks[1]!, headline: "Ended · Answer what came back · get the first flow working · stop at useful", press: null },
], dayMorning.workers)
const DAY_WRAPPED = "wrapped up · 1 to Later · 1 to the log"
const DAY_WRAPPED_REASON = "The day is already wrapped up: it ran at 16:00."
const dayWrapped: DayDrawLike = {
  ...dayScene("16:00", [dayNoon.blocks[0]!], dayMorning.workers, [TEND_NORTH], [...DAY_LATER, dayLater("b-loop", "Close the loop")]),
  wrapUp: { ...DAY_WRAP_UP, state: "settled", headline: "Wrapped up 16:00 · 1 to Later · 1 to the log", press: { ...DAY_WRAP_UP.press, reason: DAY_WRAPPED_REASON }, menu: [{ ...DAY_WRAP_MENU[0]!, reason: DAY_WRAPPED_REASON }, DAY_WRAP_MENU[1]!, DAY_WRAP_MENU[2]!] },
  corner: { key: `act:${dayAt("16:00")}`, words: DAY_WRAPPED, reason: "", press: { action: "undo", label: "Undo", icon: "chevron_l" } },
}
const dayWrapSkipped: DayDrawLike = {
  ...dayWrapUp,
  wrapUp: { ...DAY_WRAP_UP, headline: `Skipped tonight · ${DAY_WRAP_UP.headline}`, menu: [{ ...DAY_WRAP_MENU[0]!, reason: "Tonight's Wrap up is already skipped." }, DAY_WRAP_MENU[1]!, DAY_WRAP_MENU[2]!] },
}
const dayWrapUpDefault: DayDrawLike = { ...dayWrapUp, wrapUp: { ...DAY_WRAP_UP, span: { start: dayAt("17:00"), end: dayAt("18:00") }, isOnRail: false, timeLabel: "17:00" } }
/* A13: the rail flipped on at 12:00 — the band above the lanes, Back its worded pill, its ⋯ waiting on slice 4; the log says doubled. day-afk-back is 13:34 just after Back: the rail off, no band, the log says back. */
const DAY_DOUBLED: DayDrawLike["doubled"] = {
  title: "AFK on",
  fromLabel: "12:00",
  span: { start: dayAt("12:00"), end: dayAt("12:30") },
  headline: "AFK on since 12:00 · Back ends it",
  press: DAY_BACK_PRESS,
  menu: [
    { label: "Show every handover", action: "showHandovers", reason: "Handovers are not built yet (slice 4)." },
    { label: "Show the record", action: "showRecord", reason: "The record of what doubles did is not built yet (slice 4)." },
  ],
}
const withLogLines = (log: DayLog, lines: readonly DayLogLine[]): DayLog => {
  const all = [...log.lines, ...lines]
  return { ...log, count: all.length, filters: dayLogFilters(all.length, log.dayLabel), lines: all }
}
const NAMES_NOTHING = { ...OPEN_REFERS, reason: "This line names nothing to open." }
const dayAfk: DayDrawLike = { ...dayNoon, afk: "on", doubled: DAY_DOUBLED, log: withLogLines(DAY_LOG, [dayLogLine("7", "12:00", "AFK on", NAMES_NOTHING)]) }
const dayAfkBack: DayDrawLike = { ...dayBack, log: withLogLines(DAY_LOG, [dayLogLine("7", "12:00", "AFK on", NAMES_NOTHING), dayLogLine("8", "13:34", "back", NAMES_NOTHING)]) }
const dayAfkPlanned: DayDrawLike = {
  ...dayScene("14:35", [dayBlock("b-coffee", "Coffee break", "14:00", "14:20", {
    purpose: "afk", state: "working", word: "AFK", chips: ["AFK"], headline: "AFK on from 14:00 · planned end passed", headlineTone: "warn",
    press: { action: "back", label: "Back", icon: "home" }, menu: [{ label: "Later", action: "later", reason: "Back from AFK before moving this planned break." }, { label: "Drop", action: "drop", danger: true, reason: "Back from AFK before dropping this planned break." }],
  })], []),
  afk: "on",
  doubled: { ...DAY_DOUBLED, title: "Coffee break", fromLabel: "14:00", span: { start: dayAt("14:00"), end: dayAt("14:35") }, headline: "AFK on since 14:00 · Back ends it" },
}
/* Needs you (the needs-you rulings): the morning at 10:12 with one list grouped by station — the new rows leading each group, then where someone is blocked — each row its lead, ↗ to the agent on it and Talk to Day last. */
const NEED_STATIONS: Readonly<Record<"day" | "workers" | "prs" | "backlog", DayNeedStation>> = {
  day: { id: "day", title: "Day", icon: "sun" },
  workers: { id: "workers", title: "Workers", icon: "users" },
  prs: { id: "prs", title: "Pull Requests", icon: "git" },
  backlog: { id: "backlog", title: "Backlog", icon: "list" },
}
const talkToDay = (compose: string): DayHop => ({ label: "Ask Day about this", to: { kind: "day" }, compose })
const talkTo = (label: string, sessionId: string): DayHop => ({ label, to: { kind: "session", sessionId }, compose: "" })
const dayNeed = (station: DayNeedStation, id: string, title: string, word: string, headline: string, ago: string, over: Partial<DayNeed> = {}): DayNeed => ({
  id, station, title, word, headline, age: ago, at: dayAt("10:12"), isNew: false, isBlocked: false, target: "", lead: null, menu: [],
  hop: { lead: talkToDay(`About "${title}" on ${station.title}: `), others: [] }, canDismiss: false, canSnooze: true, severity: "needs",
  ...over,
})
const needGroup = (rows: readonly DayNeed[]): DayNeedGroup => ({ station: rows[0]!.station, rows, newCount: rows.filter((row) => row.isNew).length })
const DAY_NEED_GROUPS: readonly DayNeedGroup[] = [
  needGroup([
    dayNeed(NEED_STATIONS.workers, "worker:focus", "Prototype the focus-group view", "Needs you", "Asks: group the list by station or by project?", "4m", {
      isNew: true, isBlocked: true, hop: { lead: talkTo("Talk to the worker", "day-THE-4402"), others: [talkToDay("About \"Prototype the focus-group view\" on Workers: ")] },
    }),
    dayNeed(NEED_STATIONS.workers, "worker:intake", "Untangle the intake flow", "Needs you", "Held: Rename the public field on the decoder?", "39m", {
      isBlocked: true, hop: { lead: talkTo("Talk to the worker", "day-THE-4398"), others: [talkTo("Talk to the double", "double-4398"), talkToDay("About \"Untangle the intake flow\" on Workers: ")] },
    }),
    dayNeed(NEED_STATIONS.workers, "tidy:3", "Workers holds 3 tidy rows", "Fresh session · Archive", "Confirm or dismiss each on Workers' page", "12m"),
  ]),
  needGroup([
    dayNeed(NEED_STATIONS.prs, "land:b-5172", "#5172 · fix(gc): portfolio matter import tolerates empty counsel rows", "Held", "#5172 CI · failing", "8m", {
      isNew: true, target: "b-5172", menu: [{ label: "Clear", action: "clearLand" }], hop: { lead: talkTo("Talk to the held-reply worker", "held-5172"), others: [{ label: "Open #5172 on Pull Requests", to: { kind: "desk", station: "prs", desk: "5172" }, compose: "" }, talkToDay("Land \"#5172\" stopped: CI · failing. ")] },
    }),
    dayNeed(NEED_STATIONS.prs, "pr-closed:5166", "#5166 · feat(pl): bellwether cohort view reads the MDL pipeline snapshot", "Closed", "Closed without merging", "1h", { canDismiss: true }),
  ]),
  needGroup([
    dayNeed(NEED_STATIONS.backlog, "spec-waits:THE-4410", "THE-4410 · Wire the cut into the day", "Waits on your reply", "Backlog's spec conversation", "6m", {
      isNew: true, isBlocked: true, hop: { lead: talkTo("Talk to the spec conversation", "spec-4410"), others: [talkToDay("About \"THE-4410 · Wire the cut into the day\" on Backlog: ")] },
    }),
  ]),
  needGroup([
    dayNeed(NEED_STATIONS.day, "proposal:afternoon", "Review the intake rules", "Block proposed", "14:00 – 15:00 · Fits before Wrap up.", "2m", {
      target: "afternoon", lead: { action: "takeDayProposal", label: "Take", icon: "check" }, menu: [{ label: "Drop", action: "dropDayProposal", danger: true }],
    }),
  ]),
]
const DAY_NEEDS: NonNullable<DayDrawLike["needsYou"]> = {
  total: DAY_NEED_GROUPS.reduce((count, group) => count + group.rows.length, 0),
  newCount: DAY_NEED_GROUPS.reduce((count, group) => count + group.newCount, 0),
  groups: DAY_NEED_GROUPS,
}
const dayNeeds: DayDrawLike = { ...dayMorning, needsYou: DAY_NEEDS, assistant: { isWired: true, proposals: [] } }
/* The backlog refinement (DAY-03, `state=day-refinement`): Sprint Grooming tomorrow — Day's reminder with Start prep picking several projects; Backlog's prep under way — an open question hopping to the project's agent, a split and a reassignment stacked on one ticket, each Posted on Backlog's desk; and a prep block carrying the prep's progress in Backlog's counts. */
const deskHop = (label: string, desk: string): DayHop => ({ label, to: { kind: "desk", station: "backlog", desk }, compose: "" })
const REFINEMENT_GROUPS: readonly DayNeedGroup[] = [
  needGroup([
    dayNeed(NEED_STATIONS.day, "refinement-remind:grooming:2", "Sprint Grooming · Tue 22 Sep 10:00", "Prep not started", "6 tickets not specced in 2 projects", "now", {
      isNew: true, canDismiss: true,
      menu: [{ label: "Start prep", action: "prepareRefinement", subject: "grooming", picks: { field: "projects", verb: "Start with these", options: [{ value: "Notifications", label: "Notifications" }, { value: "Relay", label: "Relay" }] } }],
      hop: { lead: deskHop("Open Backlog by project", "refinement"), others: [talkToDay("Help me plan the prep for Sprint Grooming: which projects to put in it, and prep blocks named \"Sprint Grooming prep\" before it. ")] },
    }),
  ]),
  needGroup([
    dayNeed(NEED_STATIONS.backlog, "refinement-question:THE-4340", "THE-4340 · Digest of what changed overnight", "Open question", "Daily or weekly by default? · 1 more", "20m", {
      isNew: true, canDismiss: true, hop: { lead: talkTo("Talk to the Notifications agent", "refinement-notifications"), others: [deskHop("Open in Backlog", "THE-4340"), talkToDay("About THE-4340 in the refinement prep: ")] },
    }),
    dayNeed(NEED_STATIONS.backlog, "refinement-proposal:THE-4341:split:0", "THE-4341 · Mute a project's notifications", "Split proposed", "Post or discard it on Backlog", "12m", {
      canDismiss: true, hop: { lead: deskHop("Open in Backlog", "THE-4341"), others: [talkTo("Talk to the Notifications agent", "refinement-notifications"), talkToDay("About the split proposed on THE-4341: ")] },
    }),
    dayNeed(NEED_STATIONS.backlog, "refinement-proposal:THE-4341:assign:0", "THE-4341 · Mute a project's notifications", "Reassign proposed", "Post or discard it on Backlog", "12m", {
      canDismiss: true, hop: { lead: deskHop("Open in Backlog", "THE-4341"), others: [talkTo("Talk to the Notifications agent", "refinement-notifications"), talkToDay("About the reassignment proposed on THE-4341: ")] },
    }),
  ]),
]
const dayRefinement: DayDrawLike = {
  ...dayMorning,
  blocks: [...dayMorning.blocks, dayBlock("b-prep", "Sprint Grooming prep", "15:00", "16:00", { headline: "Planned · Prep · 3 of 6 specced · 1 open" })],
  needsYou: { total: REFINEMENT_GROUPS.reduce((count, group) => count + group.rows.length, 0), newCount: REFINEMENT_GROUPS.reduce((count, group) => count + group.newCount, 0), groups: REFINEMENT_GROUPS },
  assistant: { isWired: true, proposals: [] },
}
/* DAY-08: What the assistant may do, in Day's settings (`ui=day-settings`) — what it does today in plain words, then four groups each switched as one, their full lists folded; Workers' replacement verbs always on, a per-item action granted by its station. */
const reachListing = (station: string, stationTitle: string, action: string, title: string, over: Partial<StationActionListing> = {}): StationActionListing =>
  ({ station, stationTitle, action, operation: `actions.${station}.${action}`, title, description: title, access: "user", delegable: true, runsOn: "here", ...over })
const REACH_LISTINGS: readonly StationActionListing[] = [
  reachListing("day", "Day", "cut", "Cut a block"), reachListing("day", "Day", "arrange", "Move a block"), reachListing("day", "Day", "park", "Park"), reachListing("day", "Day", "later", "Move to Later"),
  reachListing("day", "Day", "createGoal", "Write a Goal"), reachListing("day", "Day", "standDoubleAnswer", "Stand double answers"), reachListing("day", "Day", "applyReport", "Apply report"),
  reachListing("day", "Day", "removeBlocker", "Remove the blocker", { effect: "outside" }),
  reachListing("prs", "Pull Requests", "refresh", "Refresh pull requests"), reachListing("prs", "Pull Requests", "review", "Review a pull request"), reachListing("prs", "Pull Requests", "mute", "Mute a pull request"),
  reachListing("prs", "Pull Requests", "close", "Close a pull request", { effect: "outside", confirm: "confirmed" }), reachListing("prs", "Pull Requests", "push", "Push a held fix", { effect: "outside" }),
  reachListing("backlog", "Backlog", "spec", "Spec a ticket"), reachListing("backlog", "Backlog", "notNow", "Not now"),
  reachListing("workers", "Workers", "fileWorker", "File a Worker in a folder"), reachListing("workers", "Workers", "archive", "Archive a Worker", { effect: "deletes" }),
  reachListing("workers", "Workers", "replyToWorker", "Reply to a Worker", { grantResource: "workerId" }),
  reachListing("workers", "Workers", "stationSource", "Copy a station's source", { access: "station", delegable: false }), reachListing("workers", "Workers", "replaceStation", "Stage a station change", { access: "station", delegable: false }), reachListing("workers", "Workers", "landReplacement", "Land a station change", { access: "station", delegable: false }),
]
const DAY_REACH = drawnReachOf(REACH_LISTINGS, ["actions.day.cut", "actions.day.arrange", "actions.day.park", "actions.day.later", "actions.day.createGoal", "actions.day.standDoubleAnswer", "actions.day.applyReport", "actions.prs.refresh", "actions.prs.review", "actions.backlog.notNow", "actions.workers.fileWorker"], { dayId: "day", workersId: "workers" })
const dayReach: DayDrawLike = { ...dayMorning, assistant: { isWired: true, proposals: [], reach: DAY_REACH } }
/* DAY-04: two meetings that ended — Check the transcript? leads each, Talk to Day the hop —, then the question a recurring one asks once Brian checked it; Day's settings (`ui=day-settings`) list a meeting read every time, with Ask first. */
const meetingNeed = (id: string, title: string, word: string, headline: string, ago: string, lead: NonNullable<DayNeed["lead"]>, quoted: string, isNew: boolean) =>
  dayNeed(NEED_STATIONS.day, id, title, word, headline, ago, { isNew, target: id, lead, canDismiss: true, hop: { lead: talkToDay(`About the meeting "${quoted}" (${headline}): `), others: [] } })
const CHECK_TRANSCRIPT = { action: "checkTranscript", label: "Check transcript", icon: "file" } as const
const DAY_MEETING_GROUPS: readonly DayNeedGroup[] = [needGroup([
  meetingNeed("meeting-suggest:platform", "Check the transcript of Platform sync?", "Meeting ended", "09:30–10:00", "12m", CHECK_TRANSCRIPT, "Platform sync", true),
  meetingNeed("meeting-always:weekly", "Do you want me to do this automatically for all Team weekly?", "Recurring", "Each one's transcript read when it ends · Ask first in Day's settings takes it back", "1m", { action: "automateMeeting", label: "Always", icon: "refresh" }, "Team weekly", true),
  meetingNeed("meeting-suggest:design", "Check the transcript of Design review?", "Meeting ended", "08:30–09:15", "57m", CHECK_TRANSCRIPT, "Design review", false),
])]
/* DAY-09 (`state=day-today`): alpha.64's afternoon at 16:40 — no blocks, two Goals, no calendar chosen, the assistant's two proposed blocks at 18:30 and 19:00 standing on a rail that now reaches them (16:00 – 20:00) instead of an empty 09:00 – 16:00, one worker asking in Needs you, Later under the rail. */
const TODAY_RAIL = { start: dayAt("16:00"), end: dayAt("20:00"), hours: 4 }
const TAKE_DAY_PROPOSAL = { action: "takeDayProposal", label: "Take", icon: "check" } as const
const DROP_DAY_PROPOSAL = { label: "Drop", action: "dropDayProposal", danger: true }
const proposedBlock = (id: string, title: string, from: string, to: string, reason: string): DayProposalDrawn => ({
  id, title, word: "Block", headline: reason, span: { start: dayAt(from), end: dayAt(to) }, spanLabel: `${from} – ${to}`, press: TAKE_DAY_PROPOSAL, menu: [DROP_DAY_PROPOSAL], at: dayAt("16:31"),
})
const TODAY_PROPOSALS: readonly DayProposalDrawn[] = [
  proposedBlock("dp-intake", "Review the intake rules", "18:30", "19:00", "Two answers came back from the intake block."),
  proposedBlock("dp-notes", "Write the Day station notes", "19:00", "20:00", "Closes today's Goal before Wrap up."),
]
const proposalNeed = (proposal: DayProposalDrawn): DayNeed => dayNeed(NEED_STATIONS.day, `proposal:${proposal.id}`, proposal.title, "Block proposed", `${proposal.spanLabel} · ${proposal.headline}`, "9m", {
  isNew: true, target: proposal.id, lead: TAKE_DAY_PROPOSAL, menu: [DROP_DAY_PROPOSAL], hop: { lead: talkToDay(`About your proposal "${proposal.title}": `), others: [] },
})
const TODAY_NEED_GROUPS: readonly DayNeedGroup[] = [
  needGroup(TODAY_PROPOSALS.map(proposalNeed)),
  needGroup([dayNeed(NEED_STATIONS.workers, "worker:focus", "Prototype the focus-group view", "Needs you", "Asks: group the list by station or by project?", "4m", {
    isNew: true, isBlocked: true, hop: { lead: talkTo("Talk to the worker", "day-THE-4402"), others: [talkToDay("About \"Prototype the focus-group view\" on Workers: ")] },
  })]),
]
const dayToday: DayDrawLike = {
  ...dayScene("16:40", [], [], [], DAY_LATER),
  day: { label: "Mon 21 Sep", now: dayAt("16:40"), nowLabel: "16:40", rail: TODAY_RAIL, hours: ["16:00", "17:00", "18:00", "19:00"] },
  goals: [
    { id: "g-day", line: "Ship the Day station cleanup", repository: "tend", agreedLabel: "agreed 09:05", revision: 1 },
    { id: "g-queue", line: "Keep the pull request queue under five", agreedLabel: "agreed Sun 20 Sep", revision: 2 },
  ],
  wrapUp: { ...DAY_WRAP_UP, span: { start: dayAt("17:00"), end: dayAt("18:00") }, timeLabel: "17:00", headline: "writes the log" },
  assistant: { isWired: true, proposals: TODAY_PROPOSALS, reach: DAY_REACH },
  needsYou: { total: 3, newCount: 3, groups: TODAY_NEED_GROUPS },
}
const dayMeetings: DayDrawLike = { ...dayMorning, assistant: { isWired: true, proposals: [] },
  needsYou: { total: 3, newCount: 2, groups: DAY_MEETING_GROUPS },
  meetings: { automatic: [{ series: "standup@google.com", title: "Daily standup", press: { action: "askFirstMeeting", label: "Ask first", icon: "x" } }, { series: "weekly@google.com", title: "Team weekly", press: { action: "askFirstMeeting", label: "Ask first", icon: "x" } }] } }
/* DAY-06: the friction the agents in Day's flows noticed, and what came of it — the assistant's proposed retrospective on Workers' friction waiting under Workers (Take, Drop in its ⋯), what the Retrospective found there and the change it staged behind the Allow, and a proposed retrospective on Day's own Night. */
const TAKE_RETROSPECTIVE = { action: "takeRetrospective", label: "Take", icon: "check" } as const
const DROP_RETROSPECTIVE = { label: "Drop", action: "dropRetrospective", danger: true }
const DAY_FRICTION_GROUPS: readonly DayNeedGroup[] = [
  needGroup([
    dayNeed(NEED_STATIONS.workers, "retro-proposal:rp-tidy", "Run a retrospective on Workers?", "Friction", "2 records · Filing into a new folder took two tidies twice this week", "3m", {
      isNew: true, target: "rp-tidy", lead: TAKE_RETROSPECTIVE, menu: [DROP_RETROSPECTIVE],
      hop: { lead: talkTo("Talk to Day's assistant", "day-assistant"), others: [talkToDay("")] },
    }),
    dayNeed(NEED_STATIONS.workers, "replacement:ask:fold", "Replace station workers: File into a folder made in the same tidy?", "Change asked", "The Retrospective · lands only on your Allow", "9m", {
      isBlocked: true, lead: { action: "answer", label: "Allow", icon: "check" }, menu: [{ label: "Refuse", action: "answer", danger: true }],
      hop: { lead: talkTo("Talk to the Retrospective's worker", "retro-friction-1"), others: [talkToDay("")] },
    }),
    dayNeed(NEED_STATIONS.workers, "retro-finding:friction-rp-1:f0", "A new folder cannot be filed into in the same tidy", "Finding", "High · Tidy · file", "9m", {
      canDismiss: true, hop: { lead: { label: "Open in Retrospective", to: { kind: "desk", station: "retrospective", desk: "friction-rp-1:f0" }, compose: "" }, others: [talkToDay("")] },
    }),
  ]),
  needGroup([
    dayNeed(NEED_STATIONS.day, "retro-proposal:rp-night", "Run a retrospective on Day?", "Friction", "1 record · Night refused two starts for a missing repository", "25m", {
      target: "rp-night", lead: TAKE_RETROSPECTIVE, menu: [DROP_RETROSPECTIVE],
      hop: { lead: talkTo("Talk to Day's assistant", "day-assistant"), others: [talkToDay("")] },
    }),
  ]),
]
const dayFriction: DayDrawLike = { ...dayMorning, assistant: { isWired: true, proposals: [] }, needsYou: { total: 4, newCount: 1, groups: DAY_FRICTION_GROUPS } }
/* Back at 13:34: the doubles' answers wait in Catch up; the two questions nothing answered stand on their workers' own rows in Needs you, blocked, the held answer after the worker's line (v2 #27). */
const dayCatchUp: DayDrawLike = { ...dayAfkBack, catchUp: {
  waiting: [],
  answered: [
    { id: "claim-local", workerId: "worker-local", workerTitle: "Close the read path", timeLabel: "12:36", ageLabel: "58m", question: "Keep the current decoder name?", answer: "Keep it.", reason: "The Goal preserves the public shape.", undo: "Revert the reply in the Worker.", reach: "local", state: "answered" },
    { id: "claim-shared", workerId: "worker-shared", workerTitle: "Backlog intake", timeLabel: "13:04", ageLabel: "30m", question: "Use the existing retry wording?", answer: "Use it.", reason: "The shared rule already decides this.", undo: "Send a correction in the Worker.", reach: "shared", state: "answered" },
  ], nothingNeeded: 14,
}, needsYou: { total: 2, newCount: 0, groups: [needGroup([
    dayNeed(NEED_STATIONS.workers, "worker:api", "Untangle the intake flow", "Needs you", "Asks which public name the decoder keeps · Declined: Rename the public field on the decoder?", "39m", {
      isBlocked: true, hop: { lead: talkTo("Talk to the worker", "worker-api"), others: [talkTo("Talk to the double", "double-api"), talkToDay("About \"Untangle the intake flow\" on Workers: ")] },
    }),
    dayNeed(NEED_STATIONS.workers, "worker:review", "Review #3301", "Needs you", "Waits to land the review · Held: Land the review with this behavior change?", "22m", {
      isBlocked: true, hop: { lead: talkTo("Talk to the worker", "worker-review"), others: [talkTo("Talk to the double", "double-review"), talkToDay("About \"Review #3301\" on Workers: ")] },
    }),
  ])] } }
/* Night (slice 8): 21:40, the rail on Night until 07:00 — the moon on the station — Tonight listing what Brian pressed for the night, each by its state word; Good night waits while Night is on; what holds a Tonight item back is a quiet Needs you row. */
const REMOVE_FROM_TONIGHT = { label: "Remove from Tonight", action: "untonight" }
const STARTED_TONIGHT = { ...REMOVE_FROM_TONIGHT, reason: "It started tonight; its worker keeps running." }
const tonight = (id: string, title: string, state: DayTonight["state"], headline: string, over: Partial<DayTonight> = {}): DayTonight => ({ id, title, state, headline, headlineTone: "none", menu: [STARTED_TONIGHT], ...over })
const DAY_NIGHT: DayNight = {
  mode: "night",
  untilLabel: "07:00",
  subtitle: "Night until 07:00 · 2 running",
  rows: [
    tonight("block:b-4410", "Wire the cut into the day", "working", "Running · since 21:02"),
    tonight("later:l-retry", "Split the retry ladder", "working", "Running · since 21:04"),
    tonight("block:THE-4405", "Decode the board stream", "needs", "Held · keep the v1 decoder behind a flag?", { headlineTone: "warn" }),
    tonight("later:l-4266", "Retire Planner", "resting", "Waiting · not specced: Backlog holds no spec for THE-4266", { headlineTone: "warn", menu: [{ label: "Run tonight anyway", action: "tonightAnyway" }, REMOVE_FROM_TONIGHT] }),
    tonight("block:b-notes", "Tidy the intake notes", "settled", "Done · #3312 opened"),
  ],
  goodNight: { action: "night", label: "Good night", icon: "moon", reason: "Night is on until 07:00; Day or Back ends it." },
}
const dayNight: DayDrawLike = {
  ...dayWrapped,
  day: { ...dayWrapped.day, now: dayAt("21:40"), nowLabel: "21:40" },
  corner: NO_DAY_CORNER,
  night: DAY_NIGHT,
  needsYou: {
    total: 1, newCount: 1,
    groups: [needGroup([dayNeed(NEED_STATIONS.workers, "worker:decoder", "Decode the board stream", "Held", "Asks: keep the v1 decoder behind a flag?", "18m", {
      isNew: true, isBlocked: true, isQuiet: true, hop: { lead: talkTo("Talk to the worker", "day-THE-4405"), others: [talkToDay("About \"Decode the board stream\" on Workers: ")] },
    })])],
  },
}
const dayNorths: DayDrawLike = { ...dayMorning, norths: [TEND_NORTH, SHARING_NORTH] }
const dayStale: DayDrawLike = { ...dayMorning, sources: ["Google Calendar", `${DAY_SOURCE} 42m old`] }
const dayLogSunday: DayDrawLike = { ...dayMorning, log: DAY_LOG_SUNDAY }
/* A2a: at 10:40 the worker on Close the loop — a line of text, no north of its own — proposed Tend's north and suggested a ticket; day-proposed-filing is just after File the ticket; day-proposed-agreed just after ✓ at 10:45, the north at revision 2 and the log saying so. */
const PROPOSED_LINE = "Close the intake loop before the day's first flow."
const DAY_PROPOSAL: DayProposal = {
  id: "p-loop", scope: TEND_NORTH.scope, line: PROPOSED_LINE, facts: "proposed 10:40 · Close the loop",
  ticket: { title: "Answer what came back from the intake review", word: "suggested", tone: "none" },
  press: { action: "agreeProposal", label: "Agree", icon: "check" },
  menu: [{ label: "Edit", action: "editProposal" }, { label: "File the ticket", action: "fileProposalTicket" }, { label: "Dismiss", action: "dismissProposal", danger: true }],
}
const DAY_PROPOSED_LOG = withLogLines(DAY_LOG, [dayLogLine("7", "10:40", `north proposed · Tend · ${PROPOSED_LINE}`, NAMES_NOTHING)])
const dayProposed: DayDrawLike = { ...dayScene("10:40", dayMorning.blocks, dayMorning.workers), proposals: [DAY_PROPOSAL], log: DAY_PROPOSED_LOG }
const dayProposedFiling: DayDrawLike = {
  ...dayProposed,
  proposals: [{ ...DAY_PROPOSAL, ticket: { ...DAY_PROPOSAL.ticket, word: "filing…" }, menu: DAY_PROPOSAL.menu.map((item) => (item.action === "fileProposalTicket" ? { ...item, reason: "The ticket is being filed." } : item.action === "dismissProposal" ? { ...item, reason: "The ticket is being filed; wait for Backlog's answer." } : item)) }],
  log: withLogLines(DAY_PROPOSED_LOG, [dayLogLine("8", "10:42", "filing as a ticket · Answer what came back from the intake review", NAMES_NOTHING)]),
}
const dayProposedAgreed: DayDrawLike = {
  ...dayScene("10:45", dayMorning.blocks, dayMorning.workers, [{ ...TEND_NORTH, line: PROPOSED_LINE, agreedLabel: "agreed 10:45", revision: 2 }]),
  proposals: [{ ...DAY_PROPOSAL, kind: "ticket", line: DAY_PROPOSAL.ticket.title, facts: "goal approved 10:45 · suggested", press: { action: "fileProposalTicket", label: "Create ticket", icon: "plus" }, menu: [{ label: "Dismiss", action: "dismissProposal", danger: true }] }],
  log: withLogLines(DAY_PROPOSED_LOG, [dayLogLine("8", "10:45", `north agreed · Tend · ${PROPOSED_LINE}`, logOpens("north", "project:p-tend"))]),
}
const needingDayWorkers = (rows: readonly DayWorker[]): DayWorker[] => rows.flatMap((row) => [
  ...(row.needsYou && row.sessionId !== undefined ? [row] : []),
  ...needingDayWorkers(row.children),
])
const dayStationsOf = (draw: DayDrawLike): readonly TendBoardStation[] => [
  { ...station("day", "Day", []), draw, ...fixtureView("brian-day") },
  ...s2Stations.map((station) => station.id === "workers" ? { ...station, sessions: [
    ...station.sessions,
    ...needingDayWorkers(draw.workers).map((worker) => s2Session(worker.sessionId!, worker.title, "waiting", {
      ...since(12),
      conversation: { ...conversationGlance("waiting"), question: "Choose the next step for this block", ask: { requestId: `ask-${worker.id}`, kind: "text" } },
    })),
  ] } : station),
]

/* state=prs-lanes; layout=m3prs stands the examples' Pull requests page up
   (the view built by fixture-views.ts from examples/stations/brian/stations/
   prs/tend.view.tsx as `prs`), layout=g4desk the desk of #3075. The draw is
   the one the station publishes since land or hold (2026-09-15): a fix the
   fixer held for Brian's eyes with Push, a review the reviewer held with
   Post, a fixer at work, a push and a posted review on the Landed plate
   with their reasons, a red PR of his, a market ask — the two rails off ·
   on, the read's age. */
const PRS_LANES_NOW = FIXTURE_NOW
type PrGateTone = PrRow["gates"][number]["tone"]
const CI_FACT: Readonly<Record<PrGateTone, string>> = { bad: "✕ failing", ok: "✓ green", warn: "running", none: "running" }
const REVIEW_FACT: Readonly<Record<PrGateTone, string>> = { bad: "waiting for a review", ok: "approved", warn: "waiting for a review", none: "waiting for a review" }
const REBASE_FACT: Readonly<Record<PrGateTone, string>> = { bad: "brian/branch → main · conflict", ok: "brian/branch → main", warn: "brian/branch → main", none: "brian/branch → main" }
const LAND_FACT: Readonly<Record<PrGateTone, string>> = { bad: "auto merge off", ok: "auto merge on", warn: "auto merge off", none: "auto merge off" }
const prGates = (tones: readonly [PrGateTone, PrGateTone, PrGateTone, PrGateTone]): PrRow["gates"] => [
  { id: "ci", tone: tones[0], facts: [CI_FACT[tones[0]]] },
  { id: "review", tone: tones[1], facts: [REVIEW_FACT[tones[1]]] },
  { id: "rebase", tone: tones[2], facts: [REBASE_FACT[tones[2]]] },
  { id: "land", tone: tones[3], facts: [LAND_FACT[tones[3]]] },
]
const prRow = (over: Partial<Omit<PrRow, "decision">> & Pick<PrRow, "number" | "title" | "plate" | "headline">): PrRow => {
  const row: Omit<PrRow, "decision"> = {
  url: `https://github.com/example-org/monorepo/pull/${over.number}`, author: "dev-brian", head: `${over.number}a1b2c3d4e5f6`, branch: `brian/the-${over.number}`, base: "main",
  isMine: true, isDraft: false, isMuted: false, isStopping: false, landing: null, pending: null, waits: [], actionError: null, waitingHours: 3, parent: null, stackedOn: null, alsoAsked: [],
  laterGroup: null, headlineTone: "none", headlineGate: null, press: null, next: null, then: [], gates: prGates(["ok", "none", "ok", "none"]),
  question: null, land: null, draft: null, held: null, reviewOnDesk: null, isReviewPublic: false, session: null, instruction: null, whyNot: { fix: ["nothing owed"], review: ["yours"] },
  ...over,
  }
  return { ...row, decision: decisionOf(row) }
}
/* Each PR's reading as the station's monitor publishes it: the checks read two minutes ago where the PR keeps a conversation, the store's read alone where it keeps none. */
const PRS_READ_AT = PRS_LANES_NOW - 2 * 60_000
const liveRead = (number: number, counts: Omit<PrChecks, "head">, over: Partial<Omit<PrReading, "checks">> = {}): PrReading => ({ checks: { kind: "live", at: PRS_READ_AT, checks: { head: `${number}a1b2c3d4e5f6`, ...counts } }, base: "main", hasConflicts: false, queue: { kind: "none" }, ...over })
const listRead = (over: Partial<Omit<PrReading, "checks">> = {}): PrReading => ({ checks: { kind: "unread" }, base: "main", hasConflicts: false, queue: { kind: "none" }, ...over })
const prSession = (id: string, running: boolean): PrRow["session"] => ({ id, running, checkout: `/clones/${id}`, startedAt: PRS_LANES_NOW - 22 * 60_000, lastActiveAt: PRS_LANES_NOW - 60_000 })
const prsLanesDraw: PrsDrawLike = {
  rows: [
    prRow({ number: 5172, title: "fix(gc): portfolio matter import tolerates empty counsel rows", plate: "needsYou", headline: "Fix ready · held: touches the deadline migration", headlineTone: "warn", press: "push", landing: { by: "fix", stamp: "5172a1b2c3d4e5f6", land: false, why: "touches the deadline migration", heldFor: ["bigger-than-ask"] }, held: { side: "fix", conversation: "fix-5172", heldFor: ["bigger-than-ask"], explains: "5172a1b2c3d4e5f6" }, next: "CI · green on the fix", then: ["Review · waiting for approval"], gates: prGates(["ok", "none", "ok", "none"]), session: prSession("fix-5172", false), waitingHours: 3 }),
    prRow({ number: 5188, title: "refactor(auth): route scopes read the organization role once", author: "alanpog", isMine: false, plate: "needsYou", headline: "Review ready · held: caching the role, as the reviewer asked, would serve a stale role after a change", headlineTone: "warn", press: "post", landing: { by: "review", stamp: "5188a1b2c3d4e5f6", land: false, why: "caching the role, as the reviewer asked, would serve a stale role after a change", heldFor: ["disagree"] }, draft: { kind: "reviewed", head: "5188a1b2c3d4e5f6", summary: "The scope read is right; the reviewer's ask to cache it would hide a stale role.", verdict: "APPROVE", findings: ["`roleOf` is read twice per request — once here, once in the guard."], land: false, heldFor: ["disagree"], why: "caching the role, as the reviewer asked, would serve a stale role after a change" }, held: { side: "review", conversation: "review-5188", heldFor: ["disagree"], explains: "5188a1b2c3d4e5f6" }, session: prSession("review-5188", false), isReviewPublic: true, whyNot: { fix: ["not yours"], review: [] }, waitingHours: 26 }),
    prRow({ number: 5166, title: "feat(pl): bellwether cohort view reads the MDL pipeline snapshot", plate: "needsYou", headline: "conflict with main", headlineTone: "bad", headlineGate: "rebase", press: "fix", next: "Rebase · conflict with main", then: ["Review · waiting for approval"], gates: prGates(["none", "none", "bad", "none"]), whyNot: { fix: [], review: ["yours"] }, waitingHours: 50 }),
    prRow({ number: 5201, title: "feat(ingest): stream CCI fingerprints through the queue", author: "tiago", isMine: false, plate: "needsYou", headline: "asked you", headlineTone: "warn", headlineGate: "review", press: "review", whyNot: { fix: ["not yours"], review: [] }, waitingHours: 31 }),
    prRow({ number: 5185, title: "feat(cci): dedupe processing units by workspace-scoped fingerprint", plate: "working", headline: "fixing", headlineTone: "ok", press: "stop", next: "CI · failing", then: [], gates: prGates(["bad", "none", "ok", "none"]), session: prSession("fix-5185", true), waitingHours: 1 }),
    prRow({ number: 5190, title: "chore(ci): pin bun 1.3.2 in the runner image", plate: "landed", headline: "Pushed · one-line bump, tests green", headlineTone: "ok", landing: { heldFor: [], by: "fix", stamp: "5190a1b2c3d4e5f6", land: true, why: "one-line bump, tests green" }, next: "CI · running", then: ["Review · waiting for approval"], gates: prGates(["warn", "none", "ok", "none"]), session: prSession("fix-5190", false), waitingHours: 0.2 }),
    prRow({ number: 5194, title: "docs(adr): workspace scoping for the GC portfolio", author: "mariana", isMine: false, plate: "landed", headline: "Reviewed · one finding, already addressed on the thread", headlineTone: "ok", landing: { heldFor: [], by: "review", stamp: "5194a1b2c3d4e5f6", land: true, why: "one finding, already addressed on the thread" }, session: prSession("review-5194", false), whyNot: { fix: ["not yours"], review: ["reviewed at this head"] }, waitingHours: 5 }),
    prRow({ number: 5180, title: "feat(devservers): least-privilege sandbox-secret access", plate: "yours", headline: "ready — turn auto merge on", headlineTone: "ok", headlineGate: "land", press: "autoMerge", next: "Merge · ready — turn auto merge on", then: [], gates: prGates(["ok", "ok", "ok", "none"]), waitingHours: 9 }),
    prRow({ number: 5203, title: "chore(ci): split the e2e matrix by product", author: "kaio", isMine: false, plate: "volunteers", headline: "", whyNot: { fix: ["not yours"], review: [] }, waitingHours: 14 }),
    prRow({ number: 5150, title: "fix(pl): bellwether export loses the plaintiff's county", author: "kaio", isMine: false, plate: "later", laterGroup: "with-author", headline: "not asked", whyNot: { fix: ["not yours"], review: ["not asked"] }, waitingHours: 40 }),
  ],
  readings: {
    5172: liveRead(5172, { passed: 24, failing: [], pending: 0, skipped: 1 }),
    5188: liveRead(5188, { passed: 21, failing: [], pending: 19, skipped: 2 }),
    5166: listRead({ hasConflicts: true }),
    5201: listRead(),
    5185: liveRead(5185, { passed: 18, failing: ["unit (bun)", "typecheck"], pending: 0, skipped: 1 }),
    5190: liveRead(5190, { passed: 12, failing: [], pending: 6, skipped: 0 }),
    5194: liveRead(5194, { passed: 22, failing: [], pending: 0, skipped: 2 }),
    5180: listRead({ queue: { kind: "queued", position: 2 } }),
    5203: listRead(),
    5150: listRead(),
  },
  switches: { fixing: "on", reviewing: "on" },
  repository: "example-org/monorepo",
  readAge: 2 * 60_000,
  restingUntil: null,
}
/* state=prs-ready (WC-05): the same page with a PR of Brian's whose
   self-review landed and marked it ready — the row exactly as the prs
   view-model reads it (`ticks.test.ts` "a landed self-review reads Ready on
   the row…"): Landed, `Ready · <verdict> · <why>`, the kept review on its desk. */
const PRS_READY_HEAD = "5212a1b2c3d4e5f6"
const prsReadyDraw: PrsDrawLike = {
  ...prsLanesDraw,
  rows: [
    ...prsLanesDraw.rows,
    prRow({
      number: 5212, title: "feat(workers): the self-review lands before the PR leaves draft", plate: "landed",
      headline: "Ready · Approved · clean and small", headlineTone: "ok",
      landing: { heldFor: [], by: "self-review", stamp: PRS_READY_HEAD, land: true, why: "clean and small", verdict: "APPROVE" },
      next: "Review · waiting for approval", then: [], gates: prGates(["ok", "warn", "ok", "none"]),
      reviewOnDesk: { kind: "reviewed", head: PRS_READY_HEAD, summary: "Small and covered; nothing to change.", verdict: "APPROVE", findings: [], land: true, heldFor: [], why: "clean and small" },
      waitingHours: 0.5,
    }),
  ],
  readings: { ...prsLanesDraw.readings, 5212: listRead() },
}
/* The held review's drawing on its reviewer's board `pr` (held-PR decision desk). */
const heldSectionShapes = (group: string, shapes: readonly BoardShape[]): BoardShape[] => shapes.map((shape) => ({ ...shape, group }))
const heldComparison = applyOpsLocally(undefined, boardTable({
  namespace: "cmp",
  header: ["Case", "Cache the role", "Read it once"],
  rows: [
    [{ text: "role changes mid-session", color: null }, { text: "stale role served", color: "brick" }, { text: "new role read", color: "green" }],
    [{ text: "two reads per request", color: null }, { text: "one read", color: "green" }, { text: "one read", color: "accent" }],
    [{ text: "guard reads roleOf again", color: null }, { text: "open", color: "amber" }, { text: "open", color: "amber" }],
  ],
  widths: "fit",
  destination: { session: "review-5188", board: PR_BOARD },
  board: { revision: 0, shapes: [] },
  origin: { x: 0, y: 380 },
}).patch.ops)!.shapes
const heldReviewBoard: BoardRecord = {
  name: "Pull request #5188",
  revision: 3,
  shapes: [
    ...heldSectionShapes(HELD_SECTION.where, [
      { id: HELD_SECTION.where, kind: "text", x: 0, y: 0, text: "Where it sits · at 5188a1b", bold: true },
      { id: "w-route", kind: "rect", x: 0, y: 30, w: 140, h: 44, text: "route scope" },
      { id: "w-read", kind: "rect", x: 190, y: 30, w: 140, h: 44, text: "scope read", color: "accent" },
      { id: "w-role", kind: "rect", x: 380, y: 30, w: 140, h: 44, text: "roleOf" },
      { id: "w-a1", kind: "arrow", from: "w-route", to: "w-read" },
      { id: "w-a2", kind: "arrow", from: "w-read", to: "w-role" },
    ]),
    ...heldSectionShapes(HELD_SECTION.changed, [
      { id: HELD_SECTION.changed, kind: "text", x: 0, y: 140, text: "What changed", bold: true },
      { id: "c-before", kind: "rect", x: 0, y: 170, w: 240, h: 60, text: "before: each guard reads the role" },
      { id: "c-after", kind: "rect", x: 280, y: 170, w: 240, h: 60, text: "after: the scope reads it once", color: "accent" },
      { id: "c-a1", kind: "arrow", from: "c-before", to: "c-after" },
    ]),
    ...heldSectionShapes(HELD_SECTION.comparison, [
      { id: HELD_SECTION.comparison, kind: "text", x: 0, y: 350, text: "The comparison", bold: true },
      ...heldComparison,
    ]),
    ...heldSectionShapes(HELD_SECTION.why, [
      { id: HELD_SECTION.why, kind: "text", x: 0, y: 560, text: "Why it did not land", bold: true },
      { id: "y-disagree", kind: "rect", x: 0, y: 590, w: 250, h: 60, text: "disagrees with the ask", color: "amber" },
      { id: "y-fact", kind: "rect", x: 290, y: 590, w: 300, h: 60, text: "caching the role would serve a stale role after a change" },
      { id: "y-a1", kind: "arrow", from: "y-disagree", to: "y-fact" },
    ]),
  ],
}
const heldReviewer = s2Session("review-5188", "review lane · #5188", "idle", since(26 * 60))
const prsLanesStations: readonly TendBoardStation[] = s2Stations.map((held) =>
  held.id === "prs"
    ? {
        ...held,
        sessions: [
          s2Session("fix-5185", "fix lane · #5185", "running", since(22)),
          s2Session("fix-5172", "fix lane · #5172", "idle", since(3 * 60)),
          { ...heldReviewer, conversation: { ...heldReviewer.conversation!, boards: { [PR_BOARD]: heldReviewBoard } } },
        ],
        draw: prsLanesDraw,
      }
    : held,
)

/* DK-12: the same desk, with cards on its board that the desk CAN open and
   one it cannot. The Worker is on `local`; the third card names `laptop`,
   which is a fair thing for an agent to point at — a file on the box it was
   working from — and the desk draws it as something that will not open
   rather than letting it fail under the hand. */
/* The desk as the person left it: all three regions standing, the board
   with the biggest share so its cards are in the frame, `focus.ts` open —
   the daemon's opaque bytes, read by nothing here. */
const CARD_EXTRACT_DESK =
  '{"v":1,"opened":["files","board","chat"],"sizes":{"files":4,"board":6,"chat":3},"tucked":[],"file":"apps/dashboard/lib/notification-center/focus.ts"}'
const cardDeskStation: TendBoardStation = {
  ...brianWorkersStation,
  sessions: brianWorkersStation.sessions.map((session) =>
    session.id !== "w-extract" || session.conversation === undefined
      ? session
      : {
          ...session,
          desk: CARD_EXTRACT_DESK,
          conversation: {
            ...session.conversation,
            boards: {
              ...(session.conversation.boards ?? {}),
              proof: {
                revision: 4,
                name: "diagram-proof",
                shapes: [
                  {
                    id: "here1",
                    kind: "file",
                    x: 40,
                    y: 40,
                    w: 250,
                    h: 72,
                    source: { machine: session.machine, root: WORKERS_DESK_ROOT.name, path: "apps/dashboard/lib/notification-center/focus.ts" },
                    range: { from: 127, to: 130 },
                  },
                  {
                    id: "here2",
                    kind: "file",
                    x: 330,
                    y: 56,
                    w: 190,
                    h: 40,
                    source: { machine: session.machine, root: WORKERS_DESK_ROOT.name, path: "apps/dashboard/lib/notification-center/prefetch.ts" },
                  },
                  {
                    id: "away1",
                    kind: "file",
                    x: 560,
                    y: 40,
                    w: 250,
                    h: 72,
                    source: { machine: "laptop", root: "dashboard", path: "lib/notification-center/gc-case.ts" },
                    range: { from: 40, to: 52 },
                  },
                ],
              },
            },
          },
        },
  ),
}
const s2CardDeskStations: readonly TendBoardStation[] = [cardDeskStation, ...s2Stations.slice(1)]

/* The same board with a card that names the Worker's own machine and a path that is not
   on disk yet (DK-12's "after the file arrives"): `gc-case.ts` beside the
   two cards that open. The desk writes it off on a press — dashed, "not on
   disk" — and gets it back when the tree moves under it. */
const ARRIVING_PATH = "apps/dashboard/lib/notification-center/gc-case.ts"
const ARRIVING_TS = [
  "import type { NotificationIntent, WorkspaceRouteId } from './focus'",
  "import { resolveWorkspaceRouteId } from './focus'",
  "",
  "/** A GC case as the notification center points at it: one route, one",
  " *  thread, and the moment the case was last touched by anyone. */",
  "export interface GcCase {",
  "  readonly id: string",
  "  readonly routeId: WorkspaceRouteId",
  "  readonly threadId: string",
  "  readonly touchedAt: number",
  "}",
  "",
  "export interface GcCaseIndex {",
  "  readonly cases: readonly GcCase[]",
  "  readonly builtAt: number",
  "}",
  "",
  "const CASE_ROUTE = /^\\/cases\\/([a-z0-9-]+)$/i",
  "",
  "export function caseIdOf(href: string): string | null {",
  "  const match = CASE_ROUTE.exec(new URL(href, 'https://dashboard.local').pathname)",
  "  return match === null ? null : match[1]!",
  "}",
  "",
  "export function findCase(index: GcCaseIndex, intent: NotificationIntent): GcCase | null {",
  "  const id = caseIdOf(intent.href)",
  "  if (id === null) return null",
  "  return index.cases.find((held) => held.id === id) ?? null",
  "}",
  "",
  "export function routeOf(gcCase: GcCase): WorkspaceRouteId | null {",
  "  return resolveWorkspaceRouteId(`/cases/${gcCase.id}`) ?? gcCase.routeId",
  "}",
  "",
  "/** Which case the focus should land on when a deep link names one that",
  " *  the index no longer holds: the case touched most recently on the same",
  " *  route, or none — never a guess across routes. */",
  "export function fallbackCase(index: GcCaseIndex, intent: NotificationIntent): GcCase | null {",
  "  const wanted = resolveWorkspaceRouteId(intent.href)",
  "  if (wanted === null) return null",
  "  let best: GcCase | null = null",
  "  for (const held of index.cases) {",
  "    if (held.routeId !== wanted) continue",
  "    if (best === null || held.touchedAt > best.touchedAt) best = held",
  "  }",
  "  return best",
  "}",
  "",
  "/** True while the index is young enough to answer a deep link without a",
  " *  round trip; a stale index is rebuilt before the focus moves. */",
  "export function isCaseIndexFresh(index: GcCaseIndex, now: number = Date.now(), maxAgeMs = 30_000): boolean {",
  "  return now - index.builtAt <= maxAgeMs",
  "}",
  "",
].join("\n")
const arrivalDeskStation: TendBoardStation = {
  ...cardDeskStation,
  sessions: cardDeskStation.sessions.map((session) => {
    const proof = session.conversation?.boards?.proof
    if (session.id !== "w-extract" || session.conversation === undefined || proof === undefined) return session
    return {
      ...session,
      conversation: {
        ...session.conversation,
        boards: {
          ...session.conversation.boards,
          proof: {
            ...proof,
            shapes: [
              ...proof.shapes.filter((shape) => shape.id !== "away1"),
              {
                id: "gone1",
                kind: "file",
                x: 560,
                y: 40,
                w: 250,
                h: 72,
                source: { machine: session.machine, root: WORKERS_DESK_ROOT.name, path: ARRIVING_PATH },
                range: { from: 40, to: 52 },
              },
            ],
          },
        },
      },
    }
  }),
}
const s2ArrivalDeskStations: readonly TendBoardStation[] = [arrivalDeskStation, ...s2Stations.slice(1)]

/** How long the written-off card stands before the tree moves under it:
 *  long enough for the camera, shorter than two of the desk's polls. */
export const ARRIVAL_AFTER_MS = 2500
/** The Worker desk's dispatcher with a tree that moves under it. Git answers
 *  with the drawn tree as it stands until a read of `gc-case.ts` has failed
 *  — the press that writes the card off — and from its first answer
 *  `ARRIVAL_AFTER_MS` later the branch has changed and the file is on disk:
 *  the checkout an agent made in its own shell, seen by the desk's poll.
 *  Keyed on the press rather than on a count, so the camera's sequence
 *  cannot race the poll, and the card stands written off for the frame. */
export const arrivingFilesDispatcher = (
  owner: { readonly stationId: string; readonly root: { readonly name: string; readonly label: string } },
  now: () => number = Date.now,
) => {
  const before = filesDispatcher(owner)
  let missedAt: number | null = null
  let arrived = false
  const file = { text: ARRIVING_TS, generation: 0 }
  return async (stationId: string, action: string, input: object): Promise<object> => {
    const named = input as Record<string, unknown>
    const path = typeof named.path === "string" ? named.path : ""
    const folder = ARRIVING_PATH.slice(0, ARRIVING_PATH.lastIndexOf("/"))
    const arriving = stationId === owner.stationId && named.root === owner.root.name && path === ARRIVING_PATH
    switch (action) {
      case "filesStatus": {
        if (missedAt !== null && now() - missedAt >= ARRIVAL_AFTER_MS) arrived = true
        const answer = (await before(stationId, action, input)) as { branch: string; changes: readonly object[]; fingerprint: string }
        return arrived
          ? { ...answer, branch: "brian/gc-case-focus", changes: [...answer.changes, { path: ARRIVING_PATH, kind: "added", staged: true }], fingerprint: "harness-desk-2" }
          : answer
      }
      case "filesRead":
        if (arriving && arrived) return { revision: deskRevision(file.text, file.generation), text: file.text }
        if (arriving) {
          /* Refused the way the machine refuses it, which is what the desk
             reads "not on disk" from. */
          missedAt ??= now()
          throw new Error(`ENOENT: no such file or directory, open '/Users/brian/dev/monorepo/${ARRIVING_PATH}'`)
        }
        return before(stationId, action, input)
      case "filesList": {
        const answer = (await before(stationId, action, input)) as { entries: FilesListEntry[] }
        return arrived && path === folder
          ? { ...answer, entries: [...answer.entries, { name: ARRIVING_PATH.slice(folder.length + 1), kind: "file", bytes: new TextEncoder().encode(file.text).length }] }
          : answer
      }
      case "filesIndex": {
        const answer = (await before(stationId, action, input)) as { paths: string[] }
        return arrived ? { ...answer, paths: [...answer.paths, ARRIVING_PATH].sort() } : answer
      }
      default:
        return before(stationId, action, input)
    }
  }
}
/* The same world with the Extract Worker's desk already written down
   (DK-08): the daemon's opaque bytes on the session record, exactly as
   `sessions.desk` would have left them. The harness holds the string and
   knows nothing about it — reading a field of it here would be the fixture
   doing what core must not. A renderer opened cold on this state stands the
   desk back up: a file region beside the conversation with the board on the
   rail, and the file it held open. */
const REMEMBERED_EXTRACT_DESK =
  '{"v":1,"opened":["files","board","chat"],"sizes":{"files":6,"board":4,"chat":3},"tucked":["board"],"file":"apps/dashboard/lib/notification-center/focus.ts"}'
const rememberedWorkersStation: TendBoardStation = {
  ...brianWorkersStation,
  sessions: brianWorkersStation.sessions.map((session) =>
    session.id === "w-extract" ? { ...session, desk: REMEMBERED_EXTRACT_DESK } : session,
  ),
}
const s2RememberedDeskStations: readonly TendBoardStation[] = [rememberedWorkersStation, ...s2Stations.slice(1)]
/* And the same desk left on a region this build does not have — a terminal,
   which the `+` menu still only names. The desk opens on what it can and
   prints what it dropped above the row rather than failing whole (DK-08). */
const LOST_EXTRACT_DESK =
  '{"v":1,"opened":["files","terminal","chat"],"sizes":{"files":6,"terminal":4,"chat":3},"tucked":[],"file":"apps/dashboard/lib/notification-center/focus.ts"}'
const lostWorkersStation: TendBoardStation = {
  ...brianWorkersStation,
  sessions: brianWorkersStation.sessions.map((session) =>
    session.id === "w-extract" ? { ...session, desk: LOST_EXTRACT_DESK } : session,
  ),
}
const s2LostDeskStations: readonly TendBoardStation[] = [lostWorkersStation, ...s2Stations.slice(1)]
/* state=workers-mixed; layout=g6intake: the same page with one row under
   each of By state's plates (WK-01) — the ask (Needs you), the run
   (Working), the settled lanes the assistant closed (Done), and two lanes
   nobody has spoken to for a week (Idle): `since` slides every clock to
   within three minutes, so these two are slid back past IDLE_DAYS. */
const daysAgo = (days: number): string => new Date(Date.now() - days * 86_400_000).toISOString()
const IDLE_SLID: Readonly<Record<string, number>> = { "w-invest": 8, "w-demo": 6 }
const mixedWorkersStation: TendBoardStation = {
  ...brianWorkersStation,
  sessions: brianWorkersStation.sessions.map((session) => ({
    ...session,
    ...(session.id in IDLE_SLID ? { createdAt: daysAgo(IDLE_SLID[session.id]! + 1), lastActiveAt: daysAgo(IDLE_SLID[session.id]!) } : {}),
  })),
}
const s2MixedWorkersStations: readonly TendBoardStation[] = [mixedWorkersStation, ...s2Stations.slice(1)]
/* Every shape a machine pin takes at once — held here, held away and agreed
   on, held away while the definition says otherwise — and every reach: two
   stations on a machine that has dropped, one of them still running work
   and one of them not. */
const unreachableFrame = (machineId: string): TendBoardStation["frame"] => ({
  kind: "reconnecting",
  detail: `The machine "${machineId}" is unreachable.`,
})

const machineStations: readonly TendBoardStation[] = [
  ...populatedStations,
  /* Out of reach, work still standing on it: a full column, and the pin
     dimmed. */
  station(
    "builders",
    "Builders",
    [
      session("sess-b1", "TICKET-131 · sidecar bundle"),
      session("sess-b2", "TICKET-129 · flake pin", false),
    ],
    unreachableFrame("dev-cloud"),
  ),
  /* Out of reach with nothing running: stubs. Before this each of them
     spent a whole column printing the same unreachable sentence. */
  station(
    "toolwrights",
    "Toolwrights",
    [session("sess-t1", "Yesterday's shell", false)],
    unreachableFrame("dev-cloud"),
  ),
  station("pr-medics", "PR Medics", [], unreachableFrame("dev-cloud")),
  station("reviewers", "Reviewers", [], unreachableFrame("dev-cloud")),
]

const machinePins: readonly TendBoardMachinePin[] = [
  { stationId: "pr-babysitters", pinned: "local", declared: "local" },
  { stationId: "workers", pinned: "dev-brian", declared: "dev-brian" },
  { stationId: "planner", pinned: "dev-brian", declared: "local" },
  { stationId: "builders", pinned: "dev-cloud", declared: "dev-cloud" },
  { stationId: "toolwrights", pinned: "dev-cloud", declared: "dev-cloud" },
  { stationId: "pr-medics", pinned: "dev-cloud", declared: "local" },
  { stationId: "reviewers", pinned: "dev-cloud", declared: "dev-cloud" },
]

const unavailable = (
  appearance: TendSettings["appearance"],
  snapshot?: TendClientState["snapshot"],
): TendClientState => ({
  status: "unavailable",
  issue: {
    code: "daemon-unavailable",
    message: "Tend lost its local service connection. Retry to reconnect.",
  },
  settings: settings(appearance),
  ...(snapshot === undefined ? {} : { snapshot }),
})

/* UX-09 (TDA-01): the Workers page whose view failed one of the three ways
   a view can — the bundle did not load, it loaded but is not a component,
   it crashed drawing — over the sessions the station still holds. Which
   one is the fake client's answer for the failing href (`failingViewBundle`);
   the other pages keep their built views. */
export type ViewFailureFixture = "fetch" | "module" | "crash"
const failingViewHref = (kind: ViewFailureFixture): string => `/fixture-views/workers-failing-${kind}.js`
const failedViewStations = (kind: ViewFailureFixture): readonly TendBoardStation[] =>
  s2Stations.map((entry) =>
    entry.id === "workers"
      ? { ...entry, view: { href: failingViewHref(kind), fingerprint: `fixture-workers-failing-${kind}` } }
      : entry,
  )
const viewFailureStations: Readonly<Record<ViewFailureFixture, readonly TendBoardStation[]>> = {
  fetch: failedViewStations("fetch"),
  module: failedViewStations("module"),
  crash: failedViewStations("crash"),
}
export const failingViewBundle =
  (kind: ViewFailureFixture) =>
  (href: string): Promise<string> => {
    if (href !== failingViewHref(kind)) return fetchFixtureView(href)
    switch (kind) {
      case "fetch":
        return Promise.reject(
          new Error("The Tend daemon no longer serves this view bundle. The board catches up on its next snapshot."),
        )
      case "module":
        return Promise.resolve("export default 42")
      case "crash":
        /* The Workers draw has no `stacks`: the same sentence the audit's
           screenshot printed, from a real read of undefined. */
        return Promise.resolve(
          [
            `const runtime = globalThis[globalThis.Symbol.for("tend.view.react")]`,
            `export default (props) => runtime.createElement("p", null, props.draw.stacks.length)`,
          ].join("\n"),
        )
    }
  }

/* UX-09-4: the recovery cases, each a Workers page whose failure the
   harness presses through (`ui=press:<verb>`, visual.tsx) — the fetch
   that fails once and lands on Retry; the crash that crashes again on
   Retry, honestly counted; the bundle that is not a component until the
   authored fix waiting as the pending version is reloaded in; and the
   crash the daemon goes away behind. */
export type ViewRecoveryFixture = "fetch-retried" | "crash-again" | "reload-fixed"
const recoveringViewHref = (kind: ViewRecoveryFixture): string => `/fixture-views/workers-recovering-${kind}.js`
const recoveringViewStations = (kind: ViewRecoveryFixture): readonly TendBoardStation[] =>
  s2Stations.map((entry) =>
    entry.id === "workers"
      ? {
          ...entry,
          view: { href: recoveringViewHref(kind), fingerprint: `fixture-workers-recovering-${kind}` },
          /* The authored fix, built and waiting: what the Reload takes. */
          ...(kind === "reload-fixed" ? { pendingVersion: { fingerprint: "fixture-workers" } } : {}),
        }
      : entry,
  )
const viewRecoveryStations: Readonly<Record<ViewRecoveryFixture, readonly TendBoardStation[]>> = {
  "fetch-retried": recoveringViewStations("fetch-retried"),
  "crash-again": recoveringViewStations("crash-again"),
  "reload-fixed": recoveringViewStations("reload-fixed"),
}
export const recoveringViewBundle = (kind: ViewRecoveryFixture): ((href: string) => Promise<string>) => {
  let fetches = 0
  return (href) => {
    if (href !== recoveringViewHref(kind)) return fetchFixtureView(href)
    switch (kind) {
      case "fetch-retried":
        /* The first fetch refuses; the person's Retry lands the built view. */
        fetches += 1
        return fetches === 1
          ? Promise.reject(new Error("The Tend daemon answered 503 for this view bundle. Retry when it is back."))
          : fetchFixtureView("/fixture-views/workers.js")
      case "crash-again":
        /* Every draw crashes on the same missing `stacks`; the sentence
           counts the draws so a Retry that crashes again says so. React
           replays a throwing render once, synchronously in the same task
           — one draw, so the count moves once per task. */
        return Promise.resolve(
          [
            `const runtime = globalThis[globalThis.Symbol.for("tend.view.react")]`,
            `const draws = { count: 0, counting: false }`,
            `export default (props) => {`,
            `  if (!draws.counting) {`,
            `    draws.count += 1`,
            `    draws.counting = true`,
            `    queueMicrotask(() => { draws.counting = false })`,
            `  }`,
            `  try {`,
            `    return runtime.createElement("p", null, props.draw.stacks.length)`,
            `  } catch (error) {`,
            "    throw new Error(`draw ${draws.count}: ${error instanceof Error ? error.message : String(error)}`)",
            `  }`,
            `}`,
          ].join("\n"),
        )
      case "reload-fixed":
        return Promise.resolve("export default 42")
    }
  }
}
/** The daemon's reload of a Workers view: the pending version lands as
 *  `view` — published as the snapshot the real daemon would send, then the
 *  receipt the shell waits on. */
const reloadWorkersViewTo =
  (view: NonNullable<TendBoardStation["view"]>): NonNullable<FakeTendClientOptions["reloadStation"]> =>
  async (stationId, expectedFingerprint) => {
    const client = wiredClient
    const state = client?.getState()
    if (client === undefined || state === undefined || state.status !== "ready" || state.snapshot === undefined) {
      throw new Error("Tend is disconnected.")
    }
    await new Promise((resolve) => setTimeout(resolve, 300))
    client.publish({
      ...state,
      snapshot: {
        ...state.snapshot,
        revision: state.snapshot.revision + 1,
        stations: state.snapshot.stations.map((entry) =>
          entry.id === stationId ? { ...entry, view, pendingVersion: null } : entry,
        ),
      },
    })
    return { fingerprint: expectedFingerprint, revision: state.snapshot.revision + 1 }
  }
/** `view-reload-fixed`: the reload lands the built Workers view. */
const reloadFixedWorkersView = reloadWorkersViewTo(fixtureView("workers").view)

/* UX-09-5: the retained last-good case. The Workers view is built and
   standing, a newer version waits (`pendingVersion`), and the person's
   Reload station (`ui=menu:Reload station`) publishes the new fingerprint —
   the reload signal — whose bundle then never crosses the bridge. The
   region stands as it last stood: the built view whole, inert under the
   shell's reload, never a blank or the default interior, until the
   replacement lands (RegionView.test "an old pair keeps running…"). */
export const HELD_WORKERS_VIEW: NonNullable<TendBoardStation["view"]> = {
  href: "/fixture-views/workers-held.js",
  fingerprint: "fixture-workers-held",
}
const lastGoodViewStations: readonly TendBoardStation[] = s2Stations.map((entry) =>
  entry.id === "workers"
    ? { ...entry, ...fixtureView("workers"), pendingVersion: { fingerprint: HELD_WORKERS_VIEW.fingerprint } }
    : entry,
)
export const lastGoodViewBundle = (href: string): Promise<string> =>
  href === HELD_WORKERS_VIEW.href ? new Promise<string>(() => {}) : fetchFixtureView(href)
/** `view-last-good`: the reload publishes the held version, never served. */
const reloadHeldWorkersView = reloadWorkersViewTo(HELD_WORKERS_VIEW)

/* SDK-08: a station two requests wait for, and the rows its list reads.
   The kinds are the senders' own words and the bodies raw JSON — the page
   prints both and decodes neither. */
const requestStations: readonly TendBoardStation[] = populatedStations.map((station) =>
  station.id === "workers"
    ? { ...station, requests: { waiting: 2, asked: 1 } }
    : station.id === "pr-babysitters"
      ? { ...station, requests: { waiting: 0, asked: 1 } }
      : station,
)

const REQUESTS_OPENED = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString()

/* Refuse by hand mutates the fixture's rows (the harness's daemon), so the
   page's re-read after the settle shows the row refused by you. */
const requestRowsFixture: TendStationRequest[] = [
  {
    id: "req_1f0c",
    from: { kind: "station", stationId: "pr-babysitters" },
    to: "workers",
    kind: "delegate",
    input: { role: "frontline", goal: "Fix the flaky focus-ring test on PR #16", workspace: { mode: "isolated", repository: "acme/monorepo", branch: "fix/focus-ring" } },
    openedAt: REQUESTS_OPENED(14),
    outcome: { state: "pending" },
  },
  {
    id: "req_9a41",
    from: { kind: "user" },
    to: "workers",
    kind: "note",
    input: "Please keep TICKET-118 on the same machine.",
    openedAt: REQUESTS_OPENED(6),
    outcome: { state: "pending" },
  },
  {
    id: "req_77d2",
    from: { kind: "station", stationId: "workers" },
    to: "pr-babysitters",
    kind: "babysit",
    input: { pr: 16, sessionId: "sess-w2" },
    openedAt: REQUESTS_OPENED(125),
    outcome: { state: "settled", result: { sessionId: "sess-w2" }, at: REQUESTS_OPENED(118) },
  },
]

const visualStates: Readonly<Record<string, TendClientState>> = {
  requests: ready(requestStations),
  "requests-dark": ready(requestStations, "dark"),
  empty: ready([]),
  "empty-dark": ready([], "dark"),
  populated: ready(populatedStations),
  "populated-dark": ready(populatedStations, "dark"),
  pending: ready(pendingStations),
  "pending-dark": ready(pendingStations, "dark"),
  frames: ready(framedStations),
  "frames-dark": ready(framedStations, "dark"),
  cards: ready(cardStations),
  "cards-dark": ready(cardStations, "dark"),
  mail: ready(mailStations),
  "mail-dark": ready(mailStations, "dark"),
  dense: ready(denseStations),
  "dense-dark": ready(denseStations, "dark"),
  whiteboard: ready(whiteboardStations),
  "whiteboard-dark": ready(whiteboardStations, "dark"),
  ends: ready(endsStations("desktop")),
  "ends-dark": ready(endsStations("desktop"), "dark"),
  "ends-phone": ready(endsStations("phone")),
  "ends-phone-dark": ready(endsStations("phone"), "dark"),
  "chat-queued": ready(queuedStations),
  "chat-queued-dark": ready(queuedStations, "dark"),
  "chat-compacted": ready(compactedStations),
  "chat-compacted-dark": ready(compactedStations, "dark"),
  machines: ready(machineStations, "light", machinePins),
  "machines-dark": ready(machineStations, "dark", machinePins),
  /* The Archive drawer's world: live conversations let it read closed
     boards while the other entries come from the fixture's client ports. */
  archived: ready(whiteboardStations),
  "archived-dark": ready(whiteboardStations, "dark"),
  connecting: { status: "connecting" },
  "build-skew": {
    status: "unavailable",
    issue: LOCAL_BUILD_SKEW_ISSUE,
    settings: settings("light"),
  },
  "build-skew-dark": {
    status: "unavailable",
    issue: LOCAL_BUILD_SKEW_ISSUE,
    settings: settings("dark"),
  },
  error: unavailable("light"),
  "error-dark": unavailable("dark"),
  /* The board survives an outage: the last snapshot stands behind the
     banner. */
  stale: unavailable("light", { revision: 7, stations: populatedStations }),
  /* The Stage 2 design-system sheet (kit/KitSheet.tsx): visual.tsx renders
     the sheet itself for these two names — the empty world is only so the
     harness lists them and their twin holds. */
  kit: ready([]),
  "kit-dark": ready([], "dark"),
  /* The Stage 2 shell (page 1): `layout=s2main` / `s2stations`, `ui=…`. */
  "smart-search": ready([{ ...s2Stations[1]!, draw: s2PrsBoard }]),
  "smart-search-dark": ready([{ ...s2Stations[1]!, draw: s2PrsBoard }], "dark"),
  /* PR-01 / PR-04: the market by obligation, all five plates populated, the
     switches off in the strip with the queue waiting on them; `layout=single`. */
  "prs-market": ready([{ ...s2Stations[1]!, draw: s2MarketBoard }], "light", s2Pins),
  "prs-market-dark": ready([{ ...s2Stations[1]!, draw: s2MarketBoard }], "dark", s2Pins),
  /* PR-05 / PR-06: #3075's desk with its Next line, toned marks and kept
     report; `layout=g4desk`. */
  "prs-desk": ready(s2DeskStations, "light", s2Pins),
  "prs-desk-dark": ready(s2DeskStations, "dark", s2Pins),
  /* Ruling 22: a market PR's desk — the obligation card, the read-only
     ledger, the size line; `layout=g4desk3473`. */
  "prs-desk-3473": ready([{ ...s2Stations[1]!, draw: s2MarketDeskBoard }], "light", s2Pins),
  shell: ready(s2Stations, "light", s2Pins),
  "shell-dark": ready(s2Stations, "dark", s2Pins),
  /* PR #289: the review board with a draft, a replied and a resolved
     comment (`layout=s2board`, `t1session`, `m5sheet`); `-fresh` holds no
     comment yet, for the flow from the first draft to the agent's reply. */
  "html-comments": ready(htmlCommentsStations(HTML_COMMENTS_SEEDED), "light", s2Pins),
  "html-comments-dark": ready(htmlCommentsStations(HTML_COMMENTS_SEEDED), "dark", s2Pins),
  "html-comments-fresh": ready(htmlCommentsStations([]), "light", s2Pins),
  "html-comments-fresh-dark": ready(htmlCommentsStations([]), "dark", s2Pins),
  /* The Shipped stations plate (`layout=g3stations`, the Configure sheet
     `g3configure`): the shell's board with the settings tab open on
     Stations, the fixture's native `workers` with a settings schema and the
     written `notes` the daemon refused. */
  stations: ready(stationsBoard, "light", s2Pins),
  agents: ready(stationsBoard, "light", s2Pins),
  "stations-dark": ready(stationsBoard, "dark", s2Pins),
  /* Page 1 Subagents: `layout=s2subagents`. */
  "shell-subagents": ready(s2SubagentStations, "light", s2Pins),
  "shell-subagents-dark": ready(s2SubagentStations, "dark", s2Pins),
  /* TDA-14: `layout=s2board` (the sheet's gone card beside the chat's) and
     `layout=m4session` / `m5sheet` on the phone. */
  "gone-links": ready(goneLinkStations, "light", s2Pins),
  "gone-links-dark": ready(goneLinkStations, "dark", s2Pins),
  /* Session-owned stations under the Extract Worker (`layout=s2board`). */
  "owned-stations": ready(ownedStations, "light", s2Pins),
  "owned-stations-dark": ready(ownedStations, "dark", s2Pins),
  /* The workflow on the orchestrator's board (`layout=w1workflow`). */
  "workflow-board": ready(workflowBoardStations(), "light", s2Pins),
  "workflow-board-dark": ready(workflowBoardStations(), "dark", s2Pins),
  /* WB-04: `layout=s2board` (the pinned file range beside the first box)
     and `layout=m5sheet` on the phone. */
  "evidence-cards": ready(evidenceCardStations, "light", s2Pins),
  "evidence-cards-dark": ready(evidenceCardStations, "dark", s2Pins),
  /* Page 5 G7 / G8: `layout=s2term`. */
  "shell-terminal": ready(s2TerminalStations, "light", s2Pins),
  "shell-terminal-dark": ready(s2TerminalStations, "dark", s2Pins),
  "shell-terminal-lost": ready(s2TerminalStations, "light", s2Pins),
  "shell-empty": ready([]),
  "shell-empty-dark": ready([], "dark"),
  /* Page 1 Board with the agent's hand on the diamond (h4 presence). */
  "shell-presence": ready(s2PresenceStations, "light", s2Pins),
  "shell-presence-dark": ready(s2PresenceStations, "dark", s2Pins),
  /* UX-09: `layout=single` (desktop) / `layout=g6intake` (phone) open the
     Workers page wearing each failure in its header's state slot. */
  "view-fetch-failed": ready(viewFailureStations.fetch, "light", s2Pins),
  "view-fetch-failed-dark": ready(viewFailureStations.fetch, "dark", s2Pins),
  "view-invalid": ready(viewFailureStations.module, "light", s2Pins),
  "view-invalid-dark": ready(viewFailureStations.module, "dark", s2Pins),
  "view-crashed": ready(viewFailureStations.crash, "light", s2Pins),
  "view-crashed-dark": ready(viewFailureStations.crash, "dark", s2Pins),
  "view-fetch-retried": ready(viewRecoveryStations["fetch-retried"], "light", s2Pins),
  "view-fetch-retried-dark": ready(viewRecoveryStations["fetch-retried"], "dark", s2Pins),
  "view-crashed-again": ready(viewRecoveryStations["crash-again"], "light", s2Pins),
  "view-crashed-again-dark": ready(viewRecoveryStations["crash-again"], "dark", s2Pins),
  "view-reload-fixed": ready(viewRecoveryStations["reload-fixed"], "light", s2Pins),
  "view-reload-fixed-dark": ready(viewRecoveryStations["reload-fixed"], "dark", s2Pins),
  /* The daemon went away behind a crashed view: the shell's one banner
     over the last board, the page's slot as it stood (D-17). */
  "view-crashed-daemon-lost": unavailable("light", ready(viewFailureStations.crash, "light", s2Pins).snapshot),
  "view-crashed-daemon-lost-dark": unavailable("dark", ready(viewFailureStations.crash, "dark", s2Pins).snapshot),
  /* The built Workers view with a newer version waiting; `ui=menu:Reload
     station` reloads it and the replacement never lands, so the last-good
     view stands whole (UX-09-5). */
  "view-last-good": ready(lastGoodViewStations, "light", s2Pins),
  "view-last-good-dark": ready(lastGoodViewStations, "dark", s2Pins),
  /* Pairing on Workers: Brian's Workers desk for the Extract Worker
     (`layout=x1workers`), its page under `s2stations` and the rest. */
  "desk-workers": ready(s2WorkersDeskStations, "light", s2Pins),
  "desk-cards": ready(s2CardDeskStations, "light", s2Pins),
  "desk-cards-dark": ready(s2CardDeskStations, "dark", s2Pins),
  /* The board after the file arrives (DK-12): a card written off on a press
     comes back when the desk's poll sees the tree move. */
  "desk-cards-arrival": ready(s2ArrivalDeskStations, "light", s2Pins),
  "desk-workers-dark": ready(s2WorkersDeskStations, "dark", s2Pins),
  /* The same Worker, reopened from a fresh renderer: nothing but the
     daemon's bytes stands this desk up (DK-08). */
  "desk-workers-remembered": ready(s2RememberedDeskStations, "light", s2Pins),
  "desk-workers-remembered-dark": ready(s2RememberedDeskStations, "dark", s2Pins),
  /* A remembered desk this one cannot stand up whole: it opens on the rest
     and says what it dropped. */
  "desk-workers-dropped": ready(s2LostDeskStations, "light", s2Pins),
  "desk-workers-dropped-dark": ready(s2LostDeskStations, "dark", s2Pins),
  /* The Workers page before it can delegate (`layout=g6intake`, the page's
     own layout): no repository configured, so the station's setup surface
     and its lead photograph above the roster. */
  "workers-setup": ready(s2WorkersDeskStations, "light", s2Pins),
  "workers-setup-dark": ready(s2WorkersDeskStations, "dark", s2Pins),
  /* Brian's Workers page with a row under each By-state plate (WK-01):
     `layout=g6intake` stands the page up. */
  "workers-mixed": ready(s2MixedWorkersStations, "light", s2Pins),
  "workers-mixed-dark": ready(s2MixedWorkersStations, "dark", s2Pins),
  /* Brian's Backlog page (`layout=b1backlog`) and the desk of THE-4335 (`layout=b2ticket`). */
  backlog: ready(backlogStations, "light", s2Pins),
  "backlog-dark": ready(backlogStations, "dark", s2Pins),
  /* Brian's Day page (`layout=d1day`): the morning, two norths side by side, the crowded lane, noon, the afternoon, three cuts by hand, the first run. */
  day: ready(dayStationsOf(dayMorning), "light", s2Pins),
  "day-dark": ready(dayStationsOf(dayMorning), "dark", s2Pins),
  "day-norths": ready(dayStationsOf(dayNorths), "light", s2Pins),
  "day-norths-dark": ready(dayStationsOf(dayNorths), "dark", s2Pins),
  "day-crowded": ready(dayStationsOf(dayCrowded), "light", s2Pins),
  "day-noon": ready(dayStationsOf(dayNoon), "light", s2Pins),
  "day-afk": ready(dayStationsOf(dayAfk), "light", s2Pins),
  "day-catch-up": ready(dayStationsOf(dayCatchUp), "light", s2Pins),
  "day-catch-up-dark": ready(dayStationsOf(dayCatchUp), "dark", s2Pins),
  "day-needs": ready(dayStationsOf(dayNeeds), "light", s2Pins),
  "day-needs-dark": ready(dayStationsOf(dayNeeds), "dark", s2Pins),
  "day-refinement": ready(dayStationsOf(dayRefinement), "light", s2Pins),
  "day-refinement-dark": ready(dayStationsOf(dayRefinement), "dark", s2Pins),
  "day-reach": ready(dayStationsOf(dayReach), "light", s2Pins),
  "day-reach-dark": ready(dayStationsOf(dayReach), "dark", s2Pins),
  "day-meetings": ready(dayStationsOf(dayMeetings), "light", s2Pins),
  "day-today": ready(dayStationsOf(dayToday), "light", s2Pins),
  "day-today-dark": ready(dayStationsOf(dayToday), "dark", s2Pins),
  "day-meetings-dark": ready(dayStationsOf(dayMeetings), "dark", s2Pins),
  "day-friction": ready(dayStationsOf(dayFriction), "light", s2Pins),
  "day-friction-dark": ready(dayStationsOf(dayFriction), "dark", s2Pins),
  /* DAY-06: the Retrospective's page (`layout=r1retro`) on a run Day asked on Workers' friction. */
  "retrospective-friction": ready(retrospectiveStations, "light", s2Pins),
  "retrospective-friction-dark": ready(retrospectiveStations, "dark", s2Pins),
  "day-night": ready(dayStationsOf(dayNight), "light", s2Pins),
  "day-night-dark": ready(dayStationsOf(dayNight), "dark", s2Pins),
  "day-afk-dark": ready(dayStationsOf(dayAfk), "dark", s2Pins),
  "day-afk-planned": ready(dayStationsOf(dayAfkPlanned), "light", s2Pins),
  "day-afk-planned-dark": ready(dayStationsOf(dayAfkPlanned), "dark", s2Pins),
  "day-afk-back": ready(dayStationsOf(dayAfkBack), "light", s2Pins),
  "day-afk-back-dark": ready(dayStationsOf(dayAfkBack), "dark", s2Pins),
  "day-proposed": ready(dayStationsOf(dayProposed), "light", s2Pins),
  "day-proposed-dark": ready(dayStationsOf(dayProposed), "dark", s2Pins),
  "day-proposed-filing": ready(dayStationsOf(dayProposedFiling), "light", s2Pins),
  "day-proposed-agreed": ready(dayStationsOf(dayProposedAgreed), "light", s2Pins),
  "day-proposed-agreed-dark": ready(dayStationsOf(dayProposedAgreed), "dark", s2Pins),
  "day-back": ready(dayStationsOf(dayBack), "light", s2Pins),
  "day-cut": ready(dayStationsOf(dayCut), "light", s2Pins),
  "day-cut-dark": ready(dayStationsOf(dayCut), "dark", s2Pins),
  "day-empty": ready(dayStationsOf(dayEmpty), "light", s2Pins),
  "day-crowded-dark": ready(dayStationsOf(dayCrowded), "dark", s2Pins),
  "day-back-dark": ready(dayStationsOf(dayBack), "dark", s2Pins),
  "day-empty-dark": ready(dayStationsOf(dayEmpty), "dark", s2Pins),
  "day-stale": ready(dayStationsOf(dayStale), "light", s2Pins),
  "day-log": ready(dayStationsOf(dayMorning), "light", s2Pins),
  "day-log-dark": ready(dayStationsOf(dayMorning), "dark", s2Pins),
  "day-log-sunday": ready(dayStationsOf(dayLogSunday), "light", s2Pins),
  "day-log-sunday-dark": ready(dayStationsOf(dayLogSunday), "dark", s2Pins),
  "day-group": ready(dayStationsOf(dayGroup), "light", s2Pins),
  "day-group-dark": ready(dayStationsOf(dayGroup), "dark", s2Pins),
  "day-group-resized": ready(dayStationsOf(dayGroupResized), "light", s2Pins),
  "day-group-resized-dark": ready(dayStationsOf(dayGroupResized), "dark", s2Pins),
  "day-late": ready(dayStationsOf(dayLate), "light", s2Pins),
  "day-gap": ready(dayStationsOf(dayGap), "light", s2Pins),
  "day-gap-dark": ready(dayStationsOf(dayGap), "dark", s2Pins),
  "day-undo": ready(dayStationsOf(dayUndo), "light", s2Pins),
  "day-undo-dark": ready(dayStationsOf(dayUndo), "dark", s2Pins),
  "day-undone": ready(dayStationsOf(dayUndone), "light", s2Pins),
  "day-undone-dark": ready(dayStationsOf(dayUndone), "dark", s2Pins),
  "day-undo-refused": ready(dayStationsOf(dayUndoRefused), "light", s2Pins),
  "day-undo-refused-dark": ready(dayStationsOf(dayUndoRefused), "dark", s2Pins),
  "day-later": ready(dayStationsOf(dayMorning), "light", s2Pins),
  "day-later-dark": ready(dayStationsOf(dayMorning), "dark", s2Pins),
  "day-parked": ready(dayStationsOf(dayParked), "light", s2Pins),
  "day-parked-dark": ready(dayStationsOf(dayParked), "dark", s2Pins),
  "day-planned": ready(dayStationsOf(dayPlanned), "light", s2Pins),
  "day-filing": ready(dayStationsOf(dayFiling), "light", s2Pins),
  "day-filing-dark": ready(dayStationsOf(dayFiling), "dark", s2Pins),
  "day-repo": ready(dayStationsOf(dayRepo), "light", s2Pins),
  "day-repo-dark": ready(dayStationsOf(dayRepo), "dark", s2Pins),
  "day-repo-attached": ready(dayStationsOf(dayRepoAttached), "light", s2Pins),
  "day-repo-attached-dark": ready(dayStationsOf(dayRepoAttached), "dark", s2Pins),
  "day-starting": ready(dayStationsOf(dayStarting), "light", s2Pins),
  "day-starting-dark": ready(dayStationsOf(dayStarting), "dark", s2Pins),
  "day-start-refused": ready(dayStationsOf(dayStartRefused), "light", s2Pins),
  "day-start-refused-dark": ready(dayStationsOf(dayStartRefused), "dark", s2Pins),
  "day-planned-worker": ready(dayStationsOf(dayPlannedWorker), "light", s2Pins),
  "day-back-burner": ready(dayStationsOf(dayBackBurner), "light", s2Pins),
  "day-back-burner-dark": ready(dayStationsOf(dayBackBurner), "dark", s2Pins),
  "day-back-burner-asks": ready(dayStationsOf(dayBackBurnerAsks), "light", s2Pins),
  "day-back-burner-asks-dark": ready(dayStationsOf(dayBackBurnerAsks), "dark", s2Pins),
  "day-wrap-up": ready(dayStationsOf(dayWrapUp), "light", s2Pins),
  "day-wrap-up-dark": ready(dayStationsOf(dayWrapUp), "dark", s2Pins),
  "day-wrapped": ready(dayStationsOf(dayWrapped), "light", s2Pins),
  "day-wrapped-dark": ready(dayStationsOf(dayWrapped), "dark", s2Pins),
  "day-wrap-skipped": ready(dayStationsOf(dayWrapSkipped), "light", s2Pins),
  "day-wrap-skipped-dark": ready(dayStationsOf(dayWrapSkipped), "dark", s2Pins),
  "day-wrap-up-default": ready(dayStationsOf(dayWrapUpDefault), "light", s2Pins),
  /* The examples' Pull requests page since land or hold (`layout=m3prs`) and the desk of #5172 (`layout=g4desk5172`). */
  "prs-lanes": ready(prsLanesStations, "light", s2Pins),
  "prs-ready": ready(prsLanesStations.map((held) => (held.id === "prs" ? { ...held, draw: prsReadyDraw } : held)), "light", s2Pins),
  "prs-ready-dark": ready(prsLanesStations.map((held) => (held.id === "prs" ? { ...held, draw: prsReadyDraw } : held)), "dark", s2Pins),
  "prs-lanes-dark": ready(prsLanesStations, "dark", s2Pins),
}

export const visualStateNames: readonly string[] = Object.keys(visualStates)

export const getVisualState = (name: string): TendClientState => {
  const state = visualStates[name]
  if (state === undefined) {
    throw new Error(`There is no visual state named "${name}".`)
  }
  return state.snapshot === undefined ? state : { ...state, snapshot: { ...state.snapshot, stations: state.snapshot.stations.map(presentFixtureStation) } }
}

/* ————— client options for the states that need a verb answered ————— */

const archivedEntries: readonly TendArchivedSession[] = [
  {
    stationId: "pr-babysitters",
    id: "sess-04",
    displayName: "PR #4 · logging groundwork",
  },
  { stationId: "workers", id: "sess-w0", displayName: "" },
  {
    stationId: "planner",
    id: "sess-p2",
    displayName: "Q3 roadmap sketch",
  },
]

/* Honest like the fake's own default: what this harness state does not
   stage, it refuses the way a daemonless board would. */
const refuseSpeakably = () =>
  Promise.reject(new Error("There is no daemon behind this board."))

const unstagedVerbs = {
  revive: refuseSpeakably,
  move: refuseSpeakably,
  archive: refuseSpeakably,
  rename: refuseSpeakably,
  /* The fixture board has no daemon behind it, so the desk it draws is the
     one it opens on: settling an arrangement resolves and remembers
     nothing (DK-08). */
  desk: () => Promise.resolve(),
  restore: refuseSpeakably,
  delete: refuseSpeakably,
  deleteArchived: refuseSpeakably,
  send: refuseSpeakably,
  messages: (_id: string, afterRevision: number) =>
    Promise.resolve({ messages: [], nextRevision: afterRevision }),
  archived: () => Promise.resolve([]),
} satisfies TendSessionVerbsPort

const archivedSessionVerbs: TendSessionVerbsPort = {
  ...unstagedVerbs,
  restore: () => Promise.resolve(),
  archived: () => Promise.resolve(archivedEntries),
}

const archivedBoardEntries = [
  {
    sessionId: "sess-plan",
    boardId: "cycle-26-priorities",
    name: "Cycle 26 Priorities",
  },
]

const archivedBoardPort = (): TendBoardArchivePort => {
  const shelf = [...archivedBoardEntries]
  const take = (sessionId: string, boardId: string) => {
    const index = shelf.findIndex(
      (board) =>
        board.sessionId === sessionId && board.boardId === boardId,
    )
    if (index !== -1) shelf.splice(index, 1)
    return Promise.resolve()
  }
  return {
    archived: (sessionId) =>
      Promise.resolve(
        shelf.filter((board) => board.sessionId === sessionId),
      ),
    restore: take,
    delete: take,
  }
}

/* The mail state's daemon: one session's mailbox answered a page at a time,
   ascending, exactly as `sessions.messages` does — every other mailbox is
   empty, and sending resolves so the drawer's form can be exercised. */
const mailSessionVerbs: TendSessionVerbsPort = {
  ...unstagedVerbs,
  send: () => Promise.resolve(),
  messages: (id, afterRevision) => {
    const held =
      id === "sess-w1" ? mailbox : id === "sess-w2" ? mailbox.slice(0, 1) : []
    const page = held.filter((message) => message.revision > afterRevision)
    return Promise.resolve({
      messages: page,
      nextRevision: page[page.length - 1]?.revision ?? afterRevision,
    })
  },
}

const fixtureMachineFiles: NonNullable<FakeTendClientOptions["machineFiles"]> = {
  upload: async (machine, input) => ({
    type: "file",
    machine,
    id: `fixture-${input.name}`,
    ...input,
  }),
  discard: async () => {},
}

/* The Workers desk's client: the same chat and views, the drawn tree
   answering as the Extract Worker's clone under its `worker:<slot>` root. */
const workersDeskClientOptions: FakeTendClientOptions = {
  chat: s2Chat("w-extract"),
  machineFiles: fixtureMachineFiles,
  fetchViewBundle: fetchFixtureView,
  dispatchAction: filesDispatcher({ stationId: "workers", root: WORKERS_DESK_ROOT }),
}

/* The Workers station as the shell lists it — the settings its page draws
   its own setup from. `state=desk-workers` runs configured; `state=workers-setup`
   has no repository, so the setup surface stands. */
const workersStation = (repositories: readonly string[], login: string): TendStation => ({
  name: "workers",
  title: "Workers",
  origin: "native",
  stationId: "workers",
  settings: {
    schema: {
      machine: { kind: "machine", title: "Where workers run" },
      login: { kind: "text", title: "GitHub login" },
      repositories: { kind: "list", title: "Repositories — owner/name, the first is the default" },
      namingModel: { kind: "text", title: "Model that names conversations" },
      agentShell: { kind: "text", title: "Command entering the dev shell before pi (empty for none)" },
      program: { kind: "text", title: "Program workers start on: pi, claude-code, codex, opencode" },
      gcloudAuth: { kind: "switch", title: "Google Cloud sign-in for workers" },
      tunnels: { kind: "switch", title: "Port forwarding through this Mac's tunnels station" },
    },
    values: { machine: "dev-brian", login, repositories, namingModel: "openai/gpt-5.6-luna", agentShell: "nix develop --command", program: "", gcloudAuth: true, tunnels: true },
    file: "/Users/brian/.config/tend/stations/workers/settings.json",
  },
})

const workersSettingsClient = (repositories: readonly string[]): FakeTendClientOptions => ({
  ...workersDeskClientOptions,
  listStations: () => listed([workersStation(repositories, repositories.length === 0 ? "" : "example")]),
  configureStation: async () => {},
  repairStation: async () => ({ sessionId: "w-repair" }),
})

/* The Shipped plate's daemon (`layout=g3stations` / `g3configure`): the rows
   the plate lists — the shipped `workers` with a settings schema a person can
   fill in, and the written `notes` the daemon refused by its settings. */
const stationsClient: FakeTendClientOptions = (() => {
  const rows: TendStation[] = [
    {
      name: "workers",
      title: "Workers",
      origin: "native",
      stationId: "workers",
      settings: {
        schema: {
          machine: { kind: "machine", title: "Where workers run" },
          login: { kind: "text", title: "GitHub login" },
          repositories: { kind: "list", title: "Repositories" },
        },
        values: { machine: "local", login: "example", repositories: ["example-org/monorepo"] },
        file: "/Users/brian/.config/tend/stations/workers/settings.json",
      },
    },
    {
      name: "notes",
      title: "Notes",
      origin: "written",
      stationId: "notes",
      needsSetup:
        'The setting "login" of "notes" is not set — enter it in Settings › Stations or in notes/settings.json.',
    },
  ]
  return {
    listStations: () => listed(rows.map((row) => ({ ...row }))),
    customizeStation: (name) =>
      new Promise((resolve) => {
        setTimeout(() => {
          const index = rows.findIndex((entry) => entry.name === name)
          if (index !== -1) rows[index] = { ...rows[index]!, origin: "written" }
          resolve()
        }, 500)
      }),
    configureStation: (name, values) =>
      new Promise((resolve) => {
        setTimeout(() => {
          const index = rows.findIndex((entry) => entry.name === name)
          const row = index === -1 ? undefined : rows[index]!
          if (row !== undefined && row.settings !== undefined) {
            rows[index] = { ...row, settings: { ...row.settings, values } }
          }
          resolve()
        }, 400)
      }),
  }
})()

/* Settings › Agents (`state=agents`, `layout=g3agents`): two machines, the
   Mac where Codex is not signed in listed first, the devbox where it is
   ready; each write changes what the next read says, as the daemon's
   document does. */
const agentsClient: FakeTendClientOptions = (() => {
  const catalog = (models: ReadonlyArray<{ value: string; label: string }>) => ({ status: "ok", models: { models } })
  const claude = (state: "ready" | "signed-out"): AgentStationProgram => ({ id: "claude-code", label: "Claude Code", state, available: state === "ready", efforts: ["low", "medium", "high", "xhigh", "max"], catalog: catalog([{ value: "claude-opus-5-5", label: "Opus 5.5" }, { value: "claude-sonnet-5", label: "Sonnet 5" }]) })
  const codex = (state: "ready" | "signed-out"): AgentStationProgram => ({ id: "codex", label: "Codex", state, available: state === "ready", efforts: ["minimal", "low", "medium", "high", "xhigh"], catalog: catalog([{ value: "gpt-5.6", label: "GPT-5.6" }]) })
  const pi: AgentStationProgram = { id: "pi", label: "Pi", state: "installed", available: true, catalog: catalog([{ value: "litellm/sol", label: "Sol" }]) }
  const host = (machine: string, local: boolean, programs: readonly AgentStationProgram[]): AgentPolicyHost => ({
    machine,
    local,
    default: { program: "claude-code", model: { modelId: "claude-opus-5-5" }, effort: "high" },
    fallback: null,
    handoff: "compact-on-target",
    stations: [{ stationId: "workers", title: "Workers", declared: "claude-code", effective: { program: "claude-code", model: { modelId: "claude-opus-5-5" }, effort: "high" }, programs }],
    accounts: [{ program: "claude-code", name: "own", state: "own" }, { program: "codex", name: "own", state: "own" }],
  })
  let listing: AgentPolicyListing = {
    hosts: [host("brian@mac", true, [claude("ready"), codex("signed-out"), pi]), host("brian@dev-brian", false, [claude("ready"), codex("ready"), pi])],
    unreachable: [],
  }
  const answered = () => ({ hosts: listing.hosts.map(({ machine, local }) => ({ machine, local })), unreachable: [] })
  return {
    agents: {
      policy: async () => listing,
      configure: async (change: AgentPolicyChange) => {
        listing = {
          ...listing,
          hosts: listing.hosts.map(({ default: held, ...rest }) => {
            const next = change.default === undefined ? held : change.default
            return { ...rest, ...(next === null || next === undefined ? {} : { default: next }), fallback: change.fallback === undefined ? rest.fallback : change.fallback }
          }),
        }
        return answered()
      },
      listAccounts: async () => ({ hosts: listing.hosts.map(({ machine, local, accounts }) => ({ machine, local, accounts })), unreachable: [] }),
      addAccount: async (_machine, program, name) => ({ program, name, state: "signed-out" }),
      removeAccount: async () => {},
      beginSignIn: async () => ({ key: "fixture", url: "https://example.com/device" }),
      completeSignIn: async () => ({ state: "pending" }),
      signInStatus: async () => ({ state: "pending" }),
    },
  }
})()

/* The station behind Brian's Day page, as the daemon lists it: the zone and the working hours, so the header's Settings opens the sheet every station draws. */
const dayStation: TendStation = {
  name: "day",
  title: "Day",
  origin: "written",
  stationId: "day",
  settings: {
    schema: {
      zone: { kind: "text", title: "Time zone — an IANA name like Europe/Madrid" },
      hours: { kind: "text", title: "Working hours — HH:MM–HH:MM in that zone", default: "09:00–17:00" },
      googleAccount: { kind: "text", title: "Google Calendar account — the email Day reads calendars as", default: "" },
    },
    values: { zone: DAY_ZONE, hours: "09:00–17:00", googleAccount: "brian@example.com" },
    file: "/Users/brian/.config/tend/stations/day/settings.json",
  },
}
const dayClientOptions: FakeTendClientOptions = { chat: s2Chat("w-extract"), fetchViewBundle: fetchFixtureView, dispatchAction: async () => ({}), listStations: () => listed([dayStation]), configureStation: async () => {} }
/* DAY-09: Day's settings list the calendars its connection reads, none chosen yet. */
const dayTodayClientOptions: FakeTendClientOptions = {
  ...dayClientOptions,
  dispatchAction: async (_station: string, action: string) => (action === "listCalendars" ? { calendars: [{ id: "brian@example.com", label: "Brian" }, { id: "team", label: "Team" }, { id: "holidays", label: "Holidays in Argentina" }] } : {}),
}
/* A Day fixture whose daemon answers every arrange with one refusal, so the row's reason shows. */
const dayRefusing = (refusal: string): FakeTendClientOptions => ({
  fetchViewBundle: fetchFixtureView,
  dispatchAction: async (_station: string, action: string) => {
    if (action === "arrange") throw new Error(refusal)
    return {}
  },
})
const requestClientOptions: FakeTendClientOptions = {
  listRequests: async (stationId) =>
    requestRowsFixture.filter((request) => request.to === stationId || (request.from.kind === "station" && request.from.stationId === stationId)),
  refuseRequest: async (_stationId, id, refusal) => {
    const at = requestRowsFixture.findIndex((request) => request.id === id)
    const standing = requestRowsFixture[at]
    if (standing === undefined) throw new Error(`No request "${id}" stands on this daemon.`)
    if (standing.outcome.state !== "pending") throw new Error(`Request "${id}" is already ${standing.outcome.state}; a request is answered once.`)
    requestRowsFixture[at] = { ...standing, outcome: { state: "refused", refusal, at: new Date().toISOString(), by: { kind: "user" } } }
  },
}

const visualClientOptions: Readonly<Record<string, FakeTendClientOptions>> = {
  requests: requestClientOptions,
  "requests-dark": requestClientOptions,
  "smart-search": { fetchViewBundle: fetchFixtureView },
  "smart-search-dark": { fetchViewBundle: fetchFixtureView },
  "prs-market": { fetchViewBundle: fetchFixtureView },
  "prs-market-dark": { fetchViewBundle: fetchFixtureView },
  "prs-desk": { fetchViewBundle: fetchFixtureView },
  "prs-desk-dark": { fetchViewBundle: fetchFixtureView },
  "prs-desk-3473": { fetchViewBundle: fetchFixtureView },
  "prs-lanes": { fetchViewBundle: fetchFixtureView },
  "prs-ready": { fetchViewBundle: fetchFixtureView },
  "prs-ready-dark": { fetchViewBundle: fetchFixtureView },
  "prs-lanes-dark": { fetchViewBundle: fetchFixtureView },
  shell: { chat: s2Chat("w-extract"), machineFiles: fixtureMachineFiles, fetchViewBundle: fetchFixtureView },
  archived: { sessions: archivedSessionVerbs },
  "archived-dark": { sessions: archivedSessionVerbs },
  mail: { sessions: mailSessionVerbs },
  "mail-dark": { sessions: mailSessionVerbs },
  /* Held deliberately: browser QA can inspect the committed inert/loading
     state after clicking the global action without a daemon racing it away. */
  pending: { reloadStation: () => new Promise(() => {}) },
  "pending-dark": { reloadStation: () => new Promise(() => {}) },
  /* The whiteboard's daemon: a patch lands on the snapshot the way the
     real one would, so the pen can be tried without a daemon. */
  whiteboard: { chat: settledChat, machineFiles: fixtureMachineFiles, patchBoard: applyWhiteboardPatch },
  "whiteboard-dark": { chat: settledChat, machineFiles: fixtureMachineFiles, patchBoard: applyWhiteboardPatch },
  ends: { chat: settledChat, machineFiles: fixtureMachineFiles, patchBoard: applyWhiteboardPatch },
  "ends-dark": { chat: settledChat, machineFiles: fixtureMachineFiles, patchBoard: applyWhiteboardPatch },
  "ends-phone": { chat: settledChat, machineFiles: fixtureMachineFiles, patchBoard: applyWhiteboardPatch },
  "ends-phone-dark": { chat: settledChat, machineFiles: fixtureMachineFiles, patchBoard: applyWhiteboardPatch },
  "chat-queued": { chat: queuedChat },
  "chat-queued-dark": { chat: queuedChat },
  "chat-compacted": { chat: compactedChat },
  "chat-compacted-dark": { chat: compactedChat },
  "shell-dark": { chat: s2Chat("w-extract"), machineFiles: fixtureMachineFiles, fetchViewBundle: fetchFixtureView },
  stations: stationsClient,
  "stations-dark": stationsClient,
  agents: agentsClient,
  "shell-subagents": { chat: s2Chat("w-extract-delegating"), machineFiles: fixtureMachineFiles },
  "shell-subagents-dark": { chat: s2Chat("w-extract-delegating"), machineFiles: fixtureMachineFiles },
  "gone-links": { chat: s2Chat("w-extract-delegating"), machineFiles: fixtureMachineFiles },
  "gone-links-dark": { chat: s2Chat("w-extract-delegating"), machineFiles: fixtureMachineFiles },
  "shell-terminal": { chat: s2Chat("w-extract"), machineFiles: fixtureMachineFiles, fetchViewBundle: fetchFixtureView, attachment: scrollbackAttachment },
  "shell-terminal-dark": { chat: s2Chat("w-extract"), machineFiles: fixtureMachineFiles, fetchViewBundle: fetchFixtureView, attachment: scrollbackAttachment },
  "shell-terminal-lost": { chat: s2Chat("w-extract"), machineFiles: fixtureMachineFiles, fetchViewBundle: fetchFixtureView, attachment: lostAttachment },
  "shell-presence": { chat: s2Chat("w-extract"), machineFiles: fixtureMachineFiles, fetchViewBundle: fetchFixtureView },
  "shell-presence-dark": { chat: s2Chat("w-extract"), machineFiles: fixtureMachineFiles, fetchViewBundle: fetchFixtureView },
  "html-comments": { chat: s2Chat("w-extract"), machineFiles: fixtureMachineFiles, fetchViewBundle: fetchFixtureView, patchBoard: applyWhiteboardPatch, boardComments: visualBoardCommentsPort() },
  "html-comments-dark": { chat: s2Chat("w-extract"), machineFiles: fixtureMachineFiles, fetchViewBundle: fetchFixtureView, patchBoard: applyWhiteboardPatch, boardComments: visualBoardCommentsPort() },
  "html-comments-fresh": { chat: s2Chat("w-extract"), machineFiles: fixtureMachineFiles, fetchViewBundle: fetchFixtureView, patchBoard: applyWhiteboardPatch, boardComments: visualBoardCommentsPort() },
  "html-comments-fresh-dark": { chat: s2Chat("w-extract"), machineFiles: fixtureMachineFiles, fetchViewBundle: fetchFixtureView, patchBoard: applyWhiteboardPatch, boardComments: visualBoardCommentsPort() },
  /* The failed views' daemon: it answers the Workers bundle with the
     failure the state names, reloads nothing (a held reload keeps the
     Reload press busy for inspection), and serves the other pages. */
  "view-fetch-failed": { chat: s2Chat("w-extract"), machineFiles: fixtureMachineFiles, fetchViewBundle: failingViewBundle("fetch") },
  "view-fetch-failed-dark": { chat: s2Chat("w-extract"), machineFiles: fixtureMachineFiles, fetchViewBundle: failingViewBundle("fetch") },
  "view-invalid": { chat: s2Chat("w-extract"), machineFiles: fixtureMachineFiles, fetchViewBundle: failingViewBundle("module"), reloadStation: () => new Promise(() => {}) },
  "view-invalid-dark": { chat: s2Chat("w-extract"), machineFiles: fixtureMachineFiles, fetchViewBundle: failingViewBundle("module"), reloadStation: () => new Promise(() => {}) },
  "view-crashed": { chat: s2Chat("w-extract"), machineFiles: fixtureMachineFiles, fetchViewBundle: failingViewBundle("crash") },
  "view-crashed-dark": { chat: s2Chat("w-extract"), machineFiles: fixtureMachineFiles, fetchViewBundle: failingViewBundle("crash") },
  "view-fetch-retried": { chat: s2Chat("w-extract"), machineFiles: fixtureMachineFiles, fetchViewBundle: recoveringViewBundle("fetch-retried") },
  "view-fetch-retried-dark": { chat: s2Chat("w-extract"), machineFiles: fixtureMachineFiles, fetchViewBundle: recoveringViewBundle("fetch-retried") },
  "view-crashed-again": { chat: s2Chat("w-extract"), machineFiles: fixtureMachineFiles, fetchViewBundle: recoveringViewBundle("crash-again") },
  "view-crashed-again-dark": { chat: s2Chat("w-extract"), machineFiles: fixtureMachineFiles, fetchViewBundle: recoveringViewBundle("crash-again") },
  "view-reload-fixed": { chat: s2Chat("w-extract"), machineFiles: fixtureMachineFiles, fetchViewBundle: recoveringViewBundle("reload-fixed"), reloadStation: reloadFixedWorkersView },
  "view-reload-fixed-dark": { chat: s2Chat("w-extract"), machineFiles: fixtureMachineFiles, fetchViewBundle: recoveringViewBundle("reload-fixed"), reloadStation: reloadFixedWorkersView },
  "view-crashed-daemon-lost": { chat: s2Chat("w-extract"), machineFiles: fixtureMachineFiles, fetchViewBundle: failingViewBundle("crash") },
  "view-crashed-daemon-lost-dark": { chat: s2Chat("w-extract"), machineFiles: fixtureMachineFiles, fetchViewBundle: failingViewBundle("crash") },
  "view-last-good": { chat: s2Chat("w-extract"), machineFiles: fixtureMachineFiles, fetchViewBundle: lastGoodViewBundle, reloadStation: reloadHeldWorkersView },
  "view-last-good-dark": { chat: s2Chat("w-extract"), machineFiles: fixtureMachineFiles, fetchViewBundle: lastGoodViewBundle, reloadStation: reloadHeldWorkersView },
  "desk-workers": workersSettingsClient(["example-org/monorepo"]),
  "desk-cards": workersDeskClientOptions,
  "desk-cards-dark": workersDeskClientOptions,
  "desk-cards-arrival": { ...workersDeskClientOptions, dispatchAction: arrivingFilesDispatcher({ stationId: "workers", root: WORKERS_DESK_ROOT }) },
  "desk-workers-dark": workersSettingsClient(["example-org/monorepo"]),
  "desk-workers-remembered": workersDeskClientOptions,
  "desk-workers-remembered-dark": workersDeskClientOptions,
  "desk-workers-dropped": workersDeskClientOptions,
  "desk-workers-dropped-dark": workersDeskClientOptions,
  "workers-mixed": workersDeskClientOptions,
  "workflow-board": workersDeskClientOptions,
  "workflow-board-dark": workersDeskClientOptions,
  "workers-mixed-dark": workersDeskClientOptions,
  "workers-setup": workersSettingsClient([]),
  "workers-setup-dark": workersSettingsClient([]),
  /* The Backlog's client: the spec worker's chat, the views; a dispatch answers so a press settles. */
  backlog: { chat: s2Chat("spec-4335"), machineFiles: fixtureMachineFiles, fetchViewBundle: fetchFixtureView, dispatchAction: async () => ({}) },
  "backlog-dark": { chat: s2Chat("spec-4335"), machineFiles: fixtureMachineFiles, fetchViewBundle: fetchFixtureView, dispatchAction: async () => ({}) },
  /* Day's client: the view, the station behind it so Settings in the header ⋯ opens its sheet (A6); a dispatch answers so a press settles. */
  ...Object.fromEntries(["day", "day-dark", "day-norths", "day-norths-dark", "day-crowded", "day-noon", "day-back", "day-cut", "day-cut-dark", "day-empty", "day-crowded-dark", "day-back-dark", "day-empty-dark", "day-stale", "day-group", "day-group-dark", "day-group-resized", "day-group-resized-dark", "day-undo", "day-undo-dark", "day-undone", "day-undone-dark", "day-undo-refused", "day-undo-refused-dark", "day-later", "day-later-dark", "day-parked", "day-parked-dark", "day-planned", "day-filing", "day-filing-dark", "day-repo", "day-repo-dark", "day-repo-attached", "day-repo-attached-dark", "day-starting", "day-starting-dark", "day-start-refused", "day-start-refused-dark", "day-planned-worker", "day-back-burner", "day-back-burner-dark", "day-back-burner-asks", "day-back-burner-asks-dark", "day-wrap-up", "day-wrap-up-dark", "day-wrapped", "day-wrapped-dark", "day-wrap-skipped", "day-wrap-skipped-dark", "day-wrap-up-default", "day-log", "day-log-dark", "day-log-sunday", "day-log-sunday-dark", "day-afk", "day-afk-dark", "day-afk-back", "day-afk-back-dark", "day-catch-up", "day-catch-up-dark", "day-proposed", "day-proposed-dark", "day-proposed-filing", "day-proposed-agreed", "day-proposed-agreed-dark", "day-needs", "day-needs-dark", "day-refinement", "day-refinement-dark", "day-reach", "day-reach-dark", "day-meetings", "day-meetings-dark", "day-friction", "day-friction-dark", "day-night", "day-night-dark"].map((name) => [name, dayClientOptions])),
  "retrospective-friction": { machineFiles: fixtureMachineFiles, fetchViewBundle: fetchFixtureView, dispatchAction: async () => ({}) },
  "retrospective-friction-dark": { machineFiles: fixtureMachineFiles, fetchViewBundle: fetchFixtureView, dispatchAction: async () => ({}) },
  /* Day past the rail: its daemon refuses the move that would carry the hidden edge further off it. */
  "day-afk-planned": dayClientOptions,
  "day-today": dayTodayClientOptions,
  "day-today-dark": dayTodayClientOptions,
  /* DAY-09: no calendar connected yet — Day's settings say what to enter. */
  "day-empty": { ...dayClientOptions, dispatchAction: async (_station: string, action: string) => { if (action === "listCalendars") throw new Error("No calendar is connected yet: enter your Google Calendar account in Day's settings and save."); return {} } },
  "day-afk-planned-dark": dayClientOptions,
  "day-late": dayRefusing(DAY_LATE_REFUSAL),
  /* Day across the clocks' shift: its daemon refuses the move into the hour that does not happen. */
  "day-gap": dayRefusing(DAY_GAP_REFUSAL),
  "day-gap-dark": dayRefusing(DAY_GAP_REFUSAL),
}

/* The harness's client, wired once it exists, for the fixtures that
   publish the way the daemon would: the board update the pen sends, the
   reload that lands a fixed view. */
let wiredClient: FakeTendClient | undefined
/* The harness's stand-in for the daemon's board update: the ops the pen
   sends, applied to the fixture's snapshot and republished. Only the ops
   the pen uses; the daemon's own applier is the law. */
export const wireVisualWhiteboard = (client: FakeTendClient): void => {
  wiredClient = client
}
async function applyWhiteboardPatch(input: {
  session?: string
  board: string
  ops: BoardOp[]
}): Promise<void> {
  const client = wiredClient
  if (client === undefined) return
  const state = client.getState()
  if (state.status !== "ready" || state.snapshot === undefined) return
  const apply = (board: BoardRecord | undefined) => applyOpsLocally(board, input.ops)
  client.publish({
    ...state,
    snapshot: {
      ...state.snapshot,
      stations: state.snapshot.stations.map((station) => ({
        ...station,
        sessions: station.sessions.map((session) => {
          if (session.id !== input.session || session.conversation === undefined) return session
          const boards = { ...(session.conversation.boards ?? {}) }
          const next = apply(boards[input.board])
          if (next === undefined) delete boards[input.board]
          else boards[input.board] = next
          return {
            ...session,
            conversation: {
              ...session.conversation,
              ...(Object.keys(boards).length === 0 ? {} : { boards }),
            },
          }
        }),
      })),
    },
  })
}

/* The harness's stand-in for the daemon's comment verbs (PR #289): each
   one rewrites the board's comments on the fixture's snapshot and
   republishes it, the way `board.comments.*` land on the next snapshot.
   The bounds and the refusals are the daemon's; here only the sentences
   a flow meets. */
let commentSerial = 0
const rewriteBoard = (input: { session?: string; station?: string; board: string }, change: (board: BoardRecord) => BoardRecord): void => {
  const client = wiredClient
  if (client === undefined) return
  const state = client.getState()
  if (state.status !== "ready" || state.snapshot === undefined) return
  client.publish({
    ...state,
    snapshot: {
      ...state.snapshot,
      revision: state.snapshot.revision + 1,
      stations: state.snapshot.stations.map((station) => {
        if (input.station === station.id && station.boards?.[input.board] !== undefined) {
          return { ...station, boards: { ...station.boards, [input.board]: change(station.boards[input.board]!) } }
        }
        return {
          ...station,
          sessions: station.sessions.map((session) => {
            const board = session.conversation?.boards?.[input.board]
            if (session.id !== input.session || session.conversation === undefined || board === undefined) return session
            return { ...session, conversation: { ...session.conversation, boards: { ...session.conversation.boards, [input.board]: change(board) } } }
          }),
        }
      }),
    },
  })
}
const withComments = (board: BoardRecord, comments: readonly BoardComment[]): BoardRecord => {
  const { comments: _held, ...rest } = board
  return comments.length === 0 ? rest : { ...rest, comments: [...comments] }
}
export function visualBoardCommentsPort(): TendBoardCommentsPort {
  return {
  draft: async (input) => {
    const id = input.comment ?? `bc-${(commentSerial += 1).toString(36).padStart(4, "0")}`
    rewriteBoard(input, (board) => {
      const held = board.comments ?? []
      if (input.comment !== undefined) {
        return withComments(board, held.map((comment) => (comment.id === input.comment ? { ...comment, body: input.body.trim() } : comment)))
      }
      const target = input.target
      if (target === undefined) throw new Error("A new draft needs its target: {shape, at}, and an element for a place inside an HTML shape.")
      const shape = board.shapes.find((candidate) => candidate.id === target.shape)
      if (shape === undefined) throw new Error(`The board "${input.board}" holds no shape "${target.shape}".`)
      const box = boxOf(shape)
      const comment: BoardComment = {
        id, target: { ...target, ...(box === undefined ? {} : { box }) }, author: "user", body: input.body.trim(), state: "draft", revision: board.revision, createdAt: new Date().toISOString(),
      }
      return withComments(board, [...held, comment])
    })
    return { comment: id }
  },
  send: async (input) => {
    const sent: string[] = []
    rewriteBoard(input, (board) => {
      const held = board.comments ?? []
      const chosen = held.filter((comment) => comment.state === "draft" && (input.comments === undefined || input.comments.includes(comment.id)))
      if (chosen.length === 0) throw new Error(`The board "${input.board}" holds no draft to send.`)
      const at = new Date().toISOString()
      return withComments(board, held.map((comment) => {
        if (!chosen.includes(comment)) return comment
        sent.push(comment.id)
        return { ...comment, state: "sent", sentAt: at, to: input.to }
      }))
    })
    return { sent }
  },
  reply: async (input) => {
    rewriteBoard(input, (board) => withComments(board, (board.comments ?? []).map((comment) =>
      comment.id === input.comment ? { ...comment, replies: [...(comment.replies ?? []), { author: "user", body: input.body.trim(), at: new Date().toISOString() }] } : comment)))
  },
  resolve: async (input) => {
    rewriteBoard(input, (board) => withComments(board, (board.comments ?? []).map((comment) => {
      if (comment.id !== input.comment || comment.state === "draft") return comment
      if (input.resolved === false) {
        const { resolvedAt: _at, resolvedBy: _by, ...rest } = comment
        return { ...rest, state: "sent" }
      }
      return comment.state === "resolved" ? comment : { ...comment, state: "resolved", resolvedAt: new Date().toISOString(), resolvedBy: "user" }
    })))
  },
  delete: async (input) => {
    rewriteBoard(input, (board) => withComments(board, (board.comments ?? []).filter((comment) => comment.id !== input.comment)))
  },
  }
}
/** The agent's side, for the harness to play: a reply threads under a sent
 *  comment, a resolve closes it — as the next snapshot, the way the daemon
 *  answers `board.comments.reply` / `.resolve` from a session; and a
 *  `board.patch` lands on the whiteboard, the way an agent draws (a proof
 *  scenario lays an agent's drawing on the sheet with it, BD-06). */
export const visualAgentHand = {
  patch: (input: { session: string; board: string; ops: BoardOp[] }): Promise<void> => applyWhiteboardPatch(input),
  reply: (input: { session: string; board: string; comment: string; body: string }): void =>
    rewriteBoard(input, (board) => withComments(board, (board.comments ?? []).map((comment) =>
      comment.id === input.comment && comment.state !== "draft"
        ? { ...comment, replies: [...(comment.replies ?? []), { author: { session: input.session }, body: input.body, at: new Date().toISOString() }] }
        : comment))),
  resolve: (input: { session: string; board: string; comment: string }): void =>
    rewriteBoard(input, (board) => withComments(board, (board.comments ?? []).map((comment) =>
      comment.id === input.comment && comment.state === "sent"
        ? { ...comment, state: "resolved", resolvedAt: new Date().toISOString(), resolvedBy: { session: input.session } }
        : comment))),
}

/** The fake-client options a state needs beside its snapshot, when it does. */
export const getVisualClientOptions = (
  name: string,
): FakeTendClientOptions | undefined => {
  const options = visualClientOptions[name]
  return name === "archived" || name === "archived-dark"
    ? { ...options, boardArchive: archivedBoardPort() }
    : options
}
