import { afterEach, describe, expect, test } from "bun:test";

import {
  JobId,
  tendJobId,
  CallId,
  NO_NOTE_FACTS,
  noteFacts,
  HOLDS_NOTHING,
  PageId,
  ProgramName,
  RegionId,
  ResultId,
  RoleId,
  startingWords,
  SettingId,
  TendyId,
  ThreadId,
  ToolkitId,
  at,
  gardenBoard,
  decodeWith,
  list,
  listed,
  listedComponent,
  nullable,
  pressesIn,
  reading,
  regionTrouble,
  standing,
  struct,
  tendyHolds,
  tendyResult,
  text,
  whole,
  workState,
  questionsOf,
  withQuestions,
  type AnsweredCall,
  type Call,
  type GardenBoard,
  type GardenDescription,
  type Hand,
  type Json,
  type ProposedSettings,
  type TendyResult,
  type Thread,
} from "../../../../packages/protocol/src/index";
import type { RosterEntry } from "../../../../packages/tend/src/ports";
import { fakePipe } from "../../../../packages/pipe/src/fake";
import {
  FAKE_START,
  fakeWorld,
  manualClock,
  seededRandom,
  seqIds,
  type ManualClock,
} from "../../../../packages/world/src/fake";
import type { MachineId } from "../../../../packages/world/src/index";
import {
  LISTS_NOTHING,
  farLink,
  link,
  linkServing,
  mintLinkCredential,
  serveLink,
  servingNothing,
  type Link,
  type ListedAt,
} from "../link/index";
import { pulse, type Pulse } from "../serve/pulse";
import type { GardenValue } from "../settings/index";
import { openWriter, type Writer } from "../state/index";
import { ticksOf } from "./far";
import { farEntriesOf } from "./shown";
import { askedSince, listingsSent } from "./listing-changes";
import { partKey } from "../runtime/stores";
import type {
  Drawn,
  DrawnPage,
  Tendy,
} from "../../../../packages/view/src/index";
import {
  FAR_LISTED,
  LISTED_WAIT_MS,
  farLine,
  farListing,
  listingFor,
  listings,
  READ_AGAIN_MS,
  READS,
  READS_STALLS,
  RESTS_AT_MOST_MS,
  RESTS_PER_LANDING,
  type FarArchived,
  type FarListing,
  type FarTendy,
  type Listings,
} from "./listings";

const devbox = "devbox" as MachineId;
const home = "local" as MachineId;
const reported: string[] = [];
const report = (what: string, error: unknown): void => {
  reported.push(
    `${what}: ${error instanceof Error ? error.message : String(error)}`,
  );
};

afterEach(() => {
  expect(reported).toEqual([]);
  reported.length = 0;
});

const settle = async (): Promise<void> => {
  for (let tick = 0; tick < 300; tick += 1) await Promise.resolve();
};

const BOARD: GardenBoard = {
  places: [],
  template: { id: "garden", regions: [] },
  proposals: [],
};

const tendy = (id: string, machine: string = devbox): FarTendy => ({
  id: TendyId.spelled(id),
  name: id.slice(2),
  role: RoleId.spelled("builder"),
  parent: TendyId.spelled("t-garden"),
  machine,
  helping: null,
  reach: "all",
  kept: { kind: "none" },
  state: { kind: "idle" },
  turns: 0,
  result: {
    id: ResultId.spelled("r-landed"),
    outcome: "landed",
    words: "The shelf holds.",
    at: new Date(FAKE_START).toISOString(),
  },
  line: "",
  standing: {
    kind: "set",
    line: "Tests pass; the pull request is open.",
    at: new Date(FAKE_START).toISOString(),
  },
  startedAt: new Date(FAKE_START).toISOString(),
  activeAt: new Date(FAKE_START).toISOString(),
  board: BOARD,
  troubles: [],
  components: [],
  holds: HOLDS_NOTHING,
  readings: [],
  knownBy: [],
  notes: NO_NOTE_FACTS,
});

const ENDED_AT = new Date(FAKE_START + 60_000).toISOString();

const archivedOne = (id: string, endedAt: string = ENDED_AT): FarArchived => ({
  id: TendyId.spelled(id),
  name: id.slice(2),
  role: RoleId.spelled("builder"),
  parent: TendyId.spelled("t-home"),
  startedAt: new Date(FAKE_START).toISOString(),
  endedAt,
  endedBy: { kind: "person" },
  why: "the shelf is stocked",
  kept: true,
  machine: "devbox",
  deletion: null,
  leaves: { kind: "nothing" },
});

const NOTHING_KEPT = {
  asks: [],
  answered: [],
  drawn: [],
  pages: [],
  threads: [],
  descriptions: [],
} as const;

const rootOf = (id: string, machine: string): FarTendy => ({
  ...tendy(id, machine),
  parent: null,
  role: RoleId.spelled("gardener"),
});

const FAR_ROOT = rootOf("t-far-root", devbox);

const FIRST_LISTED: ListedAt = { instance: "i-devbox", revision: 1 };

const AS_LISTED = {
  localSafety: [],
  views: [],
  roles: [],
  offered: { roles: [], toolkits: [], boards: [] },
  relayed: null,
  backyard: null,
  snoozes: [],
  listed: FIRST_LISTED,
} as const;

const liveOnly = (live: readonly FarTendy[]): FarListing => ({
  live,
  archived: [],
  settings: [],
  ...NOTHING_KEPT,
  ...AS_LISTED,
});

const liveLines = (live: readonly Json[]): Json => ({ ...liveOnly([]), live });

const AT = new Date(FAKE_START).toISOString();

const askOf = (id: string, from: string, holdsUp: string): Call => ({
  id: CallId.spelled(id),
  from: TendyId.spelled(from),
  askedBy: "tendy",
  key: "the-shelf",
  version: 1,
  changes: [],
  context: "the shelf",
  wants: {
    kind: "answer",
    questions: [
      {
        question: "Ship it?",
        options: [
          { label: "Yes", consequence: "it ships", lean: true, whole: null },
        ],
        several: false,
        ownWords: "none",
        settings: null,
      },
    ],
    wait: { kind: "blocks" },
    holdsUp,
    overdue: false,
    argument: { kind: "none" },
    answerBy: AT,
  },
  raisedAt: AT,
});

const drawnOf = (by: string): Drawn => ({
  by: TendyId.spelled(by),
  region: RegionId.spelled("canvas"),
  view: { kind: "prose", markdown: "plan" },
  made: { kind: "tendy", tendy: TendyId.spelled(by) },
  at: null,
});

const describedOf = (tendy: string): GardenDescription => ({
  tendy: TendyId.spelled(tendy),
  text: 'root = Stack("stack", [])',
  kit: 1,
});

const pageOf = (tendy: string): DrawnPage => ({
  tendy: TendyId.spelled(tendy),
  page: PageId.spelled("plan"),
  format: "markdown",
  revision: 1,
});

const threadOf = (id: string, tendy: string): Thread => ({
  id: ThreadId.spelled(id),
  tendy: TendyId.spelled(tendy),
  from: { kind: "person" },
  about: { kind: "page", page: PageId.spelled("plan"), on: { kind: "page" } },
  body: "Which Friday?",
  at: AT,
  replies: [],
  resolved: null,
});

const keptOn = (listed: Listings) => ({
  asks: listed.asks(),
  answered: listed.answered(),
  drawn: listed.drawn(),
  pages: listed.pages(),
  threads: listed.threads(),
  descriptions: listed.descriptions(),
});

type Far = {
  listed: FarListing | Json;
  serving: boolean;
  starting: boolean;
  held: Promise<void>;
  readonly asked: Hand[];
  readonly inputs: Json[];
  readonly moved: Pulse;
};

type Bench = {
  readonly clock: ManualClock;
  readonly far: Far;
  readonly pipe: ReturnType<typeof fakePipe>;
  readonly writer: Writer;
  readonly link: Link;
  readonly life: AbortController;
  readonly stopping: AbortController;
  readonly touches: () => number;
  listings: Listings;
};

const writerOn = async (
  world: ReturnType<typeof fakeWorld>["world"],
): Promise<Writer> => {
  const opened = await openWriter(world, "/home/state", "the listings test");
  if (opened.kind !== "opened") throw new Error(opened.kind);
  return opened.writer;
};

const benchHolding = async (holdsRoot: () => boolean): Promise<Bench> => {
  const clock = manualClock(FAKE_START);
  const credential = mintLinkCredential({ random: seededRandom(5n) });
  const pipe = fakePipe();
  const life = new AbortController();
  const far: Far = {
    listed: [],
    serving: true,
    starting: false,
    held: Promise.resolve(),
    asked: [],
    inputs: [],
    moved: pulse(),
  };
  void serveLink(
    pipe.serve(devbox),
    home,
    credential,
    {
      call: async (_id, by, procedure, input) => {
        far.asked.push(by);
        far.inputs.push(input);
        if (far.starting)
          return { kind: "failed", why: startingWords(procedure) };
        if (procedure !== FAR_LISTED || !far.serving)
          return { kind: "failed", why: `${procedure} is not served now` };
        const listed = far.listed;
        await far.held;
        return { kind: "answered", value: listed };
      },
      frames: ticksOf(far.moved),
      listedAt: () => LISTS_NOTHING,
    },
    { clock },
    report,
    life.signal,
  );
  const writer = await writerOn(fakeWorld(FAKE_START).world);
  let touches = 0;
  const near = link(devbox, pipe, credential, { clock }, report, life.signal);
  const stopping = new AbortController();
  const made = listings({
    writer,
    clock,
    ids: seqIds(),
    report,
    touched: () => {
      touches += 1;
    },
    drawing: () => 0,
    stopping: stopping.signal,
    holdsRoot,
    answersFor: () => false,
  });
  return {
    clock,
    far,
    pipe,
    writer,
    link: near,
    life,
    stopping,
    touches: () => touches,
    listings: made,
  };
};

const bench = (): Promise<Bench> => benchHolding(() => true);

const ids = (listed: Listings): readonly string[] =>
  listed.tendies().map((one) => String(one.id));

const archivedIds = (listed: Listings): readonly string[] =>
  listed.archived().map((one) => `${one.machine}:${one.id}`);

