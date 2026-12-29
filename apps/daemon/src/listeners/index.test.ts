import { describe, expect, test } from "bun:test";

import {
  BuildId,
  GARDENER,
  NOT_DESCRIBED,
  NO_NOTE_FACTS,
  RoleId,
  TendyId,
  ToolkitId,
  type Automations,
  type Hand,
  type Json,
  type LockedListener,
  type MachineReason,
  TO_BEGIN,
  type RefusalKind,
  type RoleInfo,
  type SourceBinding,
  type Answer,
} from "../../../../packages/protocol/src/index";
import { fakeTurnEvents } from "../../../../packages/programs/src/fake";
import { fakeRepo } from "../../../../packages/repo/src/fake";
import { worktreeActs } from "../worktrees/acts";
import { resting } from "../../../../packages/tend/src/source-reads";
import { SDK_INTERFACE } from "../../../../packages/tend/src/version";
import { admission } from "../../../../packages/tend/src/admission";
import {
  done,
  doneAll,
  queued,
  refused,
  type Outcome,
} from "../../../../packages/tend/src/answers";
import { type ListenerDeclaration } from "../../../../packages/tend/src/declare";
import {
  defineRole,
  shownWorksIn,
  type Role,
} from "../../../../packages/tend/src/role";
import {
  defineToolkit,
  type Supervisor,
  type Toolkit,
} from "../../../../packages/tend/src/toolkit";
import {
  toolOf,
  ListenerId,
  toolkitOf,
} from "../../../../packages/tend/src/ids";
import { holdingWithServers } from "../mcp-proxy/redefined";
import { holding, type KeptCarry } from "../../../../packages/tend/src/holding";
import {
  tendyCaller,
  type Caller,
  type GatedCall,
  type MadeBy,
  type RosterEntry,
} from "../../../../packages/tend/src/ports";
import {
  openTend,
  TOOL_DEADLINE_MS,
  type Tend,
} from "../../../../packages/tend/src/tend";
import {
  fakeIsolate,
  fakeLookup,
  fakeRoster,
  type FakeIsolate,
  type FakeRoster,
} from "../../../../packages/tend/src/testing/fakes";
import {
  FAKE_START,
  fakeWorld,
  type FakeWorld,
} from "../../../../packages/world/src/fake";
import {
  FROM_UNKNOWN,
  localMachine,
  stampOf,
  type MachineId,
} from "../../../../packages/world/src/index";
import gardener from "../../../../tests/acceptance/code/roles/gardener";
import pantry from "../../../../tests/acceptance/code/toolkits/pantry";
import memory from "../../../../toolkits/memory/index";
import type { Registry } from "../registry/index";
import type { Safety } from "../gate/index";
import { runtime, type Runtime } from "../runtime/index";
import { partKey } from "../runtime/stores";
import { lookPart, writtenPart } from "../runtime/written";
import { openWriter, type Writer } from "../state/index";
import type { Shown } from "../boards/index";
import { listeners, type Listeners } from "./index";

const HOME = TendyId.spelled("t-home");
const STOCKER = TendyId.spelled("t-stocker");
const DIR = "/bench/state";
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const STEP = 100;

const named = (
  id: TendyId,
  name: string,
  role: string,
  parent: TendyId | null,
  machine: MachineId,
): RosterEntry => ({
  id,
  name,
  role: RoleId.spelled(role),
  parent,
  machine,
  worktree: null,
  state: { kind: "idle" },
  helping: null,
  reach: "all",
  kept: { kind: "none" },
  turns: 0,
  result: null,
  runsOn: null,
  snooze: { kind: "awake" },
  owing: "nothing",
  generation: 0,
  stall: null,
});

const entry = (
  id: TendyId,
  role: string,
  parent: TendyId | null,
): RosterEntry => named(id, id, role, parent, localMachine());

const registryOf = (
  toolkits: readonly Toolkit[],
  roles: readonly Role[],
): Registry => {
  const byToolkit = new Map(toolkits.map((toolkit) => [toolkit.id, toolkit]));
  const byRole = new Map(roles.map((role) => [role.id, role]));
  return {
    role: (id) => byRole.get(id) ?? null,
    roles: () =>
      roles.map((role): RoleInfo => ({
        id: role.id,
        name: role.id,
        palette: role.palette,
        offeredFirst: role.offeredFirst,
        pickable: true,
        worksIn: shownWorksIn(role.worksIn),
      })),
    toolkit: (id) => byToolkit.get(id) ?? null,
    toolkits: () => toolkits,
    tool: (call) => byToolkit.get(toolkitOf(call))?.tools[toolOf(call)] ?? null,
    listing: () => [],
    supervising: () =>
      toolkits.filter((toolkit) => toolkit.supervises !== null),
  };
};

const declaring = (
  id: string,
  tools: readonly string[],
  listens: readonly ListenerDeclaration<unknown>[],
): Role =>
  defineRole({
    id,
    tools,
    listens,
    skills: [],
    settings: [],
    secrets: [],
    board: "board.blank",
    helpers: [],
    carries: [],
    worksIn: { kind: "folder" },
    programTools: "all",
    palette: "role-1",
    offeredFirst: false,
  });

const picking = (id: string, tools: readonly string[]): Role =>
  declaring(id, tools, []);

const guarding = (supervisors: readonly Supervisor[]): Toolkit =>
  defineToolkit({
    id: "guard",
    name: "Guard",
    needs: "Needs nothing beside it.",
    jobs: [],
    settings: [],
    secrets: [],
    tools: {
      rules: {
        says: "What the guard rules on.",
        input: {},
        onlyReads: true,
        calledBy: "anyone",
        call: async () => done("rules", "counting"),
      },
    },
    listens: [],
    words: {},
    publishes: {},
    base: false,
    supervises: { covers: "owner", supervisors, helpers: [] },
    skills: [],
    components: {},
    results: [],
    ended: async () => {},
  });

type Gate = { readonly wait: Promise<void>; open(): void };

const gate = (): Gate => {
  const held = Promise.withResolvers<void>();
  return { wait: held.promise, open: () => held.resolve() };
};

type Tally = {
  readonly looks: string[];
  readonly hands: { readonly caller: Caller; readonly madeBy: MadeBy }[];
  answer: (tend: Tend) => Promise<Json>;
  count: (tend: Tend) => Promise<Answer>;
  counted: number;
  then: (tend: Tend) => Promise<void | Outcome>;
  read: (tend: Tend) => Promise<Json>;
};

const tally = (version: string, t: Tally, listener: string): Toolkit =>
  defineToolkit({
    id: "tally",
    name: "Tally",
    needs: "Needs nothing beside it.",
    jobs: [],
    settings: [],
    secrets: [],
    tools: {
      count: {
        says: "The count so far.",
        input: {},
        onlyReads: true,
        calledBy: "anyone",
        call: (tend) => t.count(tend),
      },
    },
    listens: [
      {
        id: listener,
        every: MINUTE,
        when: async (tend: Tend) => {
          t.looks.push(version);
          t.hands.push({ caller: tend.caller, madeBy: tend.madeBy });
          return t.answer(tend);
        },
        then: async (tend: Tend) => {
          const said = await t.then(tend);
          if (typeof said === "object") return said;
          await tend.store.update(
            "n",
            (now) => (typeof now === "number" ? now : 0) + 1,
          );
          return { kind: "settled" };
        },
      },
    ],
    words: {},
    publishes: {
      count: { shape: "list", every: MINUTE, read: (tend) => t.read(tend) },
    },
    base: false,
    supervises: null,
    skills: [],
    components: {},
    results: [],
    ended: async () => {},
  });

const tallied = (): Tally => ({
  looks: [],
  hands: [],
  answer: async () => true,
  count: async (tend) => done("count", (await tend.store.get("n")) ?? 0),
  counted: 0,
  then: async () => {},
  read: async (tend) => ({ n: (await tend.store.get("n")) ?? 0 }),
});

type Told = { readonly tendy: TendyId; readonly words: string };

type Setup = {
  readonly locked?: () => readonly LockedListener[];
  readonly safety: (garden: TendyId) => Safety;
  readonly root: () => TendyId | null;
  readonly automations: (tendy: TendyId) => Automations;
  readonly carried: readonly KeptCarry[];
  readonly moving: (tendy: TendyId) => boolean;
};

const YOLO: Setup = {
  safety: () => "yolo",
  root: () => HOME,
  automations: () => "on",
  carried: [],
  moving: () => false,
};

const REVIEWING: Setup = {
  safety: () => "reviewing",
  root: () => HOME,
  automations: () => "on",
  carried: [],
  moving: () => false,
};

type Daemon = {
  readonly fake: FakeWorld;
  readonly roster: FakeRoster;
  readonly calls: Runtime;
  readonly schedule: Listeners;
  readonly isolate: FakeIsolate;
  readonly writer: Writer;
  readonly reports: string[];
  readonly told: Told[];
  touches(): number;
  commits(): number;
  failNextWrites(count: number): void;
  use(code: Registry): void;
  show(shown: readonly Shown[]): void;
  stop(): Promise<void>;
};

const settle = async (): Promise<void> => {
  for (let flush = 0; flush < 200; flush += 1) await Promise.resolve();
};

const startOn = async (
  fake: FakeWorld,
  roster: FakeRoster,
  first: Registry,
  setup: Setup,
): Promise<Daemon> => {
  const opened = await openWriter(fake.world, DIR, "the listeners bench");
  if (opened.kind !== "opened")
    throw new Error(`the bench state did not open: ${opened.kind}`);
  let code = first;
  const reports: string[] = [];
  const told: Told[] = [];
  let touches = 0;
  let commits = 0;
  let failing = 0;
  let showing: readonly Shown[] = [];
  const writer: Writer = {
    ...opened.writer,
    commit: async (change) => {
      commits += 1;
      if (failing === 0) return opened.writer.commit(change);
      failing -= 1;
      throw new Error("the disk is full");
    },
  };
  const report = (what: string, error: unknown): void => {
    reports.push(
      `${what}: ${error instanceof Error ? error.message : String(error)}`,
    );
  };
  const isolate = fakeIsolate();
  const calls = runtime({
    world: fake.world,
    folders: "/under/toolkits",
    machine: localMachine(),
    build: BuildId.spelled("test.1"),
    builtFrom: FROM_UNKNOWN,
    registry: () => code,
    lookup: fakeLookup(roster),
    admit: admission(roster.roster, () =>
      holding(
        () => code,
        () => setup.carried,
      ),
    ),
    turns: fakeTurnEvents(),
    betweenTurns: (_id, _words, change) => change(),
    programAdmission: () => () => true,
    safety: setup.safety,
    refusing: () => "unasked",
    heard: () => {},
    writer: opened.writer,
    worktree: worktreeActs(fakeLookup(roster), fakeRepo()),
    fetched: async () => ({
      kind: "refused",
      why: "no repository is fetched here",
    }),
    folderOf: async (entry) => entry.worktree ?? `/under/work/${entry.id}`,
    report,
    holding: holding(
      () => code,
      () => setup.carried,
    ),
    start: async () => done("started", "t-none"),
    homeUnheard: () => null,
    startIn: async () => done("started", "t-none"),
    fork: async () => done("started", "t-none"),
    draft: async () => done("started", "t-none"),
    sendCards: async () => done("mailed", "t-none"),
    begin: async () => done("begun", "t-none"),
    draftCard: async () => done("described", "t-none"),
    moveReading: async (tendy) =>
      refused("invalid", `${tendy} reads no checkout on this bench`),
    readingOf: () => ({ kind: "tip" }),
    end: async (_by, tendy) => done("ended", tendy),
    takeRole: async () =>
      refused("unreachable", "no role is taken on the listeners bench"),
    startable: () => [],
    opensRole: () => false,
    leaveResult: async () =>
      refused("unreachable", "no result is left on the listeners bench"),
    proposeName: async () =>
      refused("unreachable", "no name is proposed on the listeners bench"),
    stand: async () =>
      refused("unreachable", "no standing is set on the listeners bench"),
    compactItself: async () =>
      refused("unreachable", "nothing compacts on the listeners bench"),
    rename: async () =>
      refused("unreachable", "no Tendy is renamed on the listeners bench"),
    repositories: async () =>
      refused("unreachable", "no repository is listed on the listeners bench"),
    chooseRepository: async () =>
      refused("unreachable", "no repository is chosen on the listeners bench"),
    archived: () => [],
    above: async () => ({ kind: "none" }),
    endedBy: () => null,
    fate: () => "live",
    waitForResult: () =>
      refused("unreachable", "no result waits on this bench"),
    resultOf: async () =>
      refused("unreachable", "no result is read on the listeners bench"),
    setting: () => null,
    chosen: () => null,
    items: () => [],
    mail: async (_from, to) => done("mailed", to),
    assign: async (_from, to) => done("mailed", to),
    settled: async (_from, to) => done("settled", to),
    promised: (to) => done("promised", to),
    unpromised: () => undefined,
    fyi: async (_from, to) => done("fyi", to),
    unfyi: async (_by, _to, id) => done("unfyied", id),
    told: async () => ({
      kind: "told",
      told: { brief: null, said: [], pressed: [] },
    }),
    ask: async () => done("asked", null),
    revise: async () => done("revised", null),
    show: async () => done("shown", null),
    withdraw: async () => done("withdrawn", null),
    askedBy: () => null,
    close: async () => done("closed", null),
    draw: async () => refused("unreachable", "no board is filled in this test"),
    pressHeld: () => ({
      kind: "refused",
      answer: refused("unreachable", "no board is pressed in this test"),
    }),
    pageTell: async () =>
      refused("unreachable", "no page sends words in this test"),
    keepPressed: async () => undefined,
    say: async () => refused("unreachable", "no words are said in this test"),
    page: async () => refused("unreachable", "no board is filled in this test"),
    propose: async () =>
      refused("unreachable", "no board is changed in this test"),
    describe: async () =>
      refused("unreachable", "no garden is described in this test"),
    erase: async () => refused("unreachable", "no card is erased in this test"),
    place: async () => refused("unreachable", "no card is placed in this test"),
    exportBoard: async () =>
      refused("unreachable", "no board renderer in this test"),
    described: () => NOT_DESCRIBED,
    noteFacts: () => NO_NOTE_FACTS,
    board: () => ({ kind: "refused", why: "no board is read in this test" }),
    sources: () => [],
    code: async () => ({
      sdk: "/code",
      yours: { kind: "unnamed", from: "here" },
    }),
    comments: {
      deliver: async () => refused("unreachable", "no comments in this test"),
      reply: async () => refused("unreachable", "no comments in this test"),
      resolve: async () => refused("unreachable", "no comments in this test"),
      threads: () => [],
    },
    held: (_name, work) => work(),
    listened: () => schedule.changed(),
    stored: (toolkit, change) => schedule.stored(toolkit, change),
    listening: (tendy) => schedule.written(tendy),
    automations: setup.automations,
    root: setup.root,
    onMachine: async () =>
      refused("unreachable", "no tool runs on another machine in this test"),
    proxied: async () =>
      refused("unreachable", "no MCP server is proxied in this test"),
    give: async () => refused("unreachable", "no file is given in this test"),
    raiseOn: async () =>
      refused("unreachable", "no trouble is shown in this test"),
    lastWrote: () => "",
    computer: {
      allowApp: async () => {
        throw new Error("no app is allowed here");
      },
      freeKeyboard: async () => "elsewhere",
      overlayTendy: async () => null,
    },
    troubles: () => [],
    openAsks: () => [],
    linked: () => [],
    troubleOpen: () => [],
  });
  const schedule = listeners({
    locked: setup.locked,
    world: fake.world,
    root: setup.root,
    registry: () => code,
    holding: holding(
      () => code,
      () => setup.carried,
    ),
    lookup: fakeLookup(roster),
    hosts: (tendy) =>
      roster
        .roster()
        .entries.some(
          (entry) => entry.id === tendy && entry.machine !== DEVBOX,
        ),
    moving: setup.moving,
    hands: { toolkit: calls.toolkitHand, tendy: calls.tendyHand },
    writer,
    report,
    tell: async (tendy, words) => {
      told.push({ tendy, words });
      return done("mailed", tendy);
    },
    touched: () => {
      touches += 1;
    },
    held: (_name, work) => work(),
    isolate,
    automations: setup.automations,
    shows: () => showing,
  });
  await settle();
  return {
    fake,
    roster,
    calls,
    schedule,
    isolate,
    writer: opened.writer,
    reports,
    told,
    touches: () => touches,
    commits: () => commits,
    failNextWrites: (count) => {
      failing = count;
    },
    use: (next) => {
      code = next;
      schedule.reload();
    },
    show: (shown) => {
      showing = shown;
      schedule.boardsChanged();
    },
    stop: async () => {
      schedule.stop();
      await calls.stop();
      await opened.writer.close();
    },
  };
};

const stocker = named(STOCKER, "Stocker", "stocker", HOME, localMachine());

const daemonOf = (code: Registry): Promise<Daemon> =>
  startOn(
    fakeWorld(FAKE_START),
    fakeRoster([entry(HOME, GARDENER, null), stocker]),
    code,
    YOLO,
  );

const stepped = async (d: Daemon, ms: number): Promise<void> => {
  for (let gone = 0; gone < ms; gone += STEP) {
    d.fake.clock.advance(Math.min(STEP, ms - gone));
    await settle();
  }
};

const jumped = async (d: Daemon, ms: number): Promise<void> => {
  d.fake.clock.advance(ms);
  await settle();
};

const valueOf = (d: Daemon, name: string): Json =>
  d.schedule.published().find((one) => one.name === name)?.value ?? null;

const countOf = async (d: Daemon): Promise<Json> => {
  const answer = await d.calls.call(STOCKER, "tally.count", {}, null);
  return answer.kind === "done" ? (answer.done.count ?? null) : null;
};

