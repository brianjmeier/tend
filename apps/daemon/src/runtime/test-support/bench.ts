import { afterAll } from "bun:test";

import {
  TEND_HAND,
  takesIn,
  factWords,
  NO_NOTE_FACTS,
  type NoteFacts,
  ABOUT_FYI,
  ABOUT_NOTHING,
  toldBy,
  BuildId,
  REPOSITORY,
  GARDENER,
  HOLDS_NOTHING,
  isRecord,
  NOT_DESCRIBED,
  pickedReply,
  ProgramName,
  RoleId,
  SayId,
  SettingId,
  sourceKey,
  startedBy,
  type AnsweredCall,
  type Answer,
  type MailAbout,
  type CallId,
  type Automations,
  type Hand,
  type Json,
  type ReportedGroup,
  type RoleInfo,
  type SourceRead,
  type AgainAnswer,
  type TendyId,
} from "../../../../../packages/protocol/src/index";
import {
  ADAPTERS,
  shownNamesOf,
} from "../../../../../packages/programs/src/adapters";
import {
  fakeAdapters,
  fakeEntry,
  fakeProgram,
  type Step,
  noJudge,
} from "../../../../../packages/programs/src/fake";
import {
  NONE,
  programToolsRefusal,
  type Capabilities,
} from "../../../../../packages/programs/src/index";
import { fakeRepo } from "../../../../../packages/repo/src/fake";
import { parseRemote } from "../../../../../packages/repo/src/index";
import { fetchedIn } from "../../../../../packages/tend/src/fetched";
import type { Works } from "../../../../../packages/tend/src/repository";
import { fetchedRepo } from "../../worktrees/fetched";
import { worktreeActs } from "../../worktrees/acts";
import { admission } from "../../../../../packages/tend/src/admission";
import {
  done,
  doneAll,
  refused,
} from "../../../../../packages/tend/src/answers";
import { HERE, heldRefusal } from "../../../../../packages/tend/src/repository";
import {
  keptAs,
  olderOf,
  type Listener,
} from "../../../../../packages/tend/src/declare";
import {
  defineRole,
  shownWorksIn,
  type Role,
} from "../../../../../packages/tend/src/role";
import {
  startersOf,
  type Toolkit,
} from "../../../../../packages/tend/src/toolkit";
import { holdingBase } from "../../../../../packages/tend/src/helpers";
import { ListenerId } from "../../../../../packages/tend/src/ids";
import {
  holding,
  programToolsFor,
  programToolsOf,
  resultsHeld,
  toolOfCall,
  type Holding,
} from "../../../../../packages/tend/src/holding";
import {
  gardensAbove,
  getTendy,
  standsIn,
  tendyCaller,
  type Caller,
  type Isolate,
  type RosterEntry,
} from "../../../../../packages/tend/src/ports";
import {
  fakeIsolate,
  type FakeIsolate,
} from "../../../../../packages/tend/src/testing/fakes";
import {
  heldAnswer,
  linkedEntries,
  linkedHeld,
  type Linked,
} from "../../../../../packages/tend/src/testing/machines";
import {
  derivedIn,
  derivedToolkit,
} from "../../../../../packages/tend/src/derived";
import { moveToolkits } from "../../../../../packages/tend/src/moves";
import { movesKept, movesOn } from "../../tendies/moves";
import { machinesHeld } from "../../../../../packages/tend/src/machines";
import { withBoards } from "../../../../../packages/tend/src/testing/garden";
import {
  KIT_DESCRIBER,
  refusedIn,
} from "../../../../../packages/kit/src/index";
import { notes as noteFactsOn, withNoteSources } from "../../notes/index";
import { descriptions } from "../../descriptions/index";
import { writtenBy } from "../written";
import {
  openTend,
  wordsOf,
  type Tend,
} from "../../../../../packages/tend/src/tend";
import type {
  Acted,
  contract,
  CommentingBench,
  Looked,
  MakeBench,
  MakeCommentingBench,
  MakeMakersBench,
  MakeNamingBench,
  MakePressingBench,
  MakeProposingBench,
  MakeValuesBench,
  NamingBench,
  PressingBench,
  ProposingBench,
  Seen,
  ValuesBench,
} from "../../../../../packages/tend/src/testing/index";
import {
  FAKE_START,
  fakeWorld,
  type FakeEnv,
} from "../../../../../packages/world/src/fake";
import {
  FROM_UNKNOWN,
  localMachine,
  thrownWords,
  type Branch,
  type MachineId,
  type RefName,
} from "../../../../../packages/world/src/index";
import {
  approvingOf,
  openAsks,
  SAID_INSTEAD,
  takenOf,
  type Asks,
  type InName,
} from "../../asks/index";
import { secretHandles } from "../../settings/handles";
import {
  decidedOf,
  DECISIONS,
  REFUSED,
  refusalAsks,
  toolWordsIn,
} from "../../gate/asked";
import type { Check, KeptRefusal, Safety } from "../../gate/index";
import {
  answerOf,
  boardShownOn,
  boards,
  boardsShown,
  catalogueOf,
  shownBoard,
} from "../../boards/index";
import {
  publishedSources,
  startedBoard,
} from "../../../../../packages/tend/src/starts";
import { comments } from "../../comments/index";
import { draws, drawnIn, forgotten } from "../../draws/index";
import { eraser } from "../../../../../packages/tend/src/erase";
import { placer } from "../../../../../packages/tend/src/place";
import { listeners, type Listeners } from "../../listeners/index";
import { mail } from "../../mail/index";
import { takesSentCards } from "../../descriptions/sent";
import {
  ANYTHING,
  itemsOf,
  LadderName,
  models,
  REST,
  type Ladder,
} from "../../models/index";
import {
  loadedCatalogue,
  toolkitsInUse,
  type Registry,
} from "../../registry/index";
import { runs } from "../../runs/index";
import { createDaemonRuntime } from "../../scope/daemon-runtime";
import { pulse } from "../../serve/pulse";
import { openWriter } from "../../state/index";
import { openTendies, type Tendies } from "../../tendies/index";
import { conversations, routeNamesOf } from "../../turns/index";
import { attached } from "../../attached/index";
import { worktrees } from "../../worktrees/index";
import { REFUSED as KEPT_REFUSALS, runtime } from "../index";
import { partKey, storeOver } from "../stores";
import { rosterLookup } from "../ports";
import { installUnder } from "../../../../../packages/world/src/install";
import { fakeSecretStore } from "../../settings/fake";
import { declarationsOf, settingsOn } from "../../settings/index";
import {
  chosenAt,
  choseIn,
  gardenWrite,
  keptIn,
  REPOSITORY_SETTING,
  ROLES_BOARD,
  ROLES_BOARD_SETTING,
  ROLES_CARRY,
  ROLES_CARRY_SETTING,
  keptStarts,
} from "../../settings/tend";

const GARDENER_ROLE = defineRole({
  id: GARDENER,
  tools: [],
  listens: [],
  skills: [],
  settings: [],
  secrets: [],
  board: "board.home",
  helpers: [],
  carries: [],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "home",
  offeredFirst: false,
});

const SOLO: Ladder = {
  name: LadderName.spelled("solo"),
  rungs: [
    {
      program: ProgramName.spelled("stand-in"),
      credential: { kind: "own" },
      model: null,
      effort: null,
    },
  ],
  onWarning: "stay",
  returnOnReset: true,
  onRefusal: null,
  serves: [REST],
};

const UNDER = "/bench";

const PERSON: Hand = { kind: "person" };