describe("Home keeps the last listing of each linked machine", () => {
  test("a listing names the roles its machine lists, kept under that machine, and one from a daemon built before roles were listed names none, and nothing is reported", async () => {
    const sifter = {
      id: RoleId.spelled("loam-sifter"),
      name: "Loam sifter",
      palette: "role-4",
      offeredFirst: false,
      pickable: true,
      worksIn: "folder",
    } as const;
    const keptFrom = async (listed: Json): Promise<readonly unknown[]> => {
      const b = await bench();
      b.far.listed = listed;
      b.listings.follow(devbox, b.link, b.life.signal);
      await settle();
      b.life.abort();
      const said = reported.splice(0);
      return [said, b.listings.roles(), ids(b.listings)];
    };
    const before = Object.fromEntries(
      Object.entries(liveOnly([tendy("t-b")])).filter(
        ([key]) => key !== "roles",
      ),
    ) as Json;
    expect([
      await keptFrom({ ...liveOnly([tendy("t-a")]), roles: [sifter] }),
      await keptFrom(before),
    ]).toEqual([
      [[], [{ machine: "devbox", roles: [sifter] }], ["t-a"]],
      [[], [{ machine: "devbox", roles: [] }], ["t-b"]],
    ]);
  });

  test("it reads the machine's own Tendies in Tend's hand once linked, and again on each tick that its roster moved", async () => {
    const b = await bench();
    b.far.listed = liveOnly([tendy("t-far-home"), tendy("t-a")]);
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    const first = ids(b.listings);
    b.far.listed = liveOnly([tendy("t-far-home"), tendy("t-a"), tendy("t-b")]);
    b.far.moved.touch();
    await settle();
    expect([
      first,
      ids(b.listings),
      b.far.asked.every((by) => by.kind === "tend"),
      b.touches(),
    ]).toEqual([["t-far-home", "t-a"], ["t-far-home", "t-a", "t-b"], true, 2]);
    b.life.abort();
  });

  test("a listing that arrives once the daemon is stopping, its state document already closed, is not kept and nothing is reported", async () => {
    const b = await bench();
    b.far.listed = liveOnly([tendy("t-a")]);
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    b.stopping.abort();
    await b.writer.close();
    b.far.listed = liveOnly([tendy("t-a"), tendy("t-b")]);
    b.far.moved.touch();
    await settle();
    expect([ids(b.listings), b.touches()]).toEqual([["t-a"], 1]);
    b.life.abort();
  });

  test("a listing holds the whole line of a Tendy, its role, parent, what it helps, its result and its board, and a board that does not read is refused", async () => {
    const b = await bench();
    b.far.listed = liveOnly([
      tendy("t-a"),
      {
        ...tendy("t-b"),
        parent: TendyId.spelled("t-a"),
        helping: ToolkitId.spelled("safety-rules"),
        result: null,
      },
    ]);
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    const kept = b.listings.tendies();
    b.far.listed = liveLines([{ ...tendy("t-c"), board: { regions: [] } }]);
    b.far.moved.touch();
    await settle();
    b.life.abort();
    expect(kept).toEqual([
      tendy("t-a"),
      {
        ...tendy("t-b"),
        parent: TendyId.spelled("t-a"),
        helping: ToolkitId.spelled("safety-rules"),
        result: null,
      },
    ]);
    expect(ids(b.listings)).toEqual(["t-a", "t-b"]);
    expect(reported.splice(0).map((one) => one.split(":")[0])).toEqual([
      "devbox listed its Tendies in a shape this daemon does not read",
    ]);
  });

  test("a listing whose line lacks a role, a parent, a helper's role, a result, a proposed name or a board, or carries a board that does not read or picks, is not read, and the last one read is kept", async () => {
    const b = await bench();
    b.far.listed = liveOnly([tendy("t-a")]);
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    const without = (field: string): Json =>
      Object.fromEntries(
        Object.entries(tendy("t-b")).filter(([key]) => key !== field),
      );
    const carried: readonly Json[] = [
      without("role"),
      without("parent"),
      without("helping"),
      without("result"),
      { ...tendy("t-b"), board: {} },
      without("board"),
      { ...tendy("t-b"), supervisors: [] },
    ];
    for (const line of carried) {
      b.far.listed = liveLines([line]);
      b.far.moved.touch();
      await settle();
    }
    expect([
      ids(b.listings),
      reported.splice(0).map((line) => line.split(":")[0]),
    ]).toEqual([
      ["t-a"],
      carried.map(
        () => "devbox listed its Tendies in a shape this daemon does not read",
      ),
    ]);
    b.life.abort();
  });

  test("a line from a daemon built before troubles or components were listed is read as one in no trouble showing no declared component, and nothing is reported", async () => {
    const b = await bench();
    const older = (id: string): Json =>
      Object.fromEntries(
        Object.entries(tendy(id)).filter(
          ([key]) => key !== "troubles" && key !== "components",
        ),
      );
    b.far.listed = liveLines([older("t-a"), older("t-b")]);
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    b.life.abort();
    expect([b.listings.tendies(), reported.splice(0)]).toEqual([
      [tendy("t-a"), tendy("t-b")],
      [],
    ]);
  });

  test("a line from a daemon built before what a Tendy holds was listed reads as holds not known, and nothing is reported", async () => {
    const b = await bench();
    const older = (id: string): Json =>
      Object.fromEntries(
        Object.entries(tendy(id)).filter(([key]) => key !== "holds"),
      );
    b.far.listed = liveLines([older("t-a")]);
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    b.life.abort();
    expect([
      b.listings.tendies().map((one) => one.holds),
      reported.splice(0),
    ]).toEqual([[null], []]);
  });

  test("a line from a daemon built before a Tendy said where it stands reads as no standing, and nothing is reported", async () => {
    const b = await bench();
    const older = (id: string): Json =>
      Object.fromEntries(
        Object.entries(tendy(id)).filter(([key]) => key !== "standing"),
      );
    b.far.listed = liveLines([older("t-a")]);
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    b.life.abort();
    expect([
      b.listings.tendies().map((one) => one.standing),
      reported.splice(0),
    ]).toEqual([[{ kind: "none" }], []]);
  });

  test("a line carries its Tendy's standing whole, its line and when it was set, and a standing in no shape this daemon reads is not read", async () => {
    const b = await bench();
    b.far.listed = liveOnly([tendy("t-a")]);
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    const shown = b.listings.tendies().map((one) => one.standing);
    b.far.listed = liveLines([
      { ...tendy("t-b"), standing: { kind: "set", line: "Tests pass." } },
    ]);
    b.far.moved.touch();
    await settle();
    b.life.abort();
    expect([
      shown,
      ids(b.listings),
      reported.splice(0).map((line) => line.split(":")[0]),
    ]).toEqual([
      [tendy("t-a").standing],
      ["t-a"],
      ["devbox listed its Tendies in a shape this daemon does not read"],
    ]);
  });

  test("a line carries what its garden reads of each toolkit source its board shows, read by the daemon that hosts it, kept as listed", async () => {
    const b = await bench();
    const read = {
      ...tendy("t-a"),
      readings: [
        {
          source: { name: "notes.kept", params: { kind: "todo" } },
          every: 60_000,
          read: {
            at: "2026-11-11T11:30:00.000Z",
            kind: "read",
            value: { from: "devbox", items: [] },
          },
        },
        {
          source: { name: "notes.kept", params: { kind: "done" } },
          every: 60_000,
          read: {
            kind: "failed",
            why: "notes.kept could not be read: the shelf is locked",
            since: "2026-11-11T11:30:00.000Z",
            rests: null,
          },
        },
      ],
    } as FarTendy;
    b.far.listed = liveLines([read]);
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    b.life.abort();
    expect(b.listings.tendies().map((one) => one.readings)).toEqual([
      read.readings,
    ]);
  });

  test("a linked machine one version behind sends a garden's readings without groups, tags or progress, and the rows and presses read both live and after a reopen", async () => {
    const b = await bench();
    const release = {
      label: "Release",
      tool: "databases.releaseFor",
      input: { tendy: "t-a" },
      open: [],
      glyph: "trash",
    };
    const oldReading: Json = {
      from: "Databases",
      items: [
        {
          id: "t-a",
          title: "Alder",
          end: "database only",
          word: "ready",
          tone: "ok",
          address: "127.0.0.1:54322",
          opens: "t-a",
          asks: null,
          press: release,
          also: null,
        },
      ],
    };
    const board: GardenBoard = {
      places: [],
      template: {
        id: "garden",
        regions: [
          {
            id: RegionId.spelled("databases"),
            title: "Databases",
            component: "bound-list",
            source: { name: "databases.leases", params: {} },
          },
        ],
      },
      proposals: [],
    };
    const far = {
      ...tendy("t-a"),
      board,
      readings: [
        {
          source: { name: "databases.leases", params: {} },
          read: { kind: "read", value: oldReading },
        },
      ],
    };
    b.far.listed = liveLines([far]);
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    b.life.abort();
    const reopened = listings({
      writer: b.writer,
      clock: b.clock,
      ids: seqIds(),
      report,
      touched: () => {},
      drawing: () => 0,
      stopping: b.stopping.signal,
      holdsRoot: () => true,
      answersFor: () => false,
    });
    const kept = reopened.tendies()[0]!;
    const decoded = decodeWith(
      listed,
      kept.readings![0]!.read.kind === "read"
        ? kept.readings![0]!.read.value
        : null,
    );
    const held = pressesIn(
      {
        board: kept.board,
        troubles: kept.troubles,
        components: kept.components,
        readings: kept.readings ?? [],
      },
      "databases",
    );
    expect([
      decoded.kind,
      decoded.kind === "decoded" && "groups" in decoded.value
        ? decoded.value.groups
        : null,
      held.kind === "listed" ? held.presses.map((one) => one.press.label) : [],
    ]).toEqual(["decoded", [], ["Release"]]);
  });

  test("an ask revised on the machine is listed once under its id with its key, version, holds-up line and change", async () => {
    const b = await bench();
    const revisedAsk: Call = {
      ...askOf("ask-1", "t-a", "the shelf and the cellar"),
      version: 2,
      changes: [{ at: AT, why: "the cellar waits on it too", options: "kept" }],
    };
    b.far.listed = { ...liveOnly([tendy("t-a")]), asks: [revisedAsk] };
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    b.life.abort();
    expect([b.listings.asks(), reported.splice(0)]).toEqual([[revisedAsk], []]);
  });

  test("a listing holding an ask from a daemon built before asks had keys is not read, and that is reported", async () => {
    const b = await bench();
    const {
      key: _key,
      version: _version,
      changes: _changes,
      ...older
    } = askOf("ask-2", "t-a", "the shelf");
    b.far.listed = { ...liveOnly([tendy("t-a")]), asks: [older] };
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    b.life.abort();
    expect([b.listings.asks(), reported.splice(0)]).toEqual([
      [],
      [
        `${devbox} listed its Tendies in a shape this daemon does not read: value.asks[0] is missing "key"`,
      ],
    ]);
  });

  test("a listing from a daemon built before gardens were described reads as one with no descriptions, and nothing is reported", async () => {
    const b = await bench();
    b.far.listed = Object.fromEntries(
      Object.entries(liveOnly([tendy("t-a")])).filter(
        ([key]) => key !== "descriptions",
      ),
    ) as Json;
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    b.life.abort();
    expect([
      ids(b.listings),
      b.listings.descriptions(),
      reported.splice(0),
    ]).toEqual([["t-a"], [], []]);
  });

  test("a line from a daemon built before it read its gardens' sources reads as readings not known, and nothing is reported", async () => {
    const b = await bench();
    const older = (id: string): Json =>
      Object.fromEntries(
        Object.entries(tendy(id)).filter(([key]) => key !== "readings"),
      );
    b.far.listed = liveLines([older("t-a")]);
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    b.life.abort();
    expect([
      b.listings.tendies().map((one) => one.readings),
      reported.splice(0),
    ]).toEqual([[null], []]);
  });

  test("a Tendy's reach goes on its line to a daemon that reads it, and is left off for one from before", () => {
    const { reach: _reach, ...before } = READS;
    const listing = liveOnly([{ ...tendy("t-port"), reach: "limited" }]);
    const reachOf = (asked: Json): unknown =>
      (listingFor(asked, listing).live[0] as Record<string, unknown>)["reach"];
    expect([reachOf(READS), reachOf(before)]).toEqual(["limited", undefined]);
  });

  test("an earlier daemon accepts the exact fields sent for a Tendy running on a program", () => {
    const priorLine = struct<
      Omit<Tendy, "kept"> & {
        readonly turns: number;
        readonly result: TendyResult | null;
      }
    >({
      id: TendyId,
      name: text,
      role: RoleId,
      parent: nullable(TendyId),
      machine: text,
      helping: nullable(ToolkitId),
      state: workState,
      turns: whole,
      result: nullable(tendyResult),
      line: text,
      standing,
      startedAt: at,
      activeAt: at,
      board: gardenBoard,
      troubles: list(regionTrouble),
      components: list(listedComponent),
      holds: nullable(tendyHolds),
      readings: nullable(list(reading)),
      knownBy: list(text),
      notes: noteFacts,
    });
    const { turns: _turns, result: _result, ...shown } = tendy("t-a");
    const entry: RosterEntry = {
      id: shown.id,
      name: shown.name,
      role: shown.role,
      parent: shown.parent,
      machine: devbox,
      worktree: null,
      state: shown.state,
      helping: null,
      reach: "all",
      kept: { kind: "none" },
      turns: 3,
      result: null,
      runsOn: {
        program: ProgramName.spelled("stand-in"),
        credential: null,
        model: "a-model",
        modelShown: "a-model",
        effort: "high",
      },
      snooze: { kind: "awake" },
      owing: "nothing",
      generation: 0,
      stall: null,
    };
    const line = farLine(shown, entry);
    const asked = { reads: "stalls", quiet: "working" };
    const prior = listingFor(asked, liveOnly([line]));
    const { kept: _kept, reach: _reach, ...expected } = shown;
    expect(
      decodeWith(priorLine, JSON.parse(JSON.stringify(prior.live[0]))),
    ).toEqual({
      kind: "decoded",
      value: { ...expected, turns: 3, result: null },
    });
  });

  test("a peer that reads kept gardens but no job records sees the gardens kept for Tend's jobs and none kept for a toolkit's job or inside one; one that reads job records sees them all", () => {
    const kept = (id: string, job: string, parent: string): FarTendy => ({
      ...tendy(id),
      parent: TendyId.spelled(parent),
      kept: { kind: "job", job: JobId.spelled(job) },
    });
    const listing = liveOnly(
      [
        kept("t-safety", "safety", "t-settings"),
        kept("t-pots", "pots", "t-settings"),
        tendy("t-under-pots"),
      ].map((one) =>
        one.id === "t-under-pots"
          ? { ...one, parent: TendyId.spelled("t-pots") }
          : one,
      ),
    );
    const ids = (asked: Json) =>
      listingFor(asked, listing).live.map((one): string => one.id);
    expect([
      ids({ reads: "stalls", quiet: "working", kept: true }),
      ids(READS),
    ]).toEqual([["t-safety"], ["t-safety", "t-pots", "t-under-pots"]]);
  });

  test("a listing kept in the shape main writes today, its lines without troubles or components, reads after a reopen as lines in no trouble", async () => {
    const b = await bench();
    const mains = (id: string): Json => ({
      ...Object.fromEntries(
        Object.entries(tendy(id)).filter(
          ([key]) => key !== "troubles" && key !== "components",
        ),
      ),
      board: { template: { id: "garden", regions: [] }, proposals: [] },
    });
    await b.writer.commit(
      () =>
        new Map<ReturnType<typeof partKey>, Json | null>([
          [
            partKey(["machines", "listed", devbox]),
            { machine: devbox, ...liveOnly([]), live: [mains("t-a")] } as Json,
          ],
        ]),
    );
    const again = listings({
      writer: b.writer,
      clock: b.clock,
      ids: seqIds(),
      report,
      touched: () => {},
      drawing: () => 0,
      stopping: b.stopping.signal,
      holdsRoot: () => true,
      answersFor: () => false,
    });
    expect([again.tendies(), reported.splice(0)]).toEqual([[tendy("t-a")], []]);
    b.life.abort();
  });

  test("a Tendy on a linked machine reads the time in its state its own daemon sends, not the time it started", async () => {
    const b = await bench();
    const since = new Date(FAKE_START + 60_000).toISOString();
    b.far.listed = liveOnly([{ ...tendy("t-a"), activeAt: since }]);
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    b.life.abort();
    expect(
      b.listings.tendies().map((one) => [one.startedAt, one.activeAt]),
    ).toEqual([[new Date(FAKE_START).toISOString(), since]]);
  });

  test("a machine serves a Tendy stalled on its result as idle to a daemon that does not say it reads stalls, so an earlier daemon still reads the whole listing, and as stalled to one that does", () => {
    const stalled = {
      kind: "missed",
      owes: "garden.leaveResult",
      owedTo: "Juniper",
      failure: "it went idle again with no result after its reminder",
      at: new Date(FAKE_START).toISOString(),
    } as const;
    const listing = {
      ...liveOnly([{ ...tendy("t-a"), state: stalled }, tendy("t-b")]),
      relayed: {
        line: { ...tendy("t-root"), parent: null, state: stalled },
        settings: [],
      },
    };
    const states = (served: ReturnType<typeof listingFor>): readonly string[] =>
      [
        ...served.live,
        ...(served.relayed === null ? [] : [served.relayed.line]),
      ].map((one) => one.state.kind);
    const earlier = listingFor({}, listing);
    expect([
      states(earlier),
      states(listingFor(READS_STALLS, listing)),
      decodeWith(farListing, JSON.parse(JSON.stringify(earlier))).kind,
    ]).toEqual([
      ["idle", "idle", "idle"],
      ["missed", "idle", "missed"],
      "decoded",
    ]);
  });

  test("a machine serves a quiet turn as stalled to a daemon that does not say it reads one as working, so an earlier daemon still reads the whole listing, and as working to one that does", () => {
    const quiet = {
      kind: "working",
      verb: "working",
      silentFor: 18 * 60_000,
    } as const;
    const listing = {
      ...liveOnly([
        { ...tendy("t-a"), state: quiet },
        {
          ...tendy("t-b"),
          state: { kind: "working", verb: "reading", silentFor: null },
        },
      ]),
      relayed: {
        line: { ...tendy("t-root"), parent: null, state: quiet },
        settings: [],
      },
    };
    const states = (
      served: ReturnType<typeof listingFor>,
    ): readonly unknown[] =>
      [
        ...served.live,
        ...(served.relayed === null ? [] : [served.relayed.line]),
      ].map((one) => one.state);
    const then = [
      { kind: "stalled", silentFor: 18 * 60_000 },
      { kind: "working", verb: "reading" },
      { kind: "stalled", silentFor: 18 * 60_000 },
    ];
    expect([
      states(listingFor({}, listing)),
      states(listingFor(READS_STALLS, listing)),
      states(listingFor(READS, listing)),
    ]).toEqual([
      then,
      then,
      [quiet, { kind: "working", verb: "reading", silentFor: null }, quiet],
    ]);
  });

  test("a Home without maps still receives ordinary asks and answers, without subjects or conditional and shared questions", () => {
    const ordinary = askOf("ask-one", "t-a", "today's shipment");
    const shared = askOf("ask-two", "t-a", "shipment timing");
    const branch = askOf("ask-three", "t-a", "the destination");
    const first = questionsOf(branch)[0]!;
    const calls: readonly Call[] = [
      { ...ordinary, subject: "Today's shipment" },
      {
        ...shared,
        map: { name: "Shipment", garden: TendyId.spelled("t-a"), after: null },
      },
      {
        ...branch,
        wants: withQuestions(branch.wants, [
          first,
          {
            ...first,
            question: "To both stores?",
            when: { question: 1, option: "Yes" },
          },
        ]),
      },
    ];
    const listing: FarListing = {
      ...liveOnly([tendy("t-a")]),
      asks: calls,
      answered: calls.map((ask) => ({
        ask,
        at: AT,
        closed: "answered",
        replies: questionsOf(ask).map(() => ({
          kind: "picked",
          labels: ["Yes"],
          words: "",
        })),
      })),
    };
    const { maps, ...earlier } = READS;
    const served = listingFor(earlier, listing);
    expect(served.asks).toEqual([ordinary]);
    expect(served.answered).toEqual([
      { ...listing.answered[0]!, ask: ordinary },
    ]);
    expect(maps).toBe(true);
    expect(listingFor(READS, listing)).toBe(listing);
  });

  test("a machine leaves out which option leaving a card picks for a daemon that does not say it reads one, so an earlier daemon still reads the whole listing", () => {
    const one = askOf("ask-app", "t-a", "an app");
    const leavable: Call = {
      ...one,
      wants: withQuestions(
        one.wants,
        questionsOf(one).map((question) => ({
          ...question,
          options: ["Allow", "Not now"].map((label) => ({
            label,
            consequence: "",
            lean: false,
            whole: null,
            ...(label === "Not now" ? { whenLeft: true as const } : {}),
          })),
        })),
      ),
    };
    const listing: FarListing = {
      ...liveOnly([tendy("t-a")]),
      asks: [leavable],
      answered: [
        {
          ask: leavable,
          at: new Date(FAKE_START).toISOString(),
          replies: [],
          closed: "left",
        },
      ],
    };
    const { leaves: _leaves, ...earlier } = READS;
    const earlierSees = JSON.stringify(listingFor(earlier, listing));
    expect(earlierSees).toContain("Not now");
    expect(earlierSees).not.toContain("whenLeft");
    expect(listingFor(earlier, listing)).toMatchObject({
      answered: [{ closed: "cleared" }],
    });
    expect(listingFor(READS, listing)).toMatchObject({ asks: [leavable] });
  });

  test("a machine serves a proposal as it was before a row said what its setting is to a daemon that does not say it reads one, so an earlier daemon still reads the whole listing, and whole to one that does", () => {
    const proposing = (settings: ProposedSettings): Call => {
      const one = askOf("ask-set", "t-a", "a set");
      return {
        ...one,
        wants: withQuestions(
          one.wants,
          questionsOf(one).map((question) => ({ ...question, settings })),
        ),
      };
    };
    const row = {
      kind: "setting",
      id: SettingId.spelled("servers.command"),
      value: "make serve",
      now: "none",
    } as const;
    const says = { label: "Command", to: "make serve", critical: null };
    const garden = proposing({
      kind: "garden",
      garden: TendyId.spelled("t-a"),
      rows: [{ ...row, says: { ...says, effect: null } }],
    });
    const machine = proposing({
      kind: "machine",
      machine: "devbox",
      rows: [{ id: SettingId.spelled("code.own"), ...says }],
    });
    const listing: FarListing = {
      ...liveOnly([tendy("t-a")]),
      asks: [garden, machine],
      answered: [
        {
          ask: garden,
          at: garden.raisedAt,
          replies: [{ kind: "picked", labels: ["Save"], words: "" }],
          closed: "answered",
        },
      ],
    };
    const held = (served: ReturnType<typeof listingFor>): readonly unknown[] =>
      [...served.asks, ...served.answered.map((one) => one.ask)].flatMap(
        (one) => questionsOf(one).map((question) => question.settings),
      );
    const then = { garden: "t-a", rows: [row] };
    const jobs = { ...(READS as object), says: false };
    expect([
      held(listingFor(jobs, listing)),
      held(listingFor({}, listing)),
    ]).toEqual([
      [then, null, then],
      [then, null, then],
    ]);
    expect(listingFor(READS, listing)).toBe(listing);
  });

  test("an older reader gets no machine default to inherit from Home or a garden under it, directly or relayed", () => {
    const root = rootOf("t-home", home);
    const child = tendy("t-child", home);
    const gate = {
      id: SettingId.spelled("gate.safety"),
      value: "yolo",
      from: { kind: "chosen", at: root.id } as const,
      items: null,
    };
    const colour = {
      ...gate,
      id: SettingId.spelled("post.colour"),
      value: "blue",
    };
    const values = [gate, colour];
    const direct = {
      ...liveOnly([root, child]),
      settings: [root, child].map(({ id }) => ({ garden: id, values })),
      localSafety: [
        {
          garden: child.id,
          value: "reviewing",
          from: { kind: "machine" } as const,
        },
      ],
    };
    const relay = {
      ...liveOnly([]),
      relayed: { line: root, settings: values },
    };
    const prior = { ...READS, machineSafety: false };
    const withoutLocal = { ...READS, localSafety: false };
    expect(listingFor(prior, direct).settings.map((one) => one.values)).toEqual(
      [[colour], [colour]],
    );
    expect("localSafety" in listingFor(withoutLocal, direct)).toBe(false);
    expect("localSafety" in listingFor(READS, direct)).toBe(true);
    expect(listingFor(prior, relay).relayed?.settings).toEqual([colour]);
    expect(listingFor(READS, direct)).toBe(direct);
    expect(listingFor(READS, relay)).toBe(relay);
  });

  test("keeps the machine's actual Safety per garden, yields to a newer savedHome receipt, and defaults older listings without it to none", async () => {
    const b = await benchHolding(() => false);
    const root = rootOf("t-home", devbox);
    const child = tendy("t-child", devbox);
    const local = {
      garden: child.id,
      value: "reviewing",
      from: { kind: "machine" } as const,
    };
    const rootLocal = {
      garden: root.id,
      value: "reviewing",
      from: { kind: "machine" } as const,
    };
    b.far.listed = {
      ...liveOnly([root, child]),
      localSafety: [rootLocal, local],
    };
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    const kept = b.listings.safety(child.id);
    const beforeSave = b.listings.safety(root.id);
    await b.listings.savedHome(devbox, root.id, {
      listed: { ...FIRST_LISTED, revision: 2 },
      settings: {
        garden: root.id,
        values: [
          {
            id: SettingId.spelled("gate.safety"),
            value: "yolo",
            from: { kind: "chosen", at: root.id },
            items: null,
          },
        ],
      },
    });
    const afterSave = b.listings.safety(root.id);
    const { localSafety: _, ...older } = liveOnly([child]);
    const decoded = decodeWith(farListing, older);
    b.life.abort();
    expect([
      kept,
      beforeSave,
      afterSave,
      decoded.kind === "decoded" ? decoded.value.localSafety : decoded.kind,
    ]).toEqual([
      { value: "reviewing", from: { kind: "machine" } },
      { value: "reviewing", from: { kind: "machine" } },
      null,
      [],
    ]);
  });

  test("Home advertises support for stalls, quiet turns and kept gardens", async () => {
    const b = await bench();
    b.far.listed = liveOnly([tendy("t-a")]);
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    b.life.abort();
    expect([
      b.far.inputs.length > 0,
      b.far.inputs.every(
        (one) =>
          JSON.stringify(one) === JSON.stringify({ ...READS, since: null }),
      ),
    ]).toEqual([true, true]);
  });

  test("a machine that sends what changed is asked from the listing kept, its change is kept, and one that does not fit is reported and asked for whole", async () => {
    const b = await bench();
    const sent = listingsSent("i");
    const answered = (since: string | null, line: string): Json =>
      sent.answer(home, askedSince(READS, { at: since, listing: null }), {
        ...liveOnly([{ ...tendy("t-a"), line }, tendy("t-b")]),
      } as unknown as { readonly [key: string]: Json });
    const lines = () => b.listings.tendies().map((one) => [one.id, one.line]);
    b.far.listed = answered(null, "");
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    b.far.listed = answered("i/1", "Tests pass.");
    b.far.moved.touch();
    await settle();
    const changed = lines();
    b.far.listed = {
      kind: "changed",
      from: "i/9",
      at: "i/10",
      change: { kind: "set", value: null },
    };
    b.far.moved.touch();
    await settle();
    b.clock.advance(READ_AGAIN_MS);
    await settle();
    b.life.abort();
    expect(changed).toEqual([
      ["t-a", "Tests pass."],
      ["t-b", ""],
    ]);
    expect(lines()).toEqual(changed);
    expect(reported.splice(0)).toEqual([
      "devbox listed its Tendies in a shape this daemon does not read: it changes the listing at i/9, which is not the one held",
    ]);
    const since = b.far.inputs.map(
      (one) => (one as { readonly since: Json }).since,
    );
    expect([since.at(0), since.at(-2), since.at(-1)]).toEqual([
      null,
      "i/2",
      null,
    ]);
  });

  const restingBench = async (lands: number, draws: number) => {
    const b = await benchHolding(() => false);
    b.listings = listings({
      writer: {
        ...b.writer,
        commit: async (...change: Parameters<Writer["commit"]>) => {
          b.clock.hold(lands);
          return b.writer.commit(...change);
        },
      },
      clock: b.clock,
      ids: seqIds(),
      report,
      touched: () => queueMicrotask(() => b.clock.hold(draws)),
      drawing: () => draws,
      stopping: b.stopping.signal,
      holdsRoot: () => false,
      answersFor: () => false,
    });
    const lists = async (revision: number, id: string): Promise<void> => {
      b.far.listed = {
        ...liveOnly([tendy(id)]),
        listed: { instance: "i-devbox", revision },
      };
      b.far.moved.touch();
      await settle();
    };
    const shownAfter = async (ms: number): Promise<readonly string[]> => {
      b.clock.advance(ms);
      await settle();
      return ids(b.listings);
    };
    const quiet = async (): Promise<void> => {
      while (b.clock.pending().some((ms) => ms <= RESTS_AT_MOST_MS))
        await shownAfter(RESTS_AT_MOST_MS);
    };
    await lists(1, "t-a");
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    return { b, lists, shownAfter, quiet };
  };

  test.each([
    ["10 ms to land", 10, 0, 10 * RESTS_PER_LANDING],
    ["1 s to land", 1_000, 0, RESTS_AT_MOST_MS],
    ["1 ms to land and 9 ms to draw", 1, 9, 10 * RESTS_PER_LANDING],
    ["10 ms to land and 200 ms to draw", 10, 200, RESTS_AT_MOST_MS],
  ])(
    "a machine whose listings take %s is read again only after a rest, and at once when a call waits for its listing",
    async (_words, lands, draws, rests) => {
      const { b, lists, shownAfter } = await restingBench(lands, draws);
      await lists(2, "t-b");
      const resting = await shownAfter(rests - draws - 1);
      const rested = await shownAfter(draws + 1);
      await lists(3, "t-c");
      const restingAgain = ids(b.listings);
      const caughtUp = await b.listings.caughtUp(
        devbox,
        { instance: "i-devbox", revision: 3 },
        b.life.signal,
      );
      b.life.abort();
      expect([
        resting,
        rested,
        restingAgain,
        caughtUp,
        ids(b.listings),
      ]).toEqual([["t-a"], ["t-b"], ["t-b"], true, ["t-c"]]);
    },
  );

  test("a listing that shows nothing new draws nothing, so the rest after it counts only what it took to land", async () => {
    const { b, lists, shownAfter, quiet } = await restingBench(1, 200);
    await quiet();
    await lists(2, "t-a");
    await lists(3, "t-b");
    const resting = await shownAfter(RESTS_PER_LANDING - 1);
    const rested = await shownAfter(1);
    b.life.abort();
    expect([resting, rested]).toEqual([["t-a"], ["t-b"]]);
  });

  test("one change after a quiet spell shows at once, however long drawing takes", async () => {
    const { b, lists, quiet } = await restingBench(10, 200);
    await quiet();
    await lists(2, "t-b");
    b.life.abort();
    expect(ids(b.listings)).toEqual(["t-b"]);
  });

  test("a line the machine says runs elsewhere is not kept: a machine lists only what it runs", async () => {
    const b = await bench();
    b.far.listed = liveOnly([tendy("t-a"), tendy("t-c", "other")]);
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    expect(ids(b.listings)).toEqual(["t-a"]);
    b.life.abort();
  });

  test("a daemon that hosts the root keeps no parentless Tendy a peer lists, reports it, and keeps the rest of the listing", async () => {
    const b = await bench();
    b.far.listed = liveOnly([FAR_ROOT, tendy("t-a")]);
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    b.life.abort();
    expect([ids(b.listings), reported.splice(0)]).toEqual([
      ["t-a"],
      [
        "devbox listed t-far-root, which stands under nothing, and the root runs on this machine, so it is not kept: there is one root",
      ],
    ]);
  });

  test("whether this daemon holds a root is read from its roster at each read: a peer's root is kept while it holds none and dropped once it holds one", async () => {
    let holds = false;
    const b = await benchHolding(() => holds);
    b.far.listed = liveOnly([FAR_ROOT, tendy("t-a")]);
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    const before = ids(b.listings);
    holds = true;
    b.far.listed = liveOnly([FAR_ROOT, tendy("t-a"), tendy("t-b")]);
    b.far.moved.touch();
    await settle();
    b.life.abort();
    expect([before, ids(b.listings), reported.splice(0).length]).toEqual([
      ["t-far-root", "t-a"],
      ["t-a", "t-b"],
      1,
    ]);
  });

  test("a listing with no root in it is kept as it is", async () => {
    const b = await bench();
    b.far.listed = liveOnly([tendy("t-a")]);
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    b.life.abort();
    expect(ids(b.listings)).toEqual(["t-a"]);
  });

  test("a listing that names a root apart from its live Tendies is not read, the last one read is kept, and the same refusal is reported once until the machine lists in a shape that reads", async () => {
    const b = await bench();
    b.far.listed = liveOnly([tendy("t-a")]);
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    const { board: _board, ...apart } = FAR_ROOT;
    b.far.listed = { ...liveOnly([tendy("t-b")]), root: apart };
    b.far.moved.touch();
    await settle();
    b.far.moved.touch();
    await settle();
    const refused = reported.splice(0).map((line) => line.split(":")[0]);
    b.far.listed = liveOnly([tendy("t-c")]);
    b.far.moved.touch();
    await settle();
    b.far.listed = { ...liveOnly([tendy("t-b")]), root: apart };
    b.far.moved.touch();
    await settle();
    b.life.abort();
    expect([
      ids(b.listings),
      refused,
      reported.splice(0).map((line) => line.split(":")[0]),
    ]).toEqual([
      ["t-c"],
      ["devbox listed its Tendies in a shape this daemon does not read"],
      ["devbox listed its Tendies in a shape this daemon does not read"],
    ]);
  });

  test("a listing kept when a root was listed apart from the live Tendies is reported and cleared on a reopen, so the next reopen reports nothing, and the machine shows again once it lists", async () => {
    const b = await bench();
    const { board: _board, ...apart } = FAR_ROOT;
    const key = partKey(["machines", "listed", devbox]);
    await b.writer.commit(
      () =>
        new Map<ReturnType<typeof partKey>, Json | null>([
          [
            key,
            {
              machine: devbox,
              live: [tendy("t-a")],
              archived: [],
              settings: [],
              ...NOTHING_KEPT,
              root: apart,
            },
          ],
        ]),
    );
    const reopen = () =>
      listings({
        writer: b.writer,
        clock: b.clock,
        ids: seqIds(),
        report,
        touched: () => {},
        drawing: () => 0,
        stopping: b.stopping.signal,
        holdsRoot: () => true,
        answersFor: () => false,
      });
    const again = reopen();
    const reopened = [
      ids(again),
      reported.splice(0).map((line) => line.split(":")[0]),
    ];
    await settle();
    const cleared = [
      b.writer.doc().part(key),
      ids(reopen()),
      reported.splice(0),
    ];
    b.far.listed = liveOnly([tendy("t-a")]);
    again.follow(devbox, b.link, b.life.signal);
    await settle();
    b.life.abort();
    expect([reopened, cleared, ids(again)]).toEqual([
      [[], [`the last listing kept at ${key} does not read, so it is cleared`]],
      [null, [], []],
      ["t-a"],
    ]);
  });

  test("a machine has said whether it holds Home once a listing is read over the link it is connected by, and while it is not connected, by the last listing kept; never before its first listing, nor while connected and unread", async () => {
    const b = await bench();
    b.far.serving = false;
    b.far.listed = liveOnly([]);
    const never = b.listings.homeAnswered(devbox);
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    const unread = [
      b.link.state().kind,
      b.listings.homeAnswered(devbox),
      b.touches(),
    ];
    b.far.serving = true;
    b.clock.advance(READ_AGAIN_MS);
    await settle();
    const read = [b.listings.homeAnswered(devbox), b.touches()];
    b.pipe.refuse(devbox, { kind: "unreachable" });
    b.pipe.cut(devbox);
    await settle();
    const dropped = [
      b.link.state().kind === "connected",
      b.listings.homeAnswered(devbox),
    ];
    b.life.abort();
    expect([never, unread, read, dropped]).toEqual([
      false,
      ["connected", false, 0],
      [true, 1],
      [false, true],
    ]);
  });

  test("a machine is known to lack a Tendy only once a listing over the link it is connected by leaves it out", async () => {
    const b = await bench();
    const lacks = (tendy: string) =>
      b.listings.lacks(devbox, TendyId.spelled(tendy));
    b.far.serving = false;
    b.far.listed = liveOnly([]);
    const never = lacks("t-a");
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    const unread = lacks("t-a");
    b.far.serving = true;
    b.clock.advance(READ_AGAIN_MS);
    await settle();
    const read = lacks("t-a");
    b.pipe.refuse(devbox, { kind: "unreachable" });
    b.pipe.cut(devbox);
    await settle();
    b.life.abort();
    expect([never, unread, read, lacks("t-a")]).toEqual([
      false,
      false,
      true,
      false,
    ]);
  });

  test("a machine let go and no longer kept has not said whether it holds Home", async () => {
    const b = await bench();
    b.far.listed = liveOnly([]);
    const linked = new AbortController();
    b.listings.follow(devbox, b.link, linked.signal);
    await settle();
    const read = b.listings.homeAnswered(devbox);
    linked.abort();
    await b.listings.keepOnly([]);
    expect([read, b.listings.homeAnswered(devbox)]).toEqual([true, false]);
    b.life.abort();
  });

  test("a read in flight when the link drops does not make the machine read as listed once it is back, until a read over the new link lands", async () => {
    const b = await bench();
    b.far.listed = liveOnly([]);
    const first = Promise.withResolvers<void>();
    b.far.held = first.promise;
    const states: string[] = [];
    b.link.watch((state) => void states.push(state.kind), b.life.signal);
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    const second = Promise.withResolvers<void>();
    b.far.held = second.promise;
    b.pipe.cut(devbox);
    await settle();
    first.resolve();
    await settle();
    const back = [b.link.state().kind, b.listings.homeAnswered(devbox)];
    second.resolve();
    await settle();
    expect([states, back, b.listings.homeAnswered(devbox)]).toEqual([
      ["connected", "dialing", "connected"],
      ["connected", false],
      true,
    ]);
    b.life.abort();
  });

  test("the listing kept for a machine not connected says whether it holds Home, and a read the same as it still says so and is told", async () => {
    const b = await bench();
    b.far.listed = {
      ...liveOnly([tendy("t-a")]),
      settings: [{ garden: TendyId.spelled("t-a"), values: [] }],
    };
    await b.listings.placed(devbox, { line: tendy("t-a"), settings: [] });
    const kept = [
      ids(b.listings),
      b.listings.homeAnswered(devbox),
      b.touches(),
    ];
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    expect([kept, b.listings.homeAnswered(devbox), b.touches()]).toEqual([
      [["t-a"], true, 1],
      true,
      2,
    ]);
    b.life.abort();
  });

  test("a machine already connected when it is followed answers for Home only by a read over that link, not by the listing kept", async () => {
    const b = await bench();
    await b.listings.placed(devbox, { line: tendy("t-a"), settings: [] });
    b.far.serving = false;
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    const answered = b.listings.homeAnswered(devbox);
    b.life.abort();
    expect([b.link.state().kind, answered]).toEqual(["connected", false]);
  });

  test("a read that fails is tried again every five seconds until one answers", async () => {
    const b = await bench();
    b.far.serving = false;
    b.far.listed = liveOnly([tendy("t-a")]);
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    const asked = b.far.asked.length;
    b.clock.advance(READ_AGAIN_MS - 1);
    await settle();
    const early = b.far.asked.length;
    b.far.serving = true;
    b.clock.advance(1);
    await settle();
    expect([asked, early, b.far.asked.length, ids(b.listings)]).toEqual([
      1,
      1,
      2,
      ["t-a"],
    ]);
    b.life.abort();
  });

  test("a tick heard while a failed read waits is read at once, not five seconds later", async () => {
    const b = await bench();
    b.far.serving = false;
    b.far.listed = liveOnly([tendy("t-a")]);
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    b.far.serving = true;
    b.far.moved.touch();
    await settle();
    expect([b.far.asked.length, ids(b.listings)]).toEqual([2, ["t-a"]]);
    b.life.abort();
  });

  test("a Tendy the machine lists in its archive has ended there, by id and by name, with what its archive says of it", async () => {
    const b = await bench();
    b.far.listed = {
      live: [tendy("t-b")],
      archived: [archivedOne("t-a")],
      settings: [],
      ...NOTHING_KEPT,
      ...AS_LISTED,
    };
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    expect([
      ids(b.listings),
      b.listings.ended(TendyId.spelled("t-a")),
      b.listings.endedNamed("a"),
      b.listings.ended(TendyId.spelled("t-b")),
      b.listings.endedNamed("b"),
      b.listings.archived(),
    ]).toEqual([
      ["t-b"],
      { machine: devbox, name: "a" },
      true,
      null,
      false,
      [{ ...archivedOne("t-a"), machine: devbox }],
    ]);
    b.life.abort();
  });

  test("a Tendy missing from a later listing, live or archived, has not ended: Home reads an end, it never guesses one", async () => {
    const b = await bench();
    b.far.listed = liveOnly([tendy("t-a"), tendy("t-b")]);
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    b.far.listed = liveOnly([tendy("t-b")]);
    b.far.moved.touch();
    await settle();
    expect([
      ids(b.listings),
      b.listings.ended(TendyId.spelled("t-a")),
      b.listings.endedNamed("a"),
    ]).toEqual([["t-b"], null, false]);
    b.life.abort();
  });

  test("a Tendy restored there leaves the archive part and is live again, and is no longer ended", async () => {
    const b = await bench();
    b.far.listed = {
      live: [],
      archived: [archivedOne("t-a")],
      settings: [],
      ...NOTHING_KEPT,
      ...AS_LISTED,
    };
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    const before = b.listings.ended(TendyId.spelled("t-a"));
    b.far.listed = liveOnly([tendy("t-a")]);
    b.far.moved.touch();
    await settle();
    expect([
      before,
      b.listings.ended(TendyId.spelled("t-a")),
      ids(b.listings),
      archivedIds(b.listings),
    ]).toEqual([{ machine: devbox, name: "a" }, null, ["t-a"], []]);
    b.life.abort();
  });

  test("an archived line carries its role, its parent and its machine; one that lacks any is not read, and the last listing read is kept", async () => {
    const b = await bench();
    b.far.listed = {
      live: [],
      archived: [archivedOne("t-a")],
      settings: [],
      ...NOTHING_KEPT,
      ...AS_LISTED,
    };
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    const read = b.listings
      .archived()
      .map((one) => [one.id, String(one.role), one.parent]);
    const lacking: readonly string[] = ["role", "parent", "machine"];
    for (const field of lacking) {
      b.far.listed = {
        live: [],
        archived: [
          Object.fromEntries(
            Object.entries(archivedOne("t-b")).filter(([key]) => key !== field),
          ),
        ],
        settings: [],
        ...NOTHING_KEPT,
        ...AS_LISTED,
      };
      b.far.moved.touch();
      await settle();
    }
    expect(read).toEqual([["t-a", "builder", "t-home"]]);
    expect([
      archivedIds(b.listings),
      reported.splice(0).map((line) => line.split(":")[0]),
    ]).toEqual([
      ["devbox:t-a"],
      lacking.map(
        () => "devbox listed its Tendies in a shape this daemon does not read",
      ),
    ]);
    b.life.abort();
  });

  test("a listing carries what each garden there reads for each setting and where it came from, and a garden none lists reads as nothing listed", async () => {
    const b = await bench();
    const values = [
      {
        garden: TendyId.spelled("t-far-root"),
        values: [
          {
            id: SettingId.spelled("gate.safety"),
            value: "yolo",
            from: { kind: "chosen", at: TendyId.spelled("t-far-root") },
            items: null,
          },
        ],
      },
      {
        garden: TendyId.spelled("t-a"),
        values: [
          {
            id: SettingId.spelled("post.colour"),
            value: "grey",
            from: { kind: "default" },
            items: null,
          },
        ],
      },
    ] as const;
    b.far.listed = {
      live: [tendy("t-a")],
      archived: [],
      settings: values,
      ...NOTHING_KEPT,
      ...AS_LISTED,
    };
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    b.life.abort();
    expect([
      b.listings.settings(TendyId.spelled("t-far-root")),
      b.listings.settings(TendyId.spelled("t-a")),
      b.listings.settings(TendyId.spelled("t-b")),
    ]).toEqual([values[0].values, values[1].values, null]);
  });

  test("a garden's settings are read from the listing of the machine that lists its Tendy, whatever another machine lists for it", async () => {
    const b = await bench();
    const other = "another" as MachineId;
    const safety = (value: string): readonly GardenValue[] => [
      {
        id: SettingId.spelled("gate.safety"),
        value,
        from: { kind: "chosen", at: TendyId.spelled("t-a") },
        items: null,
      },
    ];
    await b.writer.commit(
      () =>
        new Map<ReturnType<typeof partKey>, Json | null>([
          [
            partKey(["machines", "listed", other]),
            {
              machine: other,
              live: [tendy("t-b", other)],
              archived: [],
              settings: [{ garden: "t-a", values: safety("yolo") }],
              ...NOTHING_KEPT,
              ...AS_LISTED,
            },
          ],
          [
            partKey(["machines", "listed", devbox]),
            {
              machine: devbox,
              live: [tendy("t-a")],
              archived: [],
              settings: [{ garden: "t-a", values: safety("reviewing") }],
              ...NOTHING_KEPT,
              ...AS_LISTED,
            },
          ],
        ]),
    );
    const again = listings({
      writer: b.writer,
      clock: b.clock,
      ids: seqIds(),
      report,
      touched: () => undefined,
      drawing: () => 0,
      stopping: b.stopping.signal,
      holdsRoot: () => true,
      answersFor: () => false,
    });
    b.life.abort();
    expect(again.settings(TendyId.spelled("t-a"))).toEqual(safety("reviewing"));
  });

  test("a list's items, each with where it was chosen, are kept as listed and read again after a restart with the link down", async () => {
    const b = await bench();
    const root = TendyId.spelled("t-far-root");
    const items = [
      { value: { says: "a" }, from: { kind: "chosen", at: root } },
      { value: { says: "b" }, from: { kind: "default" } },
    ] as const;
    const decisions: readonly GardenValue[] = [
      {
        id: SettingId.spelled("safety-rules.decisions"),
        value: items.map((one) => one.value),
        from: { kind: "chosen", at: root },
        items,
      },
    ];
    b.far.listed = {
      live: [tendy("t-a")],
      archived: [],
      settings: [{ garden: root, values: decisions }],
      ...NOTHING_KEPT,
      ...AS_LISTED,
    };
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    b.life.abort();
    const again = listings({
      writer: b.writer,
      clock: b.clock,
      ids: seqIds(),
      report,
      touched: () => undefined,
      drawing: () => 0,
      stopping: b.stopping.signal,
      holdsRoot: () => true,
      answersFor: () => false,
    });
    expect([b.listings.settings(root), again.settings(root)]).toEqual([
      decisions,
      decisions,
    ]);
  });

  test("a garden two machines speak for is read from neither: two that list its Tendy, or two that list values for a garden none lists", async () => {
    const b = await bench();
    const other = "another" as MachineId;
    const safety = (garden: string, value: string) => ({
      garden,
      values: [
        {
          id: SettingId.spelled("gate.safety"),
          value,
          from: { kind: "default" },
          items: null,
        },
      ],
    });
    await b.writer.commit(
      () =>
        new Map<ReturnType<typeof partKey>, Json | null>([
          [
            partKey(["machines", "listed", other]),
            {
              machine: other,
              live: [tendy("t-a", other)],
              archived: [],
              settings: [
                safety("t-a", "yolo"),
                safety("t-root", "yolo"),
                safety("t-other-root", "yolo"),
              ],
              ...NOTHING_KEPT,
              ...AS_LISTED,
            },
          ],
          [
            partKey(["machines", "listed", devbox]),
            {
              machine: devbox,
              live: [tendy("t-a")],
              archived: [],
              settings: [
                safety("t-a", "reviewing"),
                safety("t-root", "reviewing"),
              ],
              ...NOTHING_KEPT,
              ...AS_LISTED,
            },
          ],
        ]),
    );
    const again = listings({
      writer: b.writer,
      clock: b.clock,
      ids: seqIds(),
      report,
      touched: () => undefined,
      drawing: () => 0,
      stopping: b.stopping.signal,
      holdsRoot: () => true,
      answersFor: () => false,
    });
    b.life.abort();
    expect([
      again.settings(TendyId.spelled("t-a")),
      again.settings(TendyId.spelled("t-root")),
      again.settings(TendyId.spelled("t-other-root")),
    ]).toEqual([
      null,
      null,
      safety("t-other-root", "yolo").values as readonly GardenValue[],
    ]);
  });

  test("a listing whose settings lack where a value came from, or carry no settings at all, is not read, and the last one read is kept", async () => {
    const b = await bench();
    b.far.listed = liveOnly([tendy("t-a")]);
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    const carried: readonly Json[] = [
      {
        live: [],
        archived: [],
        settings: [
          { garden: "t-a", values: [{ id: "gate.safety", value: "yolo" }] },
        ],
      },
      {
        live: [],
        archived: [],
        settings: [
          {
            garden: "t-a",
            values: [
              { id: "gate.safety", value: "yolo", from: { kind: "chosen" } },
            ],
          },
        ],
      },
      { live: [], archived: [] },
    ];
    const kept: string[][] = [];
    for (const listed of carried) {
      b.far.listed = listed;
      b.far.moved.touch();
      await settle();
      kept.push([...ids(b.listings)]);
      b.far.listed = liveOnly([tendy("t-a")]);
      b.far.moved.touch();
      await settle();
    }
    b.life.abort();
    expect([
      kept,
      reported.splice(0).map((line) => line.split(":")[0]),
    ]).toEqual([
      carried.map(() => ["t-a"]),
      carried.map(
        () => "devbox listed its Tendies in a shape this daemon does not read",
      ),
    ]);
  });

  test("a listing in the old shape, a bare list of live Tendies, is not read", async () => {
    const b = await bench();
    b.far.listed = [tendy("t-a")];
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    expect([
      ids(b.listings),
      reported.splice(0).map((line) => line.split(":")[0]),
    ]).toEqual([
      [],
      ["devbox listed its Tendies in a shape this daemon does not read"],
    ]);
    b.life.abort();
  });

  test("the archive part is kept across a reopened state document: an ended Tendy still reads ended", async () => {
    const b = await bench();
    b.far.listed = {
      live: [tendy("t-b")],
      archived: [archivedOne("t-a")],
      settings: [],
      ...NOTHING_KEPT,
      ...AS_LISTED,
    };
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    b.life.abort();
    const again = listings({
      writer: b.writer,
      clock: b.clock,
      ids: seqIds(),
      report,
      touched: () => {},
      drawing: () => 0,
      stopping: b.stopping.signal,
      holdsRoot: () => true,
      answersFor: () => false,
    });
    expect([
      ids(again),
      archivedIds(again),
      again.ended(TendyId.spelled("t-a")),
    ]).toEqual([["t-b"], ["devbox:t-a"], { machine: devbox, name: "a" }]);
  });

  test("a listing kept in the old shape is reported and not read after a reopen", async () => {
    const b = await bench();
    await b.writer.commit(
      () =>
        new Map<ReturnType<typeof partKey>, Json | null>([
          [
            partKey(["machines", "listed", devbox]),
            { machine: devbox, tendies: [tendy("t-a")] },
          ],
        ]),
    );
    const again = listings({
      writer: b.writer,
      clock: b.clock,
      ids: seqIds(),
      report,
      touched: () => {},
      drawing: () => 0,
      stopping: b.stopping.signal,
      holdsRoot: () => true,
      answersFor: () => false,
    });
    expect([
      ids(again),
      archivedIds(again),
      reported.splice(0).map((line) => line.split(":")[0]),
    ]).toEqual([
      [],
      [],
      [
        `the last listing kept at ${partKey(["machines", "listed", devbox])} does not read, so it is cleared`,
      ],
    ]);
    b.life.abort();
  });

  test("a listing kept while gardens picked supervisors is reported and not shown after a reopen, until the machine lists again", async () => {
    const b = await bench();
    await b.writer.commit(
      () =>
        new Map<ReturnType<typeof partKey>, Json | null>([
          [
            partKey(["machines", "listed", devbox]),
            {
              machine: devbox,
              ...liveOnly([]),
              live: [{ ...tendy("t-a"), supervisors: ["safety"] }],
            },
          ],
        ]),
    );
    const again = listings({
      writer: b.writer,
      clock: b.clock,
      ids: seqIds(),
      report,
      touched: () => {},
      drawing: () => 0,
      stopping: b.stopping.signal,
      holdsRoot: () => true,
      answersFor: () => false,
    });
    const reopened = [
      ids(again),
      reported.splice(0).map((line) => line.split(":")[0]),
    ];
    b.far.listed = liveOnly([tendy("t-a")]);
    again.follow(devbox, b.link, b.life.signal);
    await settle();
    b.life.abort();
    expect([reopened, ids(again)]).toEqual([
      [
        [],
        [
          `the last listing kept at ${partKey(["machines", "listed", devbox])} does not read, so it is cleared`,
        ],
      ],
      ["t-a"],
    ]);
  });

  test("a listing from a daemon built before answered asks were listed reads with none answered", () => {
    const { answered: _answered, ...older } = liveOnly([tendy("t-a")]);
    expect(decodeWith(farListing, older)).toMatchObject({
      kind: "decoded",
      value: { answered: [] },
    });
  });

  test("a listing carries the asks, drawn regions, pages and threads of the Tendies it lists, kept whole, and says which machine keeps an ask or a thread", async () => {
    const b = await bench();
    const listed: FarListing = {
      live: [tendy("t-a")],
      archived: [],
      settings: [],
      asks: [askOf("ask-1", "t-a", "the shelf")],
      answered: [],
      drawn: [drawnOf("t-a")],
      pages: [pageOf("t-a")],
      threads: [threadOf("th-1", "t-a")],
      descriptions: [describedOf("t-a")],
      ...AS_LISTED,
    };
    b.far.listed = listed;
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    b.life.abort();
    expect(keptOn(b.listings)).toEqual({
      asks: listed.asks,
      answered: listed.answered,
      drawn: listed.drawn,
      pages: listed.pages,
      threads: listed.threads,
      descriptions: listed.descriptions,
    });
    expect([
      b.listings.keeping("ask", "ask-1"),
      b.listings.keeping("thread", "th-1"),
      b.listings.keeping("ask", "th-1"),
      b.listings.keeping("thread", "ask-1"),
      b.listings.keeping("ask", "ask-2"),
    ]).toEqual([devbox, devbox, null, null, null]);
  });

  test("a listing carries what its machine offers a garden, its roles, toolkits and boards, and a machine not heard offers nothing known", async () => {
    const b = await bench();
    const offered = {
      roles: [{ id: "gardener", name: "Gardener" }],
      toolkits: [
        { id: "shelf", name: "Shelf", needs: "Needs nothing beside it." },
      ],
      boards: [{ id: "board.garden", name: "Board garden" }],
    };
    b.far.listed = { ...liveOnly([tendy("t-a")]), offered };
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    b.life.abort();
    expect([
      b.listings.offered(devbox),
      b.listings.offered("box2" as MachineId),
    ]).toEqual([offered, null]);
  });

  const naming: Readonly<
    Record<keyof typeof NOTHING_KEPT, (tendy: string) => readonly unknown[]>
  > = {
    asks: (tendy) => [askOf(`ask-${tendy}`, tendy, "the shelf")],
    answered: (tendy) => [
      {
        ask: askOf(`ask-${tendy}`, tendy, "the shelf"),
        at: AT,
        replies: [{ kind: "picked", labels: ["Yes"], words: "" }],
        closed: "answered",
      },
    ],
    drawn: (tendy) => [drawnOf(tendy)],
    pages: (tendy) => [pageOf(tendy)],
    threads: (tendy) => [threadOf(`th-${tendy}`, tendy)],
    descriptions: (tendy) => [describedOf(tendy)],
  };

  for (const kind of Object.keys(naming) as (keyof typeof naming)[]) {
    test(`${kind} that name a Tendy the machine does not list as live, or list as live on another machine, are dropped on read`, async () => {
      const b = await bench();
      const of = naming[kind];
      b.far.listed = {
        ...liveOnly([tendy("t-a"), tendy("t-c", "other")]),
        archived: [archivedOne("t-z")],
        [kind]: [...of("t-a"), ...of("t-b"), ...of("t-c"), ...of("t-z")],
      };
      b.listings.follow(devbox, b.link, b.life.signal);
      await settle();
      b.life.abort();
      expect(keptOn(b.listings)).toEqual({
        ...NOTHING_KEPT,
        [kind]: of("t-a"),
      });
    });
  }

  test("a card and its answer that the machine keeps for a garden the person answers for here are kept, beside a root this daemon drops and after a reopen, and still say which machine keeps the card; one for a garden nobody here or there holds is dropped", async () => {
    const b = await bench();
    const opened = (): Listings =>
      listings({
        writer: b.writer,
        clock: b.clock,
        ids: seqIds(),
        report,
        touched: () => {},
        drawing: () => 0,
        stopping: b.stopping.signal,
        holdsRoot: () => true,
        answersFor: (garden) => garden === "t-here",
      });
    b.listings = opened();
    const card = (garden: string): Call =>
      askOf(`ask-${garden}`, garden, "the shelf");
    const answer = (garden: string): AnsweredCall => ({
      ask: askOf(`answered-${garden}`, garden, "the shelf"),
      at: AT,
      replies: [{ kind: "picked", labels: ["Yes"], words: "" }],
      closed: "answered",
    });
    b.far.listed = {
      ...liveOnly([FAR_ROOT, tendy("t-a")]),
      asks: [card("t-here"), card("t-gone")],
      answered: [answer("t-here"), answer("t-gone")],
    };
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    b.life.abort();
    await settle();
    expect(reported.splice(0)).toEqual([
      "devbox listed t-far-root, which stands under nothing, and the root runs on this machine, so it is not kept: there is one root",
    ]);
    const kept = {
      ...NOTHING_KEPT,
      asks: [card("t-here")],
      answered: [answer("t-here")],
    };
    const again = opened();
    expect([keptOn(b.listings), keptOn(again)]).toEqual([kept, kept]);
    expect([
      b.listings.keeping("ask", "ask-t-here"),
      b.listings.keeping("ask", "ask-t-gone"),
      again.keeping("ask", "ask-t-here"),
    ]).toEqual([devbox, null, devbox]);
  });

  test("a drawing a toolkit's tool made on the linked machine crosses naming that toolkit, and still does after a reopen", async () => {
    const b = await bench();
    const byKit: Drawn = {
      ...drawnOf("t-a"),
      made: { kind: "toolkit", toolkit: ToolkitId.spelled("presses") },
    };
    b.far.listed = { ...liveOnly([tendy("t-a")]), drawn: [byKit] };
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    b.life.abort();
    await settle();
    const again = listings({
      writer: b.writer,
      clock: b.clock,
      ids: seqIds(),
      report,
      touched: () => {},
      drawing: () => 0,
      stopping: b.stopping.signal,
      holdsRoot: () => true,
      answersFor: () => false,
    });
    expect([b.listings.drawn(), again.drawn()]).toEqual([[byKit], [byKit]]);
  });

  test("asks, drawn regions, pages and threads are kept through a reopen, read from the state document alone with the link gone", async () => {
    const b = await bench();
    const listed: FarListing = {
      live: [tendy("t-a")],
      archived: [],
      settings: [],
      asks: [askOf("ask-1", "t-a", "the shelf")],
      answered: [],
      drawn: [drawnOf("t-a")],
      pages: [pageOf("t-a")],
      threads: [threadOf("th-1", "t-a")],
      descriptions: [describedOf("t-a")],
      ...AS_LISTED,
    };
    b.far.listed = listed;
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    b.life.abort();
    await settle();
    const again = listings({
      writer: b.writer,
      clock: b.clock,
      ids: seqIds(),
      report,
      touched: () => {},
      drawing: () => 0,
      stopping: b.stopping.signal,
      holdsRoot: () => true,
      answersFor: () => false,
    });
    expect([
      keptOn(again),
      again.tendies(),
      again.keeping("thread", "th-1"),
    ]).toEqual([
      {
        asks: listed.asks,
        answered: listed.answered,
        drawn: listed.drawn,
        pages: listed.pages,
        threads: listed.threads,
        descriptions: listed.descriptions,
      },
      [tendy("t-a")],
      devbox,
    ]);
  });

  test("a listing kept before it carried asks, drawn regions, pages and threads is reported and not shown after a reopen, until the machine lists again", async () => {
    const b = await bench();
    await b.writer.commit(
      () =>
        new Map<ReturnType<typeof partKey>, Json | null>([
          [
            partKey(["machines", "listed", devbox]),
            {
              machine: devbox,
              live: [tendy("t-a")],
              archived: [],
              settings: [],
            },
          ],
        ]),
    );
    const again = listings({
      writer: b.writer,
      clock: b.clock,
      ids: seqIds(),
      report,
      touched: () => {},
      drawing: () => 0,
      stopping: b.stopping.signal,
      holdsRoot: () => true,
      answersFor: () => false,
    });
    const reopened = [
      ids(again),
      reported.splice(0).map((line) => line.split(":")[0]),
    ];
    b.far.listed = liveOnly([tendy("t-a")]);
    again.follow(devbox, b.link, b.life.signal);
    await settle();
    b.life.abort();
    expect([reopened, ids(again)]).toEqual([
      [
        [],
        [
          `the last listing kept at ${partKey(["machines", "listed", devbox])} does not read, so it is cleared`,
        ],
      ],
      ["t-a"],
    ]);
  });

  test("archived lines are newest ended first", async () => {
    const b = await bench();
    b.far.listed = {
      live: [],
      archived: [
        archivedOne("t-old", new Date(FAKE_START + 1_000).toISOString()),
        archivedOne("t-new", new Date(FAKE_START + 9_000).toISOString()),
      ],
      settings: [],
      ...NOTHING_KEPT,
      ...AS_LISTED,
    };
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    expect(archivedIds(b.listings)).toEqual(["devbox:t-new", "devbox:t-old"]);
    b.life.abort();
  });

  test("the last listing outlives the link and a restart of Home, and is forgotten once its machine is no longer linked", async () => {
    const b = await bench();
    b.far.listed = {
      live: [tendy("t-a")],
      archived: [archivedOne("t-z")],
      settings: [],
      ...NOTHING_KEPT,
      ...AS_LISTED,
    };
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    b.life.abort();
    const again = listings({
      writer: b.writer,
      clock: b.clock,
      ids: seqIds(),
      report,
      touched: () => {},
      drawing: () => 0,
      stopping: b.stopping.signal,
      holdsRoot: () => true,
      answersFor: () => false,
    });
    const kept = ids(again);
    await again.keepOnly([devbox]);
    const stillKept = ids(again);
    await again.keepOnly([]);
    const afterRestart = listings({
      writer: b.writer,
      clock: b.clock,
      ids: seqIds(),
      report,
      touched: () => {},
      drawing: () => 0,
      stopping: b.stopping.signal,
      holdsRoot: () => true,
      answersFor: () => false,
    });
    expect([
      kept,
      stillKept,
      ids(again),
      ids(afterRestart),
      archivedIds(again),
      again.ended(TendyId.spelled("t-z")),
    ]).toEqual([["t-a"], ["t-a"], [], [], [], null]);
  });
});