const partsOn = (d: Daemon, tendy: TendyId): readonly string[] =>
  d.writer
    .doc()
    .keys()
    .filter(
      (part) =>
        part.startsWith(`${partKey(["listeners"])}/`) &&
        part.split("/")[2] === tendy,
    );

const tallyCode = (t: Tally, listener = "look"): Registry =>
  registryOf(
    [tally("v1", t, listener)],
    [picking(GARDENER, []), picking("stocker", ["tally.count"])],
  );

test("role defaults are shared across a burst, while inherited carries, server settings and code stay live", () => {
  let code = registryOf(
    [tally("v1", tallied(), "look")],
    [picking("stocker", [])],
  );
  let settings: Json = null;
  let carried: readonly KeptCarry[] = [];
  const configured = holdingWithServers(
    () => code,
    () => carried,
    () => settings,
  );
  const defaults = configured.holds(stocker);
  expect(defaults.listens).toEqual([]);
  for (let i = 0; i < 100; i++)
    expect(configured.holds({ ...stocker, turns: i })).toBe(defaults);
  carried = [
    { role: stocker.role, toolkit: ToolkitId.spelled("tally"), at: HOME },
  ];
  const inherited = configured.holds(stocker);
  expect(inherited.listens).toHaveLength(1);
  const wanted = carried[0]!;
  const unrelated = { ...wanted, role: GARDENER };
  carried = [unrelated];
  expect(configured.holds(stocker)).toBe(defaults);
  configured.beginRoster();
  carried = [{ ...wanted, at: STOCKER }];
  const other = configured.holds(stocker);
  carried = [];
  expect(configured.holds(stocker)).toBe(defaults);
  expect(other.why).toContainEqual({
    toolkit: wanted.toolkit,
    from: { kind: "garden", at: STOCKER },
  });
  carried = [unrelated, { ...wanted }];
  expect(configured.holds(stocker)).toBe(inherited);
  configured.beginRoster();
  carried = [{ ...wanted, at: STOCKER }];
  expect(configured.holds(stocker)).toBe(other);
  carried = [];
  expect(configured.holds(stocker)).toBe(defaults);
  settings = [];
  expect(configured.holds(stocker)).not.toBe(defaults);
  code = tallyCode(tallied());
  expect(configured.holds(stocker).listens).toHaveLength(1);
});

describe("a toolkit's listeners and published values, on the daemon's schedule", () => {
  test("the Gardener picks pantry.take, so pantry restocks a jar each hour and its stocked list follows within a minute", async () => {
    const d = await daemonOf(registryOf([pantry], [gardener]));
    const jars = (): number => {
      const value = valueOf(d, "pantry.stocked") as {
        readonly items: readonly unknown[];
      } | null;
      return value === null ? -1 : value.items.length;
    };
    expect(jars()).toBe(0);
    await jumped(d, HOUR);
    await stepped(d, MINUTE);
    expect(jars()).toBe(1);
    await jumped(d, HOUR);
    await stepped(d, MINUTE);
    expect(jars()).toBe(2);
    expect(d.reports).toEqual([]);
    await d.stop();
  });

  test("a tool no loaded role picks neither looks nor publishes, and a pick of a tool that is not loaded is passed over", async () => {
    const t = tallied();
    const d = await daemonOf(
      registryOf(
        [tally("v1", t, "look")],
        [picking(GARDENER, ["ghost.haunt"]), picking("stocker", [])],
      ),
    );
    await stepped(d, 3 * MINUTE);
    expect([t.looks, d.schedule.published(), d.reports]).toEqual([[], [], []]);
    await d.stop();
  });

  test("each Tendy whose role picks the toolkit looks as itself, made by the listener, on its own timing, over the toolkit's one store; a Tendy whose role picks none of it has no look", async () => {
    const t = tallied();
    const ringer = named(FERN, "Fern", "ringer", HOME, localMachine());
    const d = await daemonOf(
      registryOf(
        [tally("v1", t, "look")],
        [
          picking(GARDENER, []),
          picking("stocker", ["tally.count"]),
          picking("ringer", ["tally.count"]),
        ],
      ),
    );
    await stepped(d, MINUTE / 2);
    d.roster.put(ringer);
    await stepped(d, MINUTE / 2 - STEP);
    expect(t.looks).toEqual([]);
    await stepped(d, STEP + MINUTE);
    const madeBy: MadeBy = {
      kind: "listener",
      listener: "look" as never,
      toolkit: ToolkitId.spelled("tally"),
    };
    expect(t.hands).toEqual([
      { caller: tendyCaller(stocker), madeBy },
      { caller: tendyCaller(ringer), madeBy },
      { caller: tendyCaller(stocker), madeBy },
    ]);
    expect(await countOf(d)).toBe(3);
    await d.stop();
  });

  test("a listener on Home does not look while Home moves, and looks on its own timing once Home rests again", async () => {
    const t = tallied();
    const still = { on: true };
    const d = await startOn(
      fakeWorld(FAKE_START),
      fakeRoster([entry(HOME, GARDENER, null)]),
      registryOf(
        [tally("v1", t, "look")],
        [picking(GARDENER, ["tally.count"])],
      ),
      { ...YOLO, moving: (tendy) => tendy === HOME && still.on },
    );
    await stepped(d, 3 * MINUTE);
    const whileMoving = t.looks.length;
    still.on = false;
    await stepped(d, MINUTE + STEP);
    expect([whileMoving, t.looks.length > 0, d.reports]).toEqual([0, true, []]);
    await d.stop();
  });

  test("a draft does not look before it has begun, and looks on its own timing once it has", async () => {
    const t = tallied();
    const draft: RosterEntry = {
      ...named(FERN, "Fern", "stocker", HOME, localMachine()),
      state: { kind: "waits", forStep: TO_BEGIN },
    };
    const d = await wearing(
      registryOf(
        [tally("v1", t, "look")],
        [picking(GARDENER, []), picking("stocker", ["tally.count"])],
      ),
      [draft],
      YOLO,
    );
    await stepped(d, 2 * MINUTE);
    const before = t.hands.length;
    d.roster.put({ ...draft, state: { kind: "idle" } });
    await stepped(d, MINUTE + STEP);
    expect([before, t.hands]).toEqual([
      0,
      [expect.objectContaining({ caller: tendyCaller(draft) })],
    ]);
    await d.stop();
  });

  test("a Tendy on another machine whose role picks the toolkit is not looked for here: its own machine runs its listeners", async () => {
    const t = tallied();
    const far = named(TendyId.spelled("t-far"), "Far", "stocker", HOME, DEVBOX);
    const d = await wearing(
      registryOf(
        [tally("v1", t, "look")],
        [picking(GARDENER, []), picking("stocker", ["tally.count"])],
      ),
      [far],
      YOLO,
    );
    await stepped(d, 2 * MINUTE);
    expect(t.hands).toEqual([]);
    expect(partsOn(d, far.id)).toEqual([]);
    await d.stop();
  });

  test("a Tendy that takes a role picking nothing of the toolkit stops looking, and its last look goes in one write", async () => {
    const t = tallied();
    const d = await daemonOf(
      registryOf(
        [tally("v1", t, "look")],
        [
          picking(GARDENER, []),
          picking("stocker", ["tally.count"]),
          picking("idler", []),
        ],
      ),
    );
    await stepped(d, MINUTE + MINUTE / 2);
    expect(t.looks).toHaveLength(1);
    expect(partsOn(d, STOCKER)).toEqual([
      partKey(["listeners", "ran", STOCKER, "tools", "tally", "look"]),
      partKey(["listeners", "tools", STOCKER, "tally", "look"]),
    ]);
    const before = d.commits();
    d.roster.put({ ...stocker, role: RoleId.spelled("idler") });
    await settle();
    expect([d.commits() - before, partsOn(d, STOCKER)]).toEqual([1, []]);
    await stepped(d, 3 * MINUTE);
    expect(t.looks).toHaveLength(1);
    await d.stop();
  });

  test("a Tendy that takes another role while its listener's when still runs keeps no record of that listener once the when answers", async () => {
    const t = tallied();
    const answered = { now: (_seen: Json): void => {} };
    t.answer = () =>
      new Promise<Json>((resolve) => {
        answered.now = resolve;
      });
    const d = await daemonOf(
      registryOf(
        [tally("v1", t, "look")],
        [
          picking(GARDENER, []),
          picking("stocker", ["tally.count"]),
          picking("idler", []),
        ],
      ),
    );
    await stepped(d, MINUTE);
    expect(t.looks).toHaveLength(1);
    d.roster.put({ ...stocker, role: RoleId.spelled("idler") });
    await settle();
    answered.now(true);
    await settle();
    expect(partsOn(d, STOCKER)).toEqual([]);
    await d.stop();
  });

  test("a last look kept under the old key, one per toolkit, goes in the write that first keeps the Tendy's own", async () => {
    const fake = fakeWorld(FAKE_START);
    const roster = fakeRoster([entry(HOME, GARDENER, null), stocker]);
    const old = partKey(["listeners", "tally", "look"]);
    const first = await startOn(
      fake,
      roster,
      registryOf(
        [tally("v1", tallied(), "look")],
        [picking(GARDENER, []), picking("stocker", [])],
      ),
      YOLO,
    );
    await first.writer.commit(() => new Map([[old, FAKE_START]]));
    await first.stop();
    const second = await startOn(fake, roster, tallyCode(tallied()), YOLO);
    expect([
      second.commits(),
      second.writer.doc().part(old),
      partsOn(second, STOCKER),
    ]).toEqual([
      1,
      null,
      [partKey(["listeners", "tools", STOCKER, "tally", "look"])],
    ]);
    await second.stop();
  });

  test("then runs only on a look whose when answers something", async () => {
    const t = tallied();
    let answers: readonly Json[] = [1, null, false, 2];
    t.answer = async () => {
      const [first, ...rest] = answers;
      answers = rest;
      return first ?? null;
    };
    const d = await daemonOf(tallyCode(t));
    await stepped(d, 4 * MINUTE);
    expect([t.looks.length, await countOf(d)]).toEqual([4, 2]);
    await d.stop();
  });

  test("a look that falls due while the last then still runs is skipped, and when is not asked", async () => {
    const t = tallied();
    const slow = gate();
    t.then = () => slow.wait;
    const d = await daemonOf(tallyCode(t));
    await stepped(d, 3 * MINUTE);
    expect(t.looks).toHaveLength(1);
    slow.open();
    await settle();
    await stepped(d, MINUTE);
    expect([t.looks.length, await countOf(d)]).toEqual([2, 2]);
    await d.stop();
  });

  test("periods missed by a jump of the clock are skipped: one look when the due time is reached, one more at once, then the schedule goes on after now", async () => {
    const t = tallied();
    const d = await daemonOf(tallyCode(t));
    await jumped(d, 10 * MINUTE);
    expect(t.looks).toHaveLength(1);
    await jumped(d, 0);
    expect(t.looks).toHaveLength(2);
    await jumped(d, MINUTE - 1);
    expect(t.looks).toHaveLength(2);
    await jumped(d, 1);
    expect(t.looks).toHaveLength(3);
    await d.stop();
  });

  test("a listener keeps its timing across a stop and a start: its last look is on the state document", async () => {
    const t = tallied();
    const fake = fakeWorld(FAKE_START);
    const roster = fakeRoster([entry(HOME, GARDENER, null), stocker]);
    const first = await startOn(fake, roster, tallyCode(t), YOLO);
    await stepped(first, MINUTE + 30_000);
    expect(t.looks).toHaveLength(1);
    await first.stop();
    fake.clock.advance(20_000);
    const second = await startOn(fake, roster, tallyCode(t), YOLO);
    await stepped(second, 10_000 - STEP);
    expect(t.looks).toHaveLength(1);
    await stepped(second, STEP);
    expect(t.looks).toHaveLength(2);
    expect(await countOf(second)).toBe(2);
    await second.stop();
  });

  test("a start whose kept last look is older than the listener's period looks once, at once, and never asks the timer for a negative wait", async () => {
    const t = tallied();
    const fake = fakeWorld(FAKE_START);
    const roster = fakeRoster([entry(HOME, GARDENER, null), stocker]);
    const first = await startOn(fake, roster, tallyCode(t), YOLO);
    await stepped(first, MINUTE);
    expect(t.looks).toHaveLength(1);
    await first.stop();
    fake.clock.advance(10 * MINUTE + 30_000);
    const asked: number[] = [];
    const timed: FakeWorld = {
      ...fake,
      world: {
        ...fake.world,
        clock: {
          ...fake.world.clock,
          setTimeout: (callback, delayMs) => {
            asked.push(delayMs);
            return fake.world.clock.setTimeout(callback, delayMs);
          },
        },
      },
    };
    const second = await startOn(timed, roster, tallyCode(t), YOLO);
    await jumped(second, 0);
    expect(t.looks).toHaveLength(2);
    await stepped(second, 30_000 - STEP);
    expect(t.looks).toHaveLength(2);
    await stepped(second, STEP);
    expect(t.looks).toHaveLength(3);
    expect(asked.filter((delay) => delay < 0)).toEqual([]);
    await second.stop();
  });

  test("a listener that has not looked yet keeps its first due time across a stop and a start", async () => {
    const t = tallied();
    const fake = fakeWorld(FAKE_START);
    const roster = fakeRoster([entry(HOME, GARDENER, null), stocker]);
    const first = await startOn(fake, roster, tallyCode(t), YOLO);
    await stepped(first, 40_000);
    await first.stop();
    const second = await startOn(fake, roster, tallyCode(t), YOLO);
    await stepped(second, 20_000 - STEP);
    expect(t.looks).toHaveLength(0);
    await stepped(second, STEP);
    expect(t.looks).toHaveLength(1);
    await second.stop();
  });

  test("a look the state document cannot take is reported with the tool and the listener, and the listener looks again at its next due time", async () => {
    const t = tallied();
    const d = await daemonOf(tallyCode(t));
    d.failNextWrites(1);
    await stepped(d, MINUTE);
    expect(t.looks).toHaveLength(0);
    expect(d.reports).toEqual([
      "the listener tally.look looking as Stocker did not look: the disk is full",
    ]);
    await stepped(d, MINUTE);
    expect(t.looks).toHaveLength(1);
    await d.stop();
  });

  test("a reload runs the new code at the listener's next look, on its old timing; a listener no longer declared, and a toolkit no role picks any more, go quiet", async () => {
    const t = tallied();
    const d = await daemonOf(tallyCode(t));
    await stepped(d, MINUTE + 30_000);
    d.use(
      registryOf(
        [tally("v2", t, "look")],
        [picking(GARDENER, []), picking("stocker", ["tally.count"])],
      ),
    );
    await stepped(d, 30_000);
    expect(t.looks).toEqual(["v1", "v2"]);
    d.use(tallyCode(t, "glance"));
    await stepped(d, MINUTE);
    expect(t.looks).toEqual(["v1", "v2", "v1"]);
    expect(t.hands.at(-1)?.madeBy).toEqual({
      kind: "listener",
      listener: "glance" as never,
      toolkit: ToolkitId.spelled("tally"),
    });
    const before = d.touches();
    d.use(
      registryOf(
        [tally("v3", t, "glance")],
        [picking(GARDENER, []), picking("stocker", [])],
      ),
    );
    await settle();
    expect([d.schedule.published(), d.touches()]).toEqual([[], before + 1]);
    await stepped(d, 3 * MINUTE);
    expect(t.looks).toEqual(["v1", "v2", "v1"]);
    await d.stop();
  });

  test("a reload before a listener's first look does not put that look off", async () => {
    const t = tallied();
    const d = await daemonOf(tallyCode(t));
    await stepped(d, 30_000);
    d.use(tallyCode(t));
    await stepped(d, 30_000);
    expect(t.looks).toHaveLength(1);
    await d.stop();
  });

  test("a look still running when its listener goes quiet arms nothing after it and reports nothing", async () => {
    const t = tallied();
    const slow = gate();
    t.answer = async () => {
      await slow.wait;
      return null;
    };
    t.read = async () => ({ n: 0 });
    const d = await daemonOf(tallyCode(t));
    await stepped(d, MINUTE);
    d.use(
      registryOf(
        [tally("v1", t, "look")],
        [picking(GARDENER, []), picking("stocker", [])],
      ),
    );
    slow.open();
    await settle();
    expect([d.fake.clock.pending(), d.reports]).toEqual([[], []]);
    await d.stop();
  });

  test("a then that ends in a crash after the daemon stopped is not a failure: nothing is reported and its Tendy is not told", async () => {
    const t = tallied();
    const cut: { now: (() => void) | null } = { now: null };
    t.then = () =>
      new Promise((_resolve, reject) => {
        cut.now = () =>
          reject(new Error("the call was cancelled: the daemon is stopping"));
      });
    const d = await daemonOf(tallyCode(t));
    await stepped(d, MINUTE);
    await d.stop();
    cut.now?.();
    await settle();
    expect([cut.now !== null, d.reports, d.told]).toEqual([true, [], []]);
  });

  test("a look that answers after the daemon stopped and its state was let go keeps nothing and reports nothing", async () => {
    const t = tallied();
    const slow = gate();
    t.answer = async () => {
      await slow.wait;
      return true;
    };
    const d = await daemonOf(tallyCode(t));
    await stepped(d, MINUTE);
    await d.stop();
    slow.open();
    await settle();
    expect([t.looks.length, d.reports, d.told]).toEqual([1, [], []]);
  });

  test("a then that throws is reported with the tool and the listener, and the listener looks again at its next due time", async () => {
    const t = tallied();
    t.then = async () => {
      throw new Error("the jar broke");
    };
    const d = await daemonOf(tallyCode(t));
    await stepped(d, 2 * MINUTE);
    expect(t.looks).toHaveLength(2);
    expect(d.reports).toEqual([
      "the listener tally.look looking as Stocker crashed: the jar broke",
      "the listener tally.look looking as Stocker crashed: the jar broke",
    ]);
    await d.stop();
  });

  test("a when that throws, and one that runs past the tool deadline, are reported and the listener looks again", async () => {
    const t = tallied();
    let looks = 0;
    t.answer = async () => {
      looks += 1;
      if (looks === 1) throw new Error("no shelf");
      if (looks === 2) await new Promise(() => {});
      return null;
    };
    const d = await daemonOf(tallyCode(t));
    await stepped(d, 2 * MINUTE);
    await jumped(d, TOOL_DEADLINE_MS);
    await jumped(d, 0);
    expect(t.looks).toHaveLength(3);
    expect(d.reports).toEqual([
      "the listener tally.look looking as Stocker crashed while it looked: no shelf",
      `the listener tally.look looking as Stocker did not answer when it looked, so nothing ran: tally.look ran past its ${TOOL_DEADLINE_MS / 1000} s deadline`,
    ]);
    await d.stop();
  });

  test("a published value is read at start, after a reload and on its schedule; only a change moves the pulse, a listener's first look among them", async () => {
    const t = tallied();
    const d = await daemonOf(tallyCode(t));
    t.answer = async () => null;
    expect(valueOf(d, "tally.count")).toEqual({ n: 0 });
    const started = d.touches();
    expect(started).toBe(1);
    await stepped(d, MINUTE);
    const looked = started + 1;
    expect(d.touches()).toBe(looked);
    await d.calls.call(STOCKER, "tally.count", {}, null);
    t.read = async () => ({ n: 5 });
    await stepped(d, MINUTE);
    expect([valueOf(d, "tally.count"), d.touches()]).toEqual([
      { n: 5 },
      looked + 1,
    ]);
    t.read = async () => ({ n: 6 });
    d.use(tallyCode(t));
    await settle();
    expect([valueOf(d, "tally.count"), d.touches()]).toEqual([
      { n: 6 },
      looked + 2,
    ]);
    expect(d.schedule.published()[0]?.at).toBe(
      new Date(FAKE_START + 2 * MINUTE).toISOString(),
    );
    await d.stop();
  });

  test("on a daemon that has not heard of the root, a published value is not read, and it is read once the root is heard", async () => {
    const t = tallied();
    const heard: { root: TendyId | null } = { root: null };
    const d = await startOn(
      fakeWorld(FAKE_START),
      fakeRoster([stocker]),
      tallyCode(t),
      { ...YOLO, root: () => heard.root },
    );
    t.read = async () => ({ n: 3 });
    await stepped(d, MINUTE);
    const unheard = valueOf(d, "tally.count");
    heard.root = HOME;
    d.schedule.changed();
    await settle();
    expect([unheard, valueOf(d, "tally.count"), d.reports]).toEqual([
      null,
      { n: 3 },
      [],
    ]);
    await d.stop();
  });

  test("a read that throws or runs past its deadline keeps the last value and is reported, and after a failure the next read waits twice its every", async () => {
    const t = tallied();
    t.answer = async () => null;
    const d = await daemonOf(tallyCode(t));
    t.read = async () => {
      throw new Error("the shelf is locked");
    };
    await stepped(d, MINUTE);
    t.read = () => new Promise(() => {});
    await stepped(d, 2 * MINUTE);
    await jumped(d, TOOL_DEADLINE_MS);
    expect(valueOf(d, "tally.count")).toEqual({ n: 0 });
    expect(d.reports).toEqual([
      "tally.count could not be read, so its last value is kept: the shelf is locked",
      `tally.count could not be read, so its last value is kept: it did not answer within ${TOOL_DEADLINE_MS / 1000} s`,
    ]);
    t.read = async () => ({ n: 9 });
    await stepped(d, 3 * MINUTE - 1);
    const waited = valueOf(d, "tally.count");
    await stepped(d, 1);
    expect([waited, valueOf(d, "tally.count")]).toEqual([{ n: 0 }, { n: 9 }]);
    await d.stop();
  });

  test("a read still running when its toolkit goes quiet leaves no value behind", async () => {
    const t = tallied();
    t.answer = async () => null;
    const d = await daemonOf(tallyCode(t));
    const slow = gate();
    t.read = async () => {
      await slow.wait;
      return { n: 1 };
    };
    await stepped(d, MINUTE);
    d.use(
      registryOf(
        [tally("v1", t, "look")],
        [picking(GARDENER, []), picking("stocker", [])],
      ),
    );
    slow.open();
    await settle();
    expect(d.schedule.published()).toEqual([]);
    await d.stop();
  });

  test("after stop no look starts, a look already running arms nothing, and a reload changes nothing", async () => {
    const t = tallied();
    const slow = gate();
    t.answer = async () => {
      await slow.wait;
      return null;
    };
    let reads = 0;
    t.read = async () => {
      reads += 1;
      return { n: reads };
    };
    const d = await daemonOf(tallyCode(t));
    await stepped(d, MINUTE);
    d.schedule.stop();
    slow.open();
    await settle();
    d.schedule.reload();
    await stepped(d, 3 * MINUTE);
    expect([t.looks.length, reads, valueOf(d, "tally.count")]).toEqual([
      1,
      2,
      { n: 2 },
    ]);
    expect(d.fake.clock.pending()).toEqual([]);
    await d.calls.stop();
    await d.writer.close();
  });
});

