import {
  formatOf,
  type At,
  NO_NOTE_FACTS,
  A_FREE_TURN,
  TO_BEGIN,
  addRegion,
  CallId,
  SettingId,
  CORE_SOURCES,
  GARDENER,
  HOLDS_NOTHING,
  lockedBoard,
  NO_STANDING,
  NOT_KEPT,
  PageId,
  RegionId,
  RoleId,
  shippedBoard,
  TendyId,
  ThreadId,
  ToolkitId,
  withProposal,
  wokeKey,
  wokeQuestion,
  type AnsweredCall,
  type ArchivedLine,
  type Call,
  type Question,
  type Changed,
  type GardenBoard,
  type PageAsked,
  type PageRead,
  type Parsed,
  type Region,
  type RoleInfo,
  type RolePalette,
  type RowTone,
  type TendyHolds,
  type RoleWorksIn,
  type Catalogue,
  type Json,
  type ListedSetting,
  type Template,
  type WaitingCall,
  type WorkState,
  tendJobListed,
} from "../../protocol/src/index";
import type { Data, Tendy } from "./index";
import { KIT_VERSION } from "../../kit/src/version";

export const FIXTURE_NOW = Date.parse("2026-11-11T11:30:00.000Z");

export const FIXTURE_AT = new Date(FIXTURE_NOW).toISOString();

export const LEASES = "databases.leases";

export const FLOW = "shelf.work";

export const CATALOGUE: Catalogue = {
  sources: {
    ...CORE_SOURCES,
    [LEASES]: { shape: "list", params: [] },
    [FLOW]: { shape: "graph", params: [] },
  },
  components: {},
};

const BUILDER = RoleId.spelled("builder");
const FIXER = RoleId.spelled("fixer");
const PLAN = RoleId.spelled("plan");
const REVIEWER = RoleId.spelled("reviewer");
const SAFETY_REVIEWER = RoleId.spelled("safety-reviewer");

const JUNIPER = TendyId.spelled("t-juniper");
const MOSS = TendyId.spelled("t-moss");
const TIDAL_WREN = TendyId.spelled("t-tidal-wren");
const QUIET_HERON = TendyId.spelled("t-quiet-heron");
const CALM_MOTH = TendyId.spelled("t-calm-moth");
const DUSK_OTTER = TendyId.spelled("t-dusk-otter");
const FERN = TendyId.spelled("t-fern");
const EMBER = TendyId.spelled("t-ember");
const REED = TendyId.spelled("t-reed");
const STILL_SEDGE = TendyId.spelled("t-still-sedge");
const PALE_RUSH = TendyId.spelled("t-pale-rush");
export const BACKYARD = TendyId.spelled("t-backyard");
export const DEVBOX_BACKYARD = TendyId.spelled("t-backyard-devbox");

const leaseRow = (
  tendy: TendyId,
  name: string,
  end: string,
  word: string,
  tone: RowTone,
  address: string | null,
): Json => ({
  id: tendy,
  title: name,
  end,
  word,
  tone,
  address,
  opens: tendy,
  asks: {
    question: `Release ${name}'s database?`,
    says: `It is stopped and removed with all its data, and nothing of it is left. ${name} is not told; it asks for a new one when it needs one.`,
  },
  press: {
    label: "Release",
    tool: "databases.releaseFor",
    input: { tendy },
    open: [],
    glyph: "trash",
  },
  also: null,
  group: "Databases",
  tags: [],
  progress: null,
});

const SAFETY_RULES = ToolkitId.spelled("safety-rules");

const ASK_CAP = CallId.spelled("ask-cap");
const ASK_GATE = CallId.spelled("ask-gate");

const NOTES = PageId.spelled("rounding-notes");
const PLAN_REGION = RegionId.spelled("plan");
const CANVAS = RegionId.spelled("canvas");
const HANDOFF = PageId.spelled("handoff");
const PREVIEW = PageId.spelled("invoice-preview");

const HANDOFF_MARKDOWN = [
  "# Rounding handed to review",
  "",
  "The invoice lines now round **half to even**.",
  "",
  "- Line totals round once, at the end.",
  "- Credits use the same rule.",
  "- A `<script>` in a line name is shown as text.",
  "",
  "```ts",
  "const rounded = roundHalfEven(total, 2)",
  "```",
].join("\n");