const HOME_ROOT = rootOf("t-home-root", home);

const HOME_VALUES = [
  {
    id: SettingId.spelled("post.colour"),
    value: "blue",
    from: { kind: "chosen", at: TendyId.spelled("t-home-root") },
    items: null,
  },
] as const;

describe("a linked daemon keeps the last listing of Home", () => {
  const upBench = async () => {
    const clock = manualClock(FAKE_START);
    const credential = mintLinkCredential({ random: seededRandom(7n) });
    const pipe = fakePipe();
    const life = new AbortController();
    const asked: Hand[] = [];
    const moved = pulse();
    const atHome: { listed: FarListing } = {
      listed: {
        ...liveOnly([HOME_ROOT, tendy("t-lead", home)]),
        settings: [
          { garden: TendyId.spelled("t-home-root"), values: HOME_VALUES },
        ],
      },
    };
    const up = farLink(
      pipe.serve(devbox),
      home,
      credential,
      servingNothing(home),
      { clock },
      report,
      life.signal,
    );
    linkServing(
      devbox,
      pipe,
      credential,
      {
        call: async (_id, by, procedure) => {
          asked.push(by);
          return procedure === FAR_LISTED
            ? { kind: "answered", value: atHome.listed }
            : { kind: "failed", why: `${procedure} is not served` };
        },
        frames: ticksOf(moved),
        listedAt: () => LISTS_NOTHING,
      },
      { clock },
      report,
      life.signal,
    );
    const writer = await writerOn(fakeWorld(FAKE_START).world);
    const stopping = new AbortController();
    const made = listings({
      writer,
      clock,
      ids: seqIds(),
      report,
      touched: () => {},
      drawing: () => 0,
      stopping: stopping.signal,
      holdsRoot: () => false,
      answersFor: () => false,
    });
    return {
      clock,
      life,
      asked,
      moved,
      atHome,
      up,
      writer,
      stopping,
      listings: made,
    };
  };

  test("it reads Home's own Tendies over the link Home holds to it, in Tend's hand, and again each time Home's roster moves", async () => {
    const b = await upBench();
    b.listings.follow(home, b.up.link, b.life.signal);
    await settle();
    const first = ids(b.listings);
    b.atHome.listed = liveOnly([
      HOME_ROOT,
      tendy("t-lead", home),
      tendy("t-keeper", home),
      tendy("t-not-home"),
    ]);
    b.moved.touch();
    await settle();
    b.life.abort();
    expect([
      first,
      ids(b.listings),
      b.asked.every((by) => by.kind === "tend"),
    ]).toEqual([
      ["t-home-root", "t-lead"],
      ["t-home-root", "t-lead", "t-keeper"],
      true,
    ]);
  });

  test("it shows Home's listing again after a restart with the link down", async () => {
    const b = await upBench();
    b.listings.follow(home, b.up.link, b.life.signal);
    await settle();
    b.life.abort();
    await settle();
    const again = listings({
      writer: b.writer,
      clock: b.clock,
      ids: seqIds(),
      report,
      touched: () => {},
      drawing: () => 0,
      stopping: b.stopping.signal,
      holdsRoot: () => false,
      answersFor: () => false,
    });
    expect([
      b.up.link.state().kind === "connected",
      ids(again),
      again.settings(TendyId.spelled("t-home-root")),
    ]).toEqual([false, ["t-home-root", "t-lead"], HOME_VALUES]);
  });

  test("the root Home lists is kept whole, with its board, and its asks, drawn regions, pages and threads cross as any Tendy's do", async () => {
    const b = await upBench();
    const root = "t-home-root";
    b.atHome.listed = {
      ...liveOnly([HOME_ROOT, tendy("t-lead", home)]),
      asks: [askOf("ask-root", root, "the shelf")],
      drawn: [drawnOf(root)],
      pages: [pageOf(root)],
      threads: [threadOf("th-root", root)],
      descriptions: [describedOf(root)],
    };
    b.listings.follow(home, b.up.link, b.life.signal);
    await settle();
    b.life.abort();
    expect(b.listings.tendies().find((one) => one.id === HOME_ROOT.id)).toEqual(
      HOME_ROOT,
    );
    expect(keptOn(b.listings)).toEqual({
      asks: [askOf("ask-root", root, "the shelf")],
      answered: [],
      drawn: [drawnOf(root)],
      pages: [pageOf(root)],
      threads: [threadOf("th-root", root)],
      descriptions: [describedOf(root)],
    });
    expect([
      b.listings.keeping("ask", "ask-root"),
      b.listings.keeping("thread", "th-root"),
    ]).toEqual([home, home]);
  });

  test("the root's settings are read from the listing that lists it live, whatever another machine lists for it", async () => {
    const b = await upBench();
    const other = "another" as MachineId;
    const safety = (value: string): readonly GardenValue[] => [
      {
        id: SettingId.spelled("gate.safety"),
        value,
        from: { kind: "chosen", at: HOME_ROOT.id },
        items: null,
      },
    ];
    await b.writer.commit(
      () =>
        new Map<ReturnType<typeof partKey>, Json | null>([
          [
            partKey(["machines", "listed", other]),
            {
              machine: other,
              live: [],
              archived: [],
              settings: [{ garden: HOME_ROOT.id, values: safety("yolo") }],
              ...NOTHING_KEPT,
              ...AS_LISTED,
            },
          ],
          [
            partKey(["machines", "listed", home]),
            {
              machine: home,
              live: [HOME_ROOT],
              archived: [],
              settings: [{ garden: HOME_ROOT.id, values: safety("reviewing") }],
              ...NOTHING_KEPT,
              ...AS_LISTED,
            },
          ],
        ]),
    );
    const again = listings({
      writer: b.writer,
      clock: b.clock,
      ids: seqIds(),
      report,
      touched: () => undefined,
      drawing: () => 0,
      stopping: b.stopping.signal,
      holdsRoot: () => false,
      answersFor: () => false,
    });
    b.life.abort();
    expect(again.settings(HOME_ROOT.id)).toEqual(safety("reviewing"));
  });
});