type Shelf = {
  readonly reads: { readonly garden: TendyId | null; readonly params: Json }[];
  read: (tend: Tend, params: Readonly<Record<string, string>>) => Promise<Json>;
};

const shelved = (): Shelf => {
  const shelf: Shelf = {
    reads: [],
    read: async (tend, params) => {
      shelf.reads.push({ garden: tend.caller.garden, params });
      return { from: `${tend.caller.garden}:${params.kind}`, items: [] };
    },
  };
  return shelf;
};

const notes = (shelf: Shelf): Toolkit =>
  defineToolkit({
    id: "notes",
    name: "Notes",
    needs: "Needs nothing beside it.",
    jobs: [],
    settings: [],
    secrets: [],
    tools: {},
    listens: [],
    words: {},
    publishes: {
      kept: {
        shape: "list",
        every: MINUTE,
        params: ["kind"],
        read: (tend, params) => shelf.read(tend, params),
      },
      count: {
        shape: "list",
        every: MINUTE,
        read: async () => ({ from: "everyone", items: [] }),
      },
    },
    base: false,
    supervises: null,
    skills: [],
    components: {},
    results: [],
    ended: async () => {},
  });

const stockerRole = defineRole({
  id: "stocker",
  tools: [],
  listens: [],
  skills: [],
  settings: [],
  secrets: [],
  board: "board.blank",
  helpers: [],
  carries: ["notes"],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "role-1",
  offeredFirst: false,
});

const stockedWith = (toolkit: Toolkit): Registry =>
  registryOf([toolkit], [picking(GARDENER, []), stockerRole]);

const notesCode = (shelf: Shelf): Registry => stockedWith(notes(shelf));

const countOnly = defineToolkit({
  id: "notes",
  name: "Notes",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {},
  listens: [],
  words: {},
  publishes: {
    count: {
      shape: "list",
      every: MINUTE,
      read: async () => ({ from: "everyone", items: [] }),
    },
  },
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
});

const jars = defineToolkit({
  id: "jars",
  name: "Jars",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {},
  listens: [],
  words: {},
  publishes: {
    count: {
      shape: "list",
      every: MINUTE,
      read: async () => ({ from: "jars", items: [] }),
    },
  },
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
});

const kept = (kind: string): SourceBinding => ({
  name: "notes.kept",
  params: { kind },
});

const readAt = (ms: number): string => new Date(FAKE_START + ms).toISOString();

const readIn = (
  d: Daemon,
  garden: TendyId,
  sources: readonly SourceBinding[],
): readonly unknown[] =>
  d.schedule
    .readings(garden, sources)
    .map((one) => [one.source.params.kind ?? one.source.name, one.read]);

describe("a toolkit's source that takes parameters, read for each garden whose board shows it", () => {
  test("a toolkit cannot mutate another garden's cached source parameters", async () => {
    const shelf = shelved();
    const seen: string[] = [];
    shelf.read = async (_tend, params) => {
      seen.push(params.kind!);
      Reflect.set(params, "kind", "mutated");
      return { from: "reader", items: [] };
    };
    const d = await daemonOf(notesCode(shelf));
    const shared = kept("todo");
    d.show([
      { garden: HOME, sources: [shared] },
      { garden: STOCKER, sources: [shared] },
    ]);
    await settle();
    expect(seen).toEqual(["todo", "todo"]);
    expect(shared.params.kind).toBe("todo");
    await d.stop();
  });

  test("is read as that garden with what each region gave, once for two regions that gave the same, and not at all while no board shows it", async () => {
    const shelf = shelved();
    const d = await daemonOf(notesCode(shelf));
    await settle();
    const unshown = shelf.reads.length;
    d.show([
      { garden: HOME, sources: [kept("todo"), kept("done"), kept("todo")] },
      { garden: STOCKER, sources: [kept("todo")] },
    ]);
    await settle();
    expect(unshown).toBe(0);
    expect(shelf.reads).toEqual([
      { garden: HOME, params: { kind: "todo" } },
      { garden: HOME, params: { kind: "done" } },
      { garden: STOCKER, params: { kind: "todo" } },
    ]);
    expect([
      readIn(d, HOME, [kept("done"), kept("todo")]),
      readIn(d, STOCKER, [kept("todo"), kept("done")]),
    ]).toEqual([
      [
        [
          "done",
          {
            kind: "read",
            value: { from: "t-home:done", items: [] },
            at: readAt(0),
          },
        ],
        [
          "todo",
          {
            kind: "read",
            value: { from: "t-home:todo", items: [] },
            at: readAt(0),
          },
        ],
      ],
      [
        [
          "todo",
          {
            kind: "read",
            value: { from: "t-stocker:todo", items: [] },
            at: readAt(0),
          },
        ],
      ],
    ]);
    await d.stop();
  });

  test("is read again on its clock; a read that changes nothing moves nothing on the page, and one that changes moves it once", async () => {
    const shelf = shelved();
    const d = await daemonOf(notesCode(shelf));
    d.show([{ garden: HOME, sources: [kept("todo")] }]);
    await settle();
    const shown = d.touches();
    await stepped(d, MINUTE);
    const same = d.touches();
    shelf.read = async () => ({ from: "changed", items: [] });
    await stepped(d, MINUTE);
    expect([
      shelf.reads.length,
      same - shown,
      d.touches() - same,
      readIn(d, HOME, [kept("todo")]),
    ]).toEqual([
      2,
      0,
      1,
      [
        [
          "todo",
          {
            kind: "read",
            value: { from: "changed", items: [] },
            at: readAt(2 * MINUTE),
          },
        ],
      ],
    ]);
    await d.stop();
  });

  test("Again moves the pulse once though its rows are the same, because the person asked", async () => {
    const shelf = shelved();
    const d = await daemonOf(notesCode(shelf));
    d.show([{ garden: HOME, sources: [kept("todo")] }]);
    await settle();
    await stepped(d, MINUTE);
    await jumped(d, 10_000);
    const before = d.touches();
    const answer = await d.schedule.again(HOME, kept("todo"));
    expect([answer, shelf.reads.length, d.touches() - before]).toEqual([
      { kind: "read" },
      3,
      1,
    ]);
    await d.stop();
  });

  test("ten good reads that change nothing move no pulse; the first failure moves it once and carries the last good read's time, and a second failure in the same words moves nothing", async () => {
    const shelf = shelved();
    const d = await daemonOf(notesCode(shelf));
    d.show([{ garden: HOME, sources: [kept("todo")] }]);
    await settle();
    const shown = d.touches();
    await stepped(d, 10 * MINUTE);
    const quiet = d.touches();
    shelf.read = async () => {
      throw new Error("the shelf is locked");
    };
    await stepped(d, MINUTE);
    const failedOnce = d.touches();
    const first = readIn(d, HOME, [kept("todo")]);
    await stepped(d, 2 * MINUTE);
    expect([
      shelf.reads.length,
      quiet - shown,
      failedOnce - quiet,
      d.touches() - failedOnce,
    ]).toEqual([11, 0, 1, 0]);
    expect([first, readIn(d, HOME, [kept("todo")])]).toEqual([
      [
        [
          "todo",
          {
            kind: "kept",
            value: { from: "t-home:todo", items: [] },
            at: readAt(10 * MINUTE),
            why: "the shelf is locked",
            since: readAt(11 * MINUTE),
            rests: null,
          },
        ],
      ],
      [
        [
          "todo",
          {
            kind: "kept",
            value: { from: "t-home:todo", items: [] },
            at: readAt(10 * MINUTE),
            why: "the shelf is locked",
            since: readAt(11 * MINUTE),
            rests: null,
          },
        ],
      ],
    ]);
    await d.stop();
  });

  test("a read that throws or runs past its deadline is that reading failed, in words cut at 300 characters, read again only when it is next due, twice its every after a failure", async () => {
    const shelf = shelved();
    const d = await daemonOf(notesCode(shelf));
    let tries = 0;
    shelf.read = async () => {
      tries += 1;
      throw new Error(`the shelf is locked ${"x".repeat(400)}`);
    };
    d.show([{ garden: HOME, sources: [kept("todo")] }]);
    await settle();
    await stepped(d, MINUTE / 2);
    const thrown = readIn(d, HOME, [kept("todo")]);
    const triedOnce = tries;
    shelf.read = () => new Promise(() => {});
    await stepped(d, MINUTE + MINUTE / 2);
    await jumped(d, TOOL_DEADLINE_MS);
    expect([triedOnce, thrown, readIn(d, HOME, [kept("todo")])]).toEqual([
      1,
      [
        [
          "todo",
          {
            kind: "failed",
            why: `${`the shelf is locked ${"x".repeat(400)}`.slice(0, 300)}…`,
            since: readAt(0),
            rests: null,
          },
        ],
      ],
      [
        [
          "todo",
          {
            kind: "failed",
            why: `it did not answer within ${TOOL_DEADLINE_MS / 1000} s`,
            since: readAt(0),
            rests: null,
          },
        ],
      ],
    ]);
    await d.stop();
  });

  test("a binding no board shows any more stops being read, and its reading goes", async () => {
    const shelf = shelved();
    const d = await daemonOf(notesCode(shelf));
    d.show([{ garden: HOME, sources: [kept("todo"), kept("done")] }]);
    await settle();
    d.show([{ garden: HOME, sources: [kept("todo")] }]);
    await stepped(d, MINUTE);
    expect([
      shelf.reads.filter(
        (one) => JSON.stringify(one.params) === '{"kind":"done"}',
      ).length,
      readIn(d, HOME, [kept("done")]),
    ]).toEqual([1, []]);
    await d.stop();
  });

  test("a read in flight when its binding stops being shown, by an edit of its board or its Tendy ending, lands nowhere and moves nothing", async () => {
    const shelf = shelved();
    const d = await daemonOf(notesCode(shelf));
    const answers: ((value: Json) => void)[] = [];
    shelf.read = () => new Promise((resolve) => answers.push(resolve));
    d.show([
      { garden: HOME, sources: [kept("todo")] },
      { garden: STOCKER, sources: [kept("todo")] },
    ]);
    await settle();
    d.show([{ garden: HOME, sources: [kept("done")] }]);
    await settle();
    const touched = d.touches();
    answers
      .slice(0, 2)
      .forEach((answer) => answer({ from: "late", items: [] }));
    await settle();
    expect([
      answers.length,
      readIn(d, HOME, [kept("todo"), kept("done")]),
      readIn(d, STOCKER, [kept("todo")]),
      d.touches() - touched,
    ]).toEqual([3, [], [], 0]);
    await d.stop();
  });

  test("a reload without its source drops the reading, so after a reload with it the old value never shows as current while the new read is in flight", async () => {
    const shelf = shelved();
    const d = await daemonOf(notesCode(shelf));
    d.show([{ garden: HOME, sources: [kept("todo")] }]);
    await settle();
    const shown = readIn(d, HOME, [kept("todo")]);
    d.use(stockedWith(countOnly));
    await settle();
    shelf.read = () => new Promise(() => {});
    d.use(notesCode(shelf));
    await settle();
    expect([shown, readIn(d, HOME, [kept("todo")])]).toEqual([
      [
        [
          "todo",
          {
            kind: "read",
            value: { from: "t-home:todo", items: [] },
            at: readAt(0),
          },
        ],
      ],
      [],
    ]);
    await d.stop();
  });

  test("a Tendy carrying another toolkit starting reads every shown binding again only when it is next due", async () => {
    const shelf = shelved();
    const jarrer = defineRole({
      id: "jarrer",
      tools: [],
      listens: [],
      skills: [],
      settings: [],
      secrets: [],
      board: "board.blank",
      helpers: [],
      carries: [],
      worksIn: { kind: "folder" },
      programTools: "all",
      palette: "role-1",
      offeredFirst: false,
    });
    const carrying: Setup = {
      ...YOLO,
      carried: [
        {
          role: RoleId.spelled("jarrer"),
          toolkit: ToolkitId.spelled("jars"),
          at: HOME,
        },
      ],
    };
    const d = await startOn(
      fakeWorld(FAKE_START),
      fakeRoster([entry(HOME, GARDENER, null), stocker]),
      registryOf(
        [notes(shelf), jars],
        [picking(GARDENER, []), stockerRole, jarrer],
      ),
      carrying,
    );
    d.show([{ garden: HOME, sources: [kept("todo")] }]);
    await settle();
    await stepped(d, MINUTE / 2);
    const before = [shelf.reads.length, valueOf(d, "jars.count")];
    d.roster.put(
      named(
        TendyId.spelled("t-jarrer"),
        "Jarrer",
        "jarrer",
        HOME,
        localMachine(),
      ),
    );
    await settle();
    const started = [shelf.reads.length, valueOf(d, "jars.count")];
    await stepped(d, MINUTE / 2);
    expect([before, started, shelf.reads.length]).toEqual([
      [1, null],
      [1, { from: "jars", items: [] }],
      2,
    ]);
    await d.stop();
  });

  test("a source that takes no parameters is read once for everyone on its clock, as before, and every garden that shows it reads that one value", async () => {
    const shelf = shelved();
    const d = await daemonOf(notesCode(shelf));
    d.show([
      { garden: STOCKER, sources: [{ name: "notes.count", params: {} }] },
    ]);
    await settle();
    expect([
      valueOf(d, "notes.count"),
      readIn(d, STOCKER, [{ name: "notes.count", params: {} }]),
      readIn(d, HOME, [{ name: "notes.count", params: {} }]),
    ]).toEqual([
      { from: "everyone", items: [] },
      [
        [
          "notes.count",
          {
            kind: "read",
            value: { from: "everyone", items: [] },
            at: readAt(0),
          },
        ],
      ],
      [
        [
          "notes.count",
          {
            kind: "read",
            value: { from: "everyone", items: [] },
            at: readAt(0),
          },
        ],
      ],
    ]);
    await d.stop();
  });

  test("reading the units of one source again reads only that source's units, and every other unit's next look stays when it was due", async () => {
    const shelf = shelved();
    const d = await daemonOf(notesCode(shelf));
    d.show([{ garden: HOME, sources: [kept("todo")] }]);
    await settle();
    await stepped(d, MINUTE / 2);
    d.schedule.readShown("notes.count");
    await settle();
    const unnamed = shelf.reads.length;
    await stepped(d, MINUTE / 2);
    const due = shelf.reads.length;
    d.schedule.readShown("notes.kept");
    await settle();
    expect([unnamed, due, shelf.reads.length]).toEqual([1, 2, 3]);
    await d.stop();
  });
});