const PREVIEW_HTML = [
  "<!doctype html>",
  "<html><head><style>",
  "body { font: 14px/1.5 Georgia, serif; margin: 24px; color: #2b2b2b; background: #fbf7ef; }",
  "table { border-collapse: collapse; width: 100%; }",
  "td, th { border-bottom: 1px solid #ddd2bd; padding: 6px 8px; text-align: left; }",
  "td:last-child, th:last-child { text-align: right; }",
  "</style></head><body>",
  "<h1>Invoice 1042, as it will print</h1>",
  "<table><tr><th>Line</th><th>Total</th></tr><tr><td>Seats</td><td>120.50</td></tr><tr><td>Credits</td><td>-12.25</td></tr><tr><th>Due</th><th>108.25</th></tr></table>",
  "</body></html>",
].join("");

const roleOf = (
  id: RoleId,
  name: string,
  palette: RolePalette,
  offeredFirst: boolean,
  pickable: boolean,
  worksIn: RoleWorksIn,
): RoleInfo => ({ id, name, palette, offeredFirst, pickable, worksIn });

const ROLES: readonly RoleInfo[] = [
  roleOf(BUILDER, "Builder", "role-1", true, true, "worktree"),
  roleOf(FIXER, "Fixer", "role-2", false, true, "worktree"),
  roleOf(GARDENER, "Gardener", "home", false, true, "folder"),
  roleOf(PLAN, "Plan", "role-3", false, true, "folder"),
  roleOf(REVIEWER, "Reviewer", "role-4", false, true, "worktree"),
  roleOf(SAFETY_REVIEWER, "Safety reviewer", "role-5", false, false, "folder"),
];

const templateOf = (outcome: Parsed): Template => {
  if (outcome.kind === "refused") throw new Error(outcome.reasons.join("\n"));
  return outcome.template;
};

const boardOf = (outcome: Changed): GardenBoard => {
  if (outcome.kind === "refused") throw new Error(outcome.reasons.join("\n"));
  return outcome.board;
};

const withRegion = (board: GardenBoard, region: Region): GardenBoard =>
  lockedBoard(templateOf(addRegion(board.template, region, CATALOGUE)));

const homeBoard = (): GardenBoard =>
  withRegion(shippedBoard("home"), {
    id: RegionId.spelled("databases"),
    title: "Databases",
    component: "bound-list",
    source: { name: LEASES, params: {} },
  });

const withPlan = (): GardenBoard =>
  withRegion(shippedBoard("garden"), {
    id: PLAN_REGION,
    title: "Plan",
    component: "drawn",
    source: { name: "garden.drawing", params: { drawing: "plan" } },
  });

const withRemoval = (): GardenBoard =>
  boardOf(
    withProposal(
      shippedBoard("garden"),
      { kind: "remove", region: "canvas" },
      {
        id: "p-pairing-1",
        by: { kind: "tendy", tendy: FERN },
        at: "2026-11-11T11:10:00Z",
      },
      CATALOGUE,
    ),
  );

type Planted = Omit<Tendy, "name" | "startedAt">;

const NAMED: Readonly<Record<string, string>> = {
  "t-juniper": "Juniper",
  "t-moss": "Moss",
  "t-tidal-wren": "Linden",
  "t-quiet-heron": "Rowan",
  "t-calm-moth": "Maple",
  "t-dusk-otter": "Willow",
  "t-fern": "Fern",
  "t-ember": "Poppy",
  "t-reed": "Thistle",
  "t-still-sedge": "Alder",
  "t-pale-rush": "Tansy",
  "t-hazel": "Hazel",
  "t-backyard": "Backyard",
  "t-backyard-devbox": "Backyard",
};

export const standInName = (id: TendyId): string => {
  const name = NAMED[id];
  if (name === undefined) throw new Error(`The stand-in ${id} has no name.`);
  return name;
};

export const LEASES_VALUE: Json = {
  from: "Databases",
  groups: [{ name: "Databases", waits: false }],
  items: [
    leaseRow(
      MOSS,
      standInName(MOSS),
      "database only",
      "ready",
      "ok",
      "127.0.0.1:54322",
    ),
    leaseRow(
      FERN,
      standInName(FERN),
      "database, API and sign-in",
      "Waiting for room: 8 of 8 are running",
      "plain",
      null,
    ),
  ],
};

const tendyOf = (planted: Planted): Tendy => ({
  ...planted,
  name: standInName(planted.id),
  startedAt: "2026-11-11T09:00:00.000Z",
});

export const plant = (
  id: TendyId,
  role: RoleId,
  parent: TendyId | null,
  state: WorkState,
): Planted => ({
  id,
  role,
  parent,
  state,
  machine: "local",
  line: "",
  standing: NO_STANDING,
  activeAt: "2026-11-11T11:20:00.000Z",
  helping: null,
  kept: NOT_KEPT,
  board: shippedBoard("garden"),
  troubles: [],
  components: [],
  holds: HOLDS_NOTHING,
  readings: [],
  knownBy: [],
  notes: NO_NOTE_FACTS,
});