const box2 = "box2" as MachineId;

const BOX2_ROOT = rootOf("t-box2-root", box2);

const BOX2_VALUES: readonly GardenValue[] = [
  {
    id: SettingId.spelled("gate.safety"),
    value: "yolo",
    from: { kind: "chosen", at: BOX2_ROOT.id },
    items: null,
  },
];

const relaying = (live: readonly FarTendy[], line: FarTendy): FarListing => ({
  ...liveOnly(live),
  relayed: { line, settings: BOX2_VALUES },
});

describe("the root another machine runs, relayed by the machine you sit at", () => {
  test("reads share one list until it changes, and observers see the replacement and removal at once", async () => {
    const { world } = fakeWorld(FAKE_START);
    const seen: (readonly FarTendy[])[] = [];
    const listed = listings({
      writer: await writerOn(world),
      clock: world.clock,
      ids: world.ids,
      report,
      touched: () => seen.push(listed.tendies()),
      drawing: () => 0,
      stopping: new AbortController().signal,
      holdsRoot: () => false,
      answersFor: () => false,
    });
    const first = listed.tendies();
    expect(listed.root()).toBeNull();
    await listed.placed(box2, { line: BOX2_ROOT, settings: BOX2_VALUES });
    const placed = listed.tendies();
    expect(seen[0]).toBe(placed);
    const roster = farEntriesOf(listed);
    const entries = roster();
    expect(roster()[0]).not.toBe(entries[0]);
    expect(listed.root()).toBe(BOX2_ROOT);
    const changed = { ...BOX2_ROOT, line: "Ready" };
    await listed.placed(box2, { line: changed, settings: [] });
    expect(seen[1]).toBe(listed.tendies());
    expect(listed.root()).toBe(changed);
    expect(listed.settings(BOX2_ROOT.id)).toEqual([]);
    await listed.keepOnly([]);
    expect(seen[2]).toBe(listed.tendies());
    expect(listed.root()).toBeNull();
    expect(listed.settings(BOX2_ROOT.id)).toBeNull();
    expect([first, placed, seen]).toEqual([
      [],
      [BOX2_ROOT],
      [[BOX2_ROOT], [changed], []],
    ]);
  });

  test("a follower keeps the relayed root line though it names a machine other than the lister, and reads the root's settings from it", async () => {
    const b = await benchHolding(() => false);
    b.far.listed = relaying([tendy("t-a")], BOX2_ROOT);
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    b.life.abort();
    expect([
      ids(b.listings),
      b.listings.tendies().find((one) => one.id === BOX2_ROOT.id),
      b.listings.settings(BOX2_ROOT.id),
    ]).toEqual([["t-a", "t-box2-root"], BOX2_ROOT, BOX2_VALUES]);
  });

  test("a relayed line is never relayed again: a daemon relays only a root it reads straight from the machine that runs it, with that root's settings", async () => {
    const b = await benchHolding(() => false);
    b.far.listed = relaying([tendy("t-a")], BOX2_ROOT);
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    const fromRelayed = b.listings.relayable();
    expect(b.listings.root()).toEqual(BOX2_ROOT);
    b.far.listed = {
      ...liveOnly([FAR_ROOT, tendy("t-a")]),
      settings: [{ garden: FAR_ROOT.id, values: BOX2_VALUES }],
    };
    b.far.moved.touch();
    await settle();
    b.life.abort();
    expect(b.listings.root()).toEqual(FAR_ROOT);
    expect([fromRelayed, b.listings.relayable()]).toEqual([
      null,
      { line: FAR_ROOT, settings: BOX2_VALUES },
    ]);
  });

  test("a daemon that holds the root drops a relayed parentless line as it drops a listed one, and reports it", async () => {
    const b = await benchHolding(() => true);
    b.far.listed = relaying([tendy("t-a")], BOX2_ROOT);
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    b.life.abort();
    expect([
      ids(b.listings),
      b.listings.settings(BOX2_ROOT.id),
      reported.splice(0),
    ]).toEqual([
      ["t-a"],
      null,
      [
        "devbox listed t-box2-root, which stands under nothing, and the root runs on this machine, so it is not kept: there is one root",
      ],
    ]);
  });

  test("the relayed line is gone once the lister stops relaying it, and kept through a reopen while it does", async () => {
    const b = await benchHolding(() => false);
    b.far.listed = relaying([tendy("t-a")], BOX2_ROOT);
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    const reopened = ids(
      listings({
        writer: b.writer,
        clock: b.clock,
        ids: seqIds(),
        report,
        touched: () => {},
        drawing: () => 0,
        stopping: b.stopping.signal,
        holdsRoot: () => false,
        answersFor: () => false,
      }),
    );
    b.far.listed = liveOnly([tendy("t-a")]);
    b.far.moved.touch();
    await settle();
    b.life.abort();
    expect([
      reopened,
      ids(b.listings),
      b.listings.settings(BOX2_ROOT.id),
    ]).toEqual([["t-a", "t-box2-root"], ["t-a"], null]);
  });

  test("a relayed line that stands under a parent, or names the lister's own machine, is not kept", async () => {
    const b = await benchHolding(() => false);
    b.far.listed = relaying([tendy("t-a")], {
      ...BOX2_ROOT,
      parent: TendyId.spelled("t-a"),
    });
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    const underOne = ids(b.listings);
    b.far.listed = relaying([tendy("t-a")], FAR_ROOT);
    b.far.moved.touch();
    await settle();
    b.life.abort();
    expect([underOne, ids(b.listings)]).toEqual([["t-a"], ["t-a"]]);
  });

  test("a listing kept before it could relay a root is reported and not shown after a reopen, until the machine lists again", async () => {
    const b = await benchHolding(() => false);
    await b.writer.commit(
      () =>
        new Map<ReturnType<typeof partKey>, Json | null>([
          [
            partKey(["machines", "listed", devbox]),
            {
              machine: devbox,
              live: [tendy("t-a")],
              archived: [],
              settings: [],
              ...NOTHING_KEPT,
            },
          ],
        ]),
    );
    const again = listings({
      writer: b.writer,
      clock: b.clock,
      ids: seqIds(),
      report,
      touched: () => {},
      drawing: () => 0,
      stopping: b.stopping.signal,
      holdsRoot: () => false,
      answersFor: () => false,
    });
    const reopened = [
      ids(again),
      reported.splice(0).map((line) => line.split(":")[0]),
    ];
    b.far.listed = liveOnly([tendy("t-a")]);
    again.follow(devbox, b.link, b.life.signal);
    await settle();
    b.life.abort();
    expect([reopened, ids(again)]).toEqual([
      [
        [],
        [
          `the last listing kept at ${partKey(["machines", "listed", devbox])} does not read, so it is cleared`,
        ],
      ],
      ["t-a"],
    ]);
  });
});

