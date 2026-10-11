import { personArtifact } from "../../../packages/boards/src/board-person-artifacts"
import { callsignOf } from "../../../apps/daemon/src/state/callsign"
import { endsBoard } from "./ends-fixture"
import { presentFixtureStation } from "./presentation-fixtures"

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
import type { PrsDrawLike } from "../../../examples/stations/brian/stations/prs/presentation"
import { decisionOf, type Checks as PrChecks, type PrReading, type Row as PrRow } from "../../../examples/stations/brian/stations/prs/view"
import { placed } from "../../../examples/stations/brian/stations/prs/view-presentation"
import { HELD_SECTION, PR_BOARD } from "../../../examples/stations/brian/stations/prs/memory"
import type { StationRender } from "../../../packages/kit/src/station-view"
import { grepFiles } from "../../../examples/stations/brian/lib/grep-output"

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
const OBLIGATION_LEAD = /^(asked you|re-review due|needs volunteers|waiting on others|with their author|draft)( · |$)/
const marketWordOf = (word: string, group: S2MarketGroup): string =>
  group === "asked" || group === "re-review" ? word : word.replace(OBLIGATION_LEAD, "")
const plated = <Row,>(rows: readonly Row[], plate: string): (Row & { plate: string })[] => rows.map((row) => ({ ...row, plate }))
type S2Tone = "bad" | "warn" | "ok" | "none"
type S2Step = { readonly id: string; readonly label: string; readonly state: string; readonly tone?: string; readonly facts: readonly { readonly text: string; readonly tone?: string }[]; readonly hand: string | null }
const toned = (steps: readonly S2Step[], tones: readonly S2Tone[], hand: { readonly step: string; readonly line: string } | null = null): S2Step[] =>
  steps.map((step, index) => ({ ...step, tone: tones[index] ?? "none", hand: hand !== null && hand.step === step.id ? hand.line : step.hand }))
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
    ctas: (row.ctas ?? []).map((cta) => (cta.kind === "fix" ? { ...cta, label: mine.plate === "needsYou" ? "Fix" : "Watch" } : cta.kind === "merge" ? { ...cta, label: "Auto merge" } : cta)),
  }
}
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
  switchFacts: { reviewing: { on: false, wouldStart: [3473, 3394, 3419] }, fixing: { on: false, queued: 3, running: [] as number[] } },
}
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
  callsign: callsignOf(id, new Set()),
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
      ? { ...entry, frame: { kind: "reload-failing", detail: "The new version would not load: tend.station.ts threw on import." } }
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
              { id: "dangling", kind: "arrow", from: "deliver", to: "gone" },
              { id: "old", kind: "rect", x: 560, y: 300, w: 160, h: 56, text: "first reviewer", link: { session: "sess-r9" } },
              { id: "flow", kind: "mermaid", x: 800, y: 48, w: 360, h: 240, source: "sequenceDiagram\n  title Patch flow\n  Agent->>Daemon: board.patch\n  Daemon-->>Agent: revision\n" },
            ],
            selection: ["rank"],
          },
          scratch: { revision: 1, shapes: [] },
        },
      },
    },
    { ...session("sess-fresh", "Metrics Q&A"), conversation: conversationGlance("idle") },
  ]),
  station("workers", "Workers", [
    {
      ...session("sess-w1", "TICKET-114 · rank worker"),
      conversation: {
        ...conversationGlance("running"),
        statusLine: "ranking 212 items by project — 40% through the feed, two duplicates folded",
      },
    },
    session("sess-w2", "TICKET-118 · journal export"),
  ]),
]

const linksIndex: BoardRecord = {
  name: "Index",
  revision: 2,
  shapes: [
    { id: "live", kind: "rect", x: 40, y: 60, w: 200, h: 64, text: "rank explainer", link: { to: { session: "sess-w1", board: "explainer", shape: "intro" } } },
    { id: "archived", kind: "rect", x: 300, y: 60, w: 200, h: 64, text: "logging notes", link: { to: { session: "sess-04", board: "notes" } } },
    { id: "closed", kind: "ellipse", x: 40, y: 180, w: 200, h: 72, text: "cycle 26", link: { to: { session: "sess-plan", board: "cycle-26-priorities" } } },
    { id: "gone", kind: "diamond", x: 300, y: 172, w: 200, h: 88, text: "retired plan", link: { to: { session: "sess-w1", board: "retired" } } },
    {
      id: "page",
      kind: "html",
      x: 560,
      y: 60,
      w: 420,
      h: 200,
      html: '<h2 data-board-link="explainer" data-board-session="sess-w1">Rank explainer</h2><p>Each worker keeps its own explainer board.</p>',
    },
  ],
}

const linksStations: readonly TendBoardStation[] = whiteboardStations.map((each) => ({
  ...each,
  sessions: each.sessions.map((held) => {
    if (held.id === "sess-plan" && held.conversation !== undefined) return { ...held, conversation: { ...held.conversation, boards: { plan: linksIndex } } }
    if (held.id === "sess-w1" && held.conversation !== undefined) {
      return { ...held, conversation: { ...held.conversation, boards: { explainer: { name: "Explainer", revision: 1, shapes: [{ id: "intro", kind: "rect", x: 0, y: 0, w: 200, h: 60, text: "intro" }] } } } }
    }
    return held
  }),
}))

const endsStations = (layout: "desktop" | "phone"): readonly TendBoardStation[] =>
  whiteboardStations.map((station) => ({
    ...station,
    sessions: station.sessions.map((each) =>
      each.id !== "sess-plan" || each.conversation === undefined
        ? each
        : { ...each, conversation: { ...each.conversation, boards: { plan: { ...endsBoard(layout), name: "ends" } } } },
    ),
  }))