const jotter = (
  reads: { count: number },
  during: (tend: Tend) => Promise<unknown>,
): Toolkit =>
  defineToolkit({
    id: "jotter",
    name: "Jotter",
    needs: "Needs nothing beside it.",
    jobs: [],
    settings: [],
    secrets: [],
    tools: {
      jot: {
        says: "Keeps a value under a key.",
        input: { key: "string", value: "number" },
        onlyReads: false,
        calledBy: "anyone",
        call: async (tend, input) => {
          await tend.store.put(input.key, input.value);
          return done("jotted", input.key);
        },
      },
    },
    listens: [],
    words: {},
    publishes: {
      rows: {
        shape: "list",
        every: MINUTE,
        params: [],
        read: async (tend) => {
          reads.count += 1;
          const row = (await tend.store.get("row")) ?? 0;
          await during(tend);
          return { from: "jotter", items: [row] };
        },
      },
    },
    base: true,
    supervises: null,
    skills: [],
    components: {},
    results: [],
    ended: async () => {},
  });

const stockerPicking = (toolkit: Toolkit, tool: string): Registry =>
  registryOf([toolkit], [picking(GARDENER, []), picking("stocker", [tool])]);

const JOTTED: SourceBinding = { name: "jotter.rows", params: {} };

const jottedOn = async (
  during: (tend: Tend) => Promise<unknown>,
  shown: readonly Shown[],
): Promise<{
  readonly d: Daemon;
  readonly jot: (key: string, value: number) => Promise<void>;
  readonly readsOver: (run: () => Promise<void>) => Promise<number>;
}> => {
  const reads = { count: 0 };
  const d = await daemonOf(stockerPicking(jotter(reads, during), "jotter.jot"));
  d.show(shown);
  await settle();
  await stepped(d, MINUTE / 2);
  return {
    d,
    jot: async (key, value) => {
      const answer = await d.calls.call(
        STOCKER,
        "jotter.jot",
        { key, value },
        null,
      );
      expect(answer).toEqual(done("jotted", key));
    },
    readsOver: async (run) => {
      const before = reads.count;
      await run();
      return reads.count - before;
    },
  };
};

const ON_STOCKER: readonly Shown[] = [{ garden: STOCKER, sources: [JOTTED] }];

const readsNothingElse = async (): Promise<void> => {};

describe("a list whose toolkit changed what it shows is read again soon after", () => {
  test("a memory shows on the board that lists it a second after memory.keep, not a minute", async () => {
    const d = await daemonOf(stockerPicking(memory, "memory.keep"));
    const near: SourceBinding = { name: "memory.near", params: {} };
    d.show([{ garden: STOCKER, sources: [near] }]);
    await settle();
    await stepped(d, 8_300);
    const answer = await d.calls.call(
      STOCKER,
      "memory.keep",
      {
        about: "the oven runs hot",
        words: "Bake ten minutes less.",
        paths: [],
      },
      null,
    );
    expect(answer.kind).toBe("done");
    const shows = (): boolean =>
      JSON.stringify(d.schedule.readings(STOCKER, [near])).includes(
        "the oven runs hot",
      );
    let waited = 0;
    while (!shows() && waited < 2 * MINUTE) {
      await stepped(d, STEP);
      waited += STEP;
    }
    expect(waited).toBe(1_000);
    await d.stop();
  });

  test("what a listener of its toolkit kept shows a second later", async () => {
    const d = await daemonOf(tallyCode(tallied()));
    d.show([
      { garden: STOCKER, sources: [{ name: "tally.count", params: {} }] },
    ]);
    await stepped(d, MINUTE);
    const atTheLook = valueOf(d, "tally.count");
    await stepped(d, 5_000);
    expect([atTheLook, valueOf(d, "tally.count")]).toEqual([
      { n: 0 },
      { n: 1 },
    ]);
    await d.stop();
  });

  test("with nothing changed it is read once a minute, as before", async () => {
    const { d, readsOver } = await jottedOn(readsNothingElse, ON_STOCKER);
    expect(await readsOver(() => stepped(d, 10 * MINUTE))).toBe(10);
    await d.stop();
  });

  test("a toolkit that changes it every second has it read every five seconds at most", async () => {
    const { d, jot, readsOver } = await jottedOn(readsNothingElse, ON_STOCKER);
    const reads = await readsOver(async () => {
      for (let value = 1; value <= 100; value += 1) {
        await jot("row", value);
        await stepped(d, 1_000);
      }
    });
    expect(reads).toBe(21);
    await d.stop();
  });

  test("a read that keeps something each time wakes neither itself nor the same list on another board, whether it writes itself or through a tool", async () => {
    const twice: readonly Shown[] = [
      ...ON_STOCKER,
      { garden: HOME, sources: [JOTTED] },
    ];
    let value = 0;
    const byItself = await jottedOn(async (tend) => {
      value += 1;
      await tend.store.put("row", value);
    }, twice);
    const byATool = await jottedOn(async (tend) => {
      value += 1;
      expect(await tend.call("jotter.jot", { key: "row", value })).toEqual(
        done("jotted", "row"),
      );
    }, twice);
    expect([
      await byItself.readsOver(() => stepped(byItself.d, 10 * MINUTE)),
      await byATool.readsOver(() => stepped(byATool.d, 10 * MINUTE)),
    ]).toEqual([20, 20]);
    await byItself.d.stop();
    await byATool.d.stop();
  });

  test("a list that reads outside Tend, here through a tool, is read once a minute however often its toolkit changes it", async () => {
    const { d, jot, readsOver } = await jottedOn(
      (tend) => tend.call("jotter.jot", { key: "looked", value: 1 }),
      ON_STOCKER,
    );
    const reads = await readsOver(async () => {
      for (let value = 1; value <= 60; value += 1) {
        await jot("row", value);
        await stepped(d, 10_000);
      }
    });
    expect(reads).toBe(10);
    await d.stop();
  });

  test("a hundred boards that show one list read it early four times a second at most between them, beside their own clocks", async () => {
    const boards: readonly Shown[] = Array.from({ length: 100 }, (_, at) => ({
      garden: at === 0 ? STOCKER : TendyId.spelled(`t-shows-${at}`),
      sources: [JOTTED],
    }));
    const { d, jot, readsOver } = await jottedOn(readsNothingElse, boards);
    const reads = await readsOver(async () => {
      for (let value = 1; value <= 100; value += 1) {
        await jot("row", value);
        await stepped(d, 1_000);
      }
    });
    expect(reads).toBe(4 * 100 + 2 * boards.length);
    await d.stop();
  });

  test("a change to what it does not read reads nothing", async () => {
    const { d, jot, readsOver } = await jottedOn(readsNothingElse, ON_STOCKER);
    const reads = await readsOver(async () => {
      await jot("looked", 7);
      await stepped(d, 10_000);
    });
    expect(reads).toBe(0);
    await d.stop();
  });

  test("a list that goes over the toolkit's keys is read again for a new key", async () => {
    const { d, jot, readsOver } = await jottedOn(async (tend) => {
      await tend.store.keys();
    }, ON_STOCKER);
    const reads = await readsOver(async () => {
      await jot("another", 1);
      await stepped(d, 10_000);
    });
    expect(reads).toBe(1);
    await d.stop();
  });
});