export const HOME_DESCRIPTION = [
  'root = Stack("stack", [head, talk])',
  "head = Head([strips])",
  "strips = Strips()",
  'asks = Asks("own")',
  'waiting = Proposals("asks")',
  'talk = Conversation("Talk", [asks, waiting, gardens, resources, databases, safety, regions, comments])',
  'gardens = Plots("Growing here", "cards")',
  'resources = Listed("resources")',
  'databases = Listed("databases")',
  'safety = Listed("safety")',
  "regions = Regions()",
  'comments = Comments("right")',
].join("\n");

export const GARDEN_DESCRIPTION = [
  'root = Stack("stack", [head, talk])',
  "head = Head([strips, details])",
  "strips = Strips()",
  'details = More("Details", "list", [databases])',
  'asks = Asks("inside")',
  'waiting = Proposals("asks")',
  'talk = Conversation("Talk", [asks, waiting, page, regions, held, comments])',
  'page = Page("canvas")',
  'held = Holds("Held here")',
  'databases = Listed("databases")',
  "regions = Regions()",
  'comments = Comments("right")',
].join("\n");

export const LEAD_DESCRIPTION = [
  'root = Stack("stack", [head, talk])',
  "head = Head([strips, details])",
  "strips = Strips()",
  'details = More("Details", "list", [databases, safety])',
  'asks = Asks("own")',
  'waiting = Proposals("asks")',
  'talk = Conversation("Talk", [asks, waiting, regions, work, held, comments])',
  'work = Tendies("Working here")',
  'held = Holds("Held here")',
  'databases = Listed("databases")',
  'safety = Listed("safety")',
  "regions = Regions()",
  'comments = Comments("right")',
].join("\n");

export const SNOOZED_DESCRIPTION = [
  'root = Stack("stack", [head, talk])',
  "head = Head([strips])",
  "strips = Strips()",
  'asks = Asks("inside")',
  'waiting = Proposals("asks")',
  'talk = Conversation("Talk", [asks, waiting, gardens, regions, comments])',
  'gardens = Tendies("Snoozed here")',
  "regions = Regions()",
  'comments = Comments("right")',
].join("\n");

const describedAs = (tendy: Tendy): string => {
  if (tendy.parent === null) return HOME_DESCRIPTION;
  if (tendy.id === BACKYARD || tendy.id === DEVBOX_BACKYARD)
    return SNOOZED_DESCRIPTION;
  if (tendy.role === GARDENER) return LEAD_DESCRIPTION;
  return GARDEN_DESCRIPTION;
};

const describing = (tendies: readonly Tendy[]): Data["descriptions"] =>
  tendies.map((tendy) => ({
    tendy: tendy.id,
    text: describedAs(tendy),
    kit: KIT_VERSION,
  }));

export const planted = (data: Data, added: readonly Tendy[]): Data => ({
  ...data,
  tendies: [...data.tendies, ...added],
  descriptions: [...data.descriptions, ...describing(added)],
});

const tendies = (): readonly Tendy[] =>
  [
    {
      ...plant(JUNIPER, GARDENER, null, { kind: "idle" }),
      board: homeBoard(),
      readings: [
        {
          source: { name: LEASES, params: {} },
          every: 60_000,
          read: { kind: "read" as const, value: LEASES_VALUE, at: FIXTURE_AT },
        },
      ],
    },
    {
      ...plant(MOSS, BUILDER, JUNIPER, {
        kind: "working",
        verb: "shipping slice 3",
        silentFor: null,
      }),
      line: "Slice 3 is up; the rounding cap waits on you.",
      board: withPlan(),
    },
    plant(TIDAL_WREN, FIXER, MOSS, {
      kind: "waitingOnYou",
      ask: ASK_CAP,
      since: "2026-11-11T10:49:00Z",
    }),
    plant(QUIET_HERON, FIXER, MOSS, { kind: "waits", forStep: "spec" }),
    plant(CALM_MOTH, PLAN, QUIET_HERON, {
      kind: "waitingOnYou",
      ask: ASK_GATE,
      since: "2026-11-11T10:00:00Z",
    }),
    plant(DUSK_OTTER, FIXER, MOSS, { kind: "idle" }),
    {
      ...plant(FERN, BUILDER, JUNIPER, {
        kind: "working",
        verb: "working",
        silentFor: 18 * 60_000,
      }),
      board: withRemoval(),
    },
    {
      ...plant(EMBER, FIXER, FERN, {
        kind: "stoppedByDaemon",
        revival: { kind: "untried" },
      }),
      machine: "devbox",
    },
    plant(REED, BUILDER, MOSS, { kind: "idle" }),
    {
      ...plant(STILL_SEDGE, SAFETY_REVIEWER, FERN, {
        kind: "working",
        verb: "judging a check",
        silentFor: null,
      }),
      helping: SAFETY_RULES,
    },
    {
      ...plant(PALE_RUSH, SAFETY_REVIEWER, REED, { kind: "idle" }),
      helping: SAFETY_RULES,
    },
  ].map(tendyOf);