const queuedStations: readonly TendBoardStation[] = [
  station("planner", "Planner", [
    { ...session("sess-plan", "Notifications rollout"), conversation: conversationGlance("running") },
  ]),
]
type FixtureItem = { role: "user" | "agent" | "tool" | "note"; parts: unknown[]; at?: string }
const minutesAgo = (minutes: number): string => new Date(Date.now() - minutes * 60_000).toISOString()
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
  chips: [],
})
const snapshotOf = (facts: {
  status: string
  items: FixtureItem[]
  pendingRequests?: unknown[]
  queue?: { delivery: "queue" | "steer"; message: string }[]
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
  deliveries: ["queue", "steer"],
  program: facts.program,
  exit: null,
})
const solProgram = fixtureProgram({ value: "litellm/gpt-5.6-sol", label: "GPT-5.6 Sol" }, [{ value: "litellm/gpt-5.6-sol", label: "GPT-5.6 Sol" }], ["low", "high"], "high")
const chatVerbs = {
  transcript: () => Promise.resolve({}),
  draft: () => Promise.resolve(),
  prompt: () => Promise.resolve(),
  fork: () => Promise.resolve({ cancelled: false, text: "", id: "forked-session" }),
  abort: () => Promise.resolve(),
  withdraw: () => Promise.resolve({ withdrawn: [] }),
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
            { delivery: "steer", message: "also check the tests before you rank" },
            { delivery: "queue", message: "then bump the version and install" },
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

const fixtureView = (id: string): { readonly view: NonNullable<TendBoardStation["view"]> } => ({
  view: { href: `/fixture-views/${id}.js`, fingerprint: `fixture-${id}` },
})
export const fetchFixtureView = (href: string): Promise<string> =>
  fetch(href).then((response) => (response.ok ? response.text() : Promise.reject(new Error(`${href}: ${response.status}`))))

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

const since = (minutes: number): { createdAt: string; lastActiveAt: string } => ({
  createdAt: new Date(SESSION_CLOCK - minutes * 60_000).toISOString(),
  lastActiveAt: new Date(SESSION_CLOCK - Math.min(minutes, 3) * 60_000).toISOString(),
})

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
  <p>The box is as tall as the page, so the wheel always moves the board. Drag it, and the whole page moves with the box. Under the Comment tool, press an element to say something about it.</p>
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
const manyPagesChart = (seed: number): string => {
  const bars = Array.from({ length: 40 }, (_, bar) => ({ bar, tall: 4 + ((seed * 31 + bar * 17) % 34) }))
  const path = (red: boolean) => bars.filter(({ bar }) => (bar % 7 === 0) === red).map(({ bar, tall }) => `M${bar * 5 + 2},40v-${tall}`).join("")
  return `<svg viewBox="0 0 200 40" width="100%" height="40"><path d="${path(false)}" fill="none" stroke="#5b8def" stroke-width="4"/><path d="${path(true)}" fill="none" stroke="#d9534f" stroke-width="4"/></svg>`
}
const manyPagesCard = (page: number, section: number, card: number): string =>
  `<div class="card"><h3>job-${page}-${section}-${card}</h3>${manyPagesChart(page * 97 + section * 13 + card)}` +
  `<p>Attempt ${card + 1} of ${section + 2}: ${card % 3 === 0 ? "<b class=flaky>flaky</b> — passed on retry after the cache warmed" : "<b class=real>real</b> — the same assertion failed on both runners"}.</p></div>`
const manyPagesSection = (page: number, section: number): string =>
  `<section id="p${page}-s${section}"><h2>Check ${section + 1}: runner ${(page * 7 + section) % 13}</h2><div class="grid">` +
  Array.from({ length: 9 }, (_, card) => manyPagesCard(page, section, card)).join("") +
  `</div><table><tr><th>Before</th><th>After</th></tr><tr><td>retry on any failure</td><td>retry only the flaky list</td></tr><tr><td>${section + 2} runners</td><td>${section + 1} runners</td></tr></table>` +
  `<pre><code>bun test --rerun-each 3 tooling/ci/check-${section}.test.ts\n# attempt 1: fail · attempt 2: fail\n# verdict: real</code></pre>` +
  `<p>The agent re-ran this check after rebasing; the second attempt agreed with the first, so the failure is treated as real and left on the PR for review.</p></section>`
const manyPagesHtml = (page: number): string =>
  `<style>body{font:12px/1.4 system-ui;padding:24px;background:linear-gradient(180deg,var(--tend-surface),color-mix(in srgb,var(--tend-accent) 6%,var(--tend-surface)))}` +
  `h1{font-size:28px}section{border-radius:12px;padding:12px;margin:12px 0;box-shadow:0 1px 2px #0002,0 8px 24px #0001;background:var(--tend-surface)}` +
  `.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}.card{border:1px solid #8883;border-radius:8px;padding:8px;box-shadow:0 2px 6px #0001}` +
  `h3{margin:0 0 4px;font:600 12px ui-monospace}pre{background:#8881;border-radius:6px;padding:8px;font:11px/1.5 ui-monospace;white-space:pre-wrap}table{width:100%;border-collapse:collapse;margin:8px 0}td,th{border-bottom:1px solid #8884;padding:4px;text-align:left}.flaky{color:#b8860b}.real{color:#c0392b}</style>` +
  `<h1 id="title">CI trust report ${page + 1}</h1>` +
  Array.from({ length: 3 + (page * 5) % 6 }, (_, section) => manyPagesSection(page, section)).join("")
const MANY_PAGES_SHAPES: BoardRecord["shapes"] = Array.from({ length: 16 }, (_, page) => ({
  id: `page-${page + 1}`, kind: "html" as const, x: (page % 4) * 760, y: Math.floor(page / 4) * 5600, w: 720, h: 3000, html: manyPagesHtml(page),
}))
const MANY_PAGES_MARKS: BoardRecord["shapes"] = Array.from({ length: 1984 }, (_, index) => ({
  id: `many-mark-${index}`, kind: "rect", x: 12 + (index % 12) * 52, y: 40 + Math.floor((index % 124) / 12) * 28, w: 44, h: 24,
  text: `${index}`, anchor: { page: `page-${Math.floor(index / 124) + 1}`, element: `p${Math.floor(index / 124)}-s0` },
}))
const MANY_PAGES_COMMENTS: readonly BoardComment[] = [
  {
    id: "bc-many-1", target: { shape: "page-1", element: { selector: "#title", text: "CI trust report 1" }, at: { x: 40, y: 40 }, box: { x: 0, y: 0, w: 720, h: 3000 } },
    author: "user", body: "Name the PR in the title.", state: "draft", revision: 1, createdAt: htmlCommentsAt(3),
  },
]
const manyPagesStations = (): readonly TendBoardStation[] =>
  s2Stations.map((held) =>
    held.id !== "workers"
      ? held
      : {
          ...held,
          sessions: held.sessions.map((session) =>
            session.id !== "w-extract" || session.conversation === undefined
              ? session
              : { ...session, conversation: { ...session.conversation, boards: { review: { name: "CI & agent trust", revision: 1, shapes: [...MANY_PAGES_SHAPES, ...MANY_PAGES_MARKS], comments: [...MANY_PAGES_COMMENTS] } } } },
          ),
        },
  )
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

const LONG_REPORT_SECTIONS = Array.from({ length: 12 }, (_, index) => `<section class="sec" id="sec-${index + 1}">
  <h2>${index + 1}. ${["Background", "What we measured", "Intake volume", "Where time goes", "Review queue", "Handoffs", "Errors", "Costs", "Risks", "Options", "Recommendation", "Next steps"][index]}</h2>
  <p>The numbers below come from the last four weeks of runs. Each paragraph is long enough to wrap at a narrow width and to read comfortably at a wide one, so a reader can tell how the page reflows.</p>
  <table><tr><th>Week</th><th>Runs</th><th>Median</th></tr><tr><td>W1</td><td>${120 + index}</td><td>${(4.2 + index / 10).toFixed(1)} min</td></tr><tr><td>W2</td><td>${131 + index}</td><td>${(3.9 + index / 10).toFixed(1)} min</td></tr></table>
  <button class="act" id="act-${index + 1}">Open section ${index + 1}</button>
</section>`).join("\n")

const LONG_REPORT_PAGE = `<title>Intake report — four weeks</title><style>
  body{font-family:Geist,Inter,system-ui,sans-serif;margin:0;padding:28px 32px 48px;line-height:1.55}
  h1{font-size:30px;letter-spacing:-.02em;margin:0 0 6px}
  .sub{opacity:.65;margin:0 0 24px}
  .sec{border-top:1px solid rgba(128,128,128,.28);padding:18px 0 22px}
  .sec h2{font-size:19px;margin:0 0 8px}
  table{border-collapse:collapse;margin:10px 0 14px;font-size:13px}
  td,th{border:1px solid rgba(128,128,128,.3);padding:6px 10px;text-align:left}
  .act{font:600 13px Geist,system-ui,sans-serif;padding:8px 12px;border-radius:8px;border:1px solid rgba(128,128,128,.4);background:transparent;color:inherit}
</style>
<h1 id="report-title">Intake report — four weeks</h1>
<p class="sub" id="report-sub">Prepared by the extract worker. Comment on any heading, table or button.</p>
${LONG_REPORT_SECTIONS}
<footer id="report-end">End of report.</footer>`

const KIT_PAGE = `<title>PR #3806 · throttle fix</title>
<h1 id="kit-title">#3806 · Gru verifies CodeRabbit evidence</h1>
<p><span class="tend-chip is-good" id="kit-tests">Tests 338/338</span> <span class="tend-chip is-warn" id="kit-threads">10 threads open</span> <span class="tend-chip is-bad" id="kit-ci">Throttle map not injected</span></p>
<div class="tend-callout is-warn" id="kit-judgment"><strong>Judgment.</strong> The new head fixes the throttle finding, but the throttle map is still read from the module, so tests cannot pin it.</div>
<pre class="mermaid" id="kit-flow">flowchart LR
  review[Review event] --> gate{Throttle?}
  gate -->|over limit| drop[Drop]
  gate -->|ok| verify[Verify evidence]:::accent
</pre>
<div class="tend-pair" id="kit-change"><div data-label="Before"><pre>const limit = THROTTLE[repo]</pre></div><div data-label="After"><pre>const limit = throttle.of(repo)</pre></div></div>
<table class="tend-table" id="kit-table"><tr><th>Check</th><th>State</th></tr><tr><td>Unit tests</td><td>338/338</td></tr><tr><td>Threads</td><td>10 open</td></tr></table>`

const DOC_PAGE = `<title>One gate keeps retries honest</title>
<h1 id="title">One gate keeps retries honest</h1>
<p class="tend-meta" id="metadata">CI trust · two runners · evidence from three attempts</p>
<p id="finding">Retry only checks whose failures disagree. A repeated failure needs a fix, and a flaky failure needs another observation.</p>
<figure class="tend-board" id="flow"><figcaption>One decision before every retry</figcaption></figure>
<h2 id="evidence">Both runners agree on the failure</h2>
<table><tr><th>Check</th><th>Runner A</th><th>Runner B</th></tr><tr id="row-3806"><td>Throttle</td><td>Failed</td><td>Failed</td></tr><tr id="row-3810"><td>Cache</td><td>Passed</td><td>Failed</td></tr></table>
<div class="tend-callout" id="decision">Keep the throttle failure visible; retry the cache check.</div>
<h3 id="change">Inject the policy at the caller</h3>
<pre id="code">const result = await verify({ policy: throttle.of(repo), evidence: runnerFailures, revision: currentHead });</pre>`

const docsStations = (): readonly TendBoardStation[] =>
  htmlCommentsStations([]).map(held => ({ ...held, sessions: held.sessions.map(session =>
    session.id === "w-extract" && session.conversation !== undefined
      ? { ...session, conversation: { ...session.conversation, boards: { review: { name: "Docs on boards", revision: 1, shapes: [
          { id: "doc", kind: "html", x: 40, y: 40, w: 744, h: 700, html: DOC_PAGE },
          { id: "compare", kind: "rect", x: 24, y: 40, w: 160, h: 56, text: "Compare failures", anchor: { page: "doc", element: "flow" } },
          { id: "retry", kind: "rect", x: 240, y: 40, w: 160, h: 56, text: "Retry flaky checks", color: "accent", fill: "wash", anchor: { page: "doc", element: "flow" } },
          { id: "next", kind: "arrow", from: "compare", to: "retry", anchor: { page: "doc", element: "flow" } },
          { id: "row-mark", kind: "ellipse", x: -4, y: -4, w: 670, h: 48, anchor: { page: "doc", element: "row-3806" }, color: "brick" },
          { id: "narrow-doc", kind: "html", x: 840, y: 40, w: 360, h: 900, html: DOC_PAGE },
          { id: "wide-doc", kind: "html", x: 1240, y: 40, w: 1040, h: 700, html: DOC_PAGE },
        ] } } } }
      : session) }))

const phoneDocsStations = (): readonly TendBoardStation[] => docsStations().map(station => ({ ...station, sessions: station.sessions.map(session => {
  const board = session.conversation?.boards?.review
  if (session.id !== "w-extract" || session.conversation === undefined || board === undefined) return session
  return { ...session, conversation: { ...session.conversation, boards: { review: { ...board, shapes: board.shapes.filter(shape => shape.id !== "narrow-doc" && shape.id !== "wide-doc").map(shape => {
    if (shape.kind === "html") return { ...shape, w: 360 }
    if (shape.id === "row-mark" && shape.kind === "ellipse") return { ...shape, w: 304 }
    return shape
  }) } } } }
}) }))

const htmlPagesBoard = (): BoardRecord => ({
  name: "Pages and shapes",
  revision: 7,
  shapes: [
    ...HTML_COMMENTS_SHAPES,
    { id: "report", kind: "html", x: 860, y: 64, w: 420, h: 520, html: LONG_REPORT_PAGE },
    { id: "report-note", kind: "rect", x: 860, y: 620, w: 200, h: 70, text: "Report draft 2", color: "accent" },
    { id: "kit", kind: "html", x: 1340, y: 64, w: 420, h: 520, html: KIT_PAGE },
  ],
})
const htmlPagesStations = (): readonly TendBoardStation[] =>
  s2Stations.map((held) =>
    held.id !== "workers"
      ? held
      : {
          ...held,
          sessions: held.sessions.map((session) =>
            session.id !== "w-extract" || session.conversation === undefined
              ? session
              : { ...session, conversation: { ...session.conversation, boards: { pages: htmlPagesBoard(), empty: { name: "Empty", revision: 0, shapes: [] } } } },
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
    s2Session("c-rank", "rank worker", "running", {
      ...since(14),
      parentId: "w-extract",
      conversation: { ...conversationGlance("running"), model: "moonshot/Kimi K3", thinkingLevel: "xhigh", statusLine: "ranking by project now" },
    }),
    s2Session("c-deadline", "deadline worker", "waiting", {
      ...since(41),
      parentId: "w-extract",
      conversation: { ...conversationGlance("waiting"), model: "moonshot/Kimi K3", thinkingLevel: "xhigh", statusLine: "reading the two scopes", question: "two scopes for THE-4335 — which one?" },
    }),
    s2Session("c-spike", "spike worker", "exited", { ...since(3 * 60), parentId: "w-extract" }),
  ]),
  draw: s2Draws.workers,
  ...fixtureView("workers"),
  },
  {
    ...station("prs", "Pull requests", [s2Session("lane-3268", "fix lane · round 3", "running", since(22))]),
    ...fixtureView("prs"),
    draw: s2PrsBoard,
  },
  { ...station("planner", "Planner", []), ...fixtureView("planner") },
  { ...station("shells", "Shells", []), ...fixtureView("shells") },
  { ...station("toolwrights", "Toolwrights", []), ...fixtureView("toolwrights") },
]