const registryOf = (
  given: readonly Toolkit[],
  roles: readonly Role[],
  unloaded: ReadonlySet<RoleId>,
): Registry => {
  const toolkits = withBoards(given);
  const byToolkit = new Map(toolkits.map((toolkit) => [toolkit.id, toolkit]));
  const byRole = new Map(
    roles.map((role) => [role.id, holdingBase(role, toolkits)]),
  );
  return {
    role: (id) => (unloaded.has(id) ? null : (byRole.get(id) ?? null)),
    roles: () =>
      roles
        .filter((role) => !unloaded.has(role.id))
        .map((role): RoleInfo => ({
          id: role.id,
          name: role.id,
          palette: role.palette,
          offeredFirst: role.offeredFirst,
          pickable: startersOf(toolkits, role.id).length === 0,
          worksIn: shownWorksIn(role.worksIn),
        })),
    toolkit: (id) => byToolkit.get(id) ?? null,
    toolkits: () => toolkits,
    tool: (call) =>
      toolOfCall({ toolkit: (id) => byToolkit.get(id) ?? null }, call),
    listing: () => [],
    supervising: () =>
      toolkits.filter((toolkit) => toolkit.supervises !== null),
  };
};

type Seat = {
  readonly key: string;
  readonly every: number;
  readonly since: number;
  readonly listener: ListenerId;
  readonly for: Hand;
};

type Glance = {
  readonly key: string;
  readonly at: number;
  readonly seen: Seen;
};

type Watching = {
  readonly glances: Glance[];
  readonly acts: Acted[];
  readonly thens: Set<Promise<unknown>>;
  now(): number;
};

const seatKey = (listener: string, caller: Caller): string =>
  `${listener} ${JSON.stringify(caller)}`;

const observed = (listener: Listener, w: Watching): Listener => ({
  ...listener,
  when: async (tend: Tend) => {
    const key = seatKey(listener.id, tend.caller);
    const at = w.now();
    try {
      const seen = await listener.when(tend);
      w.glances.push({
        key,
        at,
        seen: seen === null || seen === false ? "nothing" : "acting",
      });
      return seen;
    } catch (error) {
      w.glances.push({ key, at, seen: "crashed" });
      throw error;
    }
  },
  then: (tend: Tend, seen: unknown) => {
    const ran = listener.then(tend, seen).then(
      (outcome) => {
        w.acts.push({ listener: listener.id, for: tend.caller.who, outcome });
        return outcome;
      },
      (error: unknown) => {
        w.acts.push({
          listener: listener.id,
          for: tend.caller.who,
          outcome: { kind: "crashed", words: wordsOf(error) },
        });
        throw error;
      },
    );
    w.thens.add(ran);
    void ran.finally(() => w.thens.delete(ran)).catch(() => undefined);
    return ran;
  },
});

const watchedToolkit = (toolkit: Toolkit, w: Watching): Toolkit => ({
  ...toolkit,
  listens: toolkit.listens.map((listener) => observed(listener, w)),
});

const watchedRole = (role: Role, w: Watching): Role => ({
  ...role,
  listens: role.listens.map((listener) => observed(listener, w)),
});

type Seated = { readonly id: ListenerId; readonly every: number };

const seatsOf = (
  registry: Registry,
  holding: Holding,
  entries: readonly RosterEntry[],
  written: (tendy: TendyId) => readonly Seated[],
): readonly Omit<Seat, "since">[] =>
  entries.flatMap((entry) => {
    const caller = tendyCaller(entry);
    const worn: readonly Seated[] = [
      ...(registry.role(entry.role)?.listens ?? []),
      ...holding.holds(entry).listens.map((one) => one.listener),
    ];
    return [...worn, ...written(entry.id)]
      .map((listener) => ({ listener, caller }))
      .map((one) => ({
        key: seatKey(one.listener.id, one.caller),
        every: one.listener.every,
        listener: one.listener.id,
        for: one.caller.who,
      }));
  });

const watchedIsolate = (inner: FakeIsolate, w: Watching): Isolate => ({
  run: async (source, tend, args, limitMs) => {
    const listener =
      tend.madeBy.kind === "listener" || tend.madeBy.kind === "written"
        ? tend.madeBy.listener
        : ListenerId.spelled("unmade");
    if (args.length === 0) {
      const at = w.now();
      const ran = await inner.run(source, tend, args, limitMs);
      const seen: Seen =
        ran.kind === "refused"
          ? "crashed"
          : ran.value === null || ran.value === false
            ? "nothing"
            : "acting";
      w.glances.push({ key: seatKey(listener, tend.caller), at, seen });
      return ran;
    }
    const running = inner.run(source, tend, args, limitMs).then((ran) => {
      w.acts.push({
        listener,
        for: tend.caller.who,
        outcome:
          ran.kind === "refused"
            ? { kind: "crashed", words: ran.refusal.why }
            : { kind: "settled" },
      });
      return ran;
    });
    w.thens.add(running);
    void running.finally(() => w.thens.delete(running)).catch(() => undefined);
    return running;
  },
});

const DECISIONS_SETTING = SettingId.spelled(DECISIONS);

const settle = async (): Promise<void> => {
  for (let flush = 0; flush < 200; flush += 1) await Promise.resolve();
};

type Letter = {
  readonly from: Hand;
  readonly to: TendyId;
  readonly body: string;
  readonly key: string | null;
};

export type KeepingBench = ValuesBench & {
  restore(tendy: TendyId): Promise<Answer>;
  keys(toolkit: string): Promise<readonly string[]>;
};

type DaemonBench = {
  reviews(now: Safety | ((garden: TendyId) => Safety)): void;
  clone(remote: string): Promise<void>;
  readonly env: FakeEnv;
  helpers(): readonly TendyId[];
  wearUnder(parent: TendyId, role: string): Promise<Tend>;
  write(garden: TendyId, id: string, value: Json): Promise<Answer>;
  keptAsBefore(garden: TendyId, id: string, value: Json): Promise<void>;
  refusedAsBefore(refusals: readonly KeptRefusal[]): Promise<void>;
  storedAsBefore(toolkit: string, key: string, value: Json): Promise<void>;
  clear(ask: CallId): Promise<Answer>;
  answered(): readonly AnsweredCall[];
  journal(): readonly Check[];
  tell(tendy: TendyId, words: string): Promise<Answer>;
  delivered(): readonly string[];
  play(turn: readonly Step[]): void;
  noteFacts(tendy: TendyId): NoteFacts;
} & NamingBench &
  ProposingBench &
  CommentingBench &
  PressingBench &
  KeepingBench &
  contract.DescribingBench &
  Pick<contract.ErasingBench, "filled" | "erase" | "place"> &
  contract.HoldingBench &
  Pick<contract.ListingBench, "lock"> &
  Pick<contract.OwnCallsBench, "own" | "unload" | "offered"> &
  Pick<contract.TroublesBench, "trouble"> &
  contract.MachinesBench &
  contract.BranchingBench &
  Pick<contract.PinningBench, "offer" | "standsAt">;

const stops: (() => Promise<void>)[] = [];

afterAll(async () => {
  await Promise.all(stops.splice(0).map((stop) => stop()));
});

const startedOrThrown = (answer: Answer, what: string): TendyId => {
  const tendy = startedBy(answer);
  if (tendy === null)
    throw new Error(`${what} did not start: ${JSON.stringify(answer)}`);
  return tendy;
};

const HOLDS_NONE: Capabilities = { ...NONE, holdsNone: true };