const settledAsk = (
  id: string,
  from: TendyId,
  context: string,
  question: Question,
  raisedAt: At,
): Call => ({
  id: CallId.spelled(id),
  from,
  askedBy: "tendy",
  key: id,
  version: 1,
  changes: [],
  context,
  raisedAt,
  wants:
    question.ownWords === "masked"
      ? {
          kind: "secret",
          signIn: null,
          questions: [question],
          wait: { kind: "blocks" },
          holdsUp: null,
          overdue: false,
          argument: { kind: "none" },
          answerBy: "2026-11-11T13:00:00Z",
        }
      : {
          kind: "answer",
          questions: [question],
          wait: { kind: "blocks" },
          holdsUp: null,
          overdue: false,
          argument: { kind: "none" },
          answerBy: "2026-11-11T13:00:00Z",
        },
});

const answeredAsks = (): readonly AnsweredCall[] => [
  {
    ask: settledAsk(
      "ask-staging-password",
      FERN,
      "The staging database needs a password before the sign-in tests can run against it.",
      {
        question: "The staging database's password?",
        options: [],
        several: false,
        ownWords: "masked",
        settings: null,
      },
      "2026-11-11T11:15:00Z",
    ),
    at: "2026-11-11T11:24:00Z",
    replies: [{ kind: "withheld" }],
    closed: "answered",
  },
  {
    ask: settledAsk(
      "ask-failed-slice",
      MOSS,
      "The nightly report goes to the whole team.",
      {
        question: "What should the nightly report say when a slice fails?",
        options: [],
        several: false,
        ownWords: "shown",
        settings: null,
      },
      "2026-11-11T10:30:00Z",
    ),
    at: "2026-11-11T10:55:00Z",
    replies: [
      {
        kind: "words",
        words: "Name the slice and the check that failed, and link the run.",
      },
    ],
    closed: "answered",
  },
  {
    ask: settledAsk(
      "ask-rounding",
      TIDAL_WREN,
      "Invoice lines are rounded once, on the line total.",
      {
        question: "Round invoice lines half up, or half to even?",
        options: [
          {
            label: "Half up",
            consequence: "1.005 becomes 1.01, as most people expect.",
            lean: false,
            whole: null,
          },
          {
            label: "Half to even",
            consequence: "1.005 becomes 1.00, as the bank rounds.",
            lean: true,
            whole: null,
          },
        ],
        several: false,
        ownWords: "each option",
        settings: null,
      },
      "2026-11-11T09:20:00Z",
    ),
    at: "2026-11-11T09:40:00Z",
    replies: [{ kind: "picked", labels: ["Half to even"], words: "" }],
    closed: "answered",
  },
];

const asks = (): readonly Call[] => [
  {
    id: ASK_CAP,
    from: TIDAL_WREN,
    askedBy: "tendy",
    key: "rate-limit-cap",
    version: 2,
    changes: [
      {
        at: "2026-11-11T11:20:00Z",
        why: "A cap per user was measured too costly at scale, so a cap per plan replaces it",
        options: "changed",
      },
    ],
    context: "The rate limiter takes one cap.",
    wants: {
      kind: "answer",
      questions: [
        {
          question: "Cap per endpoint, or per plan?",
          options: [
            {
              label: "Per endpoint",
              consequence: "Each endpoint gets its own limit.",
              lean: true,
              whole: null,
            },
            {
              label: "Per plan",
              consequence: "One limit covers every call a plan makes.",
              lean: false,
              whole: null,
            },
          ],
          several: false,
          ownWords: "each option",
          settings: null,
        },
      ],
      wait: { kind: "blocks" },
      holdsUp: "the rate limiter and the plans page",
      overdue: false,
      argument: { kind: "none" },
      answerBy: "2026-11-11T13:00:00Z",
    },
    raisedAt: "2026-11-11T10:49:00Z",
  },
  {
    id: ASK_GATE,
    from: CALM_MOTH,
    askedBy: "tendy",
    key: "install-packages",
    version: 1,
    changes: [],
    context: "Maple wants to install packages in its checkout.",
    wants: {
      kind: "answer",
      questions: [
        {
          question: "Let Maple run bun install?",
          options: [
            {
              label: "Allow",
              consequence: "It installs and carries on.",
              lean: false,
              whole: null,
            },
            {
              label: "Refuse",
              consequence: "It plans without the packages.",
              lean: false,
              whole: null,
            },
          ],
          several: false,
          ownWords: "each option",
          settings: null,
        },
      ],
      wait: { kind: "assumption", assumption: "The install stays refused." },
      holdsUp: "Maple's checkout, which has no packages yet",
      overdue: false,
      argument: { kind: "none" },
      answerBy: "2026-11-11T11:00:00Z",
    },
    raisedAt: "2026-11-11T10:00:00Z",
  },
];