const stationsBoard: readonly TendBoardStation[] = [
  ...s2Stations,
  station("notes", "Notes", []),
]

const s2Transcripts: Readonly<Record<string, { readonly status: string; readonly items: FixtureItem[]; readonly pendingRequests?: unknown[] }>> = {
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
      { ...userItem("Scope THE-4335 — accept net-new Deadline notifications. Keep it small."), at: minutesAgo(43) },
      ...call("t1", "read", { path: "apps/dashboard/lib/notification-center/focus.ts" }, "", "Where do deadlines enter the dashboard?").map((item) => ({ ...item, at: minutesAgo(42) })),
      ...call("t2", "bash", { command: "rg -n 'deadline' apps/pred-eng/src | head -40" }),
      { ...say("Two honest scopes for THE-4335 — pick one. I lean A: B is the lifecycle project Tiago wants broken out separately. lively-zebra holds the grooming notes if you want the background."), at: minutesAgo(41) },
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


const WF_OWNER = "w-extract"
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



const WORKERS_DESK_ROOT = { name: "worker:s-extract", label: "monorepo · main" } as const
const DESK_FOCUS_PATH = "apps/dashboard/lib/notification-center/focus.ts"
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
      case "newWorker":
      case "prestart":
        return new Promise<object>(() => {})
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

const deskCue: DeskReveal = {
  root: WORKERS_DESK_ROOT.name,
  path: DESK_FOCUS_PATH,
  range: { start: { line: 127, column: 0 }, end: { line: 130, column: deskFocusLine(130).length } },
  note: "this is the race",
  revision: deskRevision(DESK_FOCUS_TS, 0),
  at: ago(3),
  by: "agent",
}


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



const WORKERS_FILED_AT = "2026-09-10T09:00:00.000Z"
const brianWorkersStation: TendBoardStation = {
  ...s2Stations[0]!,
  agent: "claude-code",
  agentLabel: "Claude Code",
  launchPreview: {
    program: { id: "codex", label: "Codex" },
    model: { kind: "named", value: "gpt-policy", name: "GPT Policy" },
    effort: { kind: "named", name: "high" },
  },
  draw: {
    ...(s2Draws.workers as object),
    files: { "w-extract": { root: WORKERS_DESK_ROOT.name, label: WORKERS_DESK_ROOT.label, lsp: { kind: "on" } } },
    reveal: { "w-extract": deskCue },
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

const BACKLOG_READ_AT = FIXTURE_NOW - 12 * 60_000
const TEND_PROJECT = { id: "p-tend", name: "Tend" }
const RELAY_PROJECT = { id: "p-relay", name: "Relay" }
const backlogRow = (over: Partial<DrawnRow> & Pick<DrawnRow, "id" | "title" | "status" | "plate" | "headline">): DrawnRow => ({
  url: `https://linear.app/the/issue/${over.id}`, project: TEND_PROJECT, parent: null, priority: "medium", state: "resting", stacked: [],
  isMine: true, isMuted: false, isBlocked: false, blockedBy: [], ageHours: 5, pending: null, actionError: null, canVerifyOutcome: false,
  headlineTone: "none", press: null, isSpecced: true, changedSinceSpec: false, landing: null,
  question: null, draft: null, instruction: null, sessions: {}, session: null, whyNot: { spec: [], start: [] },
  refs: [], ask: null, wait: null, body: "", cycle: 42, spec: null,
  ...over,
})
const backlogSession = (id: string, running: boolean) => ({ id, running, checkout: "", startedAt: BACKLOG_READ_AT, lastActiveAt: BACKLOG_READ_AT, heldBy: null })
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
    backlogRow({ id: "THE-4102", title: "A ticket nobody read", status: "backlog", plate: "later", priority: "none", project: RELAY_PROJECT, headline: "No spec", press: "spec", isSpecced: false, ageHours: 300 }),
    backlogRow({ id: "THE-4001", title: "Not this quarter", status: "backlog", plate: "notNow", priority: "low", headline: "Not now", press: "unmute", isMuted: true, isSpecced: false, ageHours: 900 }),
  ],
  projects: [TEND_PROJECT, RELAY_PROJECT],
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
  unreadable: null,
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

const pantryAt = (minutesAgo: number): string => new Date(FIXTURE_NOW - minutesAgo * 60_000).toISOString()
const pantryDraw = {
  max: 15,
  instances: [
    { id: "89ba3e3a", mode: "shared", state: "stopped", block: 0, dirty: false, digest: "6ff55ba1c2d3", apiUrl: "http://127.0.0.1:58521", stoppedAt: pantryAt(140), leases: [] },
    { id: "778b18e3", mode: "shared", state: "stopped", block: 1, dirty: false, digest: "90b89be1c2d3", apiUrl: "http://127.0.0.1:58821", stoppedAt: pantryAt(300), leases: [] },
    { id: "dda43f3a", mode: "isolated", state: "ready", block: 2, dirty: true, digest: "90751b01c2d3", apiUrl: "http://127.0.0.1:55121", leases: [{ id: "l-489f3703", holder: "sess-6e1a2b3c", name: "Extract sprint grouping", station: "workers", since: pantryAt(164), configured: true }] },
    { id: "913af8ed", mode: "isolated", state: "starting", block: 3, dirty: false, digest: "df9ad701c2d3", leases: [{ id: "l-a14d0b5e", holder: "sess-ad324e1e", name: "Previews v2 prototyping", station: "workers", since: pantryAt(2), configured: false }] },
  ],
  queue: [],
  strays: [
    { project: "claudecover", containers: 12, running: 0 },
    { project: "monorepo", containers: 12, running: 12 },
    { project: "stackcover", containers: 12, running: 0 },
    { project: "the-5529-canvas", containers: 12, running: 0 },
    { project: "the4293review", containers: 12, running: 0 },
  ],
  events: [
    { at: pantryAt(2), text: "Starting an isolated database for Previews v2 prototyping." },
    { at: pantryAt(3), text: "Removed the isolated database on :55021 and its data." },
    { at: pantryAt(3), text: "Released the database Assess deadline notifications held: you released it." },
    { at: pantryAt(10), text: "The isolated database for Assess deadline notifications on :55021 is up." },
  ],
  checkedAt: new Date(FIXTURE_NOW).toISOString(),
}
const upkeepSaid = (tried: string, happened: string, expected: string, evidence: readonly string[] = []) => ({ kind: "report", tried, happened, expected, evidence })
const upkeepCase = (id: string, uplifter: string, title: string, phase: string, source: string, count: number, meta: string, byline: string, said: object, facts: readonly { k: string; v: string }[], outcome: object = { kind: "open" }) => ({
  id, title, phase, source, count, meta, byline, uplifter, said, facts, outcome,
  spec: phase === "speccing" ? null : { problem: "The Push option on a fixer question throws for every ADR, though its caller is the person.", cause: "OPTION_RUNS.push in prs/store.ts refuses ADRs outright.", change: "Record the approval as given by answer and tell the fixer.", tests: "ticks.test.ts: an ADR Push by answer reaches the fixer.", size: "reload" },
})
const ADR_REFUSAL = "#3820 is an ADR: its Push is your own, from its desk."
const upkeepR14 = upkeepCase("R-14", "sess-up-14", "Push on an ADR question refused although Brian pressed it", "ready", "agent", 2, "spec ready · from #3820 fixer in prs", "Reported by #3820 fixer (Claude Code) · joined by 1 other",
  upkeepSaid("Brian pressed Push on my question.", `Tend refused: "${ADR_REFUSAL}"`, "His Push approves the held commit and I push it."),
  [{ k: "Action", v: "actions.prs.choose {\"pr\":3820,\"option\":0}" }, { k: "Answer", v: `unknown · ${ADR_REFUSAL}` }, { k: "Session", v: "lucky-otter · prs · brian_theoai_ai@dev-brian" }, { k: "Agent", v: "Claude Code · claude-opus-5-5" }, { k: "Build", v: "0.0.1-alpha.89 · station prs 7621123774930893718" }])
const upkeepDraw = {
  needs: 2,
  agents: {
    uplifters: [{ id: "claude-code:claude-opus-5-5", label: "Claude Code · claude-opus-5-5" }, { id: "pi:openai-codex/gpt-6.1-sol", label: "Pi · openai-codex/gpt-6.1-sol" }],
    watcher: { id: "pi:openai-codex/gpt-6-luna", label: "Pi · openai-codex/gpt-6-luna" },
    offered: [
      { id: "claude-code:claude-opus-5-5", label: "Claude Code · claude-opus-5-5" },
      { id: "claude-code:claude-haiku-4-5", label: "Claude Code · claude-haiku-4-5" },
      { id: "pi:openai-codex/gpt-6.1-sol", label: "Pi · openai-codex/gpt-6.1-sol" },
      { id: "pi:openai-codex/gpt-6-luna", label: "Pi · openai-codex/gpt-6-luna" },
    ],
  },
  watcher: {
    on: true, session: "sess-up-luna", lastPassAt: new Date(FIXTURE_NOW - 2 * 60_000).toISOString(), filtered: 41, sent: 3, filed: 1,
    groups: [
      { key: "local\ngit", machine: "brian_theoai_ai@dev-brian", kind: "git", message: "[tend] actions.prs.pushPrepared failed: git push origin HEAD: fatal: not a git repository", count: 3, detail: [] },
      { key: "local\nrelay", machine: "local", kind: "error", message: "[tend] a source publication relay pass failed:", count: 91, detail: [] },
      { key: "local\nthrew", machine: "local", kind: "threw", message: "[tend] actions.workers.answer threw TypeError: Cannot read properties of undefined (reading 'head')", count: 1, detail: [] },
    ],
  },
  tiers: [
    { phase: "ready", label: "Needs your go-ahead", cases: [upkeepR14,
      upkeepCase("R-13", "sess-up-13", "The fold above the chat reads as a heavy grey band", "ready", "you", 1, "spec ready · from you", "Started by you",
        { kind: "conversation" }, [{ k: "Page", v: "Pull requests · #3851" }])] },
    { phase: "speccing", label: "Writing the spec", cases: [
      upkeepCase("R-15", "sess-up-15", "Tend ran git outside a repository when pushing a prepared commit", "speccing", "log watcher", 3, "uplifter writing the spec · from the log watcher", "Filed by the log watcher (Pi · openai-codex/gpt-6-luna)",
        upkeepSaid("pushPrepared on #3820.", "git exited 128: not a git repository.", "A push from the fixer clone.", ["2026-10-09T11:40:02.118Z error [tend] actions.prs.pushPrepared failed: git push origin HEAD: fatal: not a git repository"]), [{ k: "Build", v: "0.0.1-alpha.89" }])] },
    { phase: "building", label: "Building", cases: [
      upkeepCase("R-16", "sess-up-16", "Switching a devbox conversation to Claude Code says the machine is unreachable", "building", "you", 4, "uplifter building · from you", "Reported by you",
        { kind: "conversation" }, [{ k: "Page", v: "Workers · lucky-otter" }])] },
    { phase: "done", label: "Done", cases: [
      upkeepCase("R-11", "sess-up-11", "An HTML page on the board eats the wheel", "done", "you", 1, "landed in 27890b377 · from you", "Reported by you",
        { kind: "conversation" }, [], { kind: "landed", commit: "27890b377", size: "install" })] },
  ],
}
const upkeepStations: readonly TendBoardStation[] = [
  ...s2Stations,
  {
    ...station("upkeep", "Upkeep", [
      { ...s2Session("sess-up-luna", "Log watcher · Pi · openai-codex/gpt-6-luna", "idle"), machine: "local" },
      { ...s2Session("sess-up-14", "R-14 · spec · Push on an ADR question refused although Brian pressed it", "idle"), machine: "local" },
      { ...s2Session("sess-up-13", "R-13 · spec · The fold above the chat reads as a heavy grey band", "idle"), machine: "local" },
      { ...s2Session("sess-up-15", "R-15 · spec · Tend ran git outside a repository", "running"), machine: "local" },
      { ...s2Session("sess-up-16", "R-16 · build · Switching a devbox conversation to Claude Code", "running"), machine: "local" },
    ]),
    draw: upkeepDraw,
    ...fixtureView("brian-upkeep"),
  },
]

const pantryStations: readonly TendBoardStation[] = [
  ...s2Stations,
  { ...station("pantry", "Pantry", []), draw: pantryDraw, ...fixtureView("brian-pantry") },
]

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
const prRow = (over: Partial<Omit<PrRow, "decision" | "plateLabel" | "isWorking" | "isLanded">> & Pick<PrRow, "number" | "title" | "plate" | "state" | "headline">): PrRow => {
  const row: Omit<PrRow, "decision"> = {
  url: `https://github.com/example-org/monorepo/pull/${over.number}`, ticket: null, project: null, isLanding: false, author: "dev-brian", head: `${over.number}a1b2c3d4e5f6`, branch: `brian/the-${over.number}`, base: "main",
  isMine: true, isDraft: false, isMuted: false, isStopping: false, landing: null, pending: null, waits: [], actionError: null, canVerifyOutcome: false, waitingHours: 3, parent: null, stackedOn: null, alsoAsked: [],
  laterGroup: null, headlineTone: "none", headlineGate: null, press: null, next: null, then: [], gates: prGates(["ok", "none", "ok", "none"]),
  question: null, draft: null, held: null, reviewOnDesk: null, isReviewPublic: false, session: null, instruction: null, canSendToWorkers: false, departure: null, whyNot: { fix: ["nothing owed"], review: ["yours"] }, why: [],
  work: { fix: { owed: [], inProgress: [], handled: [], suspended: null }, review: { owed: [], inProgress: [], handled: [], suspended: null } },
  ...over,
  ...placed(over.plate, over.state),
  }
  return { ...row, decision: decisionOf(row) }
}
const PRS_READ_AT = PRS_LANES_NOW - 2 * 60_000
const liveRead = (number: number, counts: Omit<PrChecks, "head">, over: Partial<Omit<PrReading, "checks">> = {}): PrReading => ({ checks: { kind: "live", at: PRS_READ_AT, checks: { head: `${number}a1b2c3d4e5f6`, ...counts } }, base: "main", hasConflicts: false, queue: { kind: "none" }, ...over })
const listRead = (over: Partial<Omit<PrReading, "checks">> = {}): PrReading => ({ checks: { kind: "unread" }, base: "main", hasConflicts: false, queue: { kind: "none" }, ...over })
const prSession = (id: string, running: boolean): PrRow["session"] => ({ id, running, checkout: `/clones/${id}`, startedAt: PRS_LANES_NOW - 22 * 60_000, lastActiveAt: PRS_LANES_NOW - 60_000, heldBy: null })
const prsLanesDraw: PrsDrawLike = {
  rows: [
    prRow({ number: 5172, title: "fix(gc): portfolio matter import tolerates empty counsel rows", plate: "needsYou", state: "needs", headline: "Fix ready · held: touches the deadline migration", headlineTone: "warn", press: "push", landing: { by: "fix", stamp: "5172a1b2c3d4e5f6", land: false, why: "touches the deadline migration", heldFor: ["bigger-than-ask"] }, held: { side: "fix", conversation: "fix-5172", heldFor: ["bigger-than-ask"], explains: "5172a1b2c3d4e5f6" }, next: "CI · green on the fix", then: ["Review · waiting for approval"], gates: prGates(["ok", "none", "ok", "none"]), session: prSession("fix-5172", false), waitingHours: 3 }),
    prRow({ number: 5188, title: "refactor(auth): route scopes read the organization role once", author: "alanpog", isMine: false, plate: "needsYou", state: "needs", headline: "Review ready · held: caching the role, as the reviewer asked, would serve a stale role after a change", headlineTone: "warn", press: "post", landing: { by: "review", stamp: "5188a1b2c3d4e5f6", land: false, why: "caching the role, as the reviewer asked, would serve a stale role after a change", heldFor: ["disagree"] }, draft: { kind: "reviewed", head: "5188a1b2c3d4e5f6", summary: "The scope read is right; the reviewer's ask to cache it would hide a stale role.", verdict: "APPROVE", findings: ["`roleOf` is read twice per request — once here, once in the guard."], land: false, heldFor: ["disagree"], why: "caching the role, as the reviewer asked, would serve a stale role after a change" }, held: { side: "review", conversation: "review-5188", heldFor: ["disagree"], explains: "5188a1b2c3d4e5f6" }, session: prSession("review-5188", false), isReviewPublic: true, whyNot: { fix: ["not yours"], review: [] }, waitingHours: 26 }),
    prRow({ number: 5166, title: "feat(pl): bellwether cohort view reads the MDL pipeline snapshot", plate: "needsYou", state: "needs", headline: "conflict with main", headlineTone: "bad", headlineGate: "rebase", press: "fix", next: "Rebase · conflict with main", then: ["Review · waiting for approval"], gates: prGates(["none", "none", "bad", "none"]), whyNot: { fix: [], review: ["yours"] }, waitingHours: 50 }),
    prRow({ number: 5201, title: "feat(ingest): stream CCI fingerprints through the queue", author: "tiago", isMine: false, plate: "needsYou", state: "needs", headline: "asked you", headlineTone: "warn", headlineGate: "review", press: "review", whyNot: { fix: ["not yours"], review: [] }, waitingHours: 31 }),
    prRow({ number: 5185, title: "feat(cci): dedupe processing units by workspace-scoped fingerprint", plate: "working", state: "working", headline: "fixing", headlineTone: "ok", press: "stop", next: "CI · failing", then: [], gates: prGates(["bad", "none", "ok", "none"]), session: prSession("fix-5185", true), waitingHours: 1 }),
    prRow({ number: 5190, title: "chore(ci): pin bun 1.3.2 in the runner image", plate: "landed", state: "resting", headline: "Pushed · one-line bump, tests green", headlineTone: "ok", landing: { heldFor: [], by: "fix", stamp: "5190a1b2c3d4e5f6", land: true, why: "one-line bump, tests green" }, next: "CI · running", then: ["Review · waiting for approval"], gates: prGates(["warn", "none", "ok", "none"]), session: prSession("fix-5190", false), waitingHours: 0.2 }),
    prRow({ number: 5194, title: "docs(adr): workspace scoping for the GC portfolio", author: "mariana", isMine: false, plate: "landed", state: "resting", headline: "Reviewed · one finding, already addressed on the thread", headlineTone: "ok", landing: { heldFor: [], by: "review", stamp: "5194a1b2c3d4e5f6", land: true, why: "one finding, already addressed on the thread" }, session: prSession("review-5194", false), whyNot: { fix: ["not yours"], review: ["reviewed at this head"] }, waitingHours: 5 }),
    prRow({ number: 5180, title: "feat(devservers): least-privilege sandbox-secret access", plate: "yours", state: "working", headline: "ready — turn auto merge on", headlineTone: "ok", headlineGate: "land", press: "autoMerge", next: "Merge · ready — turn auto merge on", then: [], gates: prGates(["ok", "ok", "ok", "none"]), waitingHours: 9 }),
    prRow({ number: 5203, title: "chore(ci): split the e2e matrix by product", author: "kaio", isMine: false, plate: "volunteers", state: "resting", headline: "", whyNot: { fix: ["not yours"], review: [] }, waitingHours: 14 }),
    prRow({ number: 5150, title: "fix(pl): bellwether export loses the plaintiff's county", author: "kaio", isMine: false, plate: "later", state: "resting", laterGroup: "with-author", headline: "not asked", whyNot: { fix: ["not yours"], review: ["not asked"] }, waitingHours: 40 }),
  ],
  projects: [],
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
const PRS_READY_HEAD = "5212a1b2c3d4e5f6"
const prsReadyDraw: PrsDrawLike = {
  ...prsLanesDraw,
  rows: [
    ...prsLanesDraw.rows,
    prRow({
      number: 5212, title: "feat(workers): the self-review lands before the PR leaves draft", plate: "landed", state: "resting",
      headline: "Ready · Approved · clean and small", headlineTone: "ok",
      landing: { heldFor: [], by: "self-review", stamp: PRS_READY_HEAD, land: true, why: "clean and small", verdict: "APPROVE" },
      next: "Review · waiting for approval", then: [], gates: prGates(["ok", "warn", "ok", "none"]),
      reviewOnDesk: { kind: "reviewed", head: PRS_READY_HEAD, summary: "Small and covered; nothing to change.", verdict: "APPROVE", findings: [], land: true, heldFor: [], why: "clean and small" },
      waitingHours: 0.5,
    }),
  ],
  readings: { ...prsLanesDraw.readings, 5212: listRead() },
}
const prsVerifyDraw: PrsDrawLike = {
  ...prsLanesDraw,
  rows: prsLanesDraw.rows.map((row) => row.number === 5188
    ? { ...row, actionError: "This review may already be on GitHub. Verify outcome before trying again.", canVerifyOutcome: true }
    : row),
}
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

export const ARRIVAL_AFTER_MS = 2500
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
const REMEMBERED_EXTRACT_DESK =
  '{"v":1,"opened":["files","board","chat"],"sizes":{"files":6,"board":4,"chat":3},"tucked":["board"],"file":"apps/dashboard/lib/notification-center/focus.ts"}'
const rememberedWorkersStation: TendBoardStation = {
  ...brianWorkersStation,
  sessions: brianWorkersStation.sessions.map((session) =>
    session.id === "w-extract" ? { ...session, desk: REMEMBERED_EXTRACT_DESK } : session,
  ),
}
const s2RememberedDeskStations: readonly TendBoardStation[] = [rememberedWorkersStation, ...s2Stations.slice(1)]
const LOST_EXTRACT_DESK =
  '{"v":1,"opened":["files","terminal","chat"],"sizes":{"files":6,"terminal":4,"chat":3},"tucked":[],"file":"apps/dashboard/lib/notification-center/focus.ts"}'
const lostWorkersStation: TendBoardStation = {
  ...brianWorkersStation,
  sessions: brianWorkersStation.sessions.map((session) =>
    session.id === "w-extract" ? { ...session, desk: LOST_EXTRACT_DESK } : session,
  ),
}
const s2LostDeskStations: readonly TendBoardStation[] = [lostWorkersStation, ...s2Stations.slice(1)]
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
const unreachableFrame = (machineId: string): TendBoardStation["frame"] => ({
  kind: "reconnecting",
  detail: `The machine "${machineId}" is unreachable.`,
})

const machineStations: readonly TendBoardStation[] = [
  ...populatedStations,
  station(
    "builders",
    "Builders",
    [
      session("sess-b1", "TICKET-131 · sidecar bundle"),
      session("sess-b2", "TICKET-129 · flake pin", false),
    ],
    unreachableFrame("dev-cloud"),
  ),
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
        return Promise.resolve(
          [
            `const runtime = globalThis[globalThis.Symbol.for("tend.view.react")]`,
            `export default (props) => runtime.createElement("p", null, props.draw.stacks.length)`,
          ].join("\n"),
        )
    }
  }

export type ViewRecoveryFixture = "fetch-retried" | "crash-again" | "reload-fixed"
const recoveringViewHref = (kind: ViewRecoveryFixture): string => `/fixture-views/workers-recovering-${kind}.js`
const recoveringViewStations = (kind: ViewRecoveryFixture): readonly TendBoardStation[] =>
  s2Stations.map((entry) =>
    entry.id === "workers"
      ? {
          ...entry,
          view: { href: recoveringViewHref(kind), fingerprint: `fixture-workers-recovering-${kind}` },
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
        fetches += 1
        return fetches === 1
          ? Promise.reject(new Error("The Tend daemon answered 503 for this view bundle. Retry when it is back."))
          : fetchFixtureView("/fixture-views/workers.js")
      case "crash-again":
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
const reloadWorkersViewTo =
  (view: NonNullable<TendBoardStation["view"]>): NonNullable<FakeTendClientOptions["reloadStation"]> =>
  async (stationId) => {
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
          entry.id === stationId ? { ...entry, view } : entry,
        ),
      },
    })
    return { fingerprint: view.fingerprint, revision: state.snapshot.revision + 1 }
  }