describe("what a listener last did, kept beside its last look", () => {
  const LOOK = {
    kind: "toolkit",
    toolkit: ToolkitId.spelled("tally"),
    id: "look",
  } as const;
  const ranAt = (minutes: number): string =>
    stampOf(FAKE_START + minutes * MINUTE);

  test("a listener says its new interval as soon as its toolkit is loaded again", async () => {
    const t = tallied();
    const d = await daemonOf(tallyCode(t));
    const before = d.schedule.ran(STOCKER).map((one) => one.every);
    const toolkit = tally("v2", t, "look");
    d.use(
      registryOf(
        [
          {
            ...toolkit,
            listens: toolkit.listens.map((one) => ({
              ...one,
              every: 10 * MINUTE,
            })),
          },
        ],
        [picking(GARDENER, []), picking("stocker", ["tally.count"])],
      ),
    );
    await settle();
    const after = d.schedule.ran(STOCKER).map((one) => one.every);
    await d.stop();
    expect([before, after]).toEqual([[MINUTE], [10 * MINUTE]]);
  });

  test("a listener says how often it looks, and when it last looked, last acted and last failed with the failure's words", async () => {
    const t = tallied();
    t.read = async () => ({ n: 0 });
    const d = await daemonOf(tallyCode(t));
    expect(d.schedule.ran(STOCKER)).toEqual([
      { of: LOOK, every: MINUTE, looked: null, acted: null, failed: null },
    ]);
    await stepped(d, MINUTE);
    expect(d.schedule.ran(STOCKER)).toEqual([
      {
        of: LOOK,
        every: MINUTE,
        looked: ranAt(1),
        acted: ranAt(1),
        failed: null,
      },
    ]);
    t.answer = async () => null;
    await stepped(d, MINUTE);
    expect(d.schedule.ran(STOCKER)).toEqual([
      {
        of: LOOK,
        every: MINUTE,
        looked: ranAt(2),
        acted: ranAt(1),
        failed: null,
      },
    ]);
    t.answer = async () => true;
    t.then = async () => {
      throw new Error("the jar broke");
    };
    await stepped(d, MINUTE);
    expect(d.schedule.ran(STOCKER)).toEqual([
      {
        of: LOOK,
        every: MINUTE,
        looked: ranAt(3),
        acted: ranAt(3),
        failed: { at: ranAt(3), what: "crashed", why: "the jar broke" },
      },
    ]);
    t.then = async () => {};
    await stepped(d, MINUTE);
    expect(d.schedule.ran(STOCKER)).toEqual([
      {
        of: LOOK,
        every: MINUTE,
        looked: ranAt(4),
        acted: ranAt(4),
        failed: { at: ranAt(3), what: "crashed", why: "the jar broke" },
      },
    ]);
    expect(d.schedule.ran(HOME)).toEqual([]);
    await d.stop();
  });

  test("a listener whose act answers that it failed is kept as failed and told to its Tendy after three looks in a row, as a crash is, never taken as having worked", async () => {
    const t = tallied();
    t.read = async () => ({ n: 0 });
    t.then = async () => ({
      kind: "failed",
      refusal: {
        kind: { kind: "unreachable" },
        why: "GitHub answered HTTP 502",
      },
    });
    const d = await daemonOf(tallyCode(t));
    await stepped(d, 2 * MINUTE);
    const early = d.told.length;
    await stepped(d, 2 * MINUTE);
    await d.stop();
    expect([
      early,
      d.told.map((one) => one.words),
      d.schedule.ran(STOCKER)[0]?.failed,
    ]).toEqual([
      0,
      [
        "The listener tally.look of the toolkit tally, which your role picks, failed: GitHub answered HTTP 502",
      ],
      { at: ranAt(4), what: "failed", why: "GitHub answered HTTP 502" },
    ]);
  });

  test("a listener that fails now and then, working in between, never wakes its Tendy", async () => {
    const t = tallied();
    t.read = async () => ({ n: 0 });
    t.answer = async () => {
      if (t.looks.length % 3 !== 0) throw new Error("Connection closed");
      return null;
    };
    const d = await daemonOf(tallyCode(t));
    await stepped(d, 9 * MINUTE);
    await d.stop();
    expect([
      t.looks.length,
      d.reports.length,
      d.told,
      d.schedule.ran(STOCKER)[0]?.failed,
    ]).toEqual([
      9,
      6,
      [],
      {
        at: ranAt(8),
        what: "crashed while it looked",
        why: "Connection closed",
      },
    ]);
  });

  const refusing = async (kind: RefusalKind, minutes: number) => {
    const t = tallied();
    t.read = async () => ({ n: 0 });
    t.then = async () => ({
      kind: "failed",
      refusal: { kind, why: "not now" },
    });
    const d = await daemonOf(tallyCode(t));
    await stepped(d, minutes * MINUTE);
    await d.stop();
    return d.told.length;
  };
  const faulted = (reason: MachineReason): RefusalKind => ({
    kind: "machine",
    fault: { id: "devbox", procedure: "tools.run", reason, waited: 0 },
  });

  test("a refusal the next look can pass is told after three in a row; one that somebody must act on is told at once", async () => {
    const passing: readonly RefusalKind[] = [
      { kind: "unreachable" },
      faulted({ kind: "unreachable" }),
      faulted({ kind: "deadline" }),
      faulted({ kind: "refused", why: "it had not yet read it" }),
    ];
    const lasting: readonly RefusalKind[] = [
      { kind: "denied" },
      { kind: "invalid" },
      { kind: "gone" },
      { kind: "unknown", closest: [] },
      faulted({ kind: "signedOut" }),
    ];
    const toldAfter = async (kind: RefusalKind) => [
      await refusing(kind, 1),
      await refusing(kind, 2),
      await refusing(kind, 3),
      await refusing(kind, 5),
    ];
    expect([
      await Promise.all(passing.map(toldAfter)),
      await Promise.all(lasting.map(toldAfter)),
    ]).toEqual([
      passing.map(() => [0, 0, 1, 1]),
      lasting.map(() => [1, 1, 1, 1]),
    ]);
  });

  describe("a rest that ends by itself is no failure", () => {
    const WHY = "The shop's daily allowance ran out";
    const refusedUntil = (minutes: number): Answer => ({
      kind: "refused",
      refusal: {
        kind: { kind: "resting", until: ranAt(minutes) },
        why: WHY,
      },
    });
    const restingAt = (minutes: number): Outcome => ({
      kind: "failed",
      refusal: {
        kind: { kind: "resting", until: ranAt(minutes) },
        why: WHY,
      },
    });
    const PAUSED = {
      what: "paused",
      why: `${WHY}, until ${ranAt(20)}`,
    };

    const ways: readonly (readonly [string, (t: Tally) => void])[] = [
      [
        "a look that throws it",
        (t) => {
          t.answer = async () => {
            throw resting(FAKE_START + 20 * MINUTE, WHY);
          };
        },
      ],
      [
        "an act that throws it",
        (t) => {
          t.then = async () => {
            throw resting(FAKE_START + 20 * MINUTE, WHY);
          };
        },
      ],
      [
        "an act that answers it",
        (t) => {
          t.then = async () => restingAt(20);
        },
      ],
    ];

    test.each(ways)(
      "%s wakes nobody while the rest lasts, reports nothing, and stands in the listener's own list with why and until when",
      async (_way, rests) => {
        const t = tallied();
        t.read = async () => ({ n: 0 });
        rests(t);
        const d = await daemonOf(tallyCode(t));
        await stepped(d, 19 * MINUTE);
        await d.stop();
        expect([d.told, d.reports, d.schedule.ran(STOCKER)[0]?.failed]).toEqual(
          [[], [], { at: ranAt(19), ...PAUSED }],
        );
      },
    );

    test("a call its look or its act was refused for a rest is a rest too, even when the listener makes an error of its own of it", async () => {
      const outcomes = async (where: "look" | "act") => {
        const t = tallied();
        t.read = async () => ({ n: 0 });
        t.count = async () => refusedUntil(20);
        const calls = async (tend: Tend): Promise<true> => {
          const count = await tend.call("tally.count", {});
          if (count.kind === "refused") throw new Error("no count to be had");
          return true;
        };
        if (where === "look") t.answer = calls;
        else
          t.then = async (tend) => {
            await calls(tend);
          };
        const d = await daemonOf(tallyCode(t));
        await stepped(d, 10 * MINUTE);
        await d.stop();
        return [d.told, d.schedule.ran(STOCKER)[0]?.failed];
      };
      const paused = [[], { at: ranAt(10), ...PAUSED }];
      expect([await outcomes("look"), await outcomes("act")]).toEqual([
        paused,
        paused,
      ]);
    });

    test("words that say until when are not told it twice", async () => {
      const t = tallied();
      t.read = async () => ({ n: 0 });
      const why = `${WHY}, resting until ${ranAt(20)}`;
      t.then = async () => {
        throw resting(FAKE_START + 20 * MINUTE, why);
      };
      const d = await daemonOf(tallyCode(t));
      await stepped(d, MINUTE);
      await d.stop();
      expect(d.schedule.ran(STOCKER)[0]?.failed?.why).toBe(why);
    });

    test("work still held once the rest is over is told, once, after the looks any passing failure has", async () => {
      const t = tallied();
      t.read = async () => ({ n: 0 });
      let looks = 0;
      t.then = async () => {
        looks += 1;
        return restingAt(looks + 1);
      };
      const d = await daemonOf(tallyCode(t));
      await stepped(d, 3 * MINUTE);
      const early = d.told.length;
      await stepped(d, 3 * MINUTE);
      await d.stop();
      expect([early, d.told.map((one) => one.words)]).toEqual([
        0,
        [
          `The listener tally.look of the toolkit tally, which your role picks, is held by one rest after another: ${WHY}, until ${ranAt(5)}`,
        ],
      ]);
    });

    test("one that works again between two rests is told of neither, and one that then fails is told as before", async () => {
      const t = tallied();
      t.read = async () => ({ n: 0 });
      let looks = 0;
      t.then = async () => {
        looks += 1;
        if (looks > 12) throw new Error("the jar broke");
        if (looks % 2 === 0) return { kind: "settled" };
        return restingAt(looks + 1);
      };
      const d = await daemonOf(tallyCode(t));
      await stepped(d, 12 * MINUTE);
      const resting = d.told.length;
      await stepped(d, 3 * MINUTE);
      await d.stop();
      expect([resting, d.told.length]).toEqual([0, 1]);
    });

    test("a real refusal beside a rest is still a failure", async () => {
      const t = tallied();
      t.read = async () => ({ n: 0 });
      const answers = [refusedUntil(20), refused("denied", "Not yours.")];
      t.count = async () => answers[t.counted++ % 2]!;
      t.then = async (tend) => {
        await tend.call("tally.count", {});
        await tend.call("tally.count", {});
      };
      const d = await daemonOf(tallyCode(t));
      await stepped(d, MINUTE);
      await d.stop();
      expect(d.told.map((one) => one.words)).toEqual([
        "The listener tally.look of the toolkit tally, which your role picks, was refused tally.count: Not yours.",
      ]);
    });

    test.each(["answers", "throws"])(
      "what somebody must act on is told at once, and once, though the run %s a rest",
      async (how) => {
        const t = tallied();
        t.read = async () => ({ n: 0 });
        t.count = async () => refused("denied", "Not yours.");
        t.then = async (tend) => {
          await tend.call("tally.count", {});
          if (how === "answers") return restingAt(20);
          throw resting(FAKE_START + 20 * MINUTE, WHY);
        };
        const d = await daemonOf(tallyCode(t));
        await stepped(d, MINUTE);
        const first = d.told.map((one) => one.words);
        await stepped(d, 5 * MINUTE);
        await d.stop();
        expect([first, d.told.length]).toEqual([
          [
            "The listener tally.look of the toolkit tally, which your role picks, was refused tally.count: Not yours.",
          ],
          1,
        ]);
      },
    );
  });

  test("a refusal somebody must act on is told at once though the looks before it failed in passing, and what fails after it is not told again", async () => {
    const t = tallied();
    t.read = async () => ({ n: 0 });
    const kinds: readonly RefusalKind["kind"][] = [
      "unreachable",
      "denied",
      "unreachable",
      "denied",
    ];
    t.then = async () => ({
      kind: "failed",
      refusal: {
        kind: { kind: kinds[t.looks.length - 1] } as RefusalKind,
        why: `look ${t.looks.length}`,
      },
    });
    const d = await daemonOf(tallyCode(t));
    await stepped(d, 4 * MINUTE);
    await d.stop();
    expect(d.told.map((one) => one.words)).toEqual([
      "The listener tally.look of the toolkit tally, which your role picks, failed: look 2",
    ]);
  });

  test("an act that crashes each time it has something to do is told on its third crash, though the looks between them find nothing", async () => {
    const t = tallied();
    t.read = async () => ({ n: 0 });
    t.answer = async () => (t.looks.length % 2 === 1 ? true : null);
    t.then = async () => {
      throw new Error("the jar broke");
    };
    const d = await daemonOf(tallyCode(t));
    await stepped(d, 4 * MINUTE);
    const early = d.told.length;
    await stepped(d, MINUTE);
    await d.stop();
    expect([early, d.told.map((one) => one.words)]).toEqual([
      0,
      [
        "The listener tally.look of the toolkit tally, which your role picks, crashed: the jar broke",
      ],
    ]);
  });

  test("looks missed now and then stay untold beside an act that failed once, since each next look answered", async () => {
    const t = tallied();
    t.read = async () => ({ n: 0 });
    t.answer = async () => {
      if (t.looks.length === 1) return true;
      if (t.looks.length % 2 === 1) throw new Error("Connection closed");
      return null;
    };
    t.then = async () => {
      throw new Error("the jar broke");
    };
    const d = await daemonOf(tallyCode(t));
    await stepped(d, 9 * MINUTE);
    await d.stop();
    expect([d.reports.length, d.told]).toEqual([5, []]);
  });

  test("a refusal somebody must act on is told even after a passing failure was, once", async () => {
    const t = tallied();
    t.read = async () => ({ n: 0 });
    t.then = async () => ({
      kind: "failed",
      refusal: {
        kind: { kind: t.looks.length <= 4 ? "unreachable" : "denied" },
        why: t.looks.length <= 4 ? "GitHub is away" : "GitHub signed you out",
      },
    });
    const d = await daemonOf(tallyCode(t));
    await stepped(d, 7 * MINUTE);
    await d.stop();
    expect(d.told.map((one) => one.words)).toEqual([
      "The listener tally.look of the toolkit tally, which your role picks, failed: GitHub is away",
      "The listener tally.look of the toolkit tally, which your role picks, failed: GitHub signed you out",
    ]);
  });

  test("a listener that keeps failing tells its Tendy once, and keeps the last failure's time and words", async () => {
    const t = tallied();
    t.read = async () => ({ n: 0 });
    const thrown = { words: "the jar broke" };
    t.then = async () => {
      throw new Error(thrown.words);
    };
    const d = await daemonOf(tallyCode(t));
    await stepped(d, 3 * MINUTE);
    thrown.words = "the shelf fell";
    await stepped(d, MINUTE);
    await d.stop();
    expect([d.told.length, d.schedule.ran(STOCKER)[0]?.failed]).toEqual([
      1,
      { at: ranAt(4), what: "crashed", why: "the shelf fell" },
    ]);
  });

  test("a failure's words are kept to 300 characters and an ellipsis, however long the error", async () => {
    const t = tallied();
    t.read = async () => ({ n: 0 });
    t.then = async () => {
      throw new Error("x".repeat(5_000));
    };
    const d = await daemonOf(tallyCode(t));
    await stepped(d, MINUTE);
    const kept = d.schedule.ran(STOCKER)[0]?.failed?.why ?? "";
    expect([kept.length, kept.startsWith("xxx"), kept.endsWith("x…")]).toEqual([
      301,
      true,
      true,
    ]);
    await d.stop();
  });

  test("a look skipped because the listener's action is still running is not a look: it keeps no new looked time", async () => {
    const t = tallied();
    t.read = async () => ({ n: 0 });
    const release = { now: (): void => {} };
    t.then = () =>
      new Promise<void>((resolve) => {
        release.now = resolve;
      });
    const d = await daemonOf(tallyCode(t));
    await stepped(d, MINUTE);
    await stepped(d, 2 * MINUTE);
    const whileRunning = d.schedule.ran(STOCKER);
    release.now();
    await d.stop();
    expect([t.looks.length, whileRunning]).toEqual([
      1,
      [
        {
          of: LOOK,
          every: MINUTE,
          looked: ranAt(1),
          acted: ranAt(1),
          failed: null,
        },
      ],
    ]);
  });

  test("its first look moves the pulse; ten looks after it that find nothing move it zero times; an act and a failure each move it once", async () => {
    const t = tallied();
    t.read = async () => ({ n: 0 });
    t.answer = async () => null;
    const d = await daemonOf(tallyCode(t));
    const moves = (): number => d.touches();
    const started = moves();
    await stepped(d, MINUTE);
    expect([t.looks.length, moves()]).toEqual([1, started + 1]);
    await stepped(d, 10 * MINUTE);
    expect([t.looks.length, moves()]).toEqual([11, started + 1]);
    t.answer = async () => true;
    await stepped(d, MINUTE);
    expect(moves()).toBe(started + 2);
    t.then = async () => {
      throw new Error("the jar broke");
    };
    await stepped(d, MINUTE);
    expect(moves()).toBe(started + 4);
    await d.stop();
  });

  test("what a listener last did is on the state document: it survives a stop and a start, and goes with its Tendy in the one write that takes its look", async () => {
    const fake = fakeWorld(FAKE_START);
    const roster = fakeRoster([entry(HOME, GARDENER, null), stocker]);
    const first = await startOn(fake, roster, tallyCode(tallied()), YOLO);
    await stepped(first, MINUTE);
    await first.stop();
    const second = await startOn(fake, roster, tallyCode(tallied()), YOLO);
    expect(second.schedule.ran(STOCKER)).toEqual([
      {
        of: LOOK,
        every: MINUTE,
        looked: ranAt(1),
        acted: ranAt(1),
        failed: null,
      },
    ]);
    const before = second.commits();
    second.roster.remove(STOCKER);
    await settle();
    expect([
      second.commits() - before,
      partsOn(second, STOCKER),
      second.schedule.ran(STOCKER),
    ]).toEqual([1, [], []]);
    await second.stop();
  });

  const RAN_PART = partKey([
    "listeners",
    "ran",
    STOCKER,
    "tools",
    "tally",
    "look",
  ]);
  const LOOK_PART = partKey(["listeners", "tools", STOCKER, "tally", "look"]);
  const keptOn = (d: Daemon): readonly Json[] => [
    d.writer.doc().part(LOOK_PART),
    d.writer.doc().part(RAN_PART),
  ];
  const at = (minutes: number): number => FAKE_START + minutes * MINUTE;

  test("looks that find nothing within ten minutes of the last landing land nothing, while what is shown moves with every look", async () => {
    const t = tallied();
    t.read = async () => ({ n: 0 });
    t.answer = async () => null;
    const d = await daemonOf(tallyCode(t));
    await stepped(d, MINUTE);
    const before = d.commits();
    await stepped(d, 9 * MINUTE);
    expect([
      t.looks.length,
      d.commits() - before,
      d.schedule.ran(STOCKER)[0]?.looked,
      keptOn(d),
    ]).toEqual([
      10,
      0,
      ranAt(10),
      [at(1), { looked: at(1), acted: null, failed: null, looks: 1 }],
    ]);
    await stepped(d, MINUTE);
    expect([d.commits() - before, keptOn(d)]).toEqual([
      1,
      [at(11), { looked: at(11), acted: null, failed: null, looks: 11 }],
    ]);
    await d.stop();
  });

  test("the first look, an act and a failure each land at once, carrying every look counted since the last landing", async () => {
    const t = tallied();
    t.read = async () => ({ n: 0 });
    t.answer = async () => null;
    const d = await daemonOf(tallyCode(t));
    await stepped(d, MINUTE);
    const first = keptOn(d);
    await stepped(d, MINUTE);
    const quiet = keptOn(d);
    t.answer = async () => true;
    await stepped(d, MINUTE);
    const acted = keptOn(d);
    t.then = async () => {
      throw new Error("the jar broke");
    };
    await stepped(d, MINUTE);
    const failed = keptOn(d);
    await d.stop();
    expect([first, quiet, acted, failed]).toEqual([
      [at(1), { looked: at(1), acted: null, failed: null, looks: 1 }],
      [at(1), { looked: at(1), acted: null, failed: null, looks: 1 }],
      [at(3), { looked: at(3), acted: at(3), failed: null, looks: 3 }],
      [
        at(4),
        {
          looked: at(4),
          acted: at(4),
          failed: { at: at(4), what: "crashed", why: "the jar broke" },
          looks: 4,
        },
      ],
    ]);
  });

  test("a stale failure is not written again on looks that find nothing after it", async () => {
    const t = tallied();
    t.read = async () => ({ n: 0 });
    t.then = async () => {
      throw new Error("x".repeat(2_000));
    };
    const d = await daemonOf(tallyCode(t));
    await stepped(d, MINUTE);
    t.answer = async () => null;
    const before = d.commits();
    await stepped(d, 5 * MINUTE);
    expect([t.looks.length, d.commits() - before]).toEqual([6, 0]);
    await d.stop();
  });

  test("after a stop and a start the listener looks once at once, from the due time that last landed, and then on its old phase", async () => {
    const t = tallied();
    t.read = async () => ({ n: 0 });
    t.answer = async () => null;
    const fake = fakeWorld(FAKE_START);
    const roster = fakeRoster([entry(HOME, GARDENER, null), stocker]);
    const first = await startOn(fake, roster, tallyCode(t), YOLO);
    await stepped(first, 3 * MINUTE + 30_000);
    await first.stop();
    fake.clock.advance(20_000);
    const second = await startOn(fake, roster, tallyCode(t), YOLO);
    const kept = [keptOn(second), second.schedule.ran(STOCKER)[0]?.looked];
    await jumped(second, 0);
    const early = t.looks.length;
    await stepped(second, 10_000 - STEP);
    const beforeDue = t.looks.length;
    await stepped(second, STEP);
    await second.stop();
    expect([kept, early, beforeDue, t.looks.length]).toEqual([
      [
        [at(1), { looked: at(1), acted: null, failed: null, looks: 1 }],
        ranAt(1),
      ],
      4,
      4,
      5,
    ]);
  });

  test("a look the daemon's stop cut off is not kept as one: after the start the listener looks at once, however long its period", async () => {
    const t = tallied();
    t.read = async () => ({ n: 0 });
    t.answer = () => new Promise(() => {});
    const fake = fakeWorld(FAKE_START);
    const roster = fakeRoster([entry(HOME, GARDENER, null), stocker]);
    const first = await startOn(fake, roster, tallyCode(t), YOLO);
    await stepped(first, MINUTE);
    const cut = t.looks.length;
    await first.stop();
    t.answer = async () => null;
    const second = await startOn(fake, roster, tallyCode(t), YOLO);
    const kept = second.schedule.ran(STOCKER)[0]?.looked;
    await jumped(second, 0);
    await second.stop();
    expect([cut, kept, t.looks.length]).toEqual([1, null, 2]);
  });

  test("an act the daemon's stop cut off is not started again by the start: its look stands", async () => {
    const t = tallied();
    t.read = async () => ({ n: 0 });
    t.then = () => new Promise(() => {});
    const fake = fakeWorld(FAKE_START);
    const roster = fakeRoster([entry(HOME, GARDENER, null), stocker]);
    const first = await startOn(fake, roster, tallyCode(t), YOLO);
    await stepped(first, MINUTE);
    await first.stop();
    const second = await startOn(fake, roster, tallyCode(t), YOLO);
    const kept = second.schedule.ran(STOCKER)[0]?.looked;
    await jumped(second, 0);
    await second.stop();
    expect([kept, t.looks.length]).toEqual([ranAt(1), 1]);
  });

  test("a published read cut off by the daemon's stop is not reported as a source that could not be read", async () => {
    const t = tallied();
    const cut = Promise.withResolvers<Json>();
    t.read = () => cut.promise;
    const d = await daemonOf(tallyCode(t));
    await d.stop();
    cut.reject(new Error("Connection closed"));
    await settle();
    expect(d.reports).toEqual([]);
  });

  test("while automations are off a listener looks at nothing, so it keeps no look, no act and no failure", async () => {
    const t = tallied();
    const d = await startOn(
      fakeWorld(FAKE_START),
      fakeRoster([entry(HOME, GARDENER, null), stocker]),
      tallyCode(t),
      { ...YOLO, automations: () => "off" },
    );
    await stepped(d, 3 * MINUTE);
    expect([t.looks, d.schedule.ran(STOCKER)]).toEqual([
      [],
      [{ of: LOOK, every: MINUTE, looked: null, acted: null, failed: null }],
    ]);
    await d.stop();
  });
});

const FERN = TendyId.spelled("t-fern");
const MOSS = TendyId.spelled("t-moss");
const OAK = TendyId.spelled("t-oak");
const WATCHER = "watcher";
const KEEPER = "keeper";
const DEVBOX = "devbox" as MachineId;

type Seeing = {
  readonly tendy: TendyId | null;
  readonly caller: Caller;
  readonly madeBy: MadeBy;
  readonly at: number;
};

type Watch = {
  readonly looks: Seeing[];
  answer: (tend: Tend) => Promise<Json>;
  then: (tend: Tend) => Promise<void>;
};

const watched = (): Watch => ({
  looks: [],
  answer: async () => true,
  then: async () => {},
});

const tendyIn = (tend: Tend): TendyId | null =>
  tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : null;

const bump = (now: Json | null): Json =>
  (typeof now === "number" ? now : 0) + 1;