export type FixtureBody = PageAsked & PageRead;

export const fixtureBodies = (): readonly FixtureBody[] => [
  {
    tendy: MOSS,
    page: NOTES,
    revision: 1,
    body: {
      kind: "markdown",
      markdown: "# Rounding\n\nRound half to even on every invoice line.",
    },
  },
  {
    tendy: DUSK_OTTER,
    page: HANDOFF,
    revision: 2,
    body: { kind: "markdown", markdown: HANDOFF_MARKDOWN },
  },
  {
    tendy: REED,
    page: PREVIEW,
    revision: 1,
    body: { kind: "html", html: PREVIEW_HTML },
  },
];

export const fixture = (): Data => ({
  roles: ROLES.map((role) => ({ ...role })),
  tendies: tendies(),
  asks: asks(),
  answered: answeredAsks(),
  drawn: [
    {
      by: MOSS,
      region: PLAN_REGION,
      view: {
        kind: "stack",
        items: [
          { kind: "heading", text: "Plan", level: 2 },
          { kind: "prose", markdown: "2 of 6 slices shipped." },
        ],
      },
      made: { kind: "tendy", tendy: MOSS },
      at: "2026-11-11T11:18:00.000Z",
    },
    {
      by: DUSK_OTTER,
      region: CANVAS,
      view: { kind: "page", tendy: DUSK_OTTER, page: HANDOFF },
      made: { kind: "tendy", tendy: DUSK_OTTER },
      at: "2026-11-11T10:30:00.000Z",
    },
    {
      by: REED,
      region: CANVAS,
      view: { kind: "page", tendy: REED, page: PREVIEW },
      made: { kind: "tendy", tendy: REED },
      at: null,
    },
  ],
  pages: fixtureBodies().map(({ tendy, page, revision, body }) => ({
    tendy,
    page,
    format: formatOf(body),
    revision,
  })),
  threads: [
    {
      id: ThreadId.spelled("th-rounding-1"),
      tendy: MOSS,
      from: { kind: "person" },
      about: {
        kind: "page",
        page: NOTES,
        on: {
          kind: "element",
          selector: "p:nth-of-type(1)",
          quote: "half to even",
        },
      },
      body: "Is this what finance asked for?",
      at: "2026-11-11T11:20:00.000Z",
      replies: [
        {
          from: { kind: "tendy", tendy: MOSS },
          body: "Yes, in the 3 November thread.",
          at: "2026-11-11T11:24:00.000Z",
        },
      ],
      resolved: null,
    },
  ],
  waiting: [
    {
      id: "call-1",
      procedure: "tendies.say",
      about: { kind: "tendy", tendy: REED },
      machine: "devbox",
      at: "2026-11-11T11:25:00.000Z",
      hand: { kind: "person" },
      from: { kind: "person" },
      refused: null,
    },
    {
      id: "call-2",
      procedure: "tendies.rename",
      about: { kind: "tendy", tendy: REED },
      machine: "devbox",
      at: "2026-11-11T11:26:00.000Z",
      hand: { kind: "person" },
      from: { kind: "person" },
      refused: { kind: { kind: "gone" }, why: "Thistle has ended on devbox" },
    },
  ],
  machines: [
    {
      kind: "here",
      machine: "local",
      newHome: { kind: "offered" },
      unreached: null,
    },
    { kind: "connected", machine: "devbox" },
  ],
  listenerSwitches: tendies().map((tendy) => ({
    garden: tendy.id,
    value: tendy.id === MOSS ? "on" : "off",
  })),
  repositories: tendies().map((tendy) => ({
    garden: tendy.id,
    repository: "/Users/you/code/shelf",
    from: { kind: "chosen", at: JUNIPER },
    above:
      tendy.id === JUNIPER
        ? { kind: "default" }
        : { kind: "chosen", at: JUNIPER },
  })),
  descriptions: describing(tendies()),
  views: [],
  appearances: [{ machine: "local", appearance: "system" }],
  machineRoles: ["local", "devbox"].map((machine) => ({
    machine,
    roles: ROLES.map((role) => ({ ...role })),
  })),
  homesAway: [],
  moves: [],
  snoozes: [],
  backyards: [],
});

const LAST_HEARD = "2026-11-11T11:25:00.000Z";