const reloadFixedWorkersView = reloadWorkersViewTo(fixtureView("workers").view)

export const HELD_WORKERS_VIEW: NonNullable<TendBoardStation["view"]> = {
  href: "/fixture-views/workers-held.js",
  fingerprint: "fixture-workers-held",
}
const lastGoodViewStations: readonly TendBoardStation[] = s2Stations.map((entry) =>
  entry.id === "workers"
    ? { ...entry, ...fixtureView("workers") }
    : entry,
)
export const lastGoodViewBundle = (href: string): Promise<string> =>
  href === HELD_WORKERS_VIEW.href ? new Promise<string>(() => {}) : fetchFixtureView(href)
const reloadHeldWorkersView = reloadWorkersViewTo(HELD_WORKERS_VIEW)

const requestStations: readonly TendBoardStation[] = populatedStations.map((station) =>
  station.id === "workers"
    ? { ...station, requests: { waiting: 2, asked: 1 } }
    : station.id === "pr-babysitters"
      ? { ...station, requests: { waiting: 0, asked: 1 } }
      : station,
)

const REQUESTS_OPENED = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString()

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
  "board-links": ready(linksStations),
  "board-links-dark": ready(linksStations, "dark"),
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
  stale: unavailable("light", { revision: 7, stations: populatedStations }),
  kit: ready([]),
  "kit-dark": ready([], "dark"),
  "smart-search": ready([{ ...s2Stations[1]!, draw: s2PrsBoard }]),
  "smart-search-dark": ready([{ ...s2Stations[1]!, draw: s2PrsBoard }], "dark"),
  "prs-market": ready([{ ...s2Stations[1]!, draw: s2MarketBoard }], "light", s2Pins),
  "prs-market-dark": ready([{ ...s2Stations[1]!, draw: s2MarketBoard }], "dark", s2Pins),
  "prs-desk": ready(s2DeskStations, "light", s2Pins),
  "prs-desk-dark": ready(s2DeskStations, "dark", s2Pins),
  "prs-desk-3473": ready([{ ...s2Stations[1]!, draw: s2MarketDeskBoard }], "light", s2Pins),
  shell: ready(s2Stations, "light", s2Pins),
  "shell-dark": ready(s2Stations, "dark", s2Pins),
  "html-comments": ready(htmlCommentsStations(HTML_COMMENTS_SEEDED), "light", s2Pins),
  "html-comments-dark": ready(htmlCommentsStations(HTML_COMMENTS_SEEDED), "dark", s2Pins),
  "html-comments-fresh": ready(htmlCommentsStations([]), "light", s2Pins),
  "html-comments-fresh-dark": ready(htmlCommentsStations([]), "dark", s2Pins),
  "html-pages": ready(htmlPagesStations(), "light", s2Pins),
  "html-pages-dark": ready(htmlPagesStations(), "dark", s2Pins),
  "docs": ready(docsStations(), "light", s2Pins),
  "docs-dark": ready(docsStations(), "dark", s2Pins),
  "docs-phone": ready(phoneDocsStations(), "light", s2Pins),
  "html-pages-many": ready(manyPagesStations(), "light", s2Pins),
  stations: ready(stationsBoard, "light", s2Pins),
  agents: ready(stationsBoard, "light", s2Pins),
  "stations-dark": ready(stationsBoard, "dark", s2Pins),
  "shell-subagents": ready(s2SubagentStations, "light", s2Pins),
  "shell-subagents-dark": ready(s2SubagentStations, "dark", s2Pins),
  "gone-links": ready(goneLinkStations, "light", s2Pins),
  "gone-links-dark": ready(goneLinkStations, "dark", s2Pins),
  "owned-stations": ready(ownedStations, "light", s2Pins),
  "owned-stations-dark": ready(ownedStations, "dark", s2Pins),
  "workflow-board": ready(workflowBoardStations(), "light", s2Pins),
  "workflow-board-dark": ready(workflowBoardStations(), "dark", s2Pins),
  "evidence-cards": ready(evidenceCardStations, "light", s2Pins),
  "evidence-cards-dark": ready(evidenceCardStations, "dark", s2Pins),
  "shell-terminal": ready(s2TerminalStations, "light", s2Pins),
  "shell-terminal-dark": ready(s2TerminalStations, "dark", s2Pins),
  "shell-terminal-lost": ready(s2TerminalStations, "light", s2Pins),
  "shell-empty": ready([]),
  "shell-empty-dark": ready([], "dark"),
  "shell-presence": ready(s2PresenceStations, "light", s2Pins),
  "shell-presence-dark": ready(s2PresenceStations, "dark", s2Pins),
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
  "view-crashed-daemon-lost": unavailable("light", ready(viewFailureStations.crash, "light", s2Pins).snapshot),
  "view-crashed-daemon-lost-dark": unavailable("dark", ready(viewFailureStations.crash, "dark", s2Pins).snapshot),
  "view-last-good": ready(lastGoodViewStations, "light", s2Pins),
  "view-last-good-dark": ready(lastGoodViewStations, "dark", s2Pins),
  "desk-workers": ready(s2WorkersDeskStations, "light", s2Pins),
  "desk-cards": ready(s2CardDeskStations, "light", s2Pins),
  "desk-cards-dark": ready(s2CardDeskStations, "dark", s2Pins),
  "desk-cards-arrival": ready(s2ArrivalDeskStations, "light", s2Pins),
  "desk-workers-dark": ready(s2WorkersDeskStations, "dark", s2Pins),
  "desk-workers-remembered": ready(s2RememberedDeskStations, "light", s2Pins),
  "desk-workers-remembered-dark": ready(s2RememberedDeskStations, "dark", s2Pins),
  "desk-workers-dropped": ready(s2LostDeskStations, "light", s2Pins),
  "desk-workers-dropped-dark": ready(s2LostDeskStations, "dark", s2Pins),
  "workers-setup": ready(s2WorkersDeskStations, "light", s2Pins),
  "workers-setup-dark": ready(s2WorkersDeskStations, "dark", s2Pins),
  "workers-mixed": ready(s2MixedWorkersStations, "light", s2Pins),
  "workers-mixed-dark": ready(s2MixedWorkersStations, "dark", s2Pins),
  backlog: ready(backlogStations, "light", s2Pins),
  "backlog-dark": ready(backlogStations, "dark", s2Pins),
  upkeep: ready(upkeepStations, "light", s2Pins),
  "upkeep-dark": ready(upkeepStations, "dark", s2Pins),
  pantry: ready(pantryStations, "light", s2Pins),
  "pantry-dark": ready(pantryStations, "dark", s2Pins),
  "prs-lanes": ready(prsLanesStations, "light", s2Pins),
  "prs-verify": ready(prsLanesStations.map((held) => (held.id === "prs" ? { ...held, draw: prsVerifyDraw } : held)), "light", s2Pins),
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