describe("a call waits until the listing its sender had made is read", () => {
  const at = (instance: string, revision: number): ListedAt => ({
    instance,
    revision,
  });

  const listedAs = (listed: ListedAt): FarListing => ({
    ...liveOnly([tendy("t-a")]),
    listed,
  });

  const caught = (
    b: Bench,
    listed: ListedAt,
  ): {
    readonly settled: () => boolean | null;
    readonly done: Promise<boolean>;
  } => {
    let settled: boolean | null = null;
    const done = b.listings
      .caughtUp(devbox, listed, b.life.signal)
      .then((caughtUp) => {
        settled = caughtUp;
        return caughtUp;
      });
    return { settled: () => settled, done };
  };

  test("callers behind a stalled roster read share one more try, and a late reply cannot replace the winner", async () => {
    const b = await benchHolding(() => false);
    const first = Promise.withResolvers<void>();
    b.far.held = first.promise;
    b.far.listed = listedAs(at("i-devbox", 1));
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    const pending = Array.from({ length: 10 }, () =>
      caught(b, at("i-devbox", 2)),
    );
    const next = Promise.withResolvers<void>();
    b.far.held = next.promise;
    b.far.listed = { ...liveOnly([tendy("t-new")]), listed: at("i-devbox", 2) };
    b.clock.advance(LISTED_WAIT_MS - 1);
    await settle();
    expect(b.far.asked).toHaveLength(2);
    expect(ids(b.listings)).toEqual([]);
    next.resolve();
    await settle();
    expect(pending.every((one) => one.settled() === true)).toBe(true);
    first.resolve();
    await settle();
    expect(ids(b.listings)).toEqual(["t-new"]);
    b.life.abort();
  });

  test("an earlier read that is slow can still finish first and unblock a waiting caller", async () => {
    const b = await benchHolding(() => false);
    const slow = Promise.withResolvers<void>();
    b.far.held = slow.promise;
    b.far.listed = listedAs(at("i-devbox", 2));
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    const waiting = caught(b, at("i-devbox", 2));
    const held = Promise.withResolvers<void>();
    b.far.held = held.promise;
    b.clock.advance(LISTED_WAIT_MS - 1);
    await settle();
    slow.resolve();
    await settle();
    expect(waiting.settled()).toBe(true);
    b.life.abort();
    held.resolve();
  });

  test("a lost listing on a healthy connection cannot strand new revisions or rewind a later reply", async () => {
    const b = await benchHolding(() => false);
    const first = Promise.withResolvers<void>();
    b.far.listed = listedAs(at("i-devbox", 1));
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    expect(ids(b.listings)).toEqual(["t-a"]);
    b.far.held = first.promise;
    b.far.listed = listedAs(at("i-devbox", 2));
    b.far.moved.touch();
    await settle();
    const waiting = caught(b, at("i-devbox", 2));
    b.clock.advance(LISTED_WAIT_MS);
    await settle();
    expect(waiting.settled()).toBe(false);
    expect(ids(b.listings)).toEqual(["t-a"]);
    b.far.listed = {
      ...liveOnly([tendy("t-recovered")]),
      listed: at("i-devbox", 3),
    };
    b.far.held = Promise.resolve();
    b.far.moved.touch();
    for (let n = 0; n < 12; n++) {
      b.clock.advance(5_000);
      await settle();
    }
    expect(b.link.state().kind).toBe("connected");
    expect(ids(b.listings)).toEqual(["t-recovered"]);
    expect(
      await b.listings.caughtUp(devbox, at("i-devbox", 3), b.life.signal),
    ).toBe(true);
    first.resolve();
    await settle();
    expect(ids(b.listings)).toEqual(["t-recovered"]);
    b.life.abort();
  });

  test("a call from a listing at or below the one kept is answered at once, and asks nothing", async () => {
    const b = await benchHolding(() => false);
    b.far.listed = listedAs(at("i-devbox", 4));
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    const asked = b.far.asked.length;
    const answers = [
      await b.listings.caughtUp(devbox, at("i-devbox", 4), b.life.signal),
      await b.listings.caughtUp(devbox, at("i-devbox", 2), b.life.signal),
    ];
    b.life.abort();
    expect([answers, b.far.asked.length - asked]).toEqual([[true, true], 0]);
  });

  test("a call ahead of the kept listing asks for a read now, and is let through once a listing that far is read", async () => {
    const b = await benchHolding(() => false);
    b.far.listed = listedAs(at("i-devbox", 4));
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    b.far.serving = false;
    const asked = b.far.asked.length;
    const waiting = caught(b, at("i-devbox", 6));
    await settle();
    const askedNow = b.far.asked.length - asked;
    b.far.listed = listedAs(at("i-devbox", 5));
    b.far.serving = true;
    b.far.moved.touch();
    await settle();
    const behind = waiting.settled();
    b.far.listed = listedAs(at("i-devbox", 6));
    b.far.moved.touch();
    await settle();
    b.life.abort();
    expect([askedNow, behind, await waiting.done, b.touches()]).toEqual([
      1,
      null,
      true,
      1,
    ]);
  });

  test("a call whose listing is not read within ten seconds on the clock is answered as not caught up, never judged on the older one", async () => {
    const b = await benchHolding(() => false);
    b.far.listed = listedAs(at("i-devbox", 4));
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    b.far.serving = false;
    const waiting = caught(b, at("i-devbox", 5));
    b.clock.advance(LISTED_WAIT_MS - 1);
    await settle();
    const before = waiting.settled();
    b.clock.advance(1);
    await settle();
    const after = waiting.settled();
    b.life.abort();
    expect([before, after]).toEqual([null, false]);
  });

  test("a sender that restarted has a new instance: its call waits for a read from that instance, whatever revision the old one reached", async () => {
    const b = await benchHolding(() => false);
    b.far.listed = listedAs(at("i-old", 40));
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    b.far.serving = false;
    const waiting = caught(b, at("i-new", 2));
    await settle();
    const meanwhile = waiting.settled();
    b.far.listed = listedAs(at("i-new", 2));
    b.far.serving = true;
    b.far.moved.touch();
    await settle();
    const after = waiting.settled();
    b.life.abort();
    expect([meanwhile, after, ids(b.listings)]).toEqual([null, true, ["t-a"]]);
  });

  test("a receiver that restarted holds the pair its kept listing came from, and catches up from there", async () => {
    const b = await benchHolding(() => false);
    b.far.listed = listedAs(at("i-devbox", 4));
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    let minted = 0;
    const again = listings({
      writer: b.writer,
      clock: b.clock,
      ids: { mint: () => `again-${(minted += 1)}` },
      report,
      touched: () => {},
      drawing: () => 0,
      stopping: b.stopping.signal,
      holdsRoot: () => false,
      answersFor: () => false,
    });
    const atOnce = await again.caughtUp(
      devbox,
      at("i-devbox", 4),
      b.life.signal,
    );
    b.far.listed = listedAs(at("i-devbox", 7));
    const ahead = again.caughtUp(devbox, at("i-devbox", 7), b.life.signal);
    again.follow(devbox, b.link, b.life.signal);
    await settle();
    b.life.abort();
    expect([atOnce, await ahead]).toEqual([true, true]);
  });

  test("a listing read again with nothing changed but its pair writes nothing and tells nothing, yet lets a waiting call through", async () => {
    const b = await benchHolding(() => false);
    b.far.listed = listedAs(at("i-devbox", 4));
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    const touched = b.touches();
    b.far.listed = listedAs(at("i-devbox", 9));
    const waiting = caught(b, at("i-devbox", 9));
    await settle();
    const again = listings({
      writer: b.writer,
      clock: b.clock,
      ids: seqIds(),
      report,
      touched: () => {},
      drawing: () => 0,
      stopping: b.stopping.signal,
      holdsRoot: () => false,
      answersFor: () => false,
    });
    const fromDisk = await again.caughtUp(
      devbox,
      at("i-devbox", 9),
      AbortSignal.abort(),
    );
    b.life.abort();
    expect([await waiting.done, b.touches() - touched]).toEqual([true, 0]);
    expect(fromDisk).toBe(false);
  });

  test("a listing kept before it said how much its lister had listed is reported and not shown after a reopen, until the machine lists again", async () => {
    const b = await benchHolding(() => false);
    await b.writer.commit(
      () =>
        new Map<ReturnType<typeof partKey>, Json | null>([
          [
            partKey(["machines", "listed", devbox]),
            {
              machine: devbox,
              live: [tendy("t-a")],
              archived: [],
              settings: [],
              ...NOTHING_KEPT,
              relayed: null,
            },
          ],
        ]),
    );
    const again = listings({
      writer: b.writer,
      clock: b.clock,
      ids: seqIds(),
      report,
      touched: () => {},
      drawing: () => 0,
      stopping: b.stopping.signal,
      holdsRoot: () => false,
      answersFor: () => false,
    });
    const reopened = [
      ids(again),
      reported.splice(0).map((line) => line.split(":")[0]),
    ];
    b.far.listed = liveOnly([tendy("t-a")]);
    again.follow(devbox, b.link, b.life.signal);
    await settle();
    b.life.abort();
    expect([reopened, ids(again)]).toEqual([
      [
        [],
        [
          `the last listing kept at ${partKey(["machines", "listed", devbox])} does not read, so it is cleared`,
        ],
      ],
      ["t-a"],
    ]);
  });

  test("a listing whose lister did not say how much it had listed is not read, and the last one read is kept", async () => {
    const b = await benchHolding(() => false);
    b.far.listed = liveOnly([tendy("t-a")]);
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    const { listed: _listed, ...unsaid } = liveOnly([tendy("t-b")]);
    b.far.listed = unsaid;
    b.far.moved.touch();
    await settle();
    b.life.abort();
    expect([
      ids(b.listings),
      reported.splice(0).map((line) => line.split(":")[0]),
    ]).toEqual([
      ["t-a"],
      ["devbox listed its Tendies in a shape this daemon does not read"],
    ]);
  });
});