const daemon = async (
  toolkits: readonly Toolkit[],
  roles: readonly Role[],
  can: Capabilities,
  resourcePool?: (toolkit: string) => Tend["resources"],
): Promise<DaemonBench> => {
  const fake = fakeWorld(FAKE_START);
  const world = fake.world;
  const machine = localMachine();
  const w: Watching = {
    glances: [],
    acts: [],
    thens: new Set(),
    now: () => fake.clock.now(),
  };
  const taught = fakeIsolate();
  const unlit = new Set<TendyId>();
  const unloaded = new Set<RoleId>();
  const links = new Map<string, Linked>();
  const machinesRead = derivedToolkit(
    "machines.held",
    "Garden",
    "anyRole",
    async () =>
      machinesHeld(
        world.clock,
        linkedEntries(machine, links, machine),
        async (on) =>
          on === machine ? heldAnswer([]) : linkedHeld(links, on, []),
      ),
  );
  const orders = derivedToolkit(
    "tendies.order",
    "Garden",
    "anyRole",
    (_tend, input) => up.roster.order(input),
  );
  const registry = registryOf(
    [orders, ...moveToolkits(() => up.agreed)].reduce(
      derivedIn,
      derivedIn(
        toolkits.map((toolkit) => watchedToolkit(toolkit, w)),
        machinesRead,
      ),
    ),
    [GARDENER_ROLE, ...roles].map((role) => watchedRole(role, w)),
    unloaded,
  );
  const report = (what: string, error: unknown): void => {
    if (
      what.startsWith("the listener ") ||
      what.endsWith("so its last value is kept")
    )
      return;
    throw new Error(`${what}: ${thrownWords(error)}`);
  };
  const sent: Letter[] = [];
  const fyied: { readonly to: TendyId; readonly body: string }[] = [];
  const notes: { readonly tendy: TendyId; readonly words: string }[] = [];
  const ownPairs = new Map<TendyId, readonly Json[]>();
  const ownStarts = new Map<TendyId, readonly Json[]>();
  const chosen = new Map<string, Json>();
  let reviews: (garden: TendyId) => Safety = () => "reviewing";
  const cloning = fakeRepo();
  const working = fakeRepo();
  let placed: string | null = null;
  let offered = 0;
  const fetching = fetchedRepo(cloning, world.clock, () => undefined);
  const worksHere = (): Works => {
    const repository = chosen.get(REPOSITORY);
    return typeof repository === "string" && repository !== ""
      ? { kind: "own", repository }
      : { kind: "none" };
  };
  const troubles: ReportedGroup[] = [];
  const boot = async () => {
    const held = holding(
      () => registry,
      (entry) => keptIn(settings.items(entry.id, ROLES_CARRY), registry),
    );
    const opened = await openWriter(
      world,
      `${UNDER}/state`,
      "the daemon's bench",
    );
    if (opened.kind !== "opened")
      throw new Error(`the bench state did not open: ${opened.kind}`);
    const writer = opened.writer;
    const scopes = createDaemonRuntime();
    const life = new AbortController();
    const changes = pulse();
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      can,
      world,
    );
    const talks = conversations(
      world,
      `${UNDER}/conversations`,
      attached(world, `${UNDER}/conversations`),
      async () => null,
      {
        reminded: () => true,
        forking: () => false,
        signedOut: () => false,
        paced: () => false,
        waitsFor: (tendy, why) => `${tendy} ${why}`,
      },
      (tool) => tool,
      life.signal,
      changes.touch,
      async () => "no move on the bench",
      (tendy, waiting) => roster.endRun(tendy, waiting),
      () => {},
      () =>
        routeNamesOf(
          (program) => program,
          () => null,
        ),
      (_name, work) => work(),
    );
    const programAsks = talks.events.subscribe(life.signal);
    const ran = runs({
      withoutMcp: async () => [],
      project: async () => ({
        read: { brings: { kind: "none", at: null }, notUsed: [], renamed: [] },
        use: { kind: "leftOut" },
        missed: () => {},
      }),
      world,
      adapters: fakeAdapters(() => program),
      here: {
        machine,
        words: (one) => one,
        called: (kind) => ADAPTERS[kind].called,
      },
      entries: () => [fakeEntry(program, machine)],
      spent: () => [],
      scope: scopes.scope("runs"),
      report,
      under: UNDER,
      socket: installUnder(UNDER).socket,
      helper: { command: "/bun", args: [] },
      judge: noJudge,
      opened: (tendy, _run, running, able, limits, on) =>
        talks.open(tendy, running, able, limits, on),
      fresh: (tendy, why, folder) => talks.handOff(tendy, why, folder),
      carry: (tendy) => void talks.of(tendy)?.carry(),
      answer: (tendy) => programToolsFor(registry, roster.roster(), tendy),
      noSignIn: async () => null,
    });
    const choices = models({
      world,
      writer,
      defaults: () => itemsOf(SOLO) as unknown as Json,
      gardensAround: (garden) => [garden],
      gardenOf: (tendy) => tendy,
      usable: () => ({ kind: "here" }),
      toolsRefusal: (_garden, role) =>
        programToolsRefusal(programToolsOf(registry, role), program),
      fenceOf: () => ANYTHING,
      bans: () => [],
      credentials: () => [],
      listings: () => [],
      offered: () => [],
      words: {
        here: () => "birchwood",
        role: (role) => `the role ${role}`,
        program: (_garden, program) => program,
      },
    });
    const trees = worktrees(working, world.files, `${UNDER}/worktrees`, {
      bytes: 100_000_000,
      entries: 1_000_000,
    });
    if ("kind" in trees) throw new Error(trees.why);
    let asking: Asks | null = null;
    let shownReadings: Pick<Listeners, "readings"> | null = null;
    const sourceTakes = (name: string): readonly string[] | null =>
      takesIn(loadedCatalogue(registry.toolkits()).sources, name);
    const asked = (): Asks => {
      if (asking === null)
        throw new Error("the bench's asks open before any note is written");
      return asking;
    };
    const describing = descriptions({
      describer: KIT_DESCRIBER,
      unread: refusedIn,
      writer,
      place: (tendy) => roster.boardPlace(tendy),
      touched: changes.touch,
      tell: (tendy, words, key) =>
        send(TEND_HAND, tendy, words, key, ABOUT_NOTHING),
      template: (tendy) => roster.template(tendy),
      kept: () => roster.roster().entries,
      asks: {
        known: (tendy, ask) => asked().known(tendy, ask),
        draw: (tendy, drawn, shown, title) =>
          asked().draw(tendy, drawn, shown, title),
      },
      takes: sourceTakes,
      written: (doc, tendy, after, describing) =>
        noting.written(doc, tendy, after, describing),
    });
    const noting = noteFactsOn({
      describer: KIT_DESCRIBER,
      writer,
      described: (tendy) => describing.read(tendy),
      readings: (garden, sources) =>
        shownReadings === null ? [] : shownReadings.readings(garden, sources),
      ask: (id) => (asking === null ? null : asking.standing(id)),
      takes: sourceTakes,
    });
    const tending = await openTendies({
      world,
      machine,
      zone: () => "UTC",
      writer,
      own: writer,
      registry: () => registry,
      models: choices,
      runs: ran,
      projects: {
        waitsFor: () => null,
        answered: () => [],
        wentOn: async () => {},
      },
      conversations: talks,
      repinned: () => {},
      childEnded: () => {},
      forget: async (tendy) => choices.forget(tendy),
      elsewhere: () => [],
      rootElsewhere: () => null,
      backyardsElsewhere: () => [],
      endedElsewhere: () => null,
      unanswered: () => [],
      cards: (tendy) => describing.cards(tendy),
      homeGoes: async () => {},
      setAside: async () => {},
      worktrees: trees,
      setting: (_garden, id) =>
        id === REPOSITORY && placed !== null
          ? { chosen: placed, default: "" }
          : null,
      starts: (tendy) => keptStarts(settings.items(tendy, ROLES_BOARD)),
      touched: changes.touch,
      touches: changes.sequence,
      waiting: (tendy) => (asking === null ? null : asking.waiting(tendy)),
      held: () => null,
      approving: (tendy) => approvingOf(asking, tendy),
      turnOwed: () => false,
      dismissAsks: async (tendy) => {
        await asking?.dismissAll(tendy, SAID_INSTEAD);
      },
      leaveAsks: (tendy, why) => {
        if (asking === null) return false;
        asking.leaving(tendy, why);
        return true;
      },
      stayAsks: (tendy) => asking?.stays(tendy),
      background: (_what, work) => {
        void work(new AbortController().signal);
      },
      holds: () => HOLDS_NOTHING,
      holding: held,
      owes: (role, reach, under) =>
        resultsHeld(held.starting(role, reach, under)).length > 0,
      readings: () => [],
      notes: (garden) => noting.facts(garden),
      knownBy: () => () => [],
      repositoriesHeld: async () => ({ kind: "held", held: [] }),
      keptPrograms: () => [
        {
          name: program.name,
          kind: program.kind,
          shown: shownNamesOf(
            fakeAdapters(() => program),
            [fakeEntry(program, machine)],
          )(program.name),
        },
      ],
      names: () =>
        routeNamesOf(
          (one) => one,
          () => null,
        ),
      fenced: () => null,
      prepareRefusal: (by, draft, brief) =>
        calls.prepareRefusal(by, draft, brief),
      proposed: () => {},
      pointedLines: (to, pointed) => commenting.pointedLines(to, pointed),
      pacedWords: () => "a free turn",
      mail: (to, words, key) =>
        letters.send(TEND_HAND, to, words, key, ABOUT_NOTHING),
      log: () => undefined,
      report,
    });
    if (tending.kind === "refused") throw new Error(tending.why);
    const roster = tending.tendies;
    const home = await rootOf(roster, machine);
    const following = roster.follow(life.signal);
    const lookup = rosterLookup(
      roster.roster,
      roster.ended,
      changes,
      report,
      life.signal,
    );
    const letters = mail({
      world,
      lookup,
      roles: { roles: () => registry.roles().map((info) => info.id) },
      conversations: talks,
      wake: roster.wake,
      waitsToBegin: roster.waitsToBegin,
      asked: (by, letter) => letters.deliver(by, letter),
      under: `${UNDER}/mail`,
      machine,
      life: life.signal,
      report,
    });
    const send = (
      from: Hand,
      to: TendyId,
      body: string,
      key: string | null,
      about: MailAbout,
    ): Promise<Answer> => {
      sent.push({ from, to, body, key });
      return letters.send(from, to, body, key, about);
    };
    const declared = declarationsOf(registry, [
      ROLES_CARRY_SETTING,
      ROLES_BOARD_SETTING,
      REPOSITORY_SETTING,
    ]);
    if (declared.kind === "refused") throw new Error(declared.why);
    const settingsOpening = await settingsOn({
      writer,
      declarations: () => declared.declarations,
      above: (garden) => gardensAbove(roster.roster(), garden),
      root: roster.root,
      secrets: fakeSecretStore(),
      thisMachine: [],
      gardenAlone: [],
      onlyShrink: [],
      chosenElsewhere: new Map(),
      inUse: () => new Set(registry.toolkits().map((toolkit) => toolkit.id)),
      hosts: () => true,
      satAt: () => false,
      sitsHere: true,
      far: () => null,
      safety: (garden) => safety(garden),
      touched: changes.touch,
      report,
    });
    if (settingsOpening.kind === "refused")
      throw new Error(settingsOpening.why);
    const settings = settingsOpening.settings;
    const safety = (garden: TendyId): Safety => reviews(garden);
    const agreed = movesOn({
      world,
      roster: roster.roster,
      tendies: roster,
      settings,
      safety,
      book: movesKept(writer, changes.touch),
      letters: {
        send,
        fyi: (from, to, body, code) => {
          fyied.push({ to, body });
          return letters.fyi(from, to, body, code);
        },
      },
      asking: () => asking,
      lookup,
      report,
      life: life.signal,
    });
    const refusedHeld: InName = {
      answering: async (ask, chose) =>
        takenOf(
          await refusals.answering(
            ask,
            chose.flatMap((one) => one.labels),
          ),
        ),
      clearing: (ask) => refusals.cleared(ask),
      ended: () => {},
    };
    const typed = secretHandles(world);
    const asks = await openAsks({
      machine: "local" as MachineId,
      world,
      writer,
      lookup,
      mail: send,
      fyi: (garden, words) => send(TEND_HAND, garden, words, null, ABOUT_FYI),
      hold: (tendy, garden, id, words) =>
        typed.hold({ tendy, garden, id }, words),
      signIn: async () => ({
        kind: "refused",
        why: "this bench signs in no program",
      }),
      signInEnded: async () => {},
      picked: (tendy, picks, at) => talks.picked(tendy, picks, at),
      resume: (tendy) => roster.resume(tendy, PERSON),
      holdsPage: (tendy, region) => drawing.holdsPage(tendy, region),
      pageWords: (tendy, region) => drawing.pageWords(tendy, region),
      program: (tendy, asked, answer) => talks.answer(tendy, asked, answer),
      programAsks,
      touched: changes.touch,
      wakes: () => null,
      pick: (tendy, toolkit, call, words) =>
        calls.pickOffered(tendy, toolkit, call, null, words),
      hasLeft: (tendy) => lookup.ended(tendy),
      gone: (toolkit, call) => calls.run(toolkit, call.tool, call.input, null),
      inName: {
        proposal: refusedHeld,
        safety: refusedHeld,
        reminder: refusedHeld,
      },
      overdue: () => {},
      report,
      life: life.signal,
    });
    asking = asks;
    const layouts = boards({
      writer,
      world,
      root: roster.root,
      place: (tendy) => roster.boardPlace(tendy),
      catalogue: () =>
        catalogueOf(
          registry,
          toolkitsInUse(registry, held, roster.roster().entries),
        ),
      touched: changes.touch,
      forget: forgotten,
      drawnIn,
      proposed: () => {},
    });
    const listingOf = boardShownOn(
      () => registry,
      (garden, sources) => looking.readings(garden, sources),
    );
    const drawing = draws({
      writer,
      clock: world.clock,
      place: (tendy) => roster.boardPlace(tendy),
      live: () => roster.roster().entries.map((entry) => entry.id),
      touched: changes.touch,
      report,
      shownOn: listingOf,
    });
    const noted = async (tendy: TendyId, words: string): Promise<void> => {
      notes.push({ tendy, words });
      await talks.note(tendy, words);
    };
    const erasing = eraser({
      describe: describing.write,
      boards: layouts,
      draws: drawing,
      roster: roster.roster,
      note: noted,
    });
    const placing = placer({ boards: layouts, described: describing.read });
    const commenting = comments({
      world,
      writer,
      place: (tendy) => roster.boardPlace(tendy),
      pages: () => drawing.pages(),
      regionName: drawing.regionName,
      regions: drawing.regions,
      asked: (ask) => asks.kept(ask),
      mail: send,
      touched: changes.touch,
      report,
      seen: (tendy, name) => factWords(noting.about(tendy, name)),
    });
    const lit = (): Automations => "on";
    const litFor = (tendy: TendyId): Automations => {
      const entry = getTendy(roster.roster(), tendy);
      if (entry === null || unlit.has(standsIn(entry))) return "off";
      return "on";
    };
    const writeSetting = gardenWrite({
      settings,
      registry: () => registry,
      programsIn: () => [],
      shown: () => String,
      root: roster.root,
    });
    const takesSent = takesSentCards({
      get: (tendy) => getTendy(roster.roster(), tendy),
      refusing: (by, to) =>
        roster.isDraft(to)
          ? roster.cardRefusal(to, { kind: "tendy", tendy: by }, null)
          : null,
      take: describing.take,
      mail: (by, { to, body, key, about }) => send(by, to, body, key, about),
    });
    const calls = runtime({
      ...(resourcePool === undefined ? {} : { resourcePool }),
      world,
      folders: "/under/toolkits",
      machine,
      build: BuildId.spelled("test.1"),
      builtFrom: FROM_UNKNOWN,
      registry: () => registry,
      lookup,
      admit: admission(roster.roster, () => held),
      turns: talks.events,
      betweenTurns: roster.betweenTurns,
      programAdmission: talks.programAdmission,
      safety,
      refusing: (refused) => {
        looking.readShown(REFUSED);
        return refusals.refused(refused);
      },
      heard: (heard) => refusals.heard(heard),
      writer,
      worktree: worktreeActs(lookup, working),
      fetched: () => fetchedIn(worksHere(), machine, machine, fetching.fetches),
      folderOf: async (entry) => entry.worktree ?? `${UNDER}/work/${entry.id}`,
      report,
      holding: held,
      start: (by, begun, helping, pressed, claim, fork) =>
        roster.startWith(begun, by, helping, pressed, claim, fork),
      homeUnheard: () => null,
      startIn: async (by, made, input) =>
        calls.startKeyed(by, made, input, (bare, claim) =>
          calls.start(by, made, claim, bare),
        ),
      fork: (starter, parent, role, name, brief) =>
        roster.startForked(
          {
            name,
            role,
            parent,
            brief,
            machine,
            route: null,
            works: { kind: "garden" },
            once: null,
            reads: { kind: "tip" },
            tells: "nobody",
            reach: "all",
          },
          starter,
        ),
      draft: async (by, parent, role, name, cards) =>
        roster.startDraft(
          { name, role, parent },
          by,
          describing.opening(cards),
        ),
      begin: async (by, made, tendy, brief) =>
        roster.begin(tendy, brief, {
          by,
          pressed: made.kind === "pressed" ? made.pressed : null,
          from: "here",
        }),
      draftCard: async (by, made, tendy, card) => {
        const refusing = (): Answer | null =>
          roster.cardRefusal(
            tendy,
            by,
            made.kind === "pressed" ? made.pressed : null,
          );
        return refusing() ?? describing.card(tendy, card, refusing);
      },
      sendCards: async (by, to, names, words) => {
        const lifted = describing.lift(by, names);
        return lifted.kind === "refused"
          ? lifted.answer
          : takesSent(
              { kind: "tendy", tendy: by },
              { to, words, cards: lifted.cards },
            );
      },
      end: (by, tendy, why) => roster.end(tendy, by, why),
      moveReading: (tendy, at, signal) => roster.moveReading(tendy, at, signal),
      readingOf: (tendy) => roster.readingOf(tendy),
      rename: (by, tendy, name) => roster.rename({ tendy, name }, by),
      repositories: async () =>
        doneAll({
          held: [],
          works: placed,
          from: placed === null ? "none" : "own",
        }),
      chooseRepository: async (_garden, repository) =>
        refused("invalid", heldRefusal(repository, [], HERE)!),
      archived: () => roster.archivedEntries(),
      above: (tendy, at) => roster.above(tendy, at),
      endedBy: (tendy) => roster.endedBy(tendy),
      fate: (tendy) => roster.fate(tendy),
      takeRole: (tendy, role, by, madeBy) =>
        roster.takeRole({ tendy, role }, by, madeBy),
      startable: () => roster.startable(),
      opensRole: (tendy) => roster.opensRole(tendy),
      leaveResult: (tendy, outcome, words) =>
        roster.leaveResult(tendy, outcome, words),
      resultOf: async (tendy) => roster.resultOf(tendy),
      waitForResult: () =>
        refused("unreachable", "No finishing service in this bench."),
      proposeName: (tendy, name) => roster.proposeName(tendy, name),
      stand: (tendy, line) => roster.stand(tendy, line),
      compactItself: (tendy, keep) => roster.compactItself(tendy, keep),
      setting: (garden, id) => {
        const read = settings.read(garden, id);
        return chosen.has(id)
          ? { chosen: chosen.get(id) ?? null, default: read?.default ?? null }
          : read;
      },
      chosen: (garden, id) =>
        chosenAt(
          {
            declared: settings.declared,
            one: (at, wanted) => {
              const one = settings.one(at, wanted);
              const home = roster.root();
              return one === null || home === null || !chosen.has(wanted)
                ? one
                : {
                    ...one,
                    setting: {
                      ...one.setting,
                      value: chosen.get(wanted) ?? null,
                    },
                    from: { kind: "chosen", at: home },
                  };
            },
          },
          () => roster.roster(),
        )(garden, id),
      items: (garden, id) => {
        const own = chosen.get(id);
        const declared = registry
          .toolkits()
          .flatMap((toolkit) => toolkit.settings)
          .find((setting) => setting.id === id);
        if (own === undefined || declared === undefined)
          return settings.items(garden, id);
        const kept = keptAs(olderOf(declared), own);
        const fallen =
          kept.kind === "replaces"
            ? []
            : keptAs(olderOf(declared), declared.default).items.map(
                (value) => ({ value, from: { kind: "default" } as const }),
              );
        return [
          ...kept.items.map((value) => ({
            value,
            from: { kind: "chosen", at: garden } as const,
          })),
          ...fallen,
        ];
      },
      mail: (from, to, body, code) =>
        send(from, to, body, null, toldBy(code, "mail")),
      assign: (from, to, body) => send(from, to, body, null, ABOUT_NOTHING),
      settled: async (_from, to, obligation) =>
        done("settled", { to, key: obligation.key }),
      promised: (to, promise) => done("promised", { to, key: promise.key }),
      unpromised: () => undefined,
      fyi: (from, to, body, code) => letters.fyi(from, to, body, code),
      unfyi: (by, to, id) => letters.unfyi(by, to, id),
      told: (tendy) => roster.told(tendy),
      ask: (by, ask) => asks.raise(by, ask),
      revise: (by, revision) => asks.revise(by, revision),
      show: (by, look) => asks.show(by, look),
      withdraw: (by, ask, why) => asks.withdraw(by, ask, why),
      askedBy: (ask) => asks.belongsTo(ask),
      close: (by, ask, why, answeredElsewhere) =>
        asks.close(by, ask, why, answeredElsewhere),
      draw: (tendy, region, view, made) =>
        drawing.draw(tendy, region, view, made),
      pressHeld: (tendy, sent, inputOf) => drawing.press(tendy, sent, inputOf),
      pageTell: async (tendy, region, words) => {
        const told = drawing.told(tendy, region);
        if (told.kind === "refused") return told.answer;
        const answer = await letters.send(TEND_HAND, tendy, words, null, {
          kind: "page",
          page: told.page,
          region,
        });
        if (answer.kind !== "refused")
          sent.push({ from: TEND_HAND, to: tendy, body: words, key: null });
        return answer;
      },
      keepPressed: (tendy, pressed) => roster.keepPressed(tendy, pressed),
      say: (to, words, pressed) =>
        roster.sayPressed(
          to,
          words,
          SayId.spelled(`press-${world.ids.mint()}`),
          pressed,
        ),
      page: async (tendy, region, page, body, made) =>
        body.kind === "file"
          ? refused("invalid", "this bench keeps no page files")
          : drawing.page(tendy, region, page, body, made),
      propose: async (tendy, edit) =>
        answerOf(
          await layouts.propose({ kind: "tendy", tendy }, edit, {
            kind: "tendy",
            tendy,
          }),
        ),
      describe: describing.write,
      exportBoard: async () =>
        refused("unreachable", "The runtime bench has no board renderer."),
      erase: erasing,
      place: placing,
      described: describing.read,
      noteFacts: (tendy) => noting.facts(tendy),
      board: (tendy) => layouts.read(tendy),
      sources: () =>
        publishedSources(
          toolkitsInUse(registry, held, roster.roster().entries).flatMap(
            (id) => registry.toolkit(id) ?? [],
          ),
        ),
      code: async () => ({
        sdk: "/code",
        yours: { kind: "unnamed", from: "here" },
      }),
      comments: commenting,
      held: (_name, work) => work(),
      listened: () => looking.changed(),
      stored: (toolkit, change) => looking.stored(toolkit, change),
      listening: (tendy) => looking.written(tendy),
      automations: lit,
      root: roster.root,
      onMachine: (_machine, within, call, input, signal) =>
        calls.run(within, call, input, signal, "asking" as MachineId),
      proxied: async () =>
        refused("unreachable", "no MCP server is proxied on this bench"),
      give: async () => refused("unreachable", "no file is given in this test"),
      raiseOn: (toolkit, owner, trouble, named) =>
        asks.raiseFor(toolkit, owner, trouble, named),
      lastWrote: () => "",
      computer: {
        allowApp: async () => {
          throw new Error("no app is allowed here");
        },
        freeKeyboard: async () => "elsewhere",
        overlayTendy: async () => null,
      },
      troubles: () => [...troubles],
      openAsks: () => asks.open(),
      linked: () => linkedEntries(machine, links, machine),
      troubleOpen: (toolkit) => asks.troubleOpen(toolkit),
    });
    const looking = listeners({
      shows: () =>
        withNoteSources(
          boardsShown(
            writer.doc(),
            roster.roster().entries.map((entry) => entry.id),
            (tendy) => roster.boardPlace(tendy),
            loadedCatalogue(registry.toolkits()),
          ),
          noting,
        ),
      world,
      root: roster.root,
      registry: () => registry,
      holding: held,
      lookup,
      hosts: () => true,
      moving: () => false,
      hands: { toolkit: calls.toolkitHand, tendy: calls.tendyHand },
      writer,
      report,
      tell: (tendy, words) =>
        send({ kind: "tend" }, tendy, words, null, ABOUT_NOTHING),
      touched: changes.touch,
      held: (_name, work) => work(),
      isolate: watchedIsolate(taught, w),
      automations: litFor,
    });
    shownReadings = looking;
    const refusals = refusalAsks({
      world,
      told: (call) => toolWordsIn(registry, call),
      entry: (tendy) => getTendy(roster.roster(), tendy),
      raise: (tendy, trouble) => asks.raiseAs(tendy, trouble, "safety"),
      open: () => asks.open(),
      allowOnce: (check, by) => calls.allowOnce(check, by),
      dismiss: (check, by) => calls.dismiss(check, by),
      answerKept: (value, allows, by) => calls.answerKept(value, allows, by),
      clear: (ask, how) => asks.cleared(ask, how),
      decided: decidedOf((garden, call, input) =>
        calls.press(garden, call, input, null),
      ),
      keptOn: () => "home",
      keep: (decision) =>
        settings.add({ kind: "home" }, DECISIONS_SETTING, decision),
      chose: choseIn(settings),
      report,
    });
    writer.watch(refusals.moved, life.signal);
    const stop = async (): Promise<void> => {
      looking.stop();
      life.abort();
      await following;
      await calls.stop();
      await asks.stop();
      typed.stop();
      await scopes.dispose();
      await writer.close();
    };
    return {
      roster,
      home,
      talks,
      asks,
      calls,
      looking,
      noting,
      writer,
      held,
      settings,
      writeSetting,
      commenting,
      drawing,
      layouts,
      describing,
      erasing,
      placing,
      send,
      stop,
      program,
      agreed,
    };
  };
  let up = await boot();
  stops.push(() => up.stop());
  const carry = async (
    garden: TendyId,
    role: string,
    toolkit: string,
  ): Promise<Answer> => {
    const pairs = [...(ownPairs.get(garden) ?? []), { role, toolkit }];
    const written = await up.writeSetting(garden, ROLES_CARRY, [], pairs);
    if (written.kind === "done") ownPairs.set(garden, pairs);
    await seated();
    return written;
  };
  const startFrom = async (
    garden: TendyId,
    role: string,
    component: string,
  ): Promise<Answer> => {
    const pairs = [...(ownStarts.get(garden) ?? []), { role, component }];
    const written = await up.writeSetting(garden, ROLES_BOARD, [], pairs);
    if (written.kind === "done") ownStarts.set(garden, pairs);
    await seated();
    return written;
  };
  const starter = (tendy: TendyId) =>
    startedBoard(
      registry,
      getTendy(up.roster.roster(), tendy)?.role ?? GARDENER_ROLE.id,
      keptStarts(up.settings.items(tendy, ROLES_BOARD)),
    );
  const tendOf = (tendy: TendyId): Tend => {
    const entry = getTendy(up.roster.roster(), tendy);
    if (entry === null)
      throw new Error(`no Tendy ${tendy} is on the bench's roster`);
    return openTend(
      up.calls.tendyHand(
        entry,
        { kind: "role", role: entry.role },
        { kind: "caller" },
      ),
    ).tend;
  };
  let seats = new Map<string, Seat>();
  const seated = async (): Promise<void> => {
    await settle();
    up.looking.boardsChanged();
    await settle();
    const since = fake.clock.now();
    seats = new Map(
      seatsOf(registry, up.held, up.roster.roster().entries, (tendy) =>
        writtenBy(up.writer.doc(), tendy),
      ).map((seat) => [
        seat.key,
        { ...seat, since: seats.get(seat.key)?.since ?? since },
      ]),
    );
  };
  const looksIn = (from: number, to: number): readonly Looked[] =>
    [...seats.values()]
      .flatMap((seat) => {
        const dues: number[] = [];
        for (let due = seat.since + seat.every; due <= to; due += seat.every)
          dues.push(due);
        return dues
          .filter((due) => due > from)
          .map((due) => {
            const glance = w.glances.find(
              (one) =>
                one.key === seat.key &&
                one.at >= due &&
                one.at < due + seat.every,
            );
            return {
              due,
              looked: {
                listener: seat.listener,
                for: seat.for,
                seen: glance === undefined ? "skipped" : glance.seen,
              } satisfies Looked,
            };
          });
      })
      .sort((a, b) => a.due - b.due)
      .map((one) => one.looked);
  const advance = async (ms: number): Promise<readonly Looked[]> => {
    await seated();
    const from = fake.clock.now();
    const target = from + ms;
    let next = fake.clock.pending()[0];
    while (next !== undefined && fake.clock.now() + next <= target) {
      fake.clock.advance(next);
      await settle();
      next = fake.clock.pending()[0];
    }
    fake.clock.advance(target - fake.clock.now());
    await settle();
    return looksIn(from, target);
  };
  const wear = async (role: string): Promise<Tend> => {
    const tendy = startedOrThrown(
      await up.roster.start(
        {
          name: null,
          role: RoleId.spelled(role),
          parent: up.home,
          brief: "",
          machine,
          route: null,
          works: { kind: "garden" },
          once: null,
          reads: { kind: "tip" },
          tells: "nobody",
          reach: "all",
        },
        PERSON,
        null,
      ),
      `a Tendy wearing ${role}`,
    );
    await seated();
    return tendOf(tendy);
  };
  return {
    home: up.home,
    http: fake.http,
    processes: fake.processes,
    env: fake.env,
    choose: (id, value) => {
      chosen.set(id, value);
    },
    reviews: (now) => {
      reviews = typeof now === "string" ? () => now : now;
    },
    clone: async (text) => {
      const remote = parseRemote(text);
      if (typeof remote !== "string")
        throw new Error(`${text} is not a remote`);
      cloning.serve(remote);
      await fetching.repo.ensure(remote, "latest", null);
    },
    link: (on, linked) => void links.set(on, linked),
    endByPerson: (tendy) => up.roster.end(tendy, PERSON, "ended by the person"),
    helpers: () =>
      up.roster
        .roster()
        .entries.filter((one) => one.helping !== null)
        .map((one) => one.id),
    started: async (role) =>
      [...up.roster.roster().entries, ...up.roster.archivedEntries()].filter(
        (one) => one.role === role,
      ).length,
    wear,
    stand: async (role, text) => {
      const remote = parseRemote(text);
      if (typeof remote !== "string")
        throw new Error(`${text} is not a remote`);
      working.serve(remote);
      placed = text;
      return wear(role);
    },
    offer: async (text) => {
      const remote = parseRemote(text);
      if (typeof remote !== "string")
        throw new Error(`${text} is not a remote`);
      offered += 1;
      const ref = `refs/pull/${offered}/head` as RefName;
      const made = working.offer(remote, ref, "main" as Branch);
      if (made.kind !== "offered")
        throw new Error(`the fake repository offered nothing: ${made.kind}`);
      return { commit: made.commit, ref };
    },
    standsAt: async (tendy) => {
      const at = up.roster
        .roster()
        .entries.find((one) => one.id === tendy)?.worktree;
      return typeof at === "string"
        ? (working.reading(at)?.commit ?? null)
        : null;
    },
    commit: async (tend) => {
      const who = tend.caller.who;
      const at =
        who.kind === "tendy"
          ? up.roster.roster().entries.find((one) => one.id === who.tendy)
              ?.worktree
          : undefined;
      if (typeof at !== "string")
        throw new Error("the Tendy has no worktree to commit in");
      const made = working.commit(at);
      if (made.kind !== "committed")
        throw new Error(`the fake repository did not commit: ${made.kind}`);
    },
    wearUnder: async (parent, role) => {
      const tendy = startedOrThrown(
        await up.roster.start(
          {
            name: null,
            role: RoleId.spelled(role),
            parent,
            brief: "",
            machine,
            route: null,
            works: { kind: "garden" },
            once: null,
            reads: { kind: "tip" },
            tells: "nobody",
            reach: "all",
          },
          PERSON,
          null,
        ),
        `a Tendy wearing ${role}`,
      );
      await seated();
      return tendOf(tendy);
    },
    write: (garden, id, value) =>
      up.writeSetting(garden, SettingId.spelled(id), [], value),
    keptAsBefore: async (garden, id, value) => {
      const key = partKey(
        garden === up.home
          ? ["settings", "home"]
          : ["settings", "gardens", garden],
      );
      const part = up.writer.doc().part(key);
      await up.writer.commit(
        () =>
          new Map([[key, { ...(isRecord(part) ? part : {}), [id]: value }]]),
      );
    },
    refusedAsBefore: async (refusals) => {
      await up.writer.commit(() => new Map([[KEPT_REFUSALS, refusals]]));
    },
    storedAsBefore: async (toolkit, key, value) => {
      await storeOver(up.writer, ["tools", toolkit]).put(key, value);
    },
    tendOf,
    own: (tendy, gated) => up.calls.judge(tendy, gated, null),
    unload: (role) => {
      unloaded.add(RoleId.spelled(role));
    },
    trouble: (group) => {
      troubles.push(group);
    },
    offered: (tendy) =>
      up.roster
        .roster()
        .entries.filter((one) => one.id === tendy)
        .flatMap((entry) => up.held.holds(entry).tools.map((one) => one.call)),
    advance,
    acted: async () => {
      await Promise.allSettled([...w.thens]);
      await settle();
      return structuredClone(w.acts);
    },
    answer: async (ask, label) => {
      const open = up.asks.open().find((one) => one.id === ask);
      const read = await up.asks.answer(
        {
          ask,
          version: open?.version ?? 0,
          replies: [pickedReply(label, "")],
        },
        "here",
      );
      return read.kind === "answered"
        ? done("answered", ask)
        : { kind: "refused", refusal: read.refusal };
    },
    published: (name): Json | null =>
      up.looking.published().find((one) => one.name === name)?.value ?? null,
    again: (garden, source, params): Promise<AgainAnswer> =>
      up.looking.again(garden, { name: source, params }),
    reading: (garden, source, params): SourceRead | null =>
      up.looking
        .readings(garden, [{ name: source, params }])
        .find(
          (one) =>
            sourceKey(one.source) === sourceKey({ name: source, params }),
        )?.read ?? null,
    teach: taught.teach,
    asks: () => up.asks.open(),
    clear: (ask) => up.asks.dismiss(ask, "here"),
    answered: () => up.asks.answered(),
    journal: () => up.calls.journal(),
    delivered: () =>
      up.program.deliveries().map((one) => `${one.mode}: ${one.text}`),
    noteFacts: (tendy) =>
      up.roster.data().tendies.find((one) => one.id === tendy)?.notes ??
      NO_NOTE_FACTS,
    play: (turn) => up.program.play(turn),
    tell: (tendy, words) =>
      up.roster.say(
        {
          tendy,
          words,
          id: SayId.spelled(`said-${fake.world.ids.mint()}`),
          goes: "now",
          files: [],
          pointed: [],
        },
        [],
        "here",
      ),
    press: (call, input) => up.calls.press(up.home, call, input, null),
    pressOn: (tendy, sent) =>
      up.calls.pressOn({ kind: "tendy", tendy }, sent, null),
    pressed: async (tendy) => up.roster.pressed(tendy),
    described: async (tendy) => {
      if (!up.roster.data().tendies.some((one) => one.id === tendy))
        throw new Error(`${tendy} is not on the stream the bench reads`);
      const shown = up.describing.shown([tendy]);
      return shown.length === 0
        ? NOT_DESCRIBED
        : { kind: "described", text: shown[0]!.text, kit: shown[0]!.kit };
    },
    pressDescribed: (press) => up.describing.press(press),
    restore: async (tendy) => {
      const restored = await up.roster.restore(tendy, PERSON);
      await seated();
      return restored;
    },
    keys: async (toolkit) => {
      await settle();
      return storeOver(up.writer, ["tools", toolkit]).keys();
    },
    drawnOn: async (tendy) =>
      up.drawing
        .drawn()
        .filter((one) => one.by === tendy)
        .map((one) => ({ region: one.region, view: one.view, made: one.made })),
    board: (tendy) => shownBoard(up.writer.doc(), tendy, starter(tendy)),
    lock: async (tendy) => {
      const changed = await up.layouts.lock({ kind: "tendy", tendy });
      return changed.kind === "changed"
        ? done("locked", tendy)
        : refused("invalid", changed.reasons.join(" "));
    },
    proposedName: (tendy) => up.roster.nameProposed(tendy)?.proposed ?? null,
    comment: (letter, key) => up.commenting.deliver(PERSON, letter, key),
    letters: async (tendy) =>
      sent
        .filter(
          (one, at) =>
            one.to === tendy &&
            (one.key === null ||
              sent.findIndex((first) => first.key === one.key) === at),
        )
        .map((one) => one.body),
    senders: async (tendy) =>
      sent.filter((one) => one.to === tendy).map((one) => one.from),
    fyis: async (tendy) =>
      fyied.filter((one) => one.to === tendy).map((one) => one.body),
    carry,
    startFrom,
    restart: async () => {
      await up.stop();
      up = await boot();
      await seated();
    },
    filled: async (tendy) =>
      up.drawing
        .drawn()
        .filter((one) => one.by === tendy)
        .map((one) => one.region),
    erase: (tendy, card) => up.erasing(tendy, card, PERSON),
    place: (tendy, place) => up.placing(tendy, place),
    noted: (tendy) =>
      notes.filter((one) => one.tendy === tendy).map((one) => one.words),
    automations: (garden, automations) => {
      if (automations === "off") unlit.add(garden);
      else unlit.delete(garden);
    },
    tellOn: (tendy, region, words) => {
      up.program.play([{ kind: "pause" }]);
      return up.calls.tellOn({ kind: "tendy", tendy }, region, words);
    },
    endTurn: async (tendy) => {
      const turnsOf = (): number =>
        getTendy(up.roster.roster(), tendy)?.turns ?? 0;
      const before = turnsOf();
      if (up.talks.of(tendy) === null) await up.roster.wake(tendy);
      const conversation = up.talks.of(tendy);
      if (conversation === null)
        throw new Error(
          `${tendy} has no conversation on the bench to end a turn of`,
        );
      const inTurn = conversation.state().kind !== "idle";
      up.program.carryOn();
      if (!inTurn)
        await conversation.deliver({
          by: { kind: "tend" },
          words: "End this turn.",
          kind: "wake",
          id: null,
          goes: "now",
          files: [],
          pointed: [],
          letter: null,
          pressed: null,
          from: "here",
          seen: null,
        });
      for (
        let flush = 0;
        flush < 50 &&
        (turnsOf() === before || up.roster.state(tendy).kind !== "idle");
        flush += 1
      )
        await settle();
      if (turnsOf() === before)
        throw new Error(`${tendy}'s turn did not end on the bench`);
    },
  };
};