const archivedEntries: readonly TendArchivedSession[] = [
  {
    stationId: "pr-babysitters",
    id: "sess-04",
    callsign: callsignOf("sess-04", new Set()),
    displayName: "PR #4 · logging groundwork",
  },
  { stationId: "workers", id: "sess-w0", callsign: callsignOf("sess-w0", new Set()), displayName: "" },
  {
    stationId: "planner",
    id: "sess-p2",
    callsign: callsignOf("sess-p2", new Set()),
    displayName: "Q3 roadmap sketch",
  },
]

const refuseSpeakably = () =>
  Promise.reject(new Error("There is no daemon behind this board."))

const unstagedVerbs = {
  revive: refuseSpeakably,
  move: refuseSpeakably,
  archive: refuseSpeakably,
  rename: refuseSpeakably,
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
    name: input.name,
    mimeType: input.mimeType,
    sizeBytes: input.content.size,
  }),
  discard: async () => {},
}

const workersDeskClientOptions: FakeTendClientOptions = {
  chat: s2Chat("w-extract"),
  machineFiles: fixtureMachineFiles,
  fetchViewBundle: fetchFixtureView,
  dispatchAction: filesDispatcher({ stationId: "workers", root: WORKERS_DESK_ROOT }),
}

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
  "prs-verify": { chat: s2Chat("review-5188"), fetchViewBundle: fetchFixtureView, dispatchAction: async (_station, action) => { if (action === "reconcile") throw new Error("No matching GitHub review was found. The report remains uncertain."); return {} } },
  "prs-ready": { fetchViewBundle: fetchFixtureView },
  "prs-ready-dark": { fetchViewBundle: fetchFixtureView },
  "prs-lanes-dark": { fetchViewBundle: fetchFixtureView },
  shell: { chat: s2Chat("w-extract"), machineFiles: fixtureMachineFiles, fetchViewBundle: fetchFixtureView },
  archived: { sessions: archivedSessionVerbs },
  "archived-dark": { sessions: archivedSessionVerbs },
  mail: { sessions: mailSessionVerbs },
  "mail-dark": { sessions: mailSessionVerbs },
  pending: { reloadStation: () => new Promise(() => {}) },
  "pending-dark": { reloadStation: () => new Promise(() => {}) },
  whiteboard: { chat: settledChat, machineFiles: fixtureMachineFiles, patchBoard: applyWhiteboardPatch },
  "whiteboard-dark": { chat: settledChat, machineFiles: fixtureMachineFiles, patchBoard: applyWhiteboardPatch },
  "board-links": { chat: settledChat, machineFiles: fixtureMachineFiles, sessions: archivedSessionVerbs },
  "board-links-dark": { chat: settledChat, machineFiles: fixtureMachineFiles, sessions: archivedSessionVerbs },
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
  "html-pages": { chat: s2Chat("w-extract"), machineFiles: fixtureMachineFiles, fetchViewBundle: fetchFixtureView, patchBoard: applyWhiteboardPatch, boardComments: visualBoardCommentsPort() },
  "html-pages-dark": { chat: s2Chat("w-extract"), machineFiles: fixtureMachineFiles, fetchViewBundle: fetchFixtureView, patchBoard: applyWhiteboardPatch, boardComments: visualBoardCommentsPort() },
  "docs": { chat: s2Chat("w-extract"), machineFiles: fixtureMachineFiles, fetchViewBundle: fetchFixtureView, patchBoard: applyWhiteboardPatch, boardComments: visualBoardCommentsPort() },
  "docs-phone": { chat: s2Chat("w-extract"), machineFiles: fixtureMachineFiles, fetchViewBundle: fetchFixtureView, patchBoard: applyWhiteboardPatch, boardComments: visualBoardCommentsPort() },
  "docs-dark": { chat: s2Chat("w-extract"), machineFiles: fixtureMachineFiles, fetchViewBundle: fetchFixtureView, patchBoard: applyWhiteboardPatch, boardComments: visualBoardCommentsPort() },
  "html-pages-many": { chat: s2Chat("w-extract"), machineFiles: fixtureMachineFiles, fetchViewBundle: fetchFixtureView, patchBoard: applyWhiteboardPatch, boardComments: visualBoardCommentsPort() },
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
  backlog: { chat: s2Chat("spec-4335"), machineFiles: fixtureMachineFiles, fetchViewBundle: fetchFixtureView, dispatchAction: async () => ({}) },
  "backlog-dark": { chat: s2Chat("spec-4335"), machineFiles: fixtureMachineFiles, fetchViewBundle: fetchFixtureView, dispatchAction: async () => ({}) },
  upkeep: { chat: s2Chat("sess-up-14"), machineFiles: fixtureMachineFiles, fetchViewBundle: fetchFixtureView, dispatchAction: async () => ({}) },
  "upkeep-dark": { chat: s2Chat("sess-up-14"), machineFiles: fixtureMachineFiles, fetchViewBundle: fetchFixtureView, dispatchAction: async () => ({}) },
  pantry: { fetchViewBundle: fetchFixtureView, dispatchAction: async () => ({}) },
  "pantry-dark": { fetchViewBundle: fetchFixtureView, dispatchAction: async () => ({}) },
}