const watching = (
  id: string,
  tools: readonly string[],
  w: Watch,
  listener: string,
): Role =>
  declaring(id, tools, [
    {
      id: listener,
      every: MINUTE,
      when: async (tend: Tend) => {
        w.looks.push({
          tendy: tendyIn(tend),
          caller: tend.caller,
          madeBy: tend.madeBy,
          at: tend.world.clock.now(),
        });
        return w.answer(tend);
      },
      then: async (tend: Tend) => {
        await w.then(tend);
        await tend.store.update("looks", bump);
        return { kind: "settled" };
      },
    },
  ]);

const fern = named(FERN, "Fern", WATCHER, HOME, localMachine());
const moss = named(MOSS, "Moss", WATCHER, HOME, localMachine());
const oak = named(OAK, "Oak", WATCHER, FERN, localMachine());

const wornCode = (
  w: Watch,
  tools: readonly string[],
  more: readonly Role[],
): Registry =>
  registryOf(
    [tally("v1", tallied(), "look")],
    [picking(GARDENER, []), watching(WATCHER, tools, w, "note"), ...more],
  );

const wearing = (
  code: Registry,
  wearers: readonly RosterEntry[],
  setup: Setup,
): Promise<Daemon> =>
  startOn(
    fakeWorld(FAKE_START),
    fakeRoster([entry(HOME, GARDENER, null), ...wearers]),
    code,
    setup,
  );

const storeOf = (d: Daemon, wearer: RosterEntry): Tend =>
  openTend(
    d.calls.tendyHand(
      wearer,
      { kind: "role", role: wearer.role },
      { kind: "caller" },
    ),
  ).tend;

const lookedBy = (w: Watch): readonly (TendyId | null)[] =>
  w.looks.map((one) => one.tendy);

const STORED = `${partKey(["listeners", "store"])}/`;

const wornOn = (d: Daemon, tendy: TendyId): readonly string[] =>
  partsOn(d, tendy).filter((part) => !part.startsWith(STORED));

describe("a role's listeners, once for each Tendy here that wears the role", () => {
  test("two wearers each look as themselves, made by the listener, one period after they were first seen, each over its own store", async () => {
    const w = watched();
    const d = await wearing(wornCode(w, [], []), [fern, moss, oak], YOLO);
    await stepped(d, MINUTE - STEP);
    expect(w.looks).toEqual([]);
    await stepped(d, STEP);
    expect([...lookedBy(w)].sort()).toEqual([FERN, MOSS, OAK].sort());
    expect(w.looks.find((one) => one.tendy === FERN)).toEqual({
      tendy: FERN,
      caller: tendyCaller(fern),
      madeBy: { kind: "listener", listener: "note" as never, toolkit: null },
      at: FAKE_START + MINUTE,
    });
    await stepped(d, MINUTE);
    expect(w.looks).toHaveLength(6);
    expect(
      await Promise.all(
        [fern, moss, oak].map((one) => storeOf(d, one).store.get("looks")),
      ),
    ).toEqual([2, 2, 2]);
    expect(d.reports).toEqual([]);
    await d.stop();
  });

  test("a Tendy that starts on this machine is first seen at its start and first looks one period later; one that starts on another machine never looks here", async () => {
    const w = watched();
    const d = await wearing(wornCode(w, [], []), [fern], YOLO);
    await stepped(d, MINUTE / 2);
    const far = named(TendyId.spelled("t-far"), "Far", WATCHER, HOME, DEVBOX);
    d.roster.put(moss);
    d.roster.put(far);
    await stepped(d, MINUTE / 2);
    expect(lookedBy(w)).toEqual([FERN]);
    await stepped(d, MINUTE / 2);
    expect(lookedBy(w)).toEqual([FERN, MOSS]);
    expect(wornOn(d, far.id)).toEqual([]);
    await d.stop();
  });

  test("a Tendy that takes another role loses the old role's listener and gets the new one's, first seen at the change, in one write that drops the old part", async () => {
    const w = watched();
    const k = watched();
    const d = await wearing(
      wornCode(w, [], [watching(KEEPER, [], k, "count")]),
      [fern],
      YOLO,
    );
    await stepped(d, MINUTE + MINUTE / 2);
    expect([lookedBy(w), lookedBy(k)]).toEqual([[FERN], []]);
    const before = d.commits();
    d.roster.put({ ...fern, role: RoleId.spelled(KEEPER) });
    await settle();
    expect(d.commits()).toBe(before + 1);
    expect(wornOn(d, FERN)).toEqual([
      partKey(["listeners", "roles", FERN, KEEPER, "count"]),
    ]);
    await stepped(d, MINUTE - STEP);
    expect([lookedBy(w), lookedBy(k)]).toEqual([[FERN], []]);
    await stepped(d, STEP);
    expect([lookedBy(w), lookedBy(k)]).toEqual([[FERN], [FERN]]);
    expect(k.looks[0]?.caller).toEqual(
      tendyCaller({ ...fern, role: RoleId.spelled(KEEPER) }),
    );
    await stepped(d, 2 * MINUTE);
    expect(lookedBy(w)).toEqual([FERN]);
    await d.stop();
  });

  test("an ended Tendy has no listener and its part goes in one write; restored, it is first seen at the restore", async () => {
    const w = watched();
    const d = await wearing(wornCode(w, [], []), [fern], YOLO);
    await stepped(d, MINUTE);
    const before = d.commits();
    d.roster.remove(FERN);
    await settle();
    expect([d.commits(), wornOn(d, FERN)]).toEqual([before + 1, []]);
    await stepped(d, 3 * MINUTE);
    expect(w.looks).toHaveLength(1);
    d.roster.put(fern);
    await stepped(d, MINUTE - STEP);
    expect(w.looks).toHaveLength(1);
    await stepped(d, STEP);
    expect(w.looks.map((one) => one.at)).toEqual([
      FAKE_START + MINUTE,
      FAKE_START + 5 * MINUTE,
    ]);
    await d.stop();
  });

  test("a Tendy that ends just as its look falls due leaves no part behind", async () => {
    const w = watched();
    const d = await wearing(wornCode(w, [], []), [fern], YOLO);
    await stepped(d, MINUTE - STEP);
    d.fake.clock.advance(STEP);
    d.roster.remove(FERN);
    await settle();
    expect([w.looks, wornOn(d, FERN), d.fake.clock.pending()]).toEqual([
      [],
      [],
      [],
    ]);
    await d.stop();
  });

  test("a wearer's listener keeps its timing across a stop and a start", async () => {
    const w = watched();
    const fake = fakeWorld(FAKE_START);
    const roster = fakeRoster([entry(HOME, GARDENER, null), fern]);
    const first = await startOn(fake, roster, wornCode(w, [], []), YOLO);
    await stepped(first, MINUTE + MINUTE / 2);
    await first.stop();
    fake.clock.advance(MINUTE / 4);
    const second = await startOn(fake, roster, wornCode(w, [], []), YOLO);
    await stepped(second, MINUTE / 4 - STEP);
    expect(w.looks).toHaveLength(1);
    await stepped(second, STEP);
    expect(w.looks.map((one) => one.at)).toEqual([
      FAKE_START + MINUTE,
      FAKE_START + 2 * MINUTE,
    ]);
    await second.stop();
  });

  test("a reload runs a role's new code at its next look on its old timing; a listener the role no longer declares goes quiet and its part goes", async () => {
    const w = watched();
    const v2 = watched();
    const d = await wearing(wornCode(w, [], []), [fern], YOLO);
    await stepped(d, MINUTE + MINUTE / 2);
    d.use(
      registryOf(
        [],
        [picking(GARDENER, []), watching(WATCHER, [], v2, "note")],
      ),
    );
    await stepped(d, MINUTE / 2);
    expect([w.looks.length, v2.looks.map((one) => one.at)]).toEqual([
      1,
      [FAKE_START + 2 * MINUTE],
    ]);
    d.use(registryOf([], [picking(GARDENER, []), picking(WATCHER, [])]));
    await settle();
    expect(wornOn(d, FERN)).toEqual([]);
    await stepped(d, 3 * MINUTE);
    expect(v2.looks).toHaveLength(1);
    await d.stop();
  });

  test("a look still running when its Tendy ends arms nothing and tells nobody; what its then calls after the end is refused, as the Tendy is not on the roster", async () => {
    const w = watched();
    const slow = gate();
    const answers: string[] = [];
    w.then = async (tend) => {
      await slow.wait;
      const answer = await tend.call("tally.count", {});
      answers.push(
        answer.kind === "refused" ? answer.refusal.why : answer.kind,
      );
    };
    const d = await wearing(wornCode(w, ["tally.count"], []), [fern], YOLO);
    await stepped(d, MINUTE);
    d.roster.remove(FERN);
    slow.open();
    await settle();
    expect(answers).toEqual([`no Tendy ${FERN} is on the roster`]);
    expect([d.told, d.fake.clock.pending().length]).toEqual([[], 1]);
    await d.stop();
  });

  test("a call its role does not pick is refused and reported naming the Tendy, and the wearer is told once until the listener has worked and fails again", async () => {
    const w = watched();
    let failing = true;
    w.answer = async () => failing;
    w.then = async (tend) => {
      await tend.call("tally.count", {});
    };
    const d = await wearing(wornCode(w, [], []), [fern], YOLO);
    await stepped(d, 3 * MINUTE);
    const refusal =
      "the listener watcher.note looking as Fern was refused tally.count: watcher does not pick tally.count";
    expect(d.reports).toEqual([refusal, refusal, refusal]);
    expect(d.told).toEqual([
      {
        tendy: FERN,
        words:
          "Your role's listener watcher.note was refused tally.count: watcher does not pick tally.count",
      },
    ]);
    failing = false;
    await stepped(d, MINUTE);
    failing = true;
    await stepped(d, MINUTE);
    expect(d.told).toHaveLength(2);
    await d.stop();
  });

  test("a then that throws, a when past the deadline and a look the state document cannot take, each three looks in a row, each tell the wearer once, naming the listener and why", async () => {
    const w = watched();
    let answer: () => Promise<Json> = async () => true;
    w.answer = () => answer();
    w.then = async () => {
      throw new Error("the plan is gone");
    };
    const d = await wearing(wornCode(w, [], []), [fern], YOLO);
    await stepped(d, 3 * MINUTE);
    answer = async () => null;
    await stepped(d, MINUTE);
    answer = () => new Promise(() => {});
    await stepped(d, 6 * MINUTE + 2 * STEP);
    answer = async () => null;
    await stepped(d, 9 * MINUTE);
    d.failNextWrites(6);
    await stepped(d, 4 * MINUTE);
    expect(d.told.map((one) => [one.tendy, one.words])).toEqual([
      [FERN, "Your role's listener watcher.note crashed: the plan is gone"],
      [
        FERN,
        `Your role's listener watcher.note did not answer when it looked, so nothing ran: watcher.note ran past its ${TOOL_DEADLINE_MS / 1000} s deadline`,
      ],
      [
        FERN,
        "Your role's listener watcher.note did not look: the disk is full",
      ],
    ]);
    expect(d.reports).toContain(
      "the listener watcher.note looking as Fern did not look: the disk is full",
    );
    await d.stop();
  });

  test("a toolkit that supervises judges a listener's call with nothing picked, seeing the Tendy and the listener that made it", async () => {
    const w = watched();
    const heard: { readonly tendy: Hand; readonly madeBy: MadeBy }[] = [];
    const outcomes: string[] = [];
    w.then = async (tend) => {
      const answer = await tend.call("tally.count", {});
      outcomes.push(
        answer.kind === "refused" ? answer.refusal.why : answer.kind,
      );
    };
    const guard = guarding([
      {
        id: ListenerId.spelled("counts"),
        when: async (_tend: Tend, call: GatedCall) =>
          call.gated.kind === "tool" ? call : null,
        then: async (_tend: Tend, call: GatedCall) => {
          heard.push({ tendy: call.caller.who, madeBy: call.madeBy });
          return {
            kind: "refuse",
            reason: "no counting on a schedule",
            stands: "until the person speaks",
          };
        },
      },
    ]);
    const d = await wearing(
      registryOf(
        [tally("v1", tallied(), "look"), guard],
        [picking(GARDENER, []), watching(WATCHER, ["tally.count"], w, "note")],
      ),
      [fern],
      REVIEWING,
    );
    await stepped(d, MINUTE);
    expect(outcomes).toEqual([
      "guard refused tally.count: no counting on a schedule",
    ]);
    expect(heard).toEqual([
      {
        tendy: { kind: "tendy", tendy: FERN },
        madeBy: { kind: "listener", listener: "note" as never, toolkit: null },
      },
    ]);
    expect(d.told.map((one) => one.tendy)).toEqual([FERN]);
    await d.stop();
  });

  test("a call Safety leaves undecided fails the listener's run, naming the call, and its Tendy is told", async () => {
    const w = watched();
    const outcomes: string[] = [];
    w.then = async (tend) => {
      const answer = await tend.call("tally.count", {});
      outcomes.push(answer.kind);
    };
    const guard = guarding([
      {
        id: ListenerId.spelled("ponders"),
        when: async (_tend: Tend, call: GatedCall) =>
          call.gated.kind === "tool" ? call : null,
        then: () => new Promise<never>(() => {}),
      },
    ]);
    const d = await wearing(
      registryOf(
        [tally("v1", tallied(), "look"), guard],
        [picking(GARDENER, []), watching(WATCHER, ["tally.count"], w, "note")],
      ),
      [fern],
      REVIEWING,
    );
    await stepped(d, 2 * MINUTE);
    const undecided = "Safety did not decide it in time";
    expect([
      outcomes,
      d.reports,
      d.told,
      d.schedule.ran(FERN)[0]?.failed,
    ]).toEqual([
      ["queued"],
      [
        `the listener watcher.note looking as Fern waited on Safety for tally.count: ${undecided}`,
      ],
      [
        {
          tendy: FERN,
          words: `Your role's listener watcher.note waited on Safety for tally.count: ${undecided}`,
        },
      ],
      expect.objectContaining({
        what: "waited on Safety for tally.count",
        why: undecided,
      }),
    ]);
    await d.stop();
  });

  test("a command Safety leaves undecided answers queued on the gate, fails the listener's run naming the command, and its Tendy is told", async () => {
    const w = watched();
    const outcomes: string[] = [];
    w.then = async (tend) => {
      outcomes.push((await tend.run("git log")).kind);
    };
    const guard = guarding([
      {
        id: ListenerId.spelled("ponders"),
        when: async (_tend: Tend, call: GatedCall) =>
          call.gated.kind === "command" ? call : null,
        then: () => new Promise<never>(() => {}),
      },
    ]);
    const d = await wearing(
      registryOf(
        [tally("v1", tallied(), "look"), guard],
        [picking(GARDENER, []), watching(WATCHER, [], w, "note")],
      ),
      [fern],
      REVIEWING,
    );
    await stepped(d, 2 * MINUTE);
    const undecided = "Safety did not decide it in time";
    expect([
      outcomes,
      d.reports,
      d.told,
      d.fake.processes.ran().filter((one) => one.program === "/bin/sh"),
    ]).toEqual([
      ["queued"],
      [
        `the listener watcher.note looking as Fern waited on Safety for the command \`git log\`: ${undecided}`,
      ],
      [
        {
          tendy: FERN,
          words: `Your role's listener watcher.note waited on Safety for the command \`git log\`: ${undecided}`,
        },
      ],
      [],
    ]);
    await d.stop();
  });

  test("a command Safety refuses fails the listener's run in the refusal's words", async () => {
    const w = watched();
    w.then = async (tend) => {
      await tend.run("git push");
    };
    const guard = guarding([
      {
        id: ListenerId.spelled("refuses"),
        when: async (_tend: Tend, call: GatedCall) =>
          call.gated.kind === "command" ? call : null,
        then: async () => ({
          kind: "refuse",
          reason: "not on a Friday",
          stands: "until the person speaks",
        }),
      },
    ]);
    const d = await wearing(
      registryOf(
        [tally("v1", tallied(), "look"), guard],
        [picking(GARDENER, []), watching(WATCHER, [], w, "note")],
      ),
      [fern],
      REVIEWING,
    );
    await stepped(d, MINUTE);
    expect([
      d.reports,
      d.fake.processes.ran().filter((one) => one.program === "/bin/sh"),
    ]).toEqual([
      [
        "the listener watcher.note looking as Fern was refused the command `git push`: guard refused it: not on a Friday",
      ],
      [],
    ]);
    await d.stop();
  });

  test("a call queued on anything but Safety, as a delivery, is an ordinary answer and the listener's run has worked", async () => {
    const post = defineToolkit({
      id: "post",
      name: "Post",
      needs: "Needs nothing beside it.",
      jobs: [],
      settings: [],
      secrets: [],
      tools: {
        send: {
          says: "Send a note.",
          input: {},
          onlyReads: true,
          calledBy: "anyone",
          call: async () => queued("Moss to wake", "delivery"),
        },
      },
      listens: [],
      words: {},
      publishes: {},
      base: false,
      supervises: null,
      skills: [],
      components: {},
      results: [],
      ended: async () => {},
    });
    const w = watched();
    const outcomes: string[] = [];
    w.then = async (tend) => {
      outcomes.push((await tend.call("post.send", {})).kind);
    };
    const d = await wearing(
      registryOf(
        [post],
        [picking(GARDENER, []), watching(WATCHER, ["post.send"], w, "note")],
      ),
      [fern],
      YOLO,
    );
    await stepped(d, MINUTE);
    expect([
      outcomes,
      d.reports,
      d.told,
      d.schedule.ran(FERN)[0]?.failed,
    ]).toEqual([["queued"], [], [], null]);
    await d.stop();
  });
});

const bell = defineToolkit({
  id: "bell",
  name: "Bell",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    ring: {
      says: "Rings the bell.",
      input: {},
      onlyReads: false,
      calledBy: "anyone",
      call: async () => done("rung", true),
    },
  },
  listens: [],
  words: {},
  publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
});