export const linkDownFixture = (): Data => ({
  ...fixture(),
  machines: [
    {
      kind: "here",
      machine: "local",
      newHome: { kind: "offered" },
      unreached: null,
    },
    {
      kind: "notConnected",
      machine: "devbox",
      lastConnected: LAST_HEARD,
      reach: {
        kind: "down",
        since: LAST_HEARD,
        cause: "no connection could be opened",
        alerting: false,
      },
      redials: true,
    },
  ],
});

export const fromDevboxFixture = (): Data => ({
  ...fixture(),
  machines: [
    {
      kind: "here",
      machine: "devbox",
      newHome: { kind: "offered" },
      unreached: null,
    },
    {
      kind: "notConnected",
      machine: "local",
      lastConnected: LAST_HEARD,
      reach: {
        kind: "down",
        since: LAST_HEARD,
        cause: "it has not reached this machine again",
        alerting: false,
      },
      redials: false,
    },
  ],
});

const waitOn = (
  id: string,
  procedure: WaitingCall["procedure"],
  about: WaitingCall["about"],
  at: string,
): WaitingCall => ({
  id,
  procedure,
  about,
  machine: "devbox",
  at,
  hand: { kind: "person" },
  from: { kind: "person" },
  refused: null,
});

export const waitingFixture = (): Data => {
  const data = fixture();
  return {
    ...data,
    waiting: [
      ...data.waiting,
      waitOn(
        "call-3",
        "asks.answer",
        { kind: "kept", what: "ask", id: ASK_GATE },
        "2026-11-11T11:27:00.000Z",
      ),
      waitOn(
        "call-4",
        "comments.send",
        { kind: "tendy", tendy: DUSK_OTTER },
        "2026-11-11T11:28:00.000Z",
      ),
      waitOn(
        "call-5",
        "comments.reply",
        { kind: "kept", what: "thread", id: "th-rounding-1" },
        "2026-11-11T11:29:00.000Z",
      ),
    ],
  };
};

const CLOVER = TendyId.spelled("t-clover");
const SORREL = TendyId.spelled("t-sorrel");
const YARROW = TendyId.spelled("t-yarrow");
const BRACKEN = TendyId.spelled("t-bracken");

export const archivedFixture = (): ArchivedLine[] => [
  {
    id: CLOVER,
    name: "Clover",
    role: BUILDER,
    parent: MOSS,
    startedAt: "2026-11-11T08:00:00.000Z",
    endedAt: "2026-11-11T10:30:00.000Z",
    endedBy: { kind: "person" },
    why: "The rounding fix landed.",
    kept: true,
    machine: "local",
    deletion: null,
    leaves: { kind: "nothing" },
  },
  {
    id: SORREL,
    name: "Sorrel",
    role: REVIEWER,
    parent: MOSS,
    startedAt: "2026-11-10T09:00:00.000Z",
    endedAt: "2026-11-10T11:30:00.000Z",
    endedBy: { kind: "tendy", tendy: MOSS },
    why: "Review handed back to Moss.",
    kept: true,
    machine: "local",
    deletion: null,
    leaves: { kind: "nothing" },
  },
  {
    id: YARROW,
    name: "Yarrow",
    role: FIXER,
    parent: FERN,
    startedAt: "2026-11-11T11:00:00.000Z",
    endedAt: "2026-11-11T11:20:00.000Z",
    endedBy: { kind: "tendy", tendy: YARROW },
    why: "Nothing left to fix.",
    kept: true,
    machine: "devbox",
    deletion: null,
    leaves: { kind: "nothing" },
  },
  {
    id: BRACKEN,
    name: "Bracken",
    role: PLAN,
    parent: null,
    startedAt: "2026-11-01T09:00:00.000Z",
    endedAt: "2026-11-02T09:00:00.000Z",
    endedBy: { kind: "tend" },
    why: null,
    kept: false,
    machine: "local",
    deletion: null,
    leaves: { kind: "nothing" },
  },
];

const FAILED_LISTENER: TendyHolds = {
  toolkits: [],
  listeners: [
    {
      of: {
        kind: "toolkit",
        toolkit: ToolkitId.spelled("follow-ups"),
        id: "due",
      },
      every: 15 * 60_000,
      looked: "2026-11-11T11:25:00.000Z",
      acted: null,
      failed: {
        at: "2026-11-11T11:25:00.000Z",
        what: "crashed",
        why: "no pull request is held",
      },
    },
  ],
  looking: { kind: "looks" },
};