let wiredClient: FakeTendClient | undefined
export const wireVisualWhiteboard = (client: FakeTendClient): void => {
  wiredClient = client
}
export const readVisualBoard = (session: string, board: string): BoardRecord | undefined => wiredClient?.getState().snapshot?.stations.flatMap(station => station.sessions).find(held => held.id === session)?.conversation?.boards?.[board]

export async function applyWhiteboardPatch(input: {
  session?: string
  board: string
  ops: BoardOp[]
  expectedRevision?: number
}): Promise<void> {
  const client = wiredClient
  if (client === undefined) return
  const state = client.getState()
  if (state.status !== "ready" || state.snapshot === undefined) return
  const written = document.documentElement
  written.dataset.visualPatches = String(Number(written.dataset.visualPatches ?? 0) + 1)
  const apply = (board: BoardRecord | undefined): BoardRecord | undefined => {
    if (input.expectedRevision !== undefined && (board?.revision ?? 0) !== input.expectedRevision) throw new Error("The board revision changed.")
    let held = applyOpsLocally(board, input.ops)
    if (held === undefined) return undefined
    const revision = held.revision
    let minted = 0
    for (const op of input.ops) {
      if (op.op === "edit") {
        const page: BoardShape | undefined = held.shapes.find(shape => shape.id === op.id)
        if (page?.kind !== "html") throw new Error("The label belongs to a page.")
        const doc = new DOMParser().parseFromString(page.html, "text/html")
        const named = [...doc.querySelectorAll("[id]")].filter(element => element.id === op.element)
        const element = named[0]
        if (named.length !== 1 || element === undefined || [...element.childNodes].some(node => node.nodeType !== 3) || element.textContent !== op.before) throw new Error("The label changed.")
        element.textContent = op.after
        const html = doc.documentElement.outerHTML
        const edited: BoardShape = { ...page, html }
        held = { ...held, shapes: held.shapes.map((shape): BoardShape => shape.id === page.id ? edited : shape) }
      }
      if (op.op === "edit" || op.op === "mark") held = { ...personArtifact({ ...held, revision: revision - 1 }, op, htmlCommentsAt(0), `bc-${revision}-${minted += 1}`), revision }
    }
    return held
  }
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

export const getVisualClientOptions = (
  name: string,
): FakeTendClientOptions | undefined => {
  const options = visualClientOptions[name]
  return ["archived", "archived-dark", "board-links", "board-links-dark"].includes(name)
    ? { ...options, boardArchive: archivedBoardPort() }
    : options
}