describe("a write that crossed waits for a listing read begun after its answer", () => {
  const listedAs = (live: readonly string[]): FarListing =>
    liveOnly(live.map((id) => tendy(id)));

  test("it asks for a read now and is let through once that read is kept, so what the write changed is listed here", async () => {
    const b = await benchHolding(() => false);
    b.far.listed = listedAs(["t-a"]);
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    const asked = b.far.asked.length;
    b.far.listed = listedAs(["t-a", "t-b"]);
    const read = await b.listings.readAfter(devbox, b.life.signal);
    b.life.abort();
    expect([read, b.far.asked.length - asked, ids(b.listings)]).toEqual([
      true,
      1,
      ["t-a", "t-b"],
    ]);
  });

  test("a read that began before the answer does not let it through: the one after it does", async () => {
    const b = await benchHolding(() => false);
    b.far.listed = listedAs(["t-a"]);
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    const first = Promise.withResolvers<void>();
    b.far.held = first.promise;
    b.far.moved.touch();
    await settle();
    b.far.held = Promise.resolve();
    b.far.listed = listedAs(["t-a", "t-b"]);
    const seen: { read: boolean | null } = { read: null };
    const waiting = b.listings.readAfter(devbox, b.life.signal).then((read) => {
      seen.read = read;
      return ids(b.listings);
    });
    await settle();
    const beforeFirst = seen.read;
    first.resolve();
    const listedThen = await waiting;
    b.life.abort();
    expect([beforeFirst, seen.read, listedThen]).toEqual([
      null,
      true,
      ["t-a", "t-b"],
    ]);
  });

  test("with no read kept within ten seconds on the clock it ends not read", async () => {
    const b = await benchHolding(() => false);
    b.far.listed = listedAs(["t-a"]);
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    b.far.serving = false;
    const seen: { read: boolean | null } = { read: null };
    void b.listings.readAfter(devbox, b.life.signal).then((read) => {
      seen.read = read;
    });
    b.clock.advance(LISTED_WAIT_MS - 1);
    await settle();
    const before = seen.read;
    b.clock.advance(1);
    await settle();
    b.life.abort();
    expect([before, seen.read]).toEqual([null, false]);
  });

  test("while the machine lists in a shape this daemon does not read, nothing waits for a listing: what waited is let go as that listing comes, and what comes after does not wait, until one reads", async () => {
    const b = await benchHolding(() => false);
    b.far.listed = listedAs(["t-a"]);
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    const { listed: _listed, ...unknown } = listedAs(["t-a", "t-b"]);
    b.far.listed = unknown;
    const seen: boolean[] = [];
    const wait = () =>
      b.listings.readAfter(devbox, b.life.signal).then((read) => {
        seen.push(read);
      });
    void wait();
    await settle();
    void wait();
    await settle();
    const whileUnread = [...seen];
    b.far.listed = listedAs(["t-a", "t-b"]);
    b.clock.advance(READ_AGAIN_MS);
    await settle();
    const held = Promise.withResolvers<void>();
    b.far.held = held.promise;
    void wait();
    await settle();
    const onceRead = seen.length;
    held.resolve();
    await settle();
    b.life.abort();
    expect([whileUnread, onceRead, seen, reported.splice(0).length]).toEqual([
      [false, false],
      2,
      [false, false, true],
      1,
    ]);
  });
});

