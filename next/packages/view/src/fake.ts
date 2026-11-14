import {
  type At,
  addRegion,
  AskId,
  CORE_SOURCES,
  GARDEN_TEMPLATE,
  GardenId,
  gardenOfSession,
  HOME,
  HOME_ROLE,
  lockedBoard,
  PageId,
  RegionId,
  RoleId,
  RoleName,
  SessionId,
  starterBoard,
  TemplateId,
  TendyId,
  ThreadId,
  withProposal,
  type Ask,
  type Changed,
  type CodeTendy,
  type Garden,
  type GardenBoard,
  type Parsed,
  type RoleInfo,
  type SafetySetting,
  type Template,
  type WorkState,
} from "../../protocol/src/index"
import type { Tendy, Data, HeldGarden } from "./index"

export const FIXTURE_NOW = Date.parse("2026-11-11T11:30:00.000Z")

const BUILDER = RoleId.spelled("builder")
const FIXER = RoleId.spelled("fixer")
const PLAN = RoleId.spelled("plan")
const PANTRY = RoleId.spelled("pantry")
const GATE = RoleId.spelled("safety-gate")
const UPKEEP = RoleId.spelled("upkeep")

const BILLING = GardenId.spelled("billing")
const PAIRING = GardenId.spelled("pairing")
const ROUNDING = GardenId.spelled("rounding")

const JUNIPER = SessionId.spelled("s-juniper")
const MOSS = SessionId.spelled("s-moss")
const TIDAL_WREN = SessionId.spelled("s-tidal-wren")
const QUIET_HERON = SessionId.spelled("s-quiet-heron")
const CALM_MOTH = SessionId.spelled("s-calm-moth")
const DUSK_OTTER = SessionId.spelled("s-dusk-otter")
const FERN = SessionId.spelled("s-fern")
const EMBER = SessionId.spelled("s-ember")
const REED = SessionId.spelled("s-reed")

const SAFETY_GATE = TendyId.spelled("safety-gate")

const ASK_CAP = AskId.spelled("ask-cap")
const ASK_GATE = AskId.spelled("ask-gate")

const NOTES = PageId.spelled("rounding-notes")
const PLAN_REGION = RegionId.spelled("plan")

const roleOf = (id: RoleId, name: string, slot: number, codeOnly: boolean): RoleInfo => ({ id, name, slot, codeOnly, base: true, pickable: true })

const ROLES: readonly RoleInfo[] = [
  { id: HOME_ROLE, name: "Home", slot: 0, codeOnly: false, base: false, pickable: false },
  roleOf(BUILDER, "Builder", 1, false),
  roleOf(FIXER, "Fixer", 2, false),
  roleOf(PLAN, "Plan", 3, false),
  roleOf(PANTRY, "Pantry", 4, true),
  roleOf(GATE, "Safety gate", 5, true),
  roleOf(UPKEEP, "Upkeep", 6, true),
]

const templateOf = (outcome: Parsed): Template => {
  if (outcome.kind === "refused") throw new Error(outcome.reasons.join("\n"))
  return outcome.template
}

const boardOf = (outcome: Changed): GardenBoard => {
  if (outcome.kind === "refused") throw new Error(outcome.reasons.join("\n"))
  return outcome.board
}

const withPlan = (): GardenBoard =>
  lockedBoard(
    templateOf(
      addRegion(
        starterBoard("garden").template,
        { id: PLAN_REGION, title: "Plan", area: { column: 1, row: 3, columns: 12, rows: 1 }, component: "drawn", source: { name: "garden.drawing", params: { drawing: "plan" } } },
        CORE_SOURCES,
      ),
    ),
  )

const withRemoval = (): GardenBoard =>
  boardOf(withProposal(starterBoard("garden"), { kind: "remove", region: "canvas" }, { id: "p-pairing-1", by: { kind: "tendy", sessionId: FERN }, at: "2026-11-11T11:10:00Z" }, CORE_SOURCES))

const gardenOf = (id: GardenId, name: string, goal: string | null, slot: number, safety: SafetySetting, within: GardenId | null): Garden => ({
  id,
  name,
  goal,
  endCondition: null,
  endMet: null,
  roles: within === null ? [] : [BUILDER, FIXER, PLAN],
  slot,
  machine: "local",
  notes: [],
  plan: null,
  safety,
  template: within === null ? TemplateId.spelled("home") : GARDEN_TEMPLATE,
  within,
})

const gardens = (): readonly HeldGarden[] => [
  { garden: gardenOf(HOME, "Home", null, 0, "reviewing", null), board: starterBoard("home"), tendy: JUNIPER },
  { garden: gardenOf(BILLING, "Billing rewrite", "Bill every plan by usage.", 1, "reviewing", HOME), board: starterBoard("garden"), tendy: MOSS },
  { garden: gardenOf(PAIRING, "Phone pairing", "Pair a phone in one scan.", 2, "yolo", HOME), board: withRemoval(), tendy: FERN },
  { garden: gardenOf(ROUNDING, "Rounding rules", "One rounding rule for every invoice.", 3, "reviewing", BILLING), board: starterBoard("garden"), tendy: REED },
]