const WAITING_FOR_ROOM: Json = {
  from: "Databases",
  groups: [{ name: "Databases", waits: false }],
  items: [
    leaseRow(
      MOSS,
      standInName(MOSS),
      "database only",
      "ready",
      "ok",
      "127.0.0.1:54322",
    ),
    leaseRow(
      FERN,
      standInName(FERN),
      "database, API and sign-in",
      "Waiting for room: 8 of 8 are running",
      "waits",
      null,
    ),
  ],
};

export const waitsBehindDetailsFixture = (): Data => {
  const base = fixture();
  return {
    ...base,
    tendies: base.tendies.map((tendy) =>
      tendy.id === JUNIPER
        ? {
            ...tendy,
            holds: FAILED_LISTENER,
            readings: [
              {
                source: { name: LEASES, params: {} },
                every: 60_000,
                read: {
                  kind: "read" as const,
                  value: WAITING_FOR_ROOM,
                  at: FIXTURE_AT,
                },
              },
            ],
          }
        : tendy,
    ),
  };
};

export const HAZEL = TendyId.spelled("t-hazel");

export const ASK_PACE = CallId.spelled("ask-pace");

const SNOOZE_ENDS: At = "2026-11-13T09:00:00.000Z" as At;

const paceAsk = (): Call => ({
  id: ASK_PACE,
  from: QUIET_HERON,
  askedBy: "tendy",
  key: "release-day",
  version: 1,
  changes: [],
  context: "The release notes go out with Friday's release.",
  wants: {
    kind: "answer",
    questions: [
      {
        question: "Ship the notes with the release, or a day after?",
        options: [
          {
            label: "With the release",
            consequence: "They go out Friday at 9:00.",
            lean: true,
            whole: null,
          },
          {
            label: "A day after",
            consequence: "They go out Saturday.",
            lean: false,
            whole: null,
          },
        ],
        several: false,
        ownWords: "each option",
        settings: null,
      },
    ],
    wait: { kind: "blocks" },
    holdsUp: "the release notes",
    overdue: false,
    argument: { kind: "none" },
    answerBy: "2026-11-11T11:00:00Z",
  },
  raisedAt: "2026-11-11T10:30:00Z",
});

export const snoozedIn = (data: Data): Data => {
  const moved = data.tendies.map((tendy) =>
    tendy.id === QUIET_HERON
      ? {
          ...tendy,
          parent: BACKYARD,
          state: {
            kind: "waitingOnYou" as const,
            ask: ASK_PACE,
            since: "2026-11-11T10:30:00Z",
          },
        }
      : tendy,
  );
  const yard = tendyOf({
    ...plant(BACKYARD, GARDENER, JUNIPER, { kind: "idle" }),
    board: shippedBoard("snoozed"),
  });
  return planted(
    {
      ...data,
      tendies: moved,
      asks: [...data.asks, paceAsk()],
      snoozes: [{ garden: QUIET_HERON, until: SNOOZE_ENDS }],
      backyards: [{ machine: "local", garden: BACKYARD }],
    },
    [yard],
  );
};

export const sharedMapFixture = (): Data => {
  const data = fixture();
  const cap = data.asks.find((one) => one.id === ASK_CAP)!;
  const map = { garden: MOSS, name: "Limits", after: null };
  return {
    ...data,
    asks: [
      { ...cap, map },
      { ...cap, id: CallId.spelled("ask-cap-too"), from: QUIET_HERON, map },
    ],
  };
};

export const snoozedFixture = (): Data => snoozedIn(fixture());

const ASK_WOKE = CallId.spelled("ask-woke");

const wokeAsk = (): Call => ({
  id: ASK_WOKE,
  from: QUIET_HERON,
  askedBy: "reminder",
  key: wokeKey("s-rowan"),
  version: 1,
  changes: [],
  context: "It is back in Moss, after Linden.",
  wants: {
    kind: "look",
    what: wokeQuestion({ alone: 2, waiting: 1 }),
    at: { kind: "none" },
  },
  raisedAt: "2026-11-11T10:45:00Z",
});

export const wokenIn = (asleep: Data): Data => ({
  ...asleep,
  snoozes: [],
  tendies: asleep.tendies.map((tendy) =>
    tendy.id === QUIET_HERON ? { ...tendy, parent: MOSS } : tendy,
  ),
  asks: [...asleep.asks, wokeAsk()],
});

export const leftBehindFixture = (): Data => {
  const woken = wokenIn(snoozedFixture());
  return {
    ...woken,
    tendies: woken.tendies.map((tendy) =>
      tendy.id === BACKYARD ? tendy : { ...tendy, machine: "devbox" },
    ),
  };
};

const ROWAN_WAKES: At = "2026-11-13T09:00:00.000Z" as At;
const FERN_WAKES: At = "2026-11-25T09:00:00.000Z" as At;
const EMBER_WAKES: At = "2026-11-27T09:00:00.000Z" as At;