const rootOf = async (roster: Tendies, machine: string): Promise<TendyId> => {
  const kept = roster.root();
  if (kept !== null) return kept;
  const started = await roster.startHome(machine, { kind: "person" });
  if (started.kind !== "done")
    throw new Error(`the bench did not start Home: ${JSON.stringify(started)}`);
  return roster.root()!;
};

export const daemonBench: MakeBench = (toolkits, roles) =>
  daemon(toolkits, roles, HOLDS_NONE);

export const safetyDaemon = (
  toolkits: readonly Toolkit[],
  roles: readonly Role[],
  resourcePool?: (toolkit: string) => Tend["resources"],
) => daemon(toolkits, roles, HOLDS_NONE, resourcePool);

export const namingDaemon: MakeNamingBench = (toolkits, roles) =>
  daemon(toolkits, roles, HOLDS_NONE);

export const proposingDaemon: MakeProposingBench = (toolkits, roles) =>
  daemon(toolkits, roles, HOLDS_NONE);

export const commentingDaemon: MakeCommentingBench = (toolkits, roles) =>
  daemon(toolkits, roles, HOLDS_NONE);

export const pressingDaemon: MakePressingBench = (toolkits, roles) =>
  daemon(toolkits, roles, HOLDS_NONE);

export const makersDaemon: MakeMakersBench = (toolkits, roles) =>
  daemon(toolkits, roles, HOLDS_NONE);