type Planted = {
  readonly session: SessionId
  readonly role: RoleId
  readonly garden: GardenId
  readonly state: WorkState
  readonly startedBy: SessionId | null
  readonly machine: string
  readonly line: string
  readonly activeAt: At
  readonly gated: boolean
  readonly board: GardenBoard
}

const tendyOf = ({ session, role, garden, state, startedBy, machine, line, activeAt, gated, board }: Planted): Tendy => ({
  session,
  callsign: session.slice("s-".length),
  role,
  garden,
  startedBy,
  machine,
  state,
  line,
  startedAt: "2026-11-11T09:00:00.000Z",
  activeAt,
  gated,
  board,
})

const plant = (session: SessionId, role: RoleId, garden: GardenId, state: WorkState): Planted => ({
  session,
  role,
  garden,
  state,
  startedBy: null,
  machine: "local",
  line: "",
  activeAt: "2026-11-11T11:20:00.000Z",
  gated: true,
  board: starterBoard("garden"),
})

const tendies = (): readonly Tendy[] =>
  [
    { ...plant(JUNIPER, HOME_ROLE, HOME, { kind: "done", handedTo: null }), board: starterBoard("blank") },
    { ...plant(MOSS, BUILDER, BILLING, { kind: "working", verb: "shipping slice 3" }), line: "Slice 3 is up; the rounding cap waits on you.", board: withPlan() },
    plant(TIDAL_WREN, FIXER, BILLING, { kind: "waitingOnYou", ask: ASK_CAP, since: "2026-11-11T10:49:00Z" }),
    plant(QUIET_HERON, FIXER, BILLING, { kind: "waits", forStep: "spec" }),
    { ...plant(CALM_MOTH, PLAN, gardenOfSession(QUIET_HERON), { kind: "working", verb: "listing the rounding cases" }), startedBy: QUIET_HERON },
    { ...plant(DUSK_OTTER, FIXER, BILLING, { kind: "done", handedTo: RoleName.spelled("reviewer") }), gated: false },
    plant(FERN, BUILDER, PAIRING, { kind: "stalled", silentFor: 18 * 60_000 }),
    { ...plant(EMBER, FIXER, PAIRING, { kind: "stoppedByDaemon" }), machine: "devbox" },
    plant(REED, BUILDER, ROUNDING, { kind: "idle" }),
  ].map(tendyOf)

const codeTendies = (): readonly CodeTendy[] => [
  { id: TendyId.spelled("pantry"), name: "Pantry", role: PANTRY, garden: HOME, state: { kind: "working", word: "3 databases" } },
  { id: SAFETY_GATE, name: "Safety gate", role: GATE, garden: HOME, state: { kind: "waitingOnYou", ask: ASK_GATE, since: "2026-11-11T10:00:00Z" } },
  { id: TendyId.spelled("upkeep"), name: "Upkeep", role: UPKEEP, garden: HOME, state: { kind: "outage", cause: "disk 94%", since: "2026-11-11T11:00:00Z", failed: 3 } },
]

const asks = (): readonly Ask[] => [
  {
    id: ASK_CAP,
    from: { kind: "session", session: TIDAL_WREN },
    context: "The rate limiter takes one cap.",
    questions: [
      {
        question: "Cap per endpoint, or per plan?",
        options: [
          { label: "Per endpoint", consequence: "Each endpoint gets its own limit.", lean: true, whole: null },
          { label: "Per plan", consequence: "One limit covers every call a plan makes.", lean: false, whole: null },
        ],
      },
    ],
    wait: { kind: "blocks" },
    raisedAt: "2026-11-11T10:49:00Z",
    answerBy: "2026-11-11T13:00:00Z",
    field: { kind: "choice" },
  },
  {
    id: ASK_GATE,
    from: { kind: "tendy", tendy: SAFETY_GATE },
    context: "calm-moth wants to install packages in its checkout.",
    questions: [
      {
        question: "Let calm-moth run bun install?",
        options: [
          { label: "Allow", consequence: "It installs and carries on.", lean: false, whole: null },
          { label: "Refuse", consequence: "It plans without the packages.", lean: false, whole: null },
        ],
      },
    ],
    wait: { kind: "assumption", assumption: "The install stays refused." },
    raisedAt: "2026-11-11T10:00:00Z",
    answerBy: "2026-11-11T11:00:00Z",
    field: { kind: "choice" },
  },
]

export const fixture = (): Data => ({
  gardens: gardens(),
  roles: ROLES.map((role) => ({ ...role })),
  tendies: tendies(),
  codeTendies: codeTendies(),
  asks: asks(),
  drawn: [
    {
      by: { kind: "session", session: MOSS },
      region: PLAN_REGION,
      view: { kind: "stack", items: [{ kind: "heading", text: "Plan", level: 2 }, { kind: "prose", markdown: "2 of 6 slices shipped." }] },
    },
  ],
  pages: [{ session: MOSS, page: NOTES, body: { kind: "markdown", markdown: "# Rounding\n\nRound half to even on every invoice line." } }],
  threads: [
    {
      id: ThreadId.spelled("t-rounding-1"),
      session: MOSS,
      page: NOTES,
      element: "#rule",
      quote: "half to even",
      body: "Is this what finance asked for?",
      replies: [{ from: { kind: "session", session: MOSS }, body: "Yes, in the 3 November thread." }],
      resolved: false,
      mark: null,
    },
  ],
})