const ringer = named(FERN, "Fern", "ringer", HOME, localMachine());

const twoPickers = (t: Tally, more: readonly Toolkit[]): Registry =>
  registryOf(
    [tally("v1", t, "look"), bell, ...more],
    [
      picking(GARDENER, []),
      picking("stocker", ["tally.count"]),
      picking("ringer", ["tally.count", "bell.ring"]),
    ],
  );

const asWho = (tend: Tend): string =>
  tend.caller.who.kind === "tendy"
    ? tend.caller.who.tendy
    : tend.caller.who.kind;

describe("a listener while automations are off", () => {
  test("a role's listener due three times never looks, records no look and arms its next due; turned on, it looks at its next due time with no restart", async () => {
    const w = watched();
    let automations: Automations = "off";
    const d = await wearing(wornCode(w, [], []), [fern], {
      ...YOLO,
      automations: () => automations,
    });
    await stepped(d, 3 * MINUTE);
    expect([
      w.looks,
      wornOn(d, FERN),
      d.fake.clock.pending().length,
      d.told,
      d.reports,
    ]).toEqual([
      [],
      [partKey(["listeners", "roles", FERN, WATCHER, "note"])],
      1,
      [],
      [],
    ]);
    expect(
      d.writer
        .doc()
        .part(partKey(["listeners", "roles", FERN, WATCHER, "note"])),
    ).toBe(FAKE_START);
    automations = "on";
    await stepped(d, MINUTE / 2);
    expect(w.looks).toEqual([]);
    await stepped(d, MINUTE / 2);
    expect(w.looks.map((one) => [one.tendy, one.at])).toEqual([
      [FERN, FAKE_START + 4 * MINUTE],
    ]);
    expect(
      d.writer
        .doc()
        .part(partKey(["listeners", "roles", FERN, WATCHER, "note"])),
    ).toBe(FAKE_START + 4 * MINUTE);
    await d.stop();
  });

  test("on in one garden and off in the one beside it: only the Tendies standing in the garden that is on look", async () => {
    const w = watched();
    const d = await wearing(wornCode(w, [], []), [fern, moss, oak], {
      ...YOLO,
      automations: (tendy) => (tendy === OAK ? "on" : "off"),
    });
    await stepped(d, 2 * MINUTE);
    expect(lookedBy(w)).toEqual([OAK, OAK]);
    await d.stop();
  });

  test("a listener a Tendy wrote does not look while off, and looks once on", async () => {
    let automations: Automations = "off";
    const d = await wearing(
      registryOf(
        [tally("v1", tallied(), "look")],
        [picking(GARDENER, []), picking(WATCHER, [])],
      ),
      [fern],
      { ...YOLO, automations: () => automations },
    );
    const looks: number[] = [];
    d.isolate.teach("async (tend) => true", async (tend) => {
      looks.push(tend.world.clock.now());
      return null;
    });
    const hand = openTend(
      d.calls.tendyHand(fern, { kind: "written" }, { kind: "caller" }),
    ).tend;
    expect(
      await hand.listen({
        id: "ci",
        every: MINUTE,
        when: "async (tend) => true",
        then: "async () => null",
      }),
    ).toEqual(
      doneAll({
        kept: "ci",
        looks:
          "not until Automations is on in this garden: the Tendy heading it proposes that with settings.change, so mail it if it is not you",
      }),
    );
    await stepped(d, 3 * MINUTE);
    expect(looks).toEqual([]);
    automations = "on";
    await stepped(d, MINUTE);
    expect(looks).toEqual([FAKE_START + 4 * MINUTE]);
    expect(
      await hand.listen({
        id: "ci",
        every: MINUTE,
        when: "async (tend) => true",
        then: "async () => null",
      }),
    ).toEqual(doneAll({ listening: "ci", firstLook: expect.any(String) }));
    await d.stop();
  });

  test("listen answers from the same read the listeners look by: kept for a Tendy whose automations are off, listening for one whose are on", async () => {
    const d = await wearing(
      registryOf(
        [tally("v1", tallied(), "look")],
        [picking(GARDENER, []), picking(WATCHER, [])],
      ),
      [fern, oak],
      { ...YOLO, automations: (tendy) => (tendy === OAK ? "on" : "off") },
    );
    const as = (wearer: RosterEntry) =>
      openTend(
        d.calls.tendyHand(wearer, { kind: "written" }, { kind: "caller" }),
      ).tend;
    const source = {
      id: "ci",
      every: MINUTE,
      when: "async (tend) => true",
      then: "async () => null",
    };
    expect([
      await as(fern).listen(source),
      await as(oak).listen(source),
    ]).toEqual([
      doneAll({
        kept: "ci",
        looks:
          "not until Automations is on in this garden: the Tendy heading it proposes that with settings.change, so mail it if it is not you",
      }),
      doneAll({ listening: "ci", firstLook: expect.any(String) }),
    ]);
    await d.stop();
  });
});

describe("a toolkit's listener is each picking Tendy's own, judged and told as that Tendy", () => {
  test("a call its Tendy's role does not pick is made through the listener, as that Tendy, and nothing is reported or told", async () => {
    const t = tallied();
    const rang: string[] = [];
    t.then = async (tend) => {
      const answer = await tend.call("bell.ring", {});
      rang.push(`${asWho(tend)} ${answer.kind}`);
    };
    const d = await startOn(
      fakeWorld(FAKE_START),
      fakeRoster([entry(HOME, GARDENER, null), stocker, ringer]),
      twoPickers(t, []),
      YOLO,
    );
    await stepped(d, 3 * MINUTE);
    expect([...rang].sort()).toEqual(
      [
        ...[1, 2, 3].map(() => `${STOCKER} done`),
        ...[1, 2, 3].map(() => `${FERN} done`),
      ].sort(),
    );
    expect([d.reports, d.told]).toEqual([[], []]);
    await d.stop();
  });

  test("a toolkit that supervises judges a Tendy's look, seeing the listener that made it, and not the look of a Tendy whose own garden chose yolo; a published read's call is judged as made by the toolkit that reads", async () => {
    const t = tallied();
    const outcomes: string[] = [];
    const heard: { readonly tendy: Hand; readonly madeBy: MadeBy }[] = [];
    t.then = async (tend) => {
      const answer = await tend.call("tally.count", {});
      outcomes.push(
        `${asWho(tend)} ${answer.kind === "refused" ? answer.refusal.why : answer.kind}`,
      );
    };
    t.read = async (tend) => (await tend.call("tally.count", {})).kind;
    const guard = guarding([
      {
        id: ListenerId.spelled("counts"),
        when: async (_tend: Tend, call: GatedCall) =>
          call.gated.kind === "tool" ? call : null,
        then: async (_tend: Tend, call: GatedCall) => {
          heard.push({ tendy: call.caller.who, madeBy: call.madeBy });
          return {
            kind: "refuse",
            reason: "no counting on a schedule",
            stands: "until the person speaks",
          };
        },
      },
    ]);
    const d = await startOn(
      fakeWorld(FAKE_START),
      fakeRoster([entry(HOME, GARDENER, null), stocker, ringer]),
      twoPickers(t, [guard]),
      { ...YOLO, safety: (garden) => (garden === FERN ? "yolo" : "reviewing") },
    );
    await stepped(d, MINUTE);
    expect([...outcomes].sort()).toEqual(
      [
        `${FERN} done`,
        `${STOCKER} guard refused tally.count: no counting on a schedule`,
      ].sort(),
    );
    expect(heard.filter((one) => one.tendy.kind === "tendy")).toEqual([
      {
        tendy: { kind: "tendy", tendy: STOCKER },
        madeBy: {
          kind: "listener",
          listener: "look" as never,
          toolkit: ToolkitId.spelled("tally"),
        },
      },
    ]);
    expect([
      ...new Set(
        heard
          .filter((one) => one.tendy.kind !== "tendy")
          .map((one) => JSON.stringify(one)),
      ),
    ]).toEqual([
      JSON.stringify({
        tendy: { kind: "tend" },
        madeBy: { kind: "toolkit", toolkit: "tally" },
      }),
    ]);
    expect(valueOf(d, "tally.count")).toBe("refused");
    expect(d.told.map((one) => one.tendy)).toEqual([STOCKER]);
    await d.stop();
  });
});

describe("a listener a Tendy writes for itself", () => {
  const WHEN = "async (tend) => tend.store.get('ci')";
  const THEN = "async (tend, seen) => tend.store.put('seen', seen)";
  const LISTENER = { id: "ci", every: MINUTE, when: WHEN, then: THEN };
  const lock = { ...LISTENER, role: "builder", sdk: SDK_INTERFACE } as const;
  const builder = entry(FERN, "builder", HOME);
  const builds = registryOf(
    [],
    [picking(GARDENER, []), picking("builder", [])],
  );

  const ONLY =
    "only a Tendy adds a listener, for itself: a toolkit and a role declare their own in listens";

  type Ran = {
    readonly whens: {
      readonly who: TendyId | null;
      readonly madeBy: MadeBy;
      readonly at: number;
    }[];
    readonly thens: Json[];
  };

  const ran = (): Ran => ({ whens: [], thens: [] });

  const quietCode = (): Registry =>
    registryOf(
      [tally("v1", tallied(), "look")],
      [picking(GARDENER, []), picking(WATCHER, [])],
    );

  const own = (d: Daemon, wearer: RosterEntry): Tend =>
    openTend(d.calls.tendyHand(wearer, { kind: "written" }, { kind: "caller" }))
      .tend;

  const teach = (
    d: Daemon,
    r: Ran,
    when: string,
    answer: (tend: Tend) => Promise<Json>,
    then: (tend: Tend, seen: Json) => Promise<Json>,
  ): void => {
    d.isolate.teach(when, async (tend) => {
      r.whens.push({
        who: tendyIn(tend),
        madeBy: tend.madeBy,
        at: tend.world.clock.now(),
      });
      return answer(tend);
    });
    d.isolate.teach(THEN, async (tend, [seen]) => {
      r.thens.push(seen ?? null);
      return then(tend, seen ?? null);
    });
  };

  const storing = (d: Daemon, r: Ran): void =>
    teach(
      d,
      r,
      WHEN,
      (tend) => tend.store.get("ci"),
      async (tend, seen) => (await tend.store.put("seen", seen)).kind,
    );

  test("shared listeners with the same deadline use one timer and one initial status update", async () => {
    const d = await wearing(builds, [builder, { ...builder, id: MOSS }], {
      ...YOLO,
      locked: () => [lock, { ...lock, id: "build" }],
    });
    try {
      d.isolate.teach(WHEN, async () => null);
      const before = d.touches();
      const revision = d.writer.doc().revision;
      const timers = d.fake.clock.pending().length;
      await jumped(d, MINUTE);
      expect([timers, d.isolate.ran().length, d.touches() - before]).toEqual([
        1, 4, 1,
      ]);
      expect(d.writer.doc().revision - revision).toBe(1);
      d.roster.remove(MOSS);
      await jumped(d, MINUTE);
      expect(d.isolate.ran().length).toBe(6);
    } finally {
      await d.stop();
    }
  });

  test("a locked replacement omits the shadow's last check before the cleanup write lands", async () => {
    let shared = false;
    const d = await wearing(builds, [builder], {
      ...YOLO,
      locked: () => (shared ? [lock] : []),
    });
    try {
      const local = "async () => null";
      d.isolate.teach(local, async () => null);
      await own(d, builder).listen({ ...LISTENER, when: local });
      await jumped(d, MINUTE);
      expect(d.schedule.ran(FERN)[0]?.looked).not.toBeNull();
      shared = true;
      const id = ListenerId.spelled("ci");
      await d.writer.commit(
        () =>
          new Map([
            [writtenPart(FERN, id), null],
            [lookPart(FERN, id), null],
          ]),
      );
      d.schedule.changed();
      expect(d.schedule.ran(FERN)).toMatchObject([
        { of: { kind: "role", id: "ci" }, looked: null },
      ]);
    } finally {
      await d.stop();
    }
  });

  test("promoting the same source preserves its in-flight action", async () => {
    let shared = false;
    const d = await wearing(builds, [builder], {
      ...YOLO,
      locked: () => (shared ? [lock] : []),
    });
    const hold = gate();
    try {
      d.isolate.teach(WHEN, async () => {
        await hold.wait;
        return true;
      });
      d.isolate.teach(THEN, async () => null);
      await own(d, builder).listen(LISTENER);
      await jumped(d, MINUTE);
      shared = true;
      d.schedule.changed();
      hold.open();
      await settle();
      expect(d.isolate.ran().map((r) => r.source)).toEqual([WHEN, THEN]);
      expect(d.schedule.ran(FERN)).toMatchObject([
        { of: { kind: "role", id: "ci" }, acted: expect.any(String) },
      ]);
    } finally {
      hold.open();
      await d.stop();
    }
  });

  test("dropping a local shadow while its check runs cannot trigger its old action", async () => {
    let shared = false;
    const d = await wearing(builds, [builder], {
      ...YOLO,
      locked: () => (shared ? [lock] : []),
    });
    const hold = gate();
    try {
      const local = "async () => 'local'";
      let actions = 0;
      d.isolate.teach(local, async () => {
        await hold.wait;
        return true;
      });
      d.isolate.teach(THEN, async () => {
        actions++;
        return null;
      });
      d.isolate.teach(WHEN, async () => null);
      await own(d, builder).listen({ ...LISTENER, when: local });
      shared = true;
      d.schedule.changed();
      await jumped(d, MINUTE);
      expect(d.isolate.ran().length).toBe(1);
      await own(d, builder).unlisten("ci");
      hold.open();
      await settle();
      expect(actions).toBe(0);
      expect(d.schedule.ran(FERN)).toMatchObject([
        { of: { kind: "role", id: "ci" }, looked: null },
      ]);
      await jumped(d, MINUTE);
      expect(d.isolate.ran().map((r) => r.source)).toEqual([local, WHEN]);
    } finally {
      hold.open();
      await d.stop();
    }
  });

  test("it looks one period after it was written, as its Tendy and made by a listener it wrote, and while when answers, then runs with that answer over the Tendy's own store", async () => {
    const d = await wearing(quietCode(), [fern, moss], YOLO);
    const r = ran();
    storing(d, r);
    await stepped(d, MINUTE / 2);
    expect(await own(d, fern).listen(LISTENER)).toEqual(
      doneAll({ listening: "ci", firstLook: expect.any(String) }),
    );
    expect(own(d, fern).listeners()).toEqual([
      {
        ...LISTENER,
        id: LISTENER.id as never,
        looks: 0,
        last: null,
        next: stampOf(FAKE_START + MINUTE + MINUTE / 2),
      },
    ]);
    await stepped(d, MINUTE - STEP);
    expect(r.whens).toEqual([]);
    await stepped(d, STEP);
    expect([r.whens, r.thens]).toEqual([
      [
        {
          who: FERN,
          madeBy: { kind: "written", listener: "ci" },
          at: FAKE_START + MINUTE + MINUTE / 2,
        },
      ],
      [],
    ]);
    await own(d, fern).store.put("ci", "green");
    await stepped(d, 2 * MINUTE);
    expect(r.thens).toEqual(["green", "green"]);
    expect([
      await own(d, fern).store.get("seen"),
      await own(d, moss).store.keys(),
    ]).toEqual(["green", []]);
    expect([d.told, d.reports]).toEqual([[], []]);
    await d.stop();
  });

  test("listed by its Tendy after looks that land nothing, it counts every look and names its last look and its next due time", async () => {
    const d = await wearing(quietCode(), [fern], YOLO);
    const r = ran();
    storing(d, r);
    await own(d, fern).listen(LISTENER);
    await stepped(d, MINUTE);
    const before = d.commits();
    await stepped(d, 3 * MINUTE);
    const listed = own(d, fern).listeners();
    await d.stop();
    expect([r.whens.length, d.commits() - before]).toEqual([4, 0]);
    expect(listed).toEqual([
      {
        ...LISTENER,
        id: LISTENER.id as never,
        looks: 4,
        last: { answered: "nothing", at: stampOf(FAKE_START + 4 * MINUTE) },
        next: stampOf(FAKE_START + 5 * MINUTE),
      },
    ]);
  });

  test("each record says what its listener belongs to: a toolkit the Tendy's role picks, the role itself, or the Tendy that wrote it", async () => {
    const d = await wearing(
      wornCode(watched(), ["tally.count"], []),
      [fern],
      YOLO,
    );
    await own(d, fern).listen(LISTENER);
    await settle();
    const of = d.schedule.ran(FERN).map((one) => one.of);
    await d.stop();
    expect([...of].sort((a, b) => a.kind.localeCompare(b.kind))).toEqual([
      { kind: "role", id: "note" },
      { kind: "toolkit", toolkit: ToolkitId.spelled("tally"), id: "look" },
      { kind: "written", id: "ci" },
    ]);
  });

  test("it is kept under its Tendy: after a stop and a start it looks on, on its old timing, and its source, look and store are the Tendy's parts", async () => {
    const fake = fakeWorld(FAKE_START);
    const roster = fakeRoster([entry(HOME, GARDENER, null), fern]);
    const r = ran();
    const first = await startOn(fake, roster, quietCode(), YOLO);
    storing(first, r);
    await own(first, fern).listen(LISTENER);
    await own(first, fern).store.put("ci", "green");
    await stepped(first, MINUTE + MINUTE / 2);
    await first.stop();
    fake.clock.advance(MINUTE / 4);
    const second = await startOn(fake, roster, quietCode(), YOLO);
    storing(second, r);
    await stepped(second, MINUTE / 4 - STEP);
    expect(r.whens).toHaveLength(1);
    await stepped(second, STEP);
    expect(r.whens.map((one) => one.at)).toEqual([
      FAKE_START + MINUTE,
      FAKE_START + 2 * MINUTE,
    ]);
    expect(partsOn(second, FERN)).toEqual(
      expect.arrayContaining([
        lookPart(FERN, "ci" as never),
        writtenPart(FERN, "ci" as never),
        partKey(["listeners", "ran", FERN, "written", "ci"]),
        partKey(["listeners", "store", FERN, "ci"]),
        partKey(["listeners", "store", FERN, "seen"]),
      ]),
    );
    expect(partsOn(second, FERN)).toHaveLength(5);
    await second.stop();
  });

  test("it runs while its Tendy is on the list: ended, it stops and its look goes while its source stays; restored, it is first seen at the restore", async () => {
    const d = await wearing(quietCode(), [fern], YOLO);
    const r = ran();
    storing(d, r);
    await own(d, fern).listen(LISTENER);
    await stepped(d, MINUTE);
    d.roster.remove(FERN);
    await settle();
    await stepped(d, 2 * MINUTE);
    expect([r.whens.length, wornOn(d, FERN)]).toEqual([
      1,
      [writtenPart(FERN, "ci" as never)],
    ]);
    const restoredAt = d.fake.clock.now();
    d.roster.put(fern);
    await settle();
    await stepped(d, MINUTE);
    expect(r.whens.map((one) => one.at)).toEqual([
      FAKE_START + MINUTE,
      restoredAt + MINUTE,
    ]);
    await d.stop();
  });

  test("only its own Tendy holds it: another Tendy neither lists nor removes it, a tool's or a supervisor's hand adds none, and unlisten ends it and its parts", async () => {
    const d = await wearing(quietCode(), [fern, moss], YOLO);
    const r = ran();
    storing(d, r);
    await own(d, fern).listen(LISTENER);
    const tool = openTend(d.calls.toolkitHand(HOME, "tally" as never)).tend;
    const supervisor = openTend(
      d.calls.supervisorHand(
        { toolkit: ToolkitId.spelled("guard"), owner: FERN, covers: "owner" },
        { kind: "caller" },
      ),
    ).tend;
    expect(own(d, moss).listeners()).toEqual([]);
    expect(await own(d, moss).unlisten("ci")).toEqual(
      refused(
        { kind: "unknown", closest: [] },
        "no listener of yours is called ci",
      ),
    );
    expect([
      await tool.listen(LISTENER),
      await supervisor.listen(LISTENER),
      await tool.unlisten("ci"),
    ]).toEqual([
      refused("denied", ONLY),
      refused("denied", ONLY),
      refused("denied", ONLY),
    ]);
    await stepped(d, MINUTE);
    expect(await own(d, fern).unlisten("ci")).toEqual(done("unlistened", "ci"));
    await stepped(d, 2 * MINUTE);
    expect([
      r.whens.length,
      wornOn(d, FERN),
      own(d, fern).listeners(),
      d.fake.clock.pending(),
    ]).toEqual([1, [], [], []]);
    await d.stop();
  });

  test("written again under its id, it is replaced: the new source runs from then on, first seen at the change", async () => {
    const d = await wearing(quietCode(), [fern], YOLO);
    const r = ran();
    const NEWER = "async (tend) => 'newer'";
    storing(d, r);
    teach(
      d,
      r,
      NEWER,
      async () => null,
      async () => null,
    );
    await own(d, fern).listen(LISTENER);
    await stepped(d, MINUTE / 2);
    const replacedAt = d.fake.clock.now();
    expect(await own(d, fern).listen({ ...LISTENER, when: NEWER })).toEqual(
      doneAll({ listening: "ci", firstLook: expect.any(String) }),
    );
    await stepped(d, MINUTE);
    expect([
      r.whens.map((one) => one.at),
      own(d, fern)
        .listeners()
        .map((one) => one.when),
    ]).toEqual([[replacedAt + MINUTE], [NEWER]]);
    await d.stop();
  });

  test("a Tendy holds at most 16, and every is at least a second: each refused in words that name the limit", async () => {
    const d = await wearing(quietCode(), [fern], YOLO);
    const fernOwn = own(d, fern);
    const answers = await Promise.all(
      Array.from({ length: 17 }, (_, at) =>
        fernOwn.listen({ ...LISTENER, id: `l-${String(at).padStart(2, "0")}` }),
      ),
    );
    const refusedOnes = answers.filter((answer) => answer.kind === "refused");
    expect([
      answers.filter((answer) => answer.kind === "done").length,
      refusedOnes.length,
    ]).toEqual([16, 1]);
    expect(
      refusedOnes[0]?.kind === "refused" && refusedOnes[0].refusal.why,
    ).toMatch(
      /^a Tendy holds at most 16 listeners, and you hold 16: remove one with unlisten before you add l-\d\d$/,
    );
    expect(
      await fernOwn.listen({ ...LISTENER, id: "l-00", every: 2 * MINUTE }),
    ).toEqual(doneAll({ listening: "l-00", firstLook: expect.any(String) }));
    expect(
      await fernOwn.listen({ ...LISTENER, id: "l-00", every: 999 }),
    ).toEqual(
      refused(
        "invalid",
        "l-00: every is at least 1000 ms, the shortest a listener may wait between looks, and this one is 999 ms",
      ),
    );
    expect(
      await fernOwn.listen({ ...LISTENER, id: "l-00", every: 1_000 }),
    ).toEqual(doneAll({ listening: "l-00", firstLook: expect.any(String) }));
    expect(fernOwn.listeners()).toHaveLength(16);
    await d.stop();
  });

  test("a listener that threw on its last three looks in a row tells its Tendy once, naming it as one it wrote, and again only after it has worked and thrown three times more", async () => {
    const d = await wearing(quietCode(), [fern], YOLO);
    const r = ran();
    let failing = true;
    teach(
      d,
      r,
      WHEN,
      async () => {
        if (failing) throw new Error("the shelf is gone");
        return null;
      },
      async () => null,
    );
    await own(d, fern).listen(LISTENER);
    await stepped(d, 2 * MINUTE);
    expect(d.told).toEqual([]);
    await stepped(d, MINUTE);
    expect(d.told).toEqual([
      {
        tendy: FERN,
        words:
          "Your listener ci, which you wrote with tendy.listen, crashed while it looked: the source failed: the shelf is gone",
      },
    ]);
    await stepped(d, 2 * MINUTE);
    expect(d.told).toHaveLength(1);
    failing = false;
    await stepped(d, MINUTE);
    failing = true;
    await stepped(d, 2 * MINUTE);
    expect(d.told).toHaveLength(1);
    await stepped(d, MINUTE);
    expect([d.told.length, r.whens.length]).toEqual([2, 9]);
    await d.stop();
  });

  test("a when that never answers is cut at its deadline and, after three such looks, told; a then still running when the next look is due is not started twice", async () => {
    const d = await wearing(quietCode(), [fern, moss], YOLO);
    const r = ran();
    const slow = gate();
    const HANGS = "async () => new Promise(() => {})";
    teach(
      d,
      r,
      HANGS,
      () => new Promise<Json>(() => {}),
      async () => null,
    );
    teach(
      d,
      r,
      WHEN,
      async () => true,
      async () => {
        await slow.wait;
        return null;
      },
    );
    await own(d, fern).listen({ ...LISTENER, when: HANGS });
    await own(d, moss).listen({ ...LISTENER, every: MINUTE / 2 });
    await stepped(d, MINUTE + MINUTE / 6);
    expect([
      r.whens.filter((one) => one.who === MOSS).length,
      r.thens.length,
    ]).toEqual([1, 1]);
    slow.open();
    await stepped(d, MINUTE / 3);
    expect(r.thens).toHaveLength(2);
    await stepped(d, 3 * MINUTE);
    expect(d.told.map((one) => [one.tendy, one.words])).toEqual([
      [
        FERN,
        `Your listener ci, which you wrote with tendy.listen, did not answer when it looked, so nothing ran: ci ran past its ${TOOL_DEADLINE_MS / 1000} s deadline`,
      ],
    ]);
    await d.stop();
  });

  test("a call its role does not pick, made from its source, is refused as the Tendy's own, the Tendy is told, and the listener goes on", async () => {
    const d = await wearing(quietCode(), [fern], YOLO);
    const r = ran();
    const said: string[] = [];
    teach(
      d,
      r,
      WHEN,
      async () => true,
      async (tend) => {
        const answer = await tend.call("tally.count", {});
        said.push(answer.kind === "refused" ? answer.refusal.why : answer.kind);
        return null;
      },
    );
    await own(d, fern).listen(LISTENER);
    await stepped(d, 3 * MINUTE);
    expect(said).toEqual([
      "watcher does not pick tally.count",
      "watcher does not pick tally.count",
      "watcher does not pick tally.count",
    ]);
    expect(d.told).toEqual([
      {
        tendy: FERN,
        words:
          "Your listener ci, which you wrote with tendy.listen, was refused tally.count: watcher does not pick tally.count",
      },
    ]);
    await d.stop();
  });
});