export const backyardsIn = (data: Data): Data => {
  const asleep = snoozedIn(data);
  const moved = asleep.tendies.map((tendy) =>
    tendy.id === FERN
      ? { ...tendy, parent: BACKYARD }
      : tendy.id === EMBER
        ? { ...tendy, parent: DEVBOX_BACKYARD }
        : tendy,
  );
  const yard = tendyOf({
    ...plant(DEVBOX_BACKYARD, GARDENER, JUNIPER, { kind: "idle" }),
    machine: "devbox",
    board: shippedBoard("snoozed"),
  });
  const snoozes = [
    { garden: QUIET_HERON, until: ROWAN_WAKES },
    { garden: FERN, until: FERN_WAKES },
    { garden: EMBER, until: EMBER_WAKES },
  ];
  return planted(
    {
      ...asleep,
      tendies: moved,
      snoozes,
      backyards: [
        ...asleep.backyards,
        { machine: "devbox", garden: DEVBOX_BACKYARD },
      ],
    },
    [yard],
  );
};

export const backyardsFixture = (): Data => backyardsIn(fixture());

export const draftsIn = (data: Data): Data => ({
  ...data,
  tendies: data.tendies.map((tendy) =>
    tendy.id === REED || tendy.id === DUSK_OTTER
      ? { ...tendy, state: { kind: "waits", forStep: TO_BEGIN } }
      : tendy,
  ),
});

const pacedState = (tendy: Tendy): WorkState | null => {
  if (tendy.id === FERN) return { kind: "waits", forStep: A_FREE_TURN };
  return tendy.parent === FERN && tendy.helping !== null
    ? { kind: "idle" }
    : null;
};

export const pacedIn = (data: Data): Data => ({
  ...data,
  tendies: data.tendies.map((tendy) => ({
    ...tendy,
    state: pacedState(tendy) ?? tendy.state,
  })),
});

export const gardenerInsideFixture = (): Data => {
  const data = fixture();
  return planted(data, [
    tendyOf({
      ...plant(HAZEL, GARDENER, JUNIPER, { kind: "idle" }),
      board: shippedBoard("home"),
    }),
  ]);
};

const SAFETY_CHOICES = [
  { value: "reviewing", words: "Reviews each call" },
  { value: "yolo", words: "Lets every call through" },
];

export const reviewerFixture = (value: Json = null): ListedSetting => ({
  setting: {
    id: SettingId.spelled("gate.reviewer"),
    path: [],
    label: "Safety reviewer",
    control: { kind: "json" },
    value,
  },
  heading: "Tend",
  job: tendJobListed("safety"),
  chosen: value !== null,
  from: { kind: "default" },
  above: { kind: "default" },
  critical: { why: "it changes which provider reviews calls", runs: "never" },
  passes: null,
  aboveValue: null,
  default: null,
  items: null,
});
export const presetsFixture = (value: Json): ListedSetting => ({
  setting: {
    id: SettingId.spelled("models.defaults"),
    path: [],
    label: "Default models",
    control: {
      kind: "list",
      titledBy: "role",
      shows: [],
      starts: {},
      fields: [],
    },
    value,
  },
  heading: "Tend",
  job: tendJobListed("models"),
  chosen: false,
  from: { kind: "default" },
  above: { kind: "default" },
  critical: {
    why: "it changes which model and provider a Tendy uses",
    runs: "never",
  },
  passes: null,
  aboveValue: value,
  default: [],
  items: [],
});

export const settingsFixture = (garden: "home" | TendyId): ListedSetting[] => {
  const home = garden === "home";
  const chosenAtHome = { kind: "chosen", at: JUNIPER } as const;
  return [
    {
      setting: {
        id: SettingId.spelled("gate.safety"),
        path: [],
        label: "Safety",
        control: { kind: "gate", options: SAFETY_CHOICES },
        value: "reviewing",
      },
      heading: "Tend",
      job: tendJobListed("safety"),
      chosen: false,
      from: { kind: "default" },
      above: { kind: "default" },
      critical: {
        why: "it is the fence every call of a Tendy passes",
        runs: "never",
      },
      passes: null,
      aboveValue: "reviewing",
      default: "reviewing",
      items: null,
    },
    {
      setting: {
        id: SettingId.spelled("agents.sound"),
        path: [],
        label: "Sound",
        control: { kind: "toggle" },
        value: false,
      },
      heading: "Agents",
      job: tendJobListed("look"),
      chosen: home,
      from: chosenAtHome,
      above: home ? { kind: "default" } : chosenAtHome,
      critical: null,
      passes: null,
      aboveValue: home ? true : false,
      default: true,
      items: null,
    },
  ];
};