describe("a listing that lands costs what changed in it", () => {
  type Record = { readonly [key: string]: Json };

  const whole = partKey(["machines", "listed", devbox]);

  const reopened = (b: Bench, holdsRoot: boolean): Listings =>
    listings({
      writer: b.writer,
      clock: b.clock,
      ids: seqIds(),
      report,
      touched: () => {},
      drawing: () => 0,
      stopping: b.stopping.signal,
      holdsRoot: () => holdsRoot,
      answersFor: () => false,
    });

  const counted = (b: Bench): { bytes: number } => {
    const saved = { bytes: 0 };
    b.listings = listings({
      writer: {
        ...b.writer,
        commit: (change) =>
          b.writer.commit((doc) => {
            const made = change(doc);
            for (const [key, value] of made)
              saved.bytes += key.length + JSON.stringify(value).length;
            return made;
          }),
      },
      clock: b.clock,
      ids: seqIds(),
      report,
      touched: () => {},
      drawing: () => 0,
      stopping: b.stopping.signal,
      holdsRoot: () => false,
      answersFor: () => false,
    });
    return saved;
  };

  const sending = (b: Bench): ((listing: FarListing) => Promise<void>) => {
    const sent = listingsSent("i");
    let since: string | null = null;
    return async (listing) => {
      const answer = sent.answer(
        home,
        askedSince(READS, { at: since, listing: null }),
        listing as unknown as Record,
      );
      since = (answer as { readonly at: string }).at;
      b.far.listed = answer;
      if (b.far.inputs.length === 0)
        b.listings.follow(devbox, b.link, b.life.signal);
      else b.far.moved.touch();
      await settle();
    };
  };

  const listedAs = (
    revision: number,
    live: readonly FarTendy[],
    more: Partial<FarListing>,
  ): FarListing => ({
    ...liveOnly(live),
    ...more,
    listed: { instance: "i-devbox", revision },
  });

  const lines = (listed: Listings) =>
    listed.tendies().map((one) => [String(one.id), one.line]);

  const homeReceipts = async () => {
    const b = await benchHolding(() => false);
    const send = sending(b);
    const root = { ...tendy("t-root"), parent: null };
    const receipt = (revision: number, value: string) => ({
      listed: { instance: "i-devbox", revision },
      settings: {
        garden: root.id,
        values: [
          {
            id: SettingId.spelled("agents.sound"),
            value,
            from: { kind: "chosen" as const, at: root.id },
            items: null,
          },
        ],
      },
    });
    const listing = (revision: number, value: string) =>
      listedAs(revision, [root], {
        settings: [receipt(revision, value).settings],
      });
    const read = (from: Listings) => from.settings(root.id)?.[0]?.value;
    const stored = () => read(reopened(b, false));
    const save = (change: unknown) =>
      b.listings.savedHome(devbox, root.id, change);
    await send(listing(1, "before"));
    return { b, send, root, receipt, listing, read, stored, save };
  };

  test("a saved Home value survives an offline restart while the rest of the devbox listing stays behind", async () => {
    const { b, send, receipt, listing, read, stored, save } =
      await homeReceipts();
    const at = receipt(4, "saved");
    expect(await save(at)).toBe(true);
    expect([read(b.listings), stored()]).toEqual(["saved", "saved"]);
    const waiting = b.listings.caughtUp(devbox, at.listed, b.life.signal);
    let reached = false;
    void waiting.then((value) => {
      reached = value;
    });
    await settle();
    expect(reached).toBe(false);
    await send(listing(2, "late"));
    expect(stored()).toBe("saved");
    await send(listing(4, "saved"));
    expect(await waiting).toBe(true);
    await send(listing(5, "next"));
    expect([read(b.listings), stored()]).toEqual(["next", "next"]);
    await save(receipt(6, "pending"));
    await b.listings.keepOnly([]);
    expect(stored()).toBeUndefined();
    b.life.abort();
  });

  test("Home receipts are specific to the host and the newest revision wins", async () => {
    const { b, send, root, receipt, listing, read, stored, save } =
      await homeReceipts();
    const out = receipt(10, "foreign");
    expect(await b.listings.savedHome(home, root.id, out)).toBe(false);
    expect(
      await b.listings.savedHome(devbox, TendyId.spelled("t-other"), out),
    ).toBe(false);
    expect(
      await save({ ...out, listed: { instance: "another", revision: 10 } }),
    ).toBe(false);
    expect(
      await save({ ...out, settings: { garden: root.id, values: [{}] } }),
    ).toBe(false);
    await Promise.all([
      save(receipt(4, "latest")),
      save(receipt(3, "older")),
      save(receipt(4, "equal")),
    ]);
    expect([read(b.listings), stored()]).toEqual(["latest", "latest"]);
    await Promise.all([send(listing(7, "listed")), save(receipt(5, "later"))]);
    expect([read(b.listings), stored()]).toEqual(["listed", "listed"]);
    await save(receipt(9, "pending"));
    await send({
      ...listing(1, "restart"),
      listed: { instance: "new", revision: 1 },
    });
    expect(await save(out)).toBe(false);
    expect([read(b.listings), stored()]).toEqual(["restart", "restart"]);
    b.life.abort();
  });

  test("one changed line in a listing of several megabytes saves under 100 KB and reads that line alone again", async () => {
    const b = await benchHolding(() => false);
    const saved = counted(b);
    const send = sending(b);
    const words = "The shelf holds. ".repeat(600);
    const live = Array.from({ length: 80 }, (_, at): FarTendy => {
      const one = tendy(`t-n${at}`);
      return { ...one, result: { ...one.result!, words } };
    });
    const settings = live.map((one) => ({
      garden: one.id,
      values: Array.from({ length: 20 }, (_, at) => ({
        id: SettingId.spelled(`agents.s${at}`),
        value: "oak ".repeat(300),
        from: { kind: "default" } as const,
        items: null,
      })),
    }));
    await send(listedAs(1, live, { settings }));
    const first = saved.bytes;
    const before = b.listings.tendies();
    saved.bytes = 0;
    await send(
      listedAs(
        2,
        live.map((one, at) => (at === 7 ? { ...one, line: "Reading" } : one)),
        { settings },
      ),
    );
    b.life.abort();
    const now = b.listings.tendies();
    expect(first).toBeGreaterThan(2_000_000);
    expect(saved.bytes).toBeLessThan(100_000);
    expect(now.flatMap((one, at) => (one === before[at] ? [] : [at]))).toEqual([
      7,
    ]);
    expect(now[7]!.line).toBe("Reading");
  });

  test("a machine that sends its whole listing each time costs the same to save, and a listing the same but for its count saves nothing", async () => {
    const b = await benchHolding(() => false);
    const saved = counted(b);
    const words = "The shelf holds. ".repeat(6_000);
    const other = tendy("t-b");
    const big = { ...other, result: { ...other.result!, words } };
    const send = async (listing: FarListing): Promise<number> => {
      saved.bytes = 0;
      b.far.listed = listing;
      b.far.moved.touch();
      await settle();
      return saved.bytes;
    };
    b.far.listed = listedAs(1, [tendy("t-a"), big], {});
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    const changed = await send(
      listedAs(2, [{ ...tendy("t-a"), line: "Reading" }, big], {}),
    );
    const same = await send(
      listedAs(3, [{ ...tendy("t-a"), line: "Reading" }, big], {}),
    );
    b.life.abort();
    expect([changed > 0, changed < 10_000, same]).toEqual([true, true, 0]);
  });

  test("what changed is read again after a restart: a line, a row that came, one that went, their order, and a part that is not rows", async () => {
    const b = await benchHolding(() => false);
    const send = sending(b);
    await send(
      listedAs(1, [tendy("t-a"), tendy("t-b"), tendy("t-c")], {
        drawn: [drawnOf("t-a"), drawnOf("t-b")],
        archived: [archivedOne("t-old")],
      }),
    );
    await send(
      listedAs(
        2,
        [tendy("t-d"), { ...tendy("t-c"), line: "Reading" }, tendy("t-a")],
        {
          drawn: [drawnOf("t-a")],
          archived: [archivedOne("t-b"), archivedOne("t-old")],
          backyard: TendyId.spelled("t-a"),
        },
      ),
    );
    b.life.abort();
    const again = reopened(b, false);
    const seen = (listed: Listings) => [
      lines(listed),
      archivedIds(listed),
      listed.drawn(),
      listed.backyards(),
    ];
    expect(seen(again)).toEqual(seen(b.listings));
    expect(lines(again)).toEqual([
      ["t-d", ""],
      ["t-c", "Reading"],
      ["t-a", ""],
    ]);
    expect(
      await again.caughtUp(
        devbox,
        { instance: "i-devbox", revision: 2 },
        AbortSignal.abort(),
      ),
    ).toBe(true);
  });

  test("a listing the release before kept whole shows, and the first change after it leaves one listing kept, not two", async () => {
    const b = await benchHolding(() => false);
    const listing = listedAs(1, [tendy("t-a"), tendy("t-b")], {});
    await b.writer.commit(
      () =>
        new Map<ReturnType<typeof partKey>, Json | null>([
          [whole, { machine: devbox, ...listing } as unknown as Json],
        ]),
    );
    b.listings = reopened(b, false);
    const shown = lines(b.listings);
    const send = sending(b);
    await send(
      listedAs(2, [{ ...tendy("t-a"), line: "Reading" }, tendy("t-b")], {}),
    );
    b.life.abort();
    expect([
      shown,
      lines(reopened(b, false)),
      b.writer.doc().part(whole),
    ]).toEqual([
      [
        ["t-a", ""],
        ["t-b", ""],
      ],
      [
        ["t-a", "Reading"],
        ["t-b", ""],
      ],
      null,
    ]);
  });

  test("a listing the release before wrote after this one was rolled back is the one shown, and what lands on it is kept whole", async () => {
    const b = await benchHolding(() => false);
    const send = sending(b);
    await send(
      listedAs(1, [tendy("t-a")], { archived: [archivedOne("t-old")] }),
    );
    b.life.abort();
    const rolled = listedAs(5, [tendy("t-b")], {
      archived: [archivedOne("t-new")],
    });
    await b.writer.commit(
      () =>
        new Map<ReturnType<typeof partKey>, Json | null>([
          [whole, { machine: devbox, ...rolled } as unknown as Json],
        ]),
    );
    const again = reopened(b, false);
    const shown = [ids(again), archivedIds(again)];
    await again.placed(devbox, { line: tendy("t-c"), settings: [] });
    const after = reopened(b, false);
    expect([shown, [ids(after), archivedIds(after)]]).toEqual([
      [["t-b"], ["devbox:t-new"]],
      [["t-b", "t-c"], ["devbox:t-new"]],
    ]);
  });

  test("two listings saved at once leave the one shown, and nothing of the other", async () => {
    const b = await benchHolding(() => false);
    await sending(b)(listedAs(1, [tendy("t-a"), tendy("t-b")], {}));
    b.life.abort();
    await Promise.all([
      b.listings.placed(devbox, {
        line: { ...tendy("t-a"), line: "Reading" },
        settings: [],
      }),
      b.listings.placed(devbox, { line: tendy("t-c"), settings: [] }),
    ]);
    const shown = lines(b.listings);
    expect([shown, lines(reopened(b, false))]).toEqual([
      [
        ["t-a", ""],
        ["t-b", ""],
        ["t-c", ""],
      ],
      shown,
    ]);
  });

  test("whether this daemon holds a root is asked at each read, though nothing changed on the wire but the count", async () => {
    let holds = false;
    const b = await benchHolding(() => holds);
    const send = sending(b);
    await send(listedAs(1, [FAR_ROOT, tendy("t-a")], {}));
    const before = ids(b.listings);
    holds = true;
    await send(listedAs(2, [FAR_ROOT, tendy("t-a")], {}));
    b.life.abort();
    expect([before, ids(b.listings), ids(reopened(b, true))]).toEqual([
      ["t-far-root", "t-a"],
      ["t-a"],
      ["t-a"],
    ]);
    expect(reported.splice(0)).toHaveLength(1);
  });

  test("a line placed that the machine then does not list is gone once a listing lands, though nothing changed on the wire", async () => {
    const b = await benchHolding(() => false);
    const send = sending(b);
    await send(listedAs(1, [tendy("t-a")], {}));
    await b.listings.placed(devbox, { line: tendy("t-c"), settings: [] });
    const placed = [ids(b.listings), ids(reopened(b, false))];
    await send(listedAs(2, [tendy("t-a")], {}));
    b.life.abort();
    expect([placed, ids(b.listings), ids(reopened(b, false))]).toEqual([
      [
        ["t-a", "t-c"],
        ["t-a", "t-c"],
      ],
      ["t-a"],
      ["t-a"],
    ]);
  });

  test("forgetting a Tendy, which removes every part with its id as a step of its key, leaves the listing that names it", async () => {
    const b = await benchHolding(() => false);
    await sending(b)(
      listedAs(1, [tendy("t-a"), tendy("t-b")], { drawn: [drawnOf("t-a")] }),
    );
    b.life.abort();
    await b.writer.commit(
      (doc) =>
        new Map(
          doc
            .keys()
            .filter((key) => key.split("/").includes("t-a"))
            .map((key) => [key, null]),
        ),
    );
    expect(ids(reopened(b, false))).toEqual(["t-a", "t-b"]);
  });

  test("a listing kept by rows that no longer reads is reported once and cleared, and nothing of it is left", async () => {
    const b = await benchHolding(() => false);
    await sending(b)(listedAs(1, [tendy("t-a"), tendy("t-b")], {}));
    b.life.abort();
    const row = b.writer
      .doc()
      .keys()
      .find((key) => key.endsWith("t-b"))!;
    await b.writer.commit(() => new Map([[row, null]]));
    const shown = ids(reopened(b, false));
    await settle();
    expect([
      shown,
      reported.splice(0).map((line) => line.split(":")[0]),
      b.writer.doc().keys(),
    ]).toEqual([
      [],
      [
        `the last listing kept at ${partKey(["machines", "kept", devbox])} does not read, so it is cleared`,
      ],
      [],
    ]);
  });

  test("a machine no longer linked leaves nothing kept of its listing", async () => {
    const b = await benchHolding(() => false);
    await sending(b)(listedAs(1, [tendy("t-a")], { drawn: [drawnOf("t-a")] }));
    b.life.abort();
    const kept = b.writer.doc().keys().length;
    await b.listings.keepOnly([]);
    expect([kept > 0, b.writer.doc().keys()]).toEqual([true, []]);
  });
});