describe("follow skipping and remote settings version invalidation", () => {
  test("live-only roster changes skip re-evaluating holding, while a bumped farVersion starts a newly carried toolkit's listener and refreshes shows", async () => {
    const fake = fakeWorld(FAKE_START);
    const opened = await openWriter(fake.world, DIR, "the follow bench");
    if (opened.kind !== "opened")
      throw new Error(`the bench state did not open: ${opened.kind}`);
    const looks: TendyId[] = [];
    const chime = defineToolkit({
      id: "chime",
      name: "Chime",
      needs: "Needs nothing beside it.",
      jobs: [],
      settings: [],
      secrets: [],
      tools: {
        look: {
          says: "Looks.",
          input: {},
          onlyReads: true,
          calledBy: "anyone",
          call: async () => done("ok", true),
        },
      },
      listens: [
        {
          id: "ring",
          every: MINUTE,
          when: async (tend) => {
            looks.push(
              tend.caller.who.kind === "tendy"
                ? tend.caller.who.tendy
                : tend.caller.garden,
            );
            return true;
          },
          then: async () => ({ kind: "settled" }),
        },
      ],
      words: {},
      publishes: {},
      base: false,
      supervises: null,
      skills: [],
      components: {},
      results: [],
      ended: async () => {},
    });
    const code = registryOf(
      [chime],
      [picking(GARDENER, []), picking(WATCHER, [])],
    );
    const homeEntry = named(HOME, "Home", GARDENER, null, localMachine());
    const roster = fakeRoster([homeEntry, fern]);
    let carried: readonly KeptCarry[] = [];
    let holdsCalls = 0;
    let showsCalls = 0;
    let farVer = 0;
    const baseHolding = holding(
      () => code,
      () => carried,
    );
    const countedHolding = {
      ...baseHolding,
      holds: (one: RosterEntry) => {
        holdsCalls += 1;
        return baseHolding.holds(one);
      },
    };
    const lookup = fakeLookup(roster);
    const calls = runtime({
      world: fake.world,
      folders: "/under/toolkits",
      machine: localMachine(),
      build: BuildId.spelled("test.1"),
      builtFrom: FROM_UNKNOWN,
      registry: () => code,
      lookup,
      admit: admission(roster.roster, () => countedHolding),
      turns: fakeTurnEvents(),
      betweenTurns: (_id, _words, change) => change(),
      programAdmission: () => () => true,
      safety: () => "yolo",
      refusing: () => "unasked",
      heard: () => {},
      writer: opened.writer,
      worktree: worktreeActs(lookup, fakeRepo()),
      fetched: async () => ({ kind: "refused", why: "no repo" }),
      folderOf: async (one) => one.worktree ?? `/under/work/${one.id}`,
      report: () => {},
      holding: countedHolding,
      start: async () => done("started", "t-none"),
      homeUnheard: () => null,
      startIn: async () => done("started", "t-none"),
      fork: async () => done("started", "t-none"),
      draft: async () => done("started", "t-none"),
      sendCards: async () => done("mailed", "t-none"),
      begin: async () => done("begun", "t-none"),
      draftCard: async () => done("described", "t-none"),
      moveReading: async () => refused("invalid", "no checkout"),
      readingOf: () => ({ kind: "tip" }),
      end: async (_by, tendy) => done("ended", tendy),
      takeRole: async () => refused("unreachable", "no role"),
      startable: () => [],
      opensRole: () => false,
      leaveResult: async () => refused("unreachable", "no result"),
      proposeName: async () => refused("unreachable", "no name"),
      stand: async () => refused("unreachable", "no standing"),
      compactItself: async () => refused("unreachable", "no compact"),
      rename: async () => refused("unreachable", "no rename"),
      repositories: async () => refused("unreachable", "no repo"),
      chooseRepository: async () => refused("unreachable", "no repo"),
      archived: () => [],
      above: async () => ({ kind: "none" }),
      endedBy: () => null,
      fate: () => "live",
      waitForResult: () =>
        refused("unreachable", "no result waits on this bench"),
      resultOf: async () => refused("unreachable", "no result"),
      setting: () => null,
      chosen: () => null,
      items: () => [],
      mail: async (_from, to) => done("mailed", to),
      assign: async (_from, to) => done("mailed", to),
      settled: async (_from, to) => done("settled", to),
      promised: (to) => done("promised", to),
      unpromised: () => undefined,
      fyi: async (_from, to) => done("fyi", to),
      unfyi: async (_by, _to, id) => done("unfyied", id),
      told: async () => ({
        kind: "told",
        told: { brief: null, said: [], pressed: [] },
      }),
      ask: async () => done("asked", null),
      revise: async () => done("revised", null),
      show: async () => done("shown", null),
      withdraw: async () => done("withdrawn", null),
      askedBy: () => null,
      close: async () => done("closed", null),
      draw: async () => refused("unreachable", "no board"),
      pressHeld: () => ({
        kind: "refused",
        answer: refused("unreachable", "no press"),
      }),
      pageTell: async () => refused("unreachable", "no page"),
      keepPressed: async () => undefined,
      say: async () => refused("unreachable", "no say"),
      page: async () => refused("unreachable", "no page"),
      propose: async () => refused("unreachable", "no propose"),
      describe: async () => refused("unreachable", "no describe"),
      erase: async () => refused("unreachable", "no erase"),
      place: async () => refused("unreachable", "no place"),
      exportBoard: async () => refused("unreachable", "no export"),
      described: () => NOT_DESCRIBED,
      noteFacts: () => NO_NOTE_FACTS,
      board: () => ({ kind: "refused", why: "no board" }),
      sources: () => [],
      code: async () => ({
        sdk: "/code",
        yours: { kind: "unnamed", from: "here" },
      }),
      comments: {
        deliver: async () => refused("unreachable", "no comments"),
        reply: async () => refused("unreachable", "no comments"),
        resolve: async () => refused("unreachable", "no comments"),
        threads: () => [],
      },
      held: (_name, work) => work(),
      listened: () => schedule.changed(),
      stored: (toolkit, change) => schedule.stored(toolkit, change),
      farVersion: () => farVer,
      listening: (tendy) => schedule.written(tendy),
      automations: () => "on",
      root: () => HOME,
      onMachine: async () => refused("unreachable", "no far"),
      proxied: async () => refused("unreachable", "no mcp"),
      give: async () => refused("unreachable", "no give"),
      raiseOn: async () => refused("unreachable", "no trouble"),
      lastWrote: () => "",
      computer: {
        allowApp: async () => {
          throw new Error("no app");
        },
        freeKeyboard: async () => "elsewhere",
        overlayTendy: async () => null,
      },
      troubles: () => [],
      openAsks: () => [],
      linked: () => [],
      troubleOpen: () => [],
    });
    const schedule = listeners({
      world: fake.world,
      root: () => HOME,
      registry: () => code,
      holding: countedHolding,
      lookup,
      hosts: () => true,
      moving: () => false,
      hands: { toolkit: calls.toolkitHand, tendy: calls.tendyHand },
      writer: opened.writer,
      report: () => {},
      tell: async () => done("mailed", FERN),
      touched: () => {},
      held: (_name, work) => work(),
      isolate: fakeIsolate(),
      automations: () => "on",
      farVersion: () => farVer,
      shows: () => {
        showsCalls += 1;
        return [];
      },
    });
    await settle();
    const initialHolds = holdsCalls;
    const initialShows = showsCalls;

    // A live-only roster update (turns / name) skips re-evaluating holding and shows.
    roster.put({ ...fern, turns: 1, name: "Fern renamed" });
    await settle();
    expect([holdsCalls, showsCalls, looks.length]).toEqual([
      initialHolds,
      initialShows,
      0,
    ]);

    // The layout of a board decides which sources it reads.
    await opened.writer.commit(
      () => new Map([[partKey(["board-layout", FERN]), { of: "a test" }]]),
    );
    roster.put({ ...fern, turns: 2, name: "Fern renamed" });
    await settle();
    const withLayout = showsCalls;
    expect(withLayout).toBeGreaterThan(initialShows);

    // So does the machine its garden stands on.
    const there = { ...fern, turns: 2, name: "Fern renamed" };
    roster.put({ ...there, machine: "devbox" as MachineId });
    await settle();
    expect(showsCalls).toBeGreaterThan(withLayout);
    roster.put(there);
    await settle();
    const withMachine = showsCalls;

    // A remote settings update bumps farVersion without touching local settings/.
    carried = [
      {
        role: RoleId.spelled(WATCHER),
        toolkit: ToolkitId.spelled("chime"),
        at: HOME,
      },
    ];
    farVer += 1;
    roster.put({ ...fern, turns: 2 });
    await settle();
    expect(holdsCalls).toBeGreaterThan(initialHolds);
    expect(showsCalls).toBeGreaterThan(withMachine);

    fake.clock.advance(MINUTE);
    await settle();
    expect(looks).toEqual([FERN]);

    schedule.stop();
    await opened.writer.close();
  });
});