export const describingDaemon: contract.MakeDescribingBench = (
  toolkits,
  roles,
) => daemon(toolkits, roles, HOLDS_NONE);

export const erasingDaemon: contract.MakeErasingBench = (toolkits, roles) =>
  daemon(toolkits, roles, HOLDS_NONE);

export const listingDaemon: contract.MakeListingBench = (toolkits, roles) =>
  daemon(toolkits, roles, HOLDS_NONE);

export const valuesDaemon: MakeValuesBench = (toolkits, roles) =>
  daemon(toolkits, roles, HOLDS_NONE);

export const keepingDaemon = (
  toolkits: readonly Toolkit[],
  roles: readonly Role[],
): Promise<KeepingBench> => daemon(toolkits, roles, HOLDS_NONE);

export const holdingDaemon: contract.MakeHoldingBench = (toolkits, roles) =>
  daemon(toolkits, roles, HOLDS_NONE);

export const branchingDaemon: contract.MakeBranchingBench = (toolkits, roles) =>
  daemon(toolkits, roles, HOLDS_NONE);

export const pinningDaemon: contract.MakePinningBench = (toolkits, roles) =>
  daemon(toolkits, roles, HOLDS_NONE);

export const readingDaemon = (
  toolkits: readonly Toolkit[],
  roles: readonly Role[],
): Promise<DaemonBench> => daemon(toolkits, roles, HOLDS_NONE);