test("a peer that predates kept gardens receives the ordinary roster and no keeper records", () => {
  const settings = {
    ...tendy("t-settings"),
    role: RoleId.spelled("settings-keeper"),
    parent: FAR_ROOT.id,
    kept: { kind: "settings" },
  } as const;
  const safety = {
    ...settings,
    id: TendyId.spelled("t-safety"),
    parent: settings.id,
    kept: { kind: "job", job: tendJobId("safety") },
  } as const;
  const helper = {
    ...tendy("t-helper"),
    parent: safety.id,
    helping: ToolkitId.spelled("safety"),
  };
  const mine = { ...tendy("t-mine"), name: "Settings", parent: FAR_ROOT.id };
  const relayed = { line: rootOf("t-remote-root", home), settings: [] };
  const live = [FAR_ROOT, settings, safety, helper, mine];
  const listing: FarListing = {
    ...liveOnly(live),
    relayed,
    offered: {
      ...AS_LISTED.offered,
      roles: [
        { id: "settings-keeper", name: "Keeper" },
        { id: "builder", name: "Builder" },
      ],
    },
    settings: live.map((one) => ({ garden: one.id, values: [] })),
    asks: [
      askOf("ask-private", safety.id, "private"),
      askOf("ask-mine", mine.id, "ordinary"),
    ],
    pages: [pageOf(settings.id), pageOf(mine.id)],
    drawn: [drawnOf(safety.id)],
    threads: [threadOf("thread-1", helper.id)],
    descriptions: [describedOf(settings.id)],
    archived: [{ ...archivedOne("t-old-helper", ENDED_AT), parent: safety.id }],
  };
  for (const request of [
    {},
    READS_STALLS,
    { reads: "stalls", quiet: "working" },
    { kept: false },
  ]) {
    const prior = listingFor(request, listing);
    expect(prior.live.map((line) => line.id)).toEqual([FAR_ROOT.id, mine.id]);
    for (const line of [...prior.live, prior.relayed!.line])
      expect(Object.hasOwn(line, "kept")).toBe(false);
    expect(prior.offered.roles.map((role) => role.id)).toEqual(["builder"]);
    expect(prior.settings.map((one) => one.garden)).toEqual([
      FAR_ROOT.id,
      mine.id,
    ]);
    expect(prior.asks.map((one) => one.from)).toEqual([mine.id]);
    expect(prior.pages.map((one) => one.tendy)).toEqual([mine.id]);
    expect([
      prior.drawn,
      prior.threads,
      prior.descriptions,
      prior.archived,
    ]).toEqual([[], [], [], []]);
  }
  expect(listingFor(READS, listing)).toBe(listing);
  expect(listing.live.map((line) => line.kept.kind)).toEqual([
    "none",
    "settings",
    "job",
    "none",
    "none",
  ]);
});

describe("whether a linked machine has started", () => {
  test("is unsaid until it answers for its Tendies, starting while it refuses to as one that is starting, started once it answers, and unsaid again once its link drops", async () => {
    const b = await bench();
    b.far.listed = liveLines([tendy("t-ash")]);
    b.far.starting = true;
    const before = b.listings.startOn(devbox);
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    const early = [b.listings.startOn(devbox), b.touches()];
    b.far.starting = false;
    b.clock.advance(READ_AGAIN_MS);
    await settle();
    const later = b.listings.startOn(devbox);
    b.pipe.refuse(devbox, { kind: "unreachable" });
    b.pipe.cut(devbox);
    await settle();
    expect([before, early, later, b.listings.startOn(devbox)]).toEqual([
      "unsaid",
      ["starting", 1],
      "started",
      "unsaid",
    ]);
    b.life.abort();
  });

  test("is started when it answers what this daemon does not read, and unsaid when it refuses for another reason", async () => {
    const b = await bench();
    b.far.serving = false;
    b.listings.follow(devbox, b.link, b.life.signal);
    await settle();
    const refused = b.listings.startOn(devbox);
    b.far.serving = true;
    b.far.listed = { live: "none" };
    b.clock.advance(READ_AGAIN_MS);
    await settle();
    reported.length = 0;
    expect([refused, b.listings.startOn(devbox)]).toEqual([
      "unsaid",
      "started",
    ]);
    b.life.abort();
  });
});