export const steeringDaemon = (
  toolkits: readonly Toolkit[],
  roles: readonly Role[],
): Promise<DaemonBench> =>
  daemon(toolkits, roles, { ...HOLDS_NONE, steer: true });

export const fetchingDaemon: contract.MakeFetchingBench = async (
  toolkits,
  roles,
) => {
  const bench = await daemon(toolkits, roles, HOLDS_NONE);
  const chooseFor = async (
    garden: TendyId,
    repository: string,
  ): Promise<void> => {
    const written = await bench.write(garden, REPOSITORY, repository);
    if (written.kind !== "done") throw new Error(JSON.stringify(written));
  };
  return {
    wear: bench.wear,
    tendOf: bench.tendOf,
    choose: bench.choose,
    clone: bench.clone,
    chooseFor,
  };
};

export const actingDaemon: contract.MakeOwnActsBench = (toolkits, roles) =>
  daemon(toolkits, roles, HOLDS_NONE);

export const owningDaemon: contract.MakeOwnCallsBench = (toolkits, roles) =>
  daemon(toolkits, roles, HOLDS_NONE);

export const machinesDaemon: contract.MakeMachinesBench = (toolkits, roles) =>
  daemon(toolkits, roles, HOLDS_NONE);

export const troublesDaemon: contract.MakeTroublesBench = (toolkits, roles) =>
  daemon(toolkits, roles, HOLDS_NONE);

export const templatesDaemon = (
  toolkits: readonly Toolkit[],
  roles: readonly Role[],
): Promise<contract.DescribingBench & ProposingBench> =>
  daemon(toolkits, roles, HOLDS_NONE);
