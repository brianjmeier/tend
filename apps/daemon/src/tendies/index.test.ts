import { REST } from "../../../../packages/protocol/src/index";
type ProviderFixture = {
  readonly routes: readonly Route[];
  readonly serves: readonly RoleId[];
};
import {
  modelIdentity,
  providerId,
} from "../../../../packages/protocol/src/index";
import { UNSAID as UNREPORTED } from "../../../../packages/programs/src/models";
import { providersOn } from "../test-support/model-providers";
import {
  intoKeptWords,
  keeperHoldsWords,
  jobGoneWords,
  keptStaysWords,
  SETTINGS_GARDENS,
  SETTINGS_ROLE,
  TEND_GIVES_WORDS,
} from "./kept";
import type { ProjectTaken } from "../../../../packages/programs/src/project-settings";
import { describe, expect, test } from "bun:test";
import type { Finishing } from "./finishing";
import type { Approving } from "./rests";
import { ADAPTERS } from "../../../../packages/programs/src/adapters";
import { attached } from "../attached/index";
import { resolve } from "node:path";

import { done, doneAll, refused } from "../../../../packages/tend/src/answers";
import {
  type Maker,
  ITS_RESULT,
  tendJobId,
  TEND_JOB_IDS,
  SETTINGS_TOPICS,
  type TendyLine,
  NO_NOTE_FACTS,
  TEND_HAND,
  CallId,
  ComponentId,
  CORE_SOURCES,
  Effort,
  EVERYWHERE_BAN,
  GARDENER,
  HOLDS_NOTHING,
  isRecord,
  ModelId,
  ProgramName,
  RegionId,
  REPOSITORY,
  RoleId,
  SettingId,
  SkillName,
  startedBy,
  TendyId,
  type Above,
  type AboveAt,
  type Answer,
  whenWords,
  type At,
  type PressKept,
  type Hand,
  type Json,
  type LiveLine,
  type Picked,
  type QueuedSay,
  type TendyReach,
  type Region,
  type SayWaits,
  type StartWorks,
  type Until,
  SayId,
} from "../../../../packages/protocol/src/index";
import {
  fakeAdapters,
  fakeEntry,
  fakeProgram,
  type FakeProgram,
  type Step,
  noJudge,
} from "../../../../packages/programs/src/fake";
import {
  CredentialName,
  NONE,
  programToolsRefusal,
  STOP_GRACE_MS,
  type Capabilities,
  type Delivered,
  type LaunchPlan,
  type Program,
  type ProgramEvent,
  type ResumeToken,
  type Route,
  WindowName,
  type ModelRefusal,
} from "../../../../packages/programs/src/index";
import {
  fakeRepo,
  foldered,
  type FakeRepo,
} from "../../../../packages/repo/src/fake";
import {
  commitsGoneWords,
  detachedWords,
  parseRemote,
  type Remote,
} from "../../../../packages/repo/src/index";
import {
  fakeWorld,
  FAKE_START,
  type FakeWorld,
} from "../../../../packages/world/src/fake";
import {
  command,
  FileError,
  parseBranch,
  parseRefName,
  stampOf,
  TIP,
  type Branch,
  type CommitId,
  type Files,
  type MachineId,
  type ReadingAt,
  type RefName,
  type World,
} from "../../../../packages/world/src/index";
import { realWorld } from "../../../../packages/world/src/real";
import {
  ANYTHING,
  models,
  type CredentialSetup,
  type Fence,
  type Models,
} from "../models/index";
import { loadRegistry, type Registry } from "../registry/index";
import { runs, type Runs } from "../runs/index";
import { gardenPart } from "../settings/index";
import { partKey } from "../runtime/stores";
import { createDaemonRuntime } from "../scope/daemon-runtime";
import { openWriter, type PartKey, type Writer } from "../state/index";
import { heldWriter, type HeldWriter } from "../test-support/held-writer";
import { crossesHome } from "./home-copy";
import { RevisedMap } from "../../../../packages/tend/src/revised";
import { homeGated, homeWritesGate } from "./home-move";
import { CLOSES, OPENS } from "../turns/hand-off";
import {
  BACK_NOT_YOURS,
  BACK_UNSETTLED,
  CONTINUE_WORDS,
  conversations,
  routeNamesOf,
  type Conversations,
  type TurnRow,
  PACED_ROWS_MS,
} from "../turns/index";
import { heldWhileBusy } from "../turns/test-support/busy";
import { followed } from "../turns/live";
import { rowLine, TAIL_BYTES } from "../turns/transcript";
import {
  gardenFactsOf,
  gardenTreeOf,
} from "../../../../packages/view/src/fill";
import type { TendyRowView } from "../../../../packages/view/src/index";
import { faultWords, worktrees, type Worktrees } from "../worktrees/index";
import { type Role } from "../../../../packages/tend/src/role";
import {
  holding,
  programToolsFor,
  programToolsOf,
  resultsHeld,
  type KeptCarry,
} from "../../../../packages/tend/src/holding";
import {
  personsTimeWords,
  nameKey,
  tendiesNamed,
  type MadeBy,
  type Roster,
  type RosterEntry,
} from "../../../../packages/tend/src/ports";
import {
  PREPARED_AGAIN_MS,
  PREPARING_AFTER_MS,
  preparingKey,
} from "./preparing";
import { BACKYARD_NAME } from "./snoozes";
import {
  BACK_ASKED,
  BACK_PERSON,
  BACKGROUND_WORK,
  RECORD_WAIT_MS,
  UNSTARTED_WRITE,
  homeRunsThereWords,
  homeRunsWords,
  intoBackyardWords,
  openTendies,
  roleChangedWords,
  type DraftStart,
  type TendiesOptions,
  type OpenedTendies,
  type Tendies,
  ENDS_WITHIN_MS,
  MARKED_AGAIN_MS,
  stillEndingWords,
} from "./index";
import type { Stamp } from "./home-rule";
import { nameOf, PLANT_NAMES } from "./names";
import {
  callName,
  ListenerId,
  ToolkitId,
  ToolName,
} from "../../../../packages/tend/src/ids";
import { defineToolkit } from "../../../../packages/tend/src/toolkit";
import { drawnIn, forgotten } from "../draws/index";
import { helperStartWords } from "../../../../packages/tend/src/helpers";
import { installUnder } from "../../../../packages/world/src/install";
import {
  sourcesOnly,
  startingBoard,
} from "../../../../packages/protocol/test-support/garden-boards";
import type { KeptStart } from "../../../../packages/tend/src/starts";
import { boards, catalogueOf } from "../boards/index";
import realBuilder from "../../../../roles/builder/index";
import realGardener from "../../../../roles/gardener/index";
import realSafetyReviewer from "../../../../roles/safety-reviewer/index";
import { DERIVED_PROVIDED } from "../settings/test-support/provided";

const sayOf = (words: string): SayId =>
  SayId.spelled(
    `say-${words.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "")}`,
  );

const ACCEPTANCE = resolve(
  import.meta.dir,
  "../../../../tests/acceptance/code",
);
const BUILDER = RoleId.spelled("builder");
const SAFETY = ToolkitId.spelled("safety-review");
const STAND_IN = ProgramName.spelled("stand-in");
const STEERS: Capabilities = { ...NONE, steer: true };
const PERSON: Hand = { kind: "person" };

const CALLER: MadeBy = { kind: "caller" };
const ENDS = {
  kind: "ends",
  output: {
    exit: { kind: "code", code: 0 },
    stdout: new Uint8Array(),
    stderr: new Uint8Array(),
  },
} as const;

const loaded = await loadRegistry(
  realWorld().files,
  (path) => import(path),
  [ACCEPTANCE],
  DERIVED_PROVIDED,
);
if (loaded.kind === "refused") throw new Error(loaded.why);
const REGISTRY: Registry = loaded.registry;

const changed = (
  registry: Registry,
  id: RoleId,
  change: (role: Role) => Role | null,
): Registry => ({
  ...registry,
  role: (asked) =>
    asked === id ? change(registry.role(id)!) : registry.role(asked),
});

const swappable = (
  first: Registry,
): { readonly registry: Registry; swap(next: Registry): void } => {
  let now = first;
  return {
    registry: {
      role: (id) => now.role(id),
      roles: () => now.roles(),
      toolkit: (id) => now.toolkit(id),
      toolkits: () => now.toolkits(),
      tool: (call) => now.tool(call),
      listing: (role) => now.listing(role),
      supervising: () => now.supervising(),
    },
    swap: (next) => {
      now = next;
    },
  };
};

const helpingWith = (
  registry: Registry,
  helpers: readonly RoleId[],
): Registry => {
  const toolkit = registry.toolkit(SAFETY)!;
  const helping = {
    ...toolkit,
    supervises: { ...toolkit.supervises!, helpers },
  };
  return {
    ...registry,
    toolkit: (asked) => (asked === SAFETY ? helping : registry.toolkit(asked)),
    supervising: () =>
      registry.supervising().map((one) => (one.id === SAFETY ? helping : one)),
    roles: () =>
      registry
        .roles()
        .map((info) =>
          helpers.includes(info.id) ? { ...info, pickable: false } : info,
        ),
  };
};

const stateWriter = async (world: World): Promise<Writer> => {
  const opened = await openWriter(world, "/under/state", "the tendies test");
  if (opened.kind !== "opened")
    throw new Error(`the state document did not open: ${opened.kind}`);
  return opened.writer;
};

type Sighting = {
  readonly backyard: TendyId | null;
  readonly gardens: readonly (readonly [TendyId, TendyId | null, boolean])[];
};

type Bench = {
  readonly roster: Tendies;
  readonly program: FakeProgram;
  readonly fake: FakeWorld;
  readonly writer: Writer;
  readonly ran: Runs;
  readonly choices: Models;
  readonly talks: Conversations;
  readonly forgotten: readonly TendyId[];
  readonly unkept: (
    which: (record: { readonly [field: string]: Json }) => boolean,
  ) => void;
  readonly paused: (
    which: (record: { readonly [field: string]: Json }) => boolean,
  ) => { readonly reached: Promise<void>; readonly go: () => void };
  readonly mailed: readonly (readonly [TendyId, string, string])[];
  readonly proposed: readonly TendyId[];
  readonly repinned: readonly TendyId[];
  readonly childEnded: readonly TendyId[];
  readonly trees: Worktrees;
  readonly asked: readonly (readonly [TendyId, SettingId])[];
  readonly waits: Map<
    TendyId,
    { readonly ask: CallId; readonly since: string; readonly program: boolean }
  >;
  readonly holds: Map<TendyId, Until>;
  readonly approving: Map<TendyId, Approving>;
  readonly dismissed: TendyId[];
  readonly left: readonly (readonly [TendyId, string])[];
  readonly asides: readonly (readonly [TendyId, Stamp, "running" | "ended"])[];
  touches(): number;
  farRosters(): number;
  sightings(): readonly Sighting[];
  rows(tendy: TendyId): Promise<readonly Json[]>;
  stop(): Promise<void>;
  forkRead(): void;
};

type HeldLaunch = { readonly reached: () => void; readonly go: Promise<void> };

type Setup = {
  readonly adapters: (program: Program) => ReturnType<typeof fakeAdapters>;
  hasToSay: boolean | "says at once";
  readonly wentOn: TendyId[];
  readonly lookedFor: TendyId[];
  readonly machine: MachineId;
  readonly can: Capabilities;
  readonly fence: Fence;
  readonly name: ProgramName;
  readonly names: boolean;
  readonly launches: "every" | "first" | "none" | "where-held" | HeldLaunch;
  readonly handOffs: "kept" | "unwritable";
  readonly updating: TendiesOptions["fenced"];
  readonly prepares: TendiesOptions["prepareRefusal"];
  readonly registry: Registry;
  readonly elsewhere: readonly RosterEntry[];
  readonly endedElsewhere: ReadonlyMap<TendyId, string>;
  readonly backyardsElsewhere: readonly TendyId[];
  readonly unanswered: () => readonly string[];
  readonly cards: () => readonly string[];
  readonly repo: FakeRepo;
  readonly chosen: Map<string, Json>;
  readonly starts: Map<TendyId, readonly KeptStart[]>;
  readonly providerSets: readonly ProviderFixture[];
  readonly faraway: readonly ProgramName[];
  readonly fences: ReadonlyMap<RoleId, Fence>;
  readonly banned: readonly ModelId[];
  readonly credentials: readonly CredentialSetup[];
  readonly reported: string[] | null;
  readonly listed: readonly ProgramName[];
  readonly silent: readonly ProgramName[];
  readonly compactsInATurn: boolean;
  readonly forksRead: "at-launch" | "when-released";
  readonly gated: boolean;
  readonly state: (writer: Writer) => Writer;
  readonly carried: readonly KeptCarry[];
  readonly folders: "made" | "refused";
  readonly asides: "kept" | "cut";
  readonly reopens: Reopens | null;
  readonly dismissing: () => Promise<void>;
  readonly background: (work: () => Promise<void>) => void;
  readonly forgetting: () => Promise<void>;
};

type Reopens = {
  readonly exits: Promise<void>;
  readonly closes: Promise<void>;
  delivered(): Promise<Delivered>;
};

const SOLO: ProviderFixture = {
  routes: [
    {
      program: STAND_IN,
      credential: { kind: "own" },
      model: null,
      effort: null,
    },
  ],
  serves: [REST],
};

const OPEN: Setup = {
  adapters: (program) => fakeAdapters(() => program),
  hasToSay: false,
  wentOn: [],
  lookedFor: [],
  machine: "local" as MachineId,
  can: STEERS,
  fence: ANYTHING,
  name: STAND_IN,
  names: true,
  launches: "every",
  handOffs: "kept",
  updating: () => null,
  prepares: () => null,
  registry: REGISTRY,
  elsewhere: [],
  endedElsewhere: new Map(),
  backyardsElsewhere: [],
  unanswered: () => [],
  cards: () => [],
  repo: fakeRepo(),
  chosen: new Map(),
  starts: new Map(),
  providerSets: [SOLO],
  faraway: [],
  fences: new Map(),
  banned: [],
  credentials: [],
  reported: null,
  listed: [],
  silent: [],
  compactsInATurn: false,
  forksRead: "at-launch",
  gated: false,
  state: (writer) => writer,
  carried: [],
  folders: "made",
  asides: "kept",
  reopens: null,
  dismissing: async () => {},
  background: (work) => {
    void work();
  },
  forgetting: async () => {},
};

const REMOTE = parseRemote("ssh://git.example/shelf.git") as Remote;
const TREES = "/under/worktrees";
const commitsAt = (tendy: TendyId, commit: CommitId): RefName =>
  parseRefName(`refs/tend/commits/${tendy}/${commit}`) as RefName;

const inWorktrees = (registry: Registry): Registry =>
  changed(registry, BUILDER, (role) => ({
    ...role,
    worksIn: { kind: "worktree" },
    programTools: "all",
    palette: "role-1",
    offeredFirst: false,
  }));

const worktreeSetup = (): Setup => {
  const repo = fakeRepo();
  repo.serve(REMOTE);
  return { ...OPEN, registry: inWorktrees(REGISTRY), repo, chosen: new Map() };
};

const choose = (setup: Setup, garden: TendyId, value: Json): void => {
  setup.chosen.set(`${garden} ${REPOSITORY}`, value);
};

const refusing = (program: FakeProgram): FakeProgram => ({
  ...program,
  launch: async () => ({
    kind: "invalid",
    why: "the program is not installed",
  }),
});

const onceOnly = (program: FakeProgram): FakeProgram => {
  let launched = false;
  const refused = refusing(program);
  return {
    ...program,
    launch: (plan, signal) => {
      const again = launched;
      launched = true;
      return again
        ? refused.launch(plan, signal)
        : program.launch(plan, signal);
    },
  };
};

const inFolders = (program: FakeProgram, files: Files): FakeProgram => ({
  ...program,
  launch: async (plan, signal) =>
    plan.cwd.startsWith(`${TREES}/`) &&
    (await files.kind(plan.cwd)).kind !== "folder"
      ? {
          kind: "invalid",
          why: "ENOENT: no such file or directory, posix_spawn '/bin/stand-in'",
        }
      : program.launch(plan, signal),
});

const failsToReopen = (
  program: FakeProgram,
  reopens: Reopens | null,
): FakeProgram => {
  if (reopens === null) return program;
  return {
    ...program,
    launch: async (plan, signal) => {
      if (plan.resume === null) return program.launch(plan, signal);
      return {
        kind: "running",
        running: {
          deliver: () => reopens.delivered(),
          stop: async () => ({ kind: "nothing-running" }),
          answer: async () => ({
            kind: "not-waiting",
            why: "it never started",
          }),
          recheckBackground: async () => {},
          compact: async () => ({ kind: "gone" }),
          events: async function* (): AsyncIterable<ProgramEvent> {
            await reopens.exits;
            yield { kind: "exited", code: 1 };
            await reopens.closes;
          },
        },
      };
    },
  };
};

const launchesOf = (
  launches: Setup["launches"],
  program: FakeProgram,
  files: Files,
): FakeProgram => {
  if (typeof launches === "object")
    return {
      ...program,
      launch: async (plan, signal) => {
        launches.reached();
        await launches.go;
        return program.launch(plan, signal);
      },
    };
  if (launches === "none") return refusing(program);
  if (launches === "where-held") return inFolders(program, files);
  return launches === "first" ? onceOnly(program) : program;
};

const unnamed = (
  program: FakeProgram,
  silent: (plan: LaunchPlan) => boolean,
): FakeProgram => ({
  ...program,
  launch: async (plan, signal) => {
    const launched = await program.launch(plan, signal);
    if (launched.kind !== "running" || !silent(plan)) return launched;
    const inner = launched.running;
    return {
      kind: "running",
      running: {
        ...inner,
        events: async function* (): AsyncIterable<ProgramEvent> {
          for await (const event of inner.events())
            if (event.kind !== "resumable") yield event;
        },
      },
    };
  },
});

const readsLate = (program: FakeProgram, read: Promise<void>): FakeProgram => ({
  ...program,
  launch: async (plan, signal) => {
    const launched = await program.launch(plan, signal);
    if (launched.kind !== "running" || plan.resume?.kind !== "fork")
      return launched;
    const inner = launched.running;
    return {
      kind: "running",
      running: {
        ...inner,
        events: async function* (): AsyncIterable<ProgramEvent> {
          for await (const event of inner.events()) {
            if (event.kind === "resumable") await read;
            yield event;
          }
        },
      },
    };
  },
});

const IN_A_TURN: readonly ProgramEvent[] = [
  { kind: "compacting" },
  { kind: "context-reset", summary: null },
  { kind: "turn-started" },
  { kind: "turn-ended" },
];

const compactingInATurn = (program: FakeProgram): FakeProgram => ({
  ...program,
  launch: async (plan, signal) => {
    const launched = await program.launch(plan, signal);
    if (launched.kind !== "running") return launched;
    const inner = launched.running;
    const queue: ProgramEvent[] = [];
    const waiters: (() => void)[] = [];
    const ended = { done: false };
    const push = (events: readonly ProgramEvent[]): void => {
      queue.push(...events);
      waiters.splice(0).forEach((woken) => woken());
    };
    void (async () => {
      for await (const event of inner.events()) push([event]);
      ended.done = true;
      push([]);
    })();
    return {
      kind: "running",
      running: {
        ...inner,
        recheckBackground: async () => {},
        compact: async () => {
          push(IN_A_TURN);
          return { kind: "taken" };
        },
        events: async function* (): AsyncIterable<ProgramEvent> {
          while (queue.length > 0 || !ended.done) {
            const next = queue.shift();
            if (next === undefined)
              await new Promise<void>((resolve) => {
                waiters.push(resolve);
              });
            else yield next;
          }
        },
      },
    };
  },
});

const opening = async (
  fake: FakeWorld,
  setup: Setup,
): Promise<{
  readonly opened: OpenedTendies;
  readonly bench: Omit<Bench, "roster">;
}> => {
  const played = fakeProgram("claude-code", setup.name, setup.can, fake.world);
  const named = unnamed(
    setup.compactsInATurn ? compactingInATurn(played) : played,
    (plan) => !setup.names || setup.silent.includes(plan.route.program),
  );
  const reading = Promise.withResolvers<void>();
  const reads =
    setup.forksRead === "when-released"
      ? readsLate(named, reading.promise)
      : named;
  const folders: Files =
    setup.folders === "made"
      ? fake.world.files
      : {
          ...fake.world.files,
          createDirAll: async () => {
            throw new Error("the disk is full");
          },
        };
  const trees = worktrees(
    foldered(setup.repo, fake.world.files),
    folders,
    TREES,
    { bytes: 100_000_000, entries: 1_000_000 },
  );
  if ("kind" in trees) throw new Error(trees.why);
  const program: Program = failsToReopen(
    launchesOf(setup.launches, reads, fake.world.files),
    setup.reopens,
  );
  const runtime = createDaemonRuntime();
  const state = setup.state(await stateWriter(fake.world));
  type Unkept = (record: { readonly [field: string]: Json }) => boolean;
  let unkept: Unkept = () => false;
  type Paused = {
    readonly which: Unkept;
    readonly reached: () => void;
    readonly go: Promise<void>;
  };
  let paused: readonly Paused[] = [];
  const own: typeof state = {
    ...state,
    commit: async (change) => {
      const parts = [...change(state.doc()).values()];
      const held = paused.find((one) =>
        parts.some((part) => isRecord(part) && one.which(part as never)),
      );
      if (held !== undefined) {
        paused = paused.filter((one) => one !== held);
        held.reached();
        await held.go;
      }
      return state.commit((doc) => {
        const parts = change(doc);
        for (const part of parts.values())
          if (isRecord(part) && unkept(part as never))
            throw new Error("the disk is full");
        return parts;
      });
    },
  };
  let gate: (
    key: PartKey,
    value: Json | null,
    was: Json | null,
  ) => string | null = () => null;
  const writer = setup.gated
    ? homeGated(own, (key, value, was) => gate(key, value, was))
    : own;
  let touches = 0;
  const sightings: Sighting[] = [];
  let sight: () => Sighting | null = () => null;
  const touched = () => {
    touches += 1;
    const seen = sight();
    if (seen !== null) sightings.push(seen);
  };
  const life = new AbortController();
  runtime.scope("runs").own(() => life.abort());
  const kept = conversations(
    fake.world,
    "/under/conversations",
    attached(fake.world, "/under/conversations"),
    (tendy) =>
      opened.kind === "opened"
        ? opened.tendies.ready(tendy)
        : Promise.resolve(null),
    {
      reminded: () => true,
      forking: (tendy) =>
        opened.kind === "opened" && opened.tendies.forking(tendy),
      signedOut: () => false,
      paced: () => false,
      waitsFor: (tendy, why) =>
        opened.kind === "opened" ? opened.tendies.waitsFor(tendy, why) : why,
    },
    (tool) => tool,
    life.signal,
    touched,
    async () => "no move in this test",
    (tendy, waiting) =>
      opened.kind === "opened"
        ? opened.tendies.endRun(tendy, waiting)
        : Promise.resolve(),
    (what, error) => {
      throw new Error(`${what}: ${String(error)}`);
    },
    () =>
      routeNamesOf(
        (program) => program,
        () => null,
      ),
    (_name, work) => work(),
  );
  const ran = runs({
    withoutMcp: async () => [],
    project: async (tendy) => {
      setup.lookedFor.push(tendy);
      const taken: ProjectTaken = {
        read: { brings: { kind: "none", at: null }, notUsed: [] },
        use: { kind: "leftOut" },
        missed: () => {},
      };
      if (setup.hasToSay === false) return taken;
      if (setup.hasToSay === "says at once") setup.hasToSay = false;
      return { goesOn: () => taken, project: "acme/shop" };
    },
    world: fake.world,
    adapters: setup.adapters(program),
    here: {
      machine: setup.machine,
      words: (one) => one,
      called: (kind) => ADAPTERS[kind].called,
    },
    entries: () =>
      [setup.name, ...setup.listed].map((name) =>
        fakeEntry({ ...program, name }, setup.machine),
      ),
    spent: () => [],
    scope: runtime.scope("runs"),
    report: () => {},
    under: "/under",
    socket: installUnder("/under").socket,
    helper: { command: "/bun", args: [] },
    judge: noJudge,
    opened: (tendy, _run, running, able, limits, on) => {
      kept.open(tendy, running, able, limits, on);
    },
    fresh: async (tendy, why, folder) => {
      if (setup.handOffs === "unwritable") throw new Error("the disk is full");
      await kept.handOff(tendy, why, folder);
    },
    carry: (tendy) => void kept.of(tendy)?.carry(),
    answer: (tendy) =>
      opened.kind === "opened"
        ? programToolsFor(setup.registry, opened.tendies.roster(), tendy)
        : "none",
    noSignIn: async () => null,
  });
  const choices = models({
    providers: {
      machine: "local",
      families: () => [],
      matches: () => [],
      entries: (_, accounts) => {
        const names = [
          ...new Set([
            ...setup.providerSets.flatMap((l) =>
              l.routes.map((r) => r.program),
            ),
            setup.name,
            ...setup.listed,
          ]),
        ];
        return names.flatMap((name) =>
          providersOn([name])
            .entries(TendyId.spelled("home"), accounts)
            .map((p) => ({
              ...p,
              catalog: ["deep-x", "opus-x", "other-model", "careful"].map(
                (id) => ({
                  ...UNREPORTED,
                  id: ModelId.spelled(id),
                  name: id,
                  preferred: false,
                  efforts: [Effort.spelled("low"), Effort.spelled("high")],
                  defaultEffort: null,
                }),
              ),
            })),
        );
      },
      defaults: () =>
        setup.providerSets.flatMap((l) =>
          l.serves.flatMap((role) => {
            const first = l.routes[0];
            if (!first || (role === REST && !first.model)) return [];
            return [
              {
                role: role === REST ? null : role,
                model: first.model
                  ? modelIdentity(
                      first.program,
                      {
                        ...UNREPORTED,
                        id: first.model,
                        name: first.model,
                        preferred: false,
                        efforts: [
                          Effort.spelled("low"),
                          Effort.spelled("high"),
                        ],
                        defaultEffort: null,
                      },
                      [],
                      providerId("local", { account: first, instance: null }),
                    )
                  : null,
                effort: first.effort,
                lock: {
                  machine: "local",
                  instance: null,
                  account: {
                    program: first.program,
                    credential: first.credential,
                  },
                },
              },
            ];
          }),
        ),
    },
    world: fake.world,
    writer,
    gardenOf: (tendy) => tendy,
    usable: (_garden, name) =>
      setup.faraway.includes(name)
        ? { kind: "elsewhere", why: `the program ${name} is listed for devbox` }
        : { kind: "here" },
    toolsRefusal: (_garden, role, name) =>
      programToolsRefusal(programToolsOf(setup.registry, role), {
        ...program,
        name,
      }),
    fenceOf: (role) => setup.fences.get(role) ?? setup.fence,
    bans: () => setup.banned.map((model) => ({ model, on: EVERYWHERE_BAN })),
    credentials: () => setup.credentials,
    listings: () => [],
    words: {
      here: () => "birchwood",
      role: (role) => `the role ${role}`,
      program: (_garden, program) => program,
    },
  });
  const forgotten: TendyId[] = [];
  const mailed: (readonly [TendyId, string, string])[] = [];
  const proposed: TendyId[] = [];
  const repinned: TendyId[] = [];
  const childEnded: TendyId[] = [];
  const asked: (readonly [TendyId, SettingId])[] = [];
  let changedOutside = 0;
  const changeOutside = (): void => {
    changedOutside += 1;
  };
  const waits = new RevisedMap<
    TendyId,
    { readonly ask: CallId; readonly since: string; readonly program: boolean }
  >([], changeOutside);
  const holds = new RevisedMap<TendyId, Until>([], changeOutside);
  const approving = new Map<TendyId, Approving>();
  const dismissed: TendyId[] = [];
  const left: (readonly [TendyId, string])[] = [];
  const asides: (readonly [TendyId, Stamp, "running" | "ended"])[] = [];
  let farRosters = 0;
  const opened = await openTendies({
    world: fake.world,
    machine: setup.machine,
    repositoriesHeld: async () => ({ kind: "held", held: [String(REMOTE)] }),
    notes: () => NO_NOTE_FACTS,
    zone: () => "UTC",
    writer,
    own,
    registry: () => setup.registry,
    models: choices,
    runs: ran,
    projects: {
      waitsFor: () => (setup.hasToSay ? "acme/shop" : null),
      answered: () => [],
      wentOn: async (tendy) => {
        setup.wentOn.push(tendy);
      },
    },
    conversations: kept,
    forget: async (tendy) => {
      forgotten.push(tendy);
      await setup.forgetting();
      await choices.forget(tendy);
    },
    watchProviders: () => {},
    repinned: (tendy) => {
      repinned.push(tendy);
    },
    childEnded: (starter) => {
      childEnded.push(starter);
    },
    elsewhere: () => {
      farRosters += 1;
      return setup.elsewhere;
    },
    rootElsewhere: () =>
      setup.elsewhere.find((one) => one.parent === null) ?? null,
    backyardsElsewhere: () => setup.backyardsElsewhere,
    endedElsewhere: (tendy) => setup.endedElsewhere.get(tendy) ?? null,
    unanswered: setup.unanswered,
    cards: setup.cards,
    homeGoes: async () => {},
    setAside: async (tendy, by) => {
      if (setup.asides === "cut") throw new Error("the power went out");
      asides.push([tendy, by, ran.live(tendy) === null ? "ended" : "running"]);
    },
    worktrees: trees,
    setting: (garden, id) => {
      asked.push([garden, id]);
      return {
        chosen: setup.chosen.get(`${garden} ${id}`) ?? null,
        default: "",
      };
    },
    starts: (tendy) => setup.starts.get(tendy) ?? [],
    touched,
    touches: () => touches + changedOutside,
    waiting: (tendy) => waits.get(tendy) ?? null,
    held: (tendy) => holds.get(tendy) ?? null,
    approving: (tendy) => approving.get(tendy) ?? null,
    turnOwed: () => false,
    dismissAsks: async (tendy) => {
      dismissed.push(tendy);
      await setup.dismissing();
    },
    leaveAsks: (tendy, why) => {
      left.push([tendy, why]);
      return true;
    },
    stayAsks: (tendy) => {
      left.splice(0, left.length, ...left.filter(([one]) => one !== tendy));
    },
    background: (_what, work) => {
      setup.background(() => {
        const working = work(life.signal);
        runtime.scope("runs").own(() => working.catch(() => undefined));
        return working;
      });
    },
    holds: () => HOLDS_NOTHING,
    holding: holding(
      () => setup.registry,
      (entry) => setup.carried.filter((one) => one.at === entry.id),
    ),
    owes: (role, reach, under) =>
      resultsHeld(
        holding(
          () => setup.registry,
          (entry) => setup.carried.filter((one) => one.at === entry.id),
        ).starting(role, reach, under),
      ).length > 0,
    readings: () => [],
    knownBy: () => () => [],
    keptPrograms: () =>
      [setup.name, ...setup.listed].map((name) => ({
        name,
        kind: program.kind,
        shown: String(name),
      })),
    names: () =>
      routeNamesOf(
        (one) => one,
        () => null,
      ),
    fenced: setup.updating,
    prepareRefusal: setup.prepares,
    proposed: (tendy) => void proposed.push(tendy),
    pointedLines: (_to, pointed) =>
      pointed.map((one) => `${one.tendy} ${one.about.kind}`),
    pacedWords: () => "a free turn",
    mail: async (to, words, key) => {
      mailed.push([to, words, key]);
      return done("mailed", to);
    },
    log: () => undefined,
    report: (what, error) => {
      if (setup.reported === null) throw new Error(`${what}: ${String(error)}`);
      setup.reported.push(
        `${what}: ${error instanceof Error ? error.message : String(error)}`,
      );
    },
  });
  sight = () => {
    if (opened.kind !== "opened") return null;
    const entries = opened.tendies.roster().entries;
    return {
      backyard: entries.find((one) => one.name === BACKYARD_NAME)?.id ?? null,
      gardens: entries.map(
        (one) =>
          [
            one.id,
            one.parent,
            one.snooze.kind === "snoozed" && one.snooze.with === one.id,
          ] as const,
      ),
    };
  };
  const following = new AbortController();
  if (opened.kind === "opened")
    gate = homeWritesGate(opened.tendies, setup.machine);
  const followed =
    opened.kind === "opened"
      ? opened.tendies.follow(following.signal)
      : Promise.resolve();
  const rows = async (tendy: TendyId) =>
    (await kept.pages(tendy).page(null)).rows
      .map((row) => row.row)
      .filter((row) => row.kind !== "turn");
  const stop = async () => {
    following.abort();
    await followed;
    await runtime.dispose();
    await writer.close();
  };
  return {
    opened,
    bench: {
      program: played,
      fake,
      writer,
      ran,
      choices,
      talks: kept,
      forgotten,
      childEnded,
      unkept: (which) => {
        unkept = which;
      },
      paused: (which) => {
        const reached = Promise.withResolvers<void>();
        const go = Promise.withResolvers<void>();
        paused = [
          ...paused,
          { which, reached: reached.resolve, go: go.promise },
        ];
        return { reached: reached.promise, go: () => go.resolve() };
      },
      mailed,
      proposed,
      repinned,
      trees,
      asked,
      waits,
      holds,
      approving,
      dismissed,
      left,
      asides,
      touches: () => touches,
      farRosters: () => farRosters,
      sightings: () => sightings,
      rows,
      stop,
      forkRead: () => reading.resolve(),
    },
  };
};

const rootless = async (fake: FakeWorld, setup: Setup): Promise<Bench> => {
  const { opened, bench: made } = await opening(fake, setup);
  if (opened.kind === "refused") throw new Error(opened.why);
  return { ...made, roster: opened.tendies };
};

const bench = async (fake: FakeWorld, setup: Setup = OPEN): Promise<Bench> => {
  const made = await rootless(fake, setup);
  if (made.roster.root() !== null) return made;
  const started = await made.roster.startHome(setup.machine, PERSON);
  if (started.kind !== "done") throw new Error(JSON.stringify(started));
  return made;
};

const settle = (): Promise<void> =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

type HeldState = { readonly setup: Setup; hold(): () => void };

const heldState = (): HeldState => {
  let held: HeldWriter | null = null;
  return {
    setup: {
      ...OPEN,
      state: (writer) => {
        held = heldWriter(writer);
        return held.writer;
      },
    },
    hold: () => held!.hold(),
  };
};

const named = async (b: Bench, tendy: TendyId): Promise<ResumeToken> => {
  for (
    let tries = 0;
    tries < 200 && b.ran.live(tendy)?.token === null;
    tries += 1
  )
    await settle();
  await settle();
  const token = b.ran.live(tendy)?.token ?? null;
  if (token === null)
    throw new Error(`${tendy}'s program named no conversation`);
  return token;
};

const working = async (roster: Tendies, tendy: TendyId): Promise<void> => {
  while (
    roster.lines().find((one) => one.id === tendy)!.state.kind !== "working"
  )
    await settle();
};

const startedTendy = (answer: Answer): TendyId => {
  const started = startedBy(answer);
  if (started === null) throw new Error(JSON.stringify(answer));
  return started;
};

const builderUnder = async (
  b: Bench,
  parent: TendyId,
  by: Hand = PERSON,
): Promise<TendyId> =>
  startedTendy(
    await b.roster.start(
      {
        name: null,
        role: BUILDER,
        parent,
        brief: "build the shelf",
        machine: "local",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      },
      by,
      null,
    ),
  );

const unbriefedUnder = async (
  b: Bench,
  parent: TendyId,
  by: Hand = PERSON,
): Promise<TendyId> =>
  startedTendy(
    await b.roster.start(
      {
        name: null,
        role: BUILDER,
        parent,
        brief: "",
        machine: "local",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      },
      by,
      null,
    ),
  );

const rested = async (b: Bench, tendy: TendyId): Promise<void> => {
  while (b.roster.state(tendy).kind !== "idle") await settle();
};

const queuedOn = async (
  b: Bench,
  tendy: TendyId,
): Promise<readonly (readonly [string, SayWaits])[]> => {
  const stop = new AbortController();
  const seen: LiveLine[] = [];
  const reading = (async () => {
    for await (const line of followed(b.talks.live(tendy), null, stop.signal))
      seen.push(line);
  })();
  await settle();
  stop.abort();
  await reading;
  const queues = seen.flatMap((line): (readonly QueuedSay[])[] =>
    line.kind === "stand"
      ? [line.queued]
      : line.change.kind === "queued"
        ? [line.change.queued]
        : [],
  );
  return (queues.at(-1) ?? []).map((one) => [one.words, one.waits] as const);
};

const fromTend = (words: string, kind: "mail" | "fyi") => ({
  by: { kind: "tend" as const },
  words,
  kind,
  id: sayOf(words),
  goes: "after" as const,
  files: [],
  pointed: [],
  letter: null,
  pressed: null,
  from: "here" as const,
  seen: null,
});

const parkedOn = (b: Bench, tendy: TendyId, words: string): Promise<void> =>
  b.talks.parks(tendy, [
    {
      id: sayOf("parked"),
      from: { kind: "tend" },
      letter: { words, about: { kind: "nothing" } },
    },
  ]);

const turnsIn = (b: Bench, tendy: TendyId): number =>
  b.roster.roster().entries.find((one) => one.id === tendy)?.turns ?? -1;

const kindOf = (answer: Answer): string =>
  answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind;

const lineView = (b: Bench): readonly (readonly (string | null)[])[] =>
  b.roster
    .lines()
    .map((one) => [one.id, one.name, one.role, one.parent, one.state.kind]);

const nameIn = (b: Bench, tendy: TendyId): string =>
  b.roster.lines().find((one) => one.id === tendy)?.name ??
  String(recordOf(b, tendy).name);

const isPlantName = (name: string | null | undefined): boolean =>
  typeof name === "string" && PLANT_NAMES.includes(name);

const PLANT = `(?:${PLANT_NAMES.join("|")})`;

const upcoming = (fake: FakeWorld): TendyId =>
  TendyId.spelled(
    `t-id-${Number(fake.world.ids.mint().slice("id-".length)) + 1}`,
  );

describe("Home's step on the roster", () => {
  const POD_HOME = TendyId.spelled("t-pods-own-home");

  const atOf = (generation: number) => ({ epoch: 0, by: "", generation });

  test("after its Home moved to devbox, a hello about pod's own Home changes nothing here and is answered none held, nothing seen, and devbox is still answered from what this machine remembers of the Home it let go", async () => {
    const b = await bench(fakeWorld(FAKE_START), OPEN);
    const home = b.roster.root()!;
    await b.roster.homeStep({ kind: "press", to: "devbox" }, null, () => []);
    await b.roster.homeStep(
      {
        kind: "answered",
        to: "devbox",
        asking: "move",
        message: { kind: "take", home, at: atOf(1) },
        reply: { home, said: { kind: "holds", at: atOf(1) } },
      },
      null,
      () => [],
    );
    const fromPod = await b.roster.homeStep(
      {
        kind: "received",
        from: "pod",
        message: {
          kind: "hello",
          home: POD_HOME,
          said: { kind: "holds", at: atOf(5) },
        },
      },
      null,
      () => [],
    );
    const fromDevbox = await b.roster.homeStep(
      {
        kind: "received",
        from: "devbox",
        message: { kind: "hello", home, said: { kind: "holds", at: atOf(1) } },
      },
      null,
      () => [],
    );
    const homes = b.roster.homes();
    await b.stop();
    expect([
      fromPod.kind === "stepped" ? fromPod.stepped.reply : null,
      fromDevbox.kind === "stepped" ? fromDevbox.stepped.reply : null,
      homes,
    ]).toEqual([
      { home: POD_HOME, said: { kind: "none", seen: atOf(0) } },
      { home, said: { kind: "none", seen: atOf(1) } },
      { [home]: { kind: "none", seen: atOf(1) } },
    ]);
  });

  test("a machine that holds Home drops nothing on an answer about another Home, however high, and still holds its own", async () => {
    const b = await bench(fakeWorld(FAKE_START), {
      ...OPEN,
      machine: "devbox" as MachineId,
    });
    const home = b.roster.root()!;
    const stepped = await b.roster.homeStep(
      {
        kind: "answered",
        to: "local",
        asking: "follow",
        message: { kind: "hello", home, said: { kind: "holds", at: atOf(0) } },
        reply: { home: POD_HOME, said: { kind: "none", seen: atOf(5) } },
      },
      null,
      () => [],
    );
    const root = b.roster.root();
    await b.stop();
    expect([
      stepped.kind === "stepped" ? stepped.stepped.effect : null,
      root,
    ]).toEqual(["none", home]);
  });

  test("what a machine remembered of Home before it was kept per Home reads as the Home it holds, and on a machine that holds none it reads as nothing remembered", async () => {
    const held = await bench(fakeWorld(FAKE_START), OPEN);
    const none = await rootless(fakeWorld(FAKE_START), OPEN);
    const old = { seen: 3, mark: { kind: "rests" } };
    for (const one of [held, none])
      await one.writer.commit(
        () => new Map([[partKey(["roster", "home"]), old]]),
      );
    const read = [held.roster.homes(), none.roster.homes()];
    const home = held.roster.root()!;
    await held.stop();
    await none.stop();
    expect(read).toEqual([
      {
        [home]: {
          kind: "holds",
          at: atOf(0),
          seen: atOf(3),
          mark: { kind: "rests" },
        },
      },
      {},
    ]);
  });

  test("a Home outranked by a claim whose conversation could not be set aside still holds Home, with nothing written", async () => {
    const b = await bench(fakeWorld(FAKE_START), { ...OPEN, asides: "cut" });
    const home = b.roster.root()!;
    const before = b.writer.doc().part(partKey(["roster", "home"]));
    const stepped = await b.roster
      .homeStep(
        {
          kind: "received",
          from: "devbox",
          message: {
            kind: "hello",
            home,
            said: {
              kind: "holds",
              at: { epoch: 1, by: "devbox", generation: 0 },
            },
          },
        },
        null,
        () => [],
      )
      .then(
        () => "dropped",
        () => "cut",
      );
    const after = [
      b.roster.root(),
      b.roster.homes()[home]?.kind,
      b.writer.doc().part(partKey(["roster", "home"])),
    ];
    await b.stop();
    expect([stepped, ...after]).toEqual(["cut", home, "holds", before]);
  });

  test("a Home dropped while its turn runs sets aside again once the turn has ended, so what the turn wrote last is kept", async () => {
    const b = await bench(fakeWorld(FAKE_START), OPEN);
    const home = b.roster.root()!;
    b.fake.processes.script("/bun", { kind: "runs" });
    b.program.play([{ kind: "call", tool: "shelf_peek" }]);
    await b.roster.say(
      {
        tendy: home,
        words: "peek at the shelf",
        id: sayOf("peek at the shelf"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await working(b.roster, home);
    await b.roster.homeStep(
      {
        kind: "received",
        from: "devbox",
        message: {
          kind: "hello",
          home,
          said: {
            kind: "holds",
            at: { epoch: 1, by: "devbox", generation: 0 },
          },
        },
      },
      null,
      () => [],
    );
    const asides = b.asides.map(([tendy, , when]) => [tendy, when]);
    await b.stop();
    expect(asides).toEqual([
      [home, "running"],
      [home, "ended"],
    ]);
  });

  test("a Home outranked by a claim sets aside under its own stamp, never the claim's, so whichever claim wins the folder is the one the copy's ask names", async () => {
    const b = await bench(fakeWorld(FAKE_START), OPEN);
    const home = b.roster.root()!;
    const held = b.roster.homes()[home];
    await b.roster.homeStep(
      {
        kind: "received",
        from: "pod",
        message: {
          kind: "hello",
          home,
          said: { kind: "holds", at: { epoch: 1, by: "pod", generation: 0 } },
        },
      },
      null,
      () => [],
    );
    const keyed = b.asides.map(([, by]) => by);
    await b.stop();
    expect(keyed).toEqual(held?.kind === "holds" ? [held.at, held.at] : []);
  });

  test("a take that says it took Home with no payload is refused as unread: nothing is written, and its answer says no generation is held here, so the sender drops nothing", async () => {
    const b = await rootless(fakeWorld(FAKE_START), OPEN);
    const stepped = await b.roster.homeStep(
      {
        kind: "received",
        from: "devbox",
        message: { kind: "take", home: TendyId.spelled("t-home"), at: atOf(1) },
      },
      null,
      () => [],
    );
    const kept = b.writer.doc().part(partKey(["roster", "home"]));
    await b.stop();
    expect<readonly unknown[]>([stepped, kept, b.roster.root()]).toEqual([
      {
        kind: "refused",
        why: "unread",
        reply: { home: "t-home", said: { kind: "none", seen: atOf(0) } },
      },
      null,
      null,
    ]);
  });

  test("a step about a Home that is not the one held here is refused as another, and its answer speaks of none held, never of the generation of the Home this machine runs", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const keys = () => [];
    await b.roster.homeStep({ kind: "press", to: "devbox" }, null, keys);
    await b.roster.homeStep({ kind: "keep" }, null, keys);
    const stepped = await b.roster.homeStep(
      {
        kind: "received",
        from: "devbox",
        message: {
          kind: "take",
          home: TendyId.spelled("t-other"),
          at: atOf(1),
        },
      },
      null,
      keys,
    );
    const held = b.roster.homes()[b.roster.root()!];
    await b.stop();
    expect<readonly unknown[]>([
      stepped,
      held?.kind === "holds" ? held.at.generation : null,
    ]).toEqual([
      {
        kind: "refused",
        why: "another",
        reply: { home: "t-other", said: { kind: "none", seen: atOf(0) } },
      },
      2,
    ]);
  });
});

describe("the roster", () => {
  test("a fresh, rootless roster opens with an empty index and no root; Home started by the person is its own parentless Gardener, kept, and the root", async () => {
    const b = await rootless(fakeWorld(FAKE_START), OPEN);
    const before = [
      b.roster.lines(),
      b.roster.root(),
      b.roster.homeOn(),
      b.writer.doc().part(partKey(["roster", "index"])),
    ];
    const started = await b.roster.startHome("local", PERSON);
    const home = startedTendy(started);
    const own = b.roster
      .lines()
      .filter((one) => one.parent === null)
      .map((one) => [one.id, one.role, one.machine]);
    expect([
      before,
      own,
      b.roster.root(),
      b.roster.homeOn(),
      b.writer.doc().part(partKey(["roster", "index"])),
      recordOf(b, home).startedBy,
    ]).toEqual([
      [[], null, null, { ids: [] }],
      [[home, GARDENER, "local"]],
      home,
      "local",
      { ids: [home] },
      PERSON,
    ]);
    await b.stop();
  });

  test("Home is started once: asked again it is refused naming the machine it runs on, whether that is this machine or one a peer lists", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const again = await b.roster.startHome("local", PERSON);
    const told: RosterEntry[] = [
      {
        id: TendyId.spelled("t-home"),
        name: "home",
        role: GARDENER,
        parent: null,
        machine: "devbox" as MachineId,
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
      },
    ];
    const far = await rootless(fakeWorld(FAKE_START), {
      ...OPEN,
      elsewhere: told,
    });
    const there = await far.roster.startHome("local", PERSON);
    expect([
      refusalOf(again),
      refusalOf(there),
      far.roster.lines(),
      far.roster.homeOn(),
    ]).toEqual([
      ["invalid", homeRunsWords("local")],
      ["invalid", homeRunsThereWords("devbox")],
      [],
      "devbox",
    ]);
    await b.stop();
    await far.stop();
  });

  test("a new Home is refused while a linked machine has not answered, and started once every one has answered with no Home", async () => {
    let waiting: readonly string[] = ["the loft"];
    const b = await rootless(fakeWorld(FAKE_START), {
      ...OPEN,
      unanswered: () => waiting,
    });
    const early = await b.roster.startHome("local", PERSON);
    waiting = [];
    const later = await b.roster.startHome("local", PERSON);
    expect([refusalOf(early)[0], later.kind, b.roster.lines().length]).toEqual([
      "invalid",
      "done",
      1,
    ]);
    await b.stop();
  });

  test("Home is started by the person alone, and only on the machine the start names", async () => {
    const b = await rootless(fakeWorld(FAKE_START), OPEN);
    const byTendy = await b.roster.startHome("local", {
      kind: "tendy",
      tendy: TendyId.spelled("t-other"),
    });
    const byTend = await b.roster.startHome("local", { kind: "tend" });
    const elsewhere = await b.roster.startHome("devbox", PERSON);
    expect([
      refusalOf(byTendy)[0],
      refusalOf(byTend)[0],
      refusalOf(elsewhere)[0],
      b.roster.lines(),
      b.roster.root(),
    ]).toEqual(["denied", "denied", "invalid", [], null]);
    await b.stop();
  });

  test("two starts of Home at once make one root", async () => {
    const b = await rootless(fakeWorld(FAKE_START), OPEN);
    const both = await Promise.all([
      b.roster.startHome("local", PERSON),
      b.roster.startHome("local", PERSON),
    ]);
    expect([both.map((one) => one.kind), b.roster.lines().length]).toEqual([
      ["done", "refused"],
      1,
    ]);
    await b.stop();
  });

  test("a kept record that Home left this machine, written before the machine it went to was kept, lists Home away with no machine named, and a fresh roster lists none", async () => {
    const world = fakeWorld(FAKE_START);
    const first = await rootless(world, OPEN);
    const fresh = first.roster.data().homesAway;
    await first.writer.commit(
      () =>
        new Map<PartKey, Json | null>([
          [
            partKey(["roster", "home"]),
            { homes: [{ home: "t-moss", seen: 4, mark: { kind: "rests" } }] },
          ],
        ]),
    );
    await first.stop();
    const again = await rootless(world, OPEN);
    expect([fresh, again.roster.root(), again.roster.data().homesAway]).toEqual(
      [
        [],
        null,
        [{ home: TendyId.spelled("t-moss"), to: { kind: "unnamed" } }],
      ],
    );
    await again.stop();
  });

  test("a roster opened again on kept state with a root hosts it, and on kept state without one hosts none and makes none", async () => {
    const withRoot = fakeWorld(FAKE_START);
    const first = await bench(withRoot);
    const home = first.roster.root()!;
    await first.stop();
    const again = await rootless(withRoot, OPEN);
    const without = fakeWorld(FAKE_START);
    const bare = await rootless(without, OPEN);
    await bare.stop();
    const bareAgain = await rootless(without, OPEN);
    expect([
      again.roster.root(),
      again.roster.homeOn(),
      bareAgain.roster.root(),
      bareAgain.roster.lines(),
    ]).toEqual([home, "local", null, []]);
    await again.stop();
    await bareAgain.stop();
  });

  test("on a rootless roster, the root is none until a peer lists one, then the parentless Tendy it lists", async () => {
    const told: RosterEntry[] = [];
    const b = await rootless(fakeWorld(FAKE_START), {
      ...OPEN,
      machine: "devbox" as MachineId,
      elsewhere: told,
    });
    const before = [b.roster.lines(), b.roster.data().tendies, b.roster.root()];
    const root: RosterEntry = {
      id: TendyId.spelled("t-home"),
      name: "home",
      role: GARDENER,
      parent: null,
      machine: "local" as MachineId,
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
    };
    told.push({
      ...root,
      id: TendyId.spelled("t-lead"),
      name: "Sorrel",
      role: BUILDER,
      parent: root.id,
    });
    const underUnknown = b.roster.root();
    told.push(root);
    expect([
      before,
      underUnknown,
      b.roster.root(),
      b.writer.doc().part(partKey(["roster", "index"])),
    ]).toEqual([[[], [], null], null, root.id, { ids: [] }]);
    await b.stop();
  });

  test("on a rootless roster, an ended Tendy whose parent no machine lists is not restored, in words; once the root is known it is restored under it", async () => {
    const told: RosterEntry[] = [];
    const devbox = "devbox" as MachineId;
    const b = await rootless(fakeWorld(FAKE_START), {
      ...OPEN,
      machine: devbox,
      elsewhere: told,
    });
    const lead: RosterEntry = {
      id: TendyId.spelled("t-gone"),
      name: "Sorrel",
      role: BUILDER,
      parent: TendyId.spelled("t-home"),
      machine: "local" as MachineId,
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
    };
    told.push(lead);
    const tendy = startedTendy(
      await b.roster.start(
        {
          name: null,
          role: BUILDER,
          parent: lead.id,
          brief: "",
          machine: devbox,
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
    );
    expect(kindOf(await b.roster.end(tendy, PERSON, "done with it"))).toBe(
      "done",
    );
    told.splice(0);
    const unheard = await b.roster.restore(tendy, PERSON);
    const root: RosterEntry = {
      id: TendyId.spelled("t-home"),
      name: "home",
      role: GARDENER,
      parent: null,
      machine: "local" as MachineId,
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
    };
    told.push(root);
    const heard = await b.roster.restore(tendy, PERSON);
    expect([
      refusalOf(unheard),
      kindOf(heard),
      recordOf(b, tendy).parent,
    ]).toEqual([
      [
        "unknown",
        `${nameIn(b, tendy)} grew in a garden this daemon does not hold, and no Home is known to it yet: start Home, or restore it once the machine Home runs on has listed it`,
      ],
      "done",
      root.id,
    ]);
    await b.stop();
  });

  test("a Gardener started inside Home's garden, by the person or by a Tendy there, stands under its starter with the home starter board, as Home's does", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const root = b.roster.root()!;
    const lead = await builderUnder(b, root);
    const byPerson = startedTendy(
      await b.roster.start(
        {
          name: null,
          role: GARDENER,
          parent: root,
          brief: "oversee the shelves",
          machine: "local",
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
    );
    const byLead = startedTendy(
      await b.roster.start(
        {
          name: null,
          role: GARDENER,
          parent: lead,
          brief: "oversee the pantry",
          machine: "local",
          route: null,
          works: { kind: "garden" },
          once: null,
          reads: { kind: "tip" },
          tells: "nobody",
          reach: "all",
        },
        { kind: "tendy", tendy: lead },
        null,
      ),
    );
    const shown = (tendy: TendyId) =>
      b.roster.data().tendies.find((one) => one.id === tendy);
    expect(
      [byPerson, byLead].map((tendy) => [
        shown(tendy)?.role,
        shown(tendy)?.parent,
        shown(tendy)?.board,
      ]),
    ).toEqual([
      [GARDENER, root, startingBoard("home")],
      [GARDENER, lead, startingBoard("home")],
    ]);
    await b.stop();
  });

  test("a Tendy's start that tells its starter keeps that Tendy as the one its result wakes, a start that tells nobody or one the person made keeps none, and the record goes when the Tendy ends", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const root = b.roster.root()!;
    const lead = await builderUnder(b, root);
    const by: Hand = { kind: "tendy", tendy: lead };
    const startBy = async (
      hand: Hand,
      tells: "starter" | "nobody",
    ): Promise<TendyId> =>
      startedTendy(
        await b.roster.start(
          {
            name: null,
            role: BUILDER,
            parent: lead,
            brief: "",
            machine: "local",
            route: null,
            works: { kind: "garden" },
            once: null,
            reads: { kind: "tip" },
            tells,
            reach: "all",
          },
          hand,
          null,
        ),
      );
    const telling = await startBy(by, "starter");
    const silent = await startBy(by, "nobody");
    const byPerson = await startBy(PERSON, "starter");
    const kept = [telling, silent, byPerson].map((tendy) =>
      b.roster.finishing(tendy),
    );
    await b.roster.end(telling, PERSON, "the shelf is built");
    const leadRound = b.roster.finishing(lead);
    expect([kept, b.roster.finishing(telling)]).toEqual([
      [
        {
          starter: lead,
          starterRound: leadRound === "none" ? null : leadRound.round.n,
          round: {
            n: 1,
            state: "open",
            cause: { kind: "start", by: { kind: "tendy", tendy: lead } },
            miss: null,
          },
          told: { kind: "none" },
          sending: [],
          obligations: [],
          settledRounds: [],
          peers: [],
          promised: [],
        },
        "none",
        "none",
      ],
      "none",
    ]);
    await b.stop();
  });

  test("a Tendy started to tell its starter keeps the starter's round it was started in, the next one once the starter's round is over, and a record kept before that reads it as unknown", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const lead = await builderUnder(b, b.roster.root()!);
    const startOne = async (): Promise<TendyId> =>
      startedTendy(
        await b.roster.start(
          {
            name: null,
            role: BUILDER,
            parent: lead,
            brief: "",
            machine: "local",
            route: null,
            works: { kind: "garden" },
            once: null,
            reads: { kind: "tip" },
            tells: "starter",
            reach: "all",
          },
          { kind: "tendy", tendy: lead },
          null,
        ),
      );
    await b.roster.keepFinishing(lead, {
      starter: null,
      starterRound: null,
      round: { n: 3, state: "open", cause: null, miss: null },
      told: { kind: "none" },
      sending: [],
      obligations: [],
      settledRounds: [],
      peers: [],
      promised: [],
    });
    const child = await startOne();
    const kept = b.roster.finishing(child);
    await b.roster.keepFinishing(lead, {
      starter: null,
      starterRound: null,
      round: { n: 3, state: "closed", cause: null, miss: null },
      told: { kind: "none" },
      sending: [],
      obligations: [],
      settledRounds: [],
      peers: [],
      promised: [],
    });
    const afterResult = b.roster.finishing(await startOne());
    await b.roster.keepFinishing(child, {
      starter: lead,
      round: { n: 1, state: "open" },
      told: { kind: "none" },
      promised: [],
    } as unknown as Finishing);
    const keptBefore = b.roster.finishing(child);
    await b.stop();
    expect(
      [kept, afterResult, keptBefore].map((one) =>
        one === "none" ? one : [one.starter, one.starterRound],
      ),
    ).toEqual([
      [lead, 3],
      [lead, 4],
      [lead, null],
    ]);
  });

  test("a Tendy whose started Tendy left its result and works on reads idle, as its owed result is judged, not waiting on that Tendy", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    b.fake.processes.script("/bun", { kind: "runs" });
    const lead = await unbriefedUnder(b, b.roster.root()!);
    const child = startedTendy(
      await b.roster.start(
        {
          name: null,
          role: BUILDER,
          parent: lead,
          brief: "",
          machine: "local",
          route: null,
          works: { kind: "garden" },
          once: null,
          reads: { kind: "tip" },
          tells: "starter",
          reach: "all",
        },
        { kind: "tendy", tendy: lead },
        null,
      ),
    );
    const childName = b.roster.lines().find((one) => one.id === child)!.name;
    b.program.play([{ kind: "call", tool: "shelf_peek" }]);
    await b.roster.say(
      {
        tendy: child,
        words: "peek at the shelf",
        id: sayOf("peek at the shelf"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await working(b.roster, child);
    const owing = b.roster.state(lead);
    const part = b.roster.finishing(child);
    if (part !== "none")
      await b.roster.keepFinishing(child, {
        ...part,
        round: { ...part.round, state: "closed" },
      });
    const left = [b.roster.state(lead), b.roster.state(child).kind];
    b.fake.processes.scriptArgs("/bun", [], ENDS);
    await rested(b, child);
    await b.stop();
    expect([owing, ...left]).toEqual([
      { kind: "waits", forStep: childName },
      { kind: "idle" },
      "working",
    ]);
  });

  test("a Tendy whose round is missed reads stalled with what it owes, to whom, why and since when, taken from its stall, the same state its line, its roster entry and its shown age give, and reads idle again once a new round opens", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const lead = await unbriefedUnder(b, b.roster.root()!);
    const leadName = b.roster.lines().find((one) => one.id === lead)!.name;
    const child = await unbriefedUnder(b, lead, { kind: "tendy", tendy: lead });
    const at = "2026-12-14T09:00:00.000Z";
    const failure = "it went idle again with no result after its reminder";
    await b.roster.keepFinishing(child, {
      starter: lead,
      starterRound: null,
      round: {
        n: 1,
        state: "missed",
        cause: null,
        miss: { at, owes: [], failure, told: true },
      },
      told: { kind: "none" },
      sending: [],
      obligations: [],
      settledRounds: [],
      peers: [],
      promised: [],
    });
    const missed = b.roster.state(child);
    const line = b.roster.lines().find((one) => one.id === child)!.state;
    const entry = b.roster.roster().entries.find((one) => one.id === child)!;
    const shown = b.roster.data().tendies.find((one) => one.id === child)!;
    const starter = b.roster.state(lead);
    await b.roster.keepFinishing(child, {
      starter: lead,
      starterRound: null,
      round: {
        n: 1,
        state: "missed",
        cause: null,
        miss: {
          at,
          owes: ["build.handIn" as never, "build.stop" as never],
          failure,
          told: true,
        },
      },
      told: { kind: "none" },
      sending: [],
      obligations: [],
      settledRounds: [],
      peers: [],
      promised: [],
    });
    const calls = b.roster.state(child);
    await b.roster.keepFinishing(child, {
      starter: lead,
      starterRound: null,
      round: { n: 2, state: "open", cause: null, miss: null },
      told: { kind: "none" },
      sending: [],
      obligations: [],
      settledRounds: [],
      peers: [],
      promised: [],
    });
    const reopened = b.roster.state(child);
    await b.stop();
    const stalled = {
      kind: "missed" as const,
      owes: ITS_RESULT,
      owedTo: leadName,
      failure,
      at,
    };
    expect([
      missed,
      line,
      entry.state,
      shown.state,
      shown.activeAt,
      entry.stall?.at,
    ]).toEqual([stalled, stalled, stalled, stalled, at, at]);
    expect([calls, starter, reopened]).toEqual([
      stalled,
      { kind: "idle" },
      { kind: "idle" },
    ]);
  });

  test("the Tendy of a garden the person snoozed reads waiting for the time the person gave, in the person's words and on its line too, until that time passes; a Tendy inside it reads its own state", async () => {
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake);
    const garden = await unbriefedUnder(b, b.roster.root()!);
    const until = new Date(FAKE_START + 60 * 60_000).toISOString() as At;
    await b.roster.snoozeInto({
      garden,
      until,
      by: PERSON,
      why: "",
      above: [],
      role: GARDENER,
    });
    const inside = await unbriefedUnder(b, garden, {
      kind: "tendy",
      tendy: garden,
    });
    const snoozed = b.roster.state(garden);
    const line = b.roster.lines().find((one) => one.id === garden)!.state;
    const insideState = b.roster.state(inside);
    fake.clock.advance(60 * 60_000);
    const passed = b.roster.state(garden);
    await b.stop();
    const waits = {
      kind: "waits" as const,
      forStep: personsTimeWords(whenWords(until, stampOf(FAKE_START), "UTC")),
    };
    expect([snoozed, line, insideState, passed]).toEqual([
      waits,
      waits,
      { kind: "idle" },
      { kind: "idle" },
    ]);
  });

  test("a Tendy whose end completes has its starter judged again, once it has ended, while it still owed its starter; one nobody started, or one that had finished, tells nobody", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const lead = await unbriefedUnder(b, b.roster.root()!);
    const child = await unbriefedUnder(b, lead, { kind: "tendy", tendy: lead });
    const lone = await unbriefedUnder(b, lead);
    await b.roster.keepFinishing(child, {
      starter: lead,
      starterRound: null,
      round: { n: 1, state: "open", cause: null, miss: null },
      told: { kind: "none" },
      sending: [],
      obligations: [],
      settledRounds: [],
      peers: [],
      promised: [],
    });
    await b.roster.end(child, PERSON, "the shelf is built");
    const told = [...b.childEnded];
    const gone = b.roster.finishing(child);
    await b.roster.end(lone, PERSON, "the lid is fitted");
    const finished = await unbriefedUnder(b, lead, {
      kind: "tendy",
      tendy: lead,
    });
    await b.roster.keepFinishing(finished, {
      starter: lead,
      starterRound: null,
      round: { n: 1, state: "closed", cause: null, miss: null },
      told: { kind: "none" },
      sending: [],
      obligations: [],
      settledRounds: [],
      peers: [],
      promised: [],
    });
    await b.roster.end(finished, PERSON, "the hinge is on");
    await b.stop();
    expect([told, gone, b.childEnded]).toEqual([[lead], "none", [lead]]);
  });

  test("a snoozed garden and a Tendy with a promise wait until their time, and are idle on the roster once it passed", async () => {
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake);
    const garden = await unbriefedUnder(b, b.roster.root()!);
    const lead = await unbriefedUnder(b, b.roster.root()!);
    const until = new Date(FAKE_START + 60 * 60_000).toISOString() as At;
    await b.roster.snoozeInto({
      garden,
      until,
      by: PERSON,
      why: "",
      above: [],
      role: GARDENER,
    });
    await b.roster.keepFinishing(lead, {
      starter: null,
      starterRound: null,
      round: { n: 0, state: "closed", cause: null, miss: null },
      told: { kind: "none" },
      sending: [],
      obligations: [],
      settledRounds: [],
      peers: [],
      promised: [
        {
          toolkit: ToolkitId.spelled("shelf"),
          key: "jam",
          words: personsTimeWords("tomorrow"),
          until,
          excuses: "everything",
        },
      ],
    });
    const restsOf = () =>
      [garden, lead].map((id) => {
        const one = b.roster.roster().entries.find((entry) => entry.id === id)!;
        return [one.id, one.state.kind];
      });
    const snoozed = restsOf();
    fake.clock.advance(60 * 60_000);
    const passed = restsOf();
    await b.stop();
    expect([snoozed, passed]).toEqual([
      [
        [garden, "waits"],
        [lead, "waits"],
      ],
      [
        [garden, "idle"],
        [lead, "idle"],
      ],
    ]);
  });

  test("a promise that runs out with no result owed stops showing within the span of paced rows while another Tendy works in silence", async () => {
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake);
    const lead = await unbriefedUnder(b, b.roster.root()!);
    await b.roster.keepFinishing(lead, {
      starter: null,
      starterRound: null,
      round: { n: 0, state: "closed", cause: null, miss: null },
      told: { kind: "none" },
      sending: [],
      obligations: [],
      settledRounds: [],
      peers: [],
      promised: [
        {
          toolkit: ToolkitId.spelled("shelf"),
          key: "jam",
          words: "the jam",
          until: new Date(FAKE_START + 60_000).toISOString() as At,
          excuses: "everything",
        },
      ],
    });
    const busy = await heldWhileBusy(
      fake.world,
      b.touches,
      () => b.roster.state(lead).kind,
    );
    fake.clock.advance(60_000);
    await busy.works();
    const shown = [busy.held()];
    fake.clock.advance(PACED_ROWS_MS);
    shown.push(busy.held());
    busy.stop();
    await b.stop();
    expect(shown).toEqual(["waits", "idle"]);
  });

  test("a spent limit that frees stops showing within the span of paced rows while another Tendy works in silence", async () => {
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake);
    const lead = await unbriefedUnder(b, b.roster.root()!);
    const account = {
      program: STAND_IN,
      credential: { kind: "own" },
    } as const;
    const spent: ModelRefusal = {
      kind: "spent",
      window: WindowName.spelled("five_hour"),
      resets: new Date(FAKE_START + 60_000).toISOString() as At,
      reason: null,
    };
    await b.choices.mark(account, spent);
    b.choices.refusedOn(lead, account, spent);
    const busy = await heldWhileBusy(fake.world, b.touches, () => {
      const hosted = b.roster.hosting(lead);
      return hosted.kind === "hosting"
        ? (hosted.hosting.limit?.kind ?? null)
        : hosted.kind;
    });
    fake.clock.advance(60_000);
    await busy.works();
    const shown = [busy.held()];
    fake.clock.advance(PACED_ROWS_MS);
    shown.push(busy.held());
    busy.stop();
    await b.stop();
    expect(shown).toEqual(["spent", null]);
  });

  test("a resting Tendy reads waiting on what a toolkit it holds promised it, on its line too; a promise run out or from a toolkit not loaded is not waited on; a stall shows over a promise; idle once nothing is promised", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const lead = await unbriefedUnder(b, b.roster.root()!);
    const child = await unbriefedUnder(b, lead, { kind: "tendy", tendy: lead });
    const open: Finishing = {
      starter: lead,
      starterRound: null,
      round: { n: 1, state: "open", cause: null, miss: null },
      told: { kind: "none" },
      sending: [],
      obligations: [],
      settledRounds: [],
      peers: [],
      promised: [],
    };
    const later = new Date(FAKE_START + 3_600_000).toISOString();
    const earlier = new Date(FAKE_START - 1).toISOString();
    const shelf = ToolkitId.spelled("shelf");
    await b.roster.keepFinishing(child, {
      ...open,
      promised: [
        {
          toolkit: shelf,
          key: "jam",
          words: "its jam",
          until: later,
          excuses: "everything",
        },
        {
          toolkit: shelf,
          key: "lid",
          words: "its lid",
          until: later,
          excuses: "everything",
        },
        {
          toolkit: shelf,
          key: "old",
          words: "its old jar",
          until: earlier,
          excuses: "everything",
        },
        {
          toolkit: ToolkitId.spelled("databases"),
          key: "lease",
          words: "its database",
          until: later,
          excuses: "everything",
        },
      ],
    });
    const promised = b.roster.state(child);
    const line = b.roster.lines().find((one) => one.id === child)!.state;
    const failure = "it went idle again after its reminder";
    await b.roster.keepFinishing(child, {
      ...open,
      round: {
        n: 1,
        state: "missed",
        cause: null,
        miss: { at: earlier, owes: [], failure, told: true },
      },
      promised: [
        {
          toolkit: shelf,
          key: "jam",
          words: "its jam",
          until: later,
          excuses: "everything",
        },
      ],
    });
    const stalled = b.roster.state(child).kind;
    await b.roster.keepFinishing(child, open);
    const kept = b.roster.state(child);
    await b.stop();
    const waits = { kind: "waits" as const, forStep: "its jam and its lid" };
    expect([promised, line, stalled, kept]).toEqual([
      waits,
      waits,
      "missed",
      { kind: "idle" },
    ]);
  });

  test("a resting Tendy whose proposal waits for the person reads as needing them, on its line too, without counting as at work for an update, and idle once it is answered", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const lead = await unbriefedUnder(b, b.roster.root()!);
    const asked: Approving = {
      ask: CallId.spelled("c-proposal"),
      since: "2026-12-24T11:00:00.000Z",
    };
    const before = b.roster.atWork();
    b.approving.set(lead, asked);
    const waiting = b.roster.state(lead);
    const atWork = b.roster.atWork();
    const line = b.roster.lines().find((one) => one.id === lead)!.state;
    b.approving.delete(lead);
    const answered = b.roster.state(lead);
    await b.stop();
    const needs = { kind: "waitingOnYou" as const, ...asked };
    expect([waiting, line, answered, atWork - before]).toEqual([
      needs,
      needs,
      { kind: "idle" },
      0,
    ]);
  });

  test("a Tendy stalled on a round its starter opened names no Tendy once that starter has ended, as no Tendy is told", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const root = b.roster.root()!;
    const lead = await unbriefedUnder(b, root);
    const child = await unbriefedUnder(b, root, { kind: "tendy", tendy: lead });
    const at = "2026-12-14T09:00:00.000Z";
    const failure = "it went idle again with no result after its reminder";
    await b.roster.keepFinishing(child, {
      starter: lead,
      starterRound: null,
      round: {
        n: 1,
        state: "missed",
        cause: null,
        miss: { at, owes: [], failure, told: true },
      },
      told: { kind: "none" },
      sending: [],
      obligations: [],
      settledRounds: [],
      peers: [],
      promised: [],
    });
    await b.roster.end(lead, PERSON, "done with it");
    const state = b.roster.state(child);
    await b.stop();
    expect(state).toEqual({
      kind: "missed",
      owes: ITS_RESULT,
      owedTo: null,
      failure,
      at,
    });
  });

  test("a Tendy stalled on its toolkit's work names its starter only once that starter was told; a stall kept from before it could be told stays the person's", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const lead = await unbriefedUnder(b, b.roster.root()!);
    const leadName = b.roster.lines().find((one) => one.id === lead)!.name;
    const child = await unbriefedUnder(b, lead, { kind: "tendy", tendy: lead });
    const at = "2026-12-14T09:00:00.000Z";
    const failure = "it went idle again after its reminder";
    const stalledTold = (told: boolean) =>
      b.roster.keepFinishing(child, {
        starter: lead,
        starterRound: null,
        round: { n: 0, state: "closed", cause: null, miss: null },
        told: { kind: "none" },
        sending: [],
        obligations: [
          {
            toolkit: "pr" as never,
            key: "pr:acme/shop#7",
            generation: "abc",
            words: "the rebase acme/shop#7 still needs: it conflicts.",
            round: {
              n: 1,
              state: "missed",
              cause: null,
              miss: { at, owes: [], failure, told },
            },
            idle: false,
          },
        ],
        settledRounds: [],
        peers: [],
        promised: [],
      });
    await stalledTold(true);
    const told = b.roster.state(child);
    await stalledTold(false);
    const untold = b.roster.state(child);
    await b.stop();
    expect([
      told.kind === "missed" ? told.owedTo : told,
      untold.kind === "missed" ? untold.owedTo : untold,
    ]).toEqual([leadName, null]);
  });

  test("reading the roster, its lines and the board's data while a Tendy is stalled writes nothing, arms nothing, wakes no Tendy", async () => {
    let commits = 0;
    const setup: Setup = {
      ...OPEN,
      state: (writer) => ({
        ...writer,
        commit: (change) => {
          commits += 1;
          return writer.commit(change);
        },
      }),
    };
    const b = await bench(fakeWorld(FAKE_START), setup);
    const lead = await unbriefedUnder(b, b.roster.root()!);
    const child = await unbriefedUnder(b, lead, { kind: "tendy", tendy: lead });
    await b.roster.keepFinishing(child, {
      starter: lead,
      starterRound: null,
      round: {
        n: 1,
        state: "missed",
        cause: null,
        miss: {
          at: "2026-12-14T09:00:00.000Z",
          owes: [],
          failure: "it went idle again with no result after its reminder",
          told: true,
        },
      },
      told: { kind: "none" },
      sending: [],
      obligations: [],
      settledRounds: [],
      peers: [],
      promised: [],
    });
    await settle();
    const before = {
      commits,
      timers: b.fake.clock.pending(),
      launches: b.program.launches().length,
      deliveries: b.program.deliveries().length,
    };
    const shownOnce = b.roster.data().tendies.length;
    for (let read = 0; read < 10; read += 1) {
      b.roster.roster();
      b.roster.lines();
      b.roster.data();
    }
    await settle();
    const after = {
      commits,
      timers: b.fake.clock.pending(),
      launches: b.program.launches().length,
      deliveries: b.program.deliveries().length,
    };
    await b.stop();
    expect(after).toEqual(before);
    expect(shownOnce).toEqual(3);
  });

  test("a Tendy whose obligation a toolkit holds stalls reads stalled with the words its toolkit gave, up to their first colon and never its key, owed to no Tendy", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const lead = await unbriefedUnder(b, b.roster.root()!);
    const at = "2026-12-14T09:00:00.000Z";
    const failure = "it went idle again after its reminder";
    const closed = { n: 0, state: "closed" as const, cause: null, miss: null };
    const owing = (words: string) =>
      b.roster.keepFinishing(lead, {
        starter: null,
        starterRound: null,
        round: closed,
        told: { kind: "none" },
        sending: [],
        obligations: [
          {
            toolkit: "pr" as never,
            key: "pr:acme/shop#7",
            generation: "abc",
            words,
            round: {
              n: 1,
              state: "missed",
              cause: null,
              miss: { at, owes: [], failure, told: false },
            },
            idle: false,
          },
        ],
        settledRounds: [],
        peers: [],
        promised: [],
      });
    await owing(
      "the fixes acme/shop#7 still needs: CI fails. Read what it owes with `pr.owes` and do it.",
    );
    const state = b.roster.state(lead);
    await owing(`the label ${"x".repeat(80)} still needs`);
    const long = b.roster.state(lead);
    await b.stop();
    expect([state, long.kind === "missed" ? long.owes : long]).toEqual([
      {
        kind: "missed",
        owes: "the fixes acme/shop#7 still needs",
        owedTo: null,
        failure,
        at,
      },
      `the label ${"x".repeat(49)}…`,
    ]);
  });

  test("a Tendy whose turn ended reads waits, not idle, while its program's background work runs or a Tendy it started still owes its result, at work or at rest, and idle once neither is; it runs only while its own background work does", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    b.fake.processes.script("/bun", { kind: "runs" });
    const lead = await unbriefedUnder(b, b.roster.root()!);
    const tell = (words: string): Promise<Answer> =>
      b.roster.say(
        {
          tendy: lead,
          words,
          id: sayOf(words),
          goes: "now",
          files: [],
          pointed: [],
        },
        [],
        "here",
      );
    b.program.play([
      { kind: "tell", event: { kind: "background", work: "running" } },
      { kind: "say", text: "the tests run in the background" },
    ]);
    await tell("run the tests");
    while (b.roster.state(lead).kind !== "waits") await settle();
    const background = [
      b.roster.state(lead),
      b.roster.lines().find((one) => one.id === lead)!.state,
    ];
    const runsInBackground = b.roster.executing(lead);
    b.program.play([
      { kind: "tell", event: { kind: "background", work: "none" } },
      { kind: "say", text: "the tests passed" },
    ]);
    await tell("are the tests done?");
    await rested(b, lead);
    const child = startedTendy(
      await b.roster.start(
        {
          name: null,
          role: BUILDER,
          parent: lead,
          brief: "",
          machine: "local",
          route: null,
          works: { kind: "garden" },
          once: null,
          reads: { kind: "tip" },
          tells: "starter",
          reach: "all",
        },
        { kind: "tendy", tendy: lead },
        null,
      ),
    );
    const childName = b.roster.lines().find((one) => one.id === child)!.name;
    b.program.play([{ kind: "call", tool: "shelf_peek" }]);
    await b.roster.say(
      {
        tendy: child,
        words: "peek at the shelf",
        id: sayOf("peek at the shelf"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await working(b.roster, child);
    const startedOne = b.roster.state(lead);
    const runsWhileChildWorks = b.roster.executing(lead);
    b.fake.processes.scriptArgs("/bun", [], ENDS);
    await rested(b, child);
    const atRest = b.roster.state(lead);
    const part = b.roster.finishing(child);
    if (part !== "none")
      await b.roster.keepFinishing(child, {
        ...part,
        round: { ...part.round, state: "closed" },
      });
    const after = b.roster.state(lead);
    await b.stop();
    expect([...background, startedOne, atRest, after]).toEqual([
      { kind: "waits", forStep: BACKGROUND_WORK },
      { kind: "waits", forStep: BACKGROUND_WORK },
      { kind: "waits", forStep: childName },
      { kind: "waits", forStep: childName },
      { kind: "idle" },
    ]);
    expect([
      runsInBackground,
      runsWhileChildWorks,
      b.roster.executing(lead),
    ]).toEqual([true, false, false]);
  });

  test("holds the Gardener in Home from the start, with Home's board, and no one else", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const data = b.roster.data();
    expect(
      data.tendies.map((tendy) => [tendy.id, tendy.role, tendy.parent]),
    ).toEqual([[b.roster.root()!, GARDENER, null]]);
    expect([
      data.tendies[0]!.board,
      data.roles.some((role) => role.id === GARDENER),
      data.asks,
      data.drawn,
      data.pages,
      data.threads,
    ]).toEqual([startingBoard("home"), true, [], [], [], []]);
    await b.stop();
  });

  test("a Tendy started under Home stands under it wearing its role, with its role's board, and its program is launched once", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    const started = b.roster.data().tendies.find((one) => one.id === tendy)!;
    expect([
      started.parent,
      started.role,
      started.board,
      started.state,
      b.program.launches().length,
      b.touches() > 0,
    ]).toEqual([
      b.roster.root()!,
      BUILDER,
      startingBoard("garden"),
      { kind: "idle" },
      1,
      true,
    ]);
    await b.stop();
  });

  test("a board nobody locked starts from the nearest pair of its garden each time it is shown, a running Tendy's too; a board someone locked is left as it was", async () => {
    const starts = new Map<TendyId, readonly KeptStart[]>();
    const b = await bench(fakeWorld(FAKE_START), { ...OPEN, starts });
    const running = await builderUnder(b, b.roster.root()!);
    const locked = await builderUnder(b, b.roster.root()!);
    const laid = boards({
      writer: b.writer,
      world: b.fake.world,
      root: b.roster.root,
      place: (tendy) => b.roster.boardPlace(tendy),
      catalogue: () => sourcesOnly(CORE_SOURCES),
      touched: () => {},
      forget: forgotten,
      drawnIn,
      proposed: () => {},
    });
    const dropped = await laid.propose(
      { kind: "tendy", tendy: locked },
      { kind: "remove", region: "canvas" },
      PERSON,
    );
    expect([
      dropped.kind,
      await laid.lock({ kind: "tendy", tendy: locked }),
    ]).toEqual(["proposed", { kind: "changed" }]);
    const shown = (tendy: TendyId) =>
      b.roster.data().tendies.find((one) => one.id === tendy)!.board;
    const before = [shown(running), shown(locked)];
    const home: readonly KeptStart[] = [
      {
        role: BUILDER,
        component: ComponentId.spelled("board.home"),
        at: b.roster.root()!,
      },
    ];
    starts.set(running, home);
    starts.set(locked, home);
    const placed = b.roster.boardPlace(running);
    expect([
      before[0],
      shown(running),
      placed.kind === "here" ? placed.starter : placed.kind,
    ]).toEqual([
      startingBoard("garden"),
      startingBoard("home"),
      startingBoard("home"),
    ]);
    expect([
      shown(locked),
      shown(locked).template.regions.map((region) => region.id),
    ]).toEqual([before[1]!, ["asks", "looks", "conversation"]]);
    await b.stop();
  });

  test("a component a toolkit declared is shown by name: two Tendies' kept boards show it, and when its toolkit changes both list its new regions with nothing written to either board", async () => {
    const asksAt = (row: number): Region => ({
      id: `asks-${row}`,
      title: null,
      component: "needs-you",
      source: { name: "garden.asks", params: {} },
    });
    const shelfWith = (small: readonly Region[]) =>
      defineToolkit({
        id: "shelf",
        name: "Shelf",
        needs: "Needs nothing beside it.",
        jobs: [],
        settings: [],
        secrets: [],
        tools: {},
        listens: [],
        words: {},
        publishes: {},
        base: false,
        supervises: null,
        skills: [],
        components: {
          small,
          desk: [{ id: "small", title: null, component: "shelf.small" }],
        },
        results: [],
        ended: async () => {},
      });
    const withShelf = (small: readonly Region[]): Registry => {
      const shelf = shelfWith(small);
      return {
        ...REGISTRY,
        toolkit: (id) => (id === shelf.id ? shelf : REGISTRY.toolkit(id)),
        toolkits: () => [...REGISTRY.toolkits(), shelf],
      };
    };
    const live = { registry: withShelf([asksAt(1)]) };
    const b = await bench(fakeWorld(FAKE_START), {
      ...OPEN,
      get registry() {
        return live.registry;
      },
    });
    const laid = boards({
      writer: b.writer,
      world: b.fake.world,
      root: b.roster.root,
      place: (tendy) => b.roster.boardPlace(tendy),
      catalogue: () => catalogueOf(live.registry, []),
      touched: () => {},
      forget: forgotten,
      drawnIn,
      proposed: () => {},
    });
    const shelved = [
      await builderUnder(b, b.roster.root()!),
      await builderUnder(b, b.roster.root()!),
    ];
    const shows: Region = {
      id: "shelf",
      title: "Shelf",
      component: ComponentId.spelled("shelf.desk"),
    };
    for (const tendy of shelved) {
      expect(
        (
          await laid.propose(
            { kind: "tendy", tendy },
            { kind: "add", region: shows },
            PERSON,
          )
        ).kind,
      ).toBe("proposed");
      expect(await laid.lock({ kind: "tendy", tendy })).toEqual({
        kind: "changed",
      });
    }
    const kept = () =>
      shelved.map((tendy) =>
        JSON.stringify(b.writer.doc().part(partKey(["boards", tendy]))),
      );
    const listedOf = () =>
      shelved
        .map((tendy) =>
          b.roster.data().tendies.find((one) => one.id === tendy)!,
        )
        .map((one) => [
          one.board.template.regions.at(-1),
          one.components,
          one.troubles,
        ]);
    const before = kept();
    const desk = {
      id: ComponentId.spelled("shelf.desk"),
      params: [],
      regions: shelfWith([]).components.desk!.regions,
    };
    expect(listedOf()).toEqual(
      [0, 1].map(() => [
        shows,
        [
          { ...desk, troubles: [] },
          {
            id: ComponentId.spelled("shelf.small"),
            params: [],
            regions: [asksAt(1)],
            troubles: [],
          },
        ],
        [],
      ]),
    );
    live.registry = withShelf([asksAt(1), asksAt(2)]);
    expect(listedOf()).toEqual(
      [0, 1].map(() => [
        shows,
        [
          { ...desk, troubles: [] },
          {
            id: ComponentId.spelled("shelf.small"),
            params: [],
            regions: [asksAt(1), asksAt(2)],
            troubles: [],
          },
        ],
        [],
      ]),
    );
    expect(kept()).toEqual(before);
    const waiting = await builderUnder(b, b.roster.root()!);
    expect(
      (
        await laid.propose(
          { kind: "tendy", tendy: waiting },
          { kind: "add", region: shows },
          PERSON,
        )
      ).kind,
    ).toBe("proposed");
    const listed = b.roster.data().tendies.find((one) => one.id === waiting)!;
    expect([
      listed.board.proposals.length,
      listed.components.map((one) => one.id),
    ]).toEqual([
      1,
      [ComponentId.spelled("shelf.desk"), ComponentId.spelled("shelf.small")],
    ]);
    await b.stop();
  });

  test("a Tendy whose board cannot be read is listed with its board in trouble, saying why, and every other Tendy is listed as it is", async () => {
    const desk = {
      id: "desk",
      title: null,
      component: "canvas",
      source: { name: "garden.canvas", params: {} },
    };
    const defined = defineToolkit({
      id: "broken",
      name: "Broken",
      needs: "Needs nothing beside it.",
      jobs: [],
      settings: [],
      secrets: [],
      tools: {},
      listens: [],
      words: {},
      publishes: {},
      base: false,
      supervises: null,
      skills: [],
      components: { desk: [desk] },
      results: [],
      ended: async () => {},
    });
    const broken = {
      ...defined,
      components: {
        desk: {
          params: [],
          regions: [
            {
              ...desk,
              source: {
                name: "garden.canvas",
                params: { read: (() => "not a value") as never },
              },
            },
          ],
        },
      },
    };
    const registry: Registry = {
      ...REGISTRY,
      toolkit: (id) => (id === broken.id ? broken : REGISTRY.toolkit(id)),
      role: (id) =>
        id === BUILDER
          ? {
              ...REGISTRY.role(BUILDER)!,
              board: ComponentId.spelled("broken.desk"),
            }
          : REGISTRY.role(id),
    };
    const b = await bench(fakeWorld(FAKE_START), { ...OPEN, registry });
    const tendy = await builderUnder(b, b.roster.root()!);
    const listed = b.roster.data().tendies;
    const shown = listed.find((one) => one.id === tendy)!;
    expect([
      listed.map((one) => one.id),
      listed[0]!.board,
      shown.board.template.regions.map((region) => region.id),
      shown.troubles.map((one) => [one.region, one.why.split(":")[0]]),
    ]).toEqual([
      [b.roster.root()!, tendy],
      startingBoard("home"),
      ["board"],
      [["board", `${nameIn(b, tendy)}'s board could not be read`]],
    ]);
    await b.stop();
  });

  test("a role that holds none of its program's own tools starts on a program that can hold none with a plan that says so, and on one that cannot is refused in words naming its role, the program and why, launching nothing and writing nothing", async () => {
    const holdsNone = changed(REGISTRY, BUILDER, (role) => ({
      ...role,
      programTools: "none",
      palette: "role-1",
      offeredFirst: false,
    }));
    const holding = await bench(fakeWorld(FAKE_START), {
      ...OPEN,
      can: { ...STEERS, holdsNone: true },
      registry: holdsNone,
    });
    await builderUnder(holding, holding.roster.root()!);
    const plans = holding.program.launches().map((plan) => plan.programTools);
    await holding.stop();
    const loose = await bench(fakeWorld(FAKE_START), {
      ...OPEN,
      registry: holdsNone,
    });
    const revision = loose.writer.doc().revision;
    const refused = await loose.roster.start(
      {
        name: null,
        role: BUILDER,
        parent: loose.roster.root()!,
        brief: "",
        machine: "local",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      },
      PERSON,
      null,
    );
    const why = refused.kind === "refused" ? refused.refusal.why : "";
    expect([
      plans,
      refused.kind,
      why,
      loose.program.launches().length,
      loose.roster.lines().length,
      loose.writer.doc().revision,
    ]).toEqual([
      ["none"],
      "refused",
      `${STAND_IN} cannot run a Tendy whose role holds none of its program's own tools: not every one of its own tools waits on Tend's gate, and it has no launch that leaves them all out`,
      0,
      1,
      revision,
    ]);
    await loose.stop();
  });

  test("a start runs on the route models resolves for its role, and one models refuses is refused in models' words, launching nothing and writing nothing", async () => {
    const open = await bench(fakeWorld(FAKE_START));
    await builderUnder(open, open.roster.root()!);
    const route = open.program.launches()[0]!.route;
    await open.stop();
    const fenced = await bench(fakeWorld(FAKE_START), {
      ...OPEN,
      fence: { ...ANYTHING, programs: [] },
    });
    const revision = fenced.writer.doc().revision;
    const refused = await fenced.roster.start(
      {
        name: null,
        role: BUILDER,
        parent: fenced.roster.root()!,
        brief: "",
        machine: "local",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      },
      PERSON,
      null,
    );
    expect(route).toEqual({
      program: STAND_IN,
      credential: { kind: "own" },
      model: null,
      effort: null,
    });
    expect([
      refused,
      fenced.program.launches().length,
      fenced.roster.lines().length,
      fenced.writer.doc().revision,
    ]).toEqual([
      {
        kind: "refused",
        refusal: {
          kind: { kind: "denied" },
          why: "Not available to this role.",
        },
      },
      0,
      1,
      revision,
    ]);
    await fenced.stop();
  });

  test("refuses a role no one wrote, a parent not on the roster, and a start that names another machine as the router's fault", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const refusals = await Promise.all([
      b.roster.start(
        {
          name: null,
          role: RoleId.spelled("buildr"),
          parent: b.roster.root()!,
          brief: "",
          machine: "local",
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
      b.roster.start(
        {
          name: null,
          role: BUILDER,
          parent: TendyId.spelled("t-nobody"),
          brief: "",
          machine: "local",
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
      b.roster.start(
        {
          name: null,
          role: BUILDER,
          parent: b.roster.root()!,
          brief: "",
          machine: "devbox",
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
    ]);
    expect(refusals.map(kindOf)).toEqual(["unknown", "unknown", "invalid"]);
    expect(refusalOf(refusals[2]!)).toEqual([
      "invalid",
      "this start names devbox, and it reached local, which starts only the Tendies that run on it: the router sends a start to the machine it names, so this is the router's fault, and nothing was started",
    ]);
    expect([b.roster.lines().length, b.program.launches().length]).toEqual([
      1, 0,
    ]);
    await b.stop();
  });

  test("a daemon on another machine keeps its Tendies there: Home's Tendy and those started stand on that machine, and a start naming the machine you sit at is refused as the router's fault", async () => {
    const devbox = "devbox" as MachineId;
    const b = await bench(fakeWorld(FAKE_START), { ...OPEN, machine: devbox });
    const started = startedTendy(
      await b.roster.start(
        {
          name: null,
          role: BUILDER,
          parent: b.roster.root()!,
          brief: "",
          machine: devbox,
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
    );
    const elsewhere = await b.roster.start(
      {
        name: null,
        role: BUILDER,
        parent: b.roster.root()!,
        brief: "",
        machine: "local",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      },
      PERSON,
      null,
    );
    expect(b.roster.lines().map((one) => [one.id, one.machine])).toEqual([
      [b.roster.root()!, devbox],
      [started, devbox],
    ]);
    expect(kindOf(elsewhere)).toBe("invalid");
    await b.stop();
  });

  test("a Tendy started with limited reach is launched without the tools that reach other Tendies, and keeps its reach under a new parent, after a restart and when restored, while a record kept before reach reads as all", async () => {
    const bell = defineToolkit({
      id: "bell",
      name: "Bell",
      needs: "Needs nothing beside it.",
      jobs: [],
      settings: [],
      secrets: [],
      tools: {
        ring: {
          says: "Rings another Tendy.",
          input: {},
          onlyReads: false,
          reachesTendies: true,
          calledBy: "anyone",
          call: async (): Promise<Answer> => done("rung", true),
        },
        hush: {
          says: "Hushes the bell.",
          input: {},
          onlyReads: false,
          reachesTendies: false,
          calledBy: "anyone",
          call: async (): Promise<Answer> => done("hushed", true),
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
    const ringing: Setup = {
      ...OPEN,
      registry: {
        ...OPEN.registry,
        toolkit: (id) => (id === bell.id ? bell : OPEN.registry.toolkit(id)),
        role: (id) =>
          id === BUILDER
            ? { ...REGISTRY.role(id)!, carries: [bell.id] }
            : REGISTRY.role(id),
      },
    };
    const fake = fakeWorld(FAKE_START);
    const first = await bench(fake, ringing);
    const startWith = async (reach: TendyReach): Promise<TendyId> =>
      startedTendy(
        await first.roster.start(
          {
            name: null,
            role: BUILDER,
            parent: first.roster.root()!,
            brief: "port the folder",
            machine: "local",
            route: null,
            works: { kind: "garden" },
            once: null,
            reads: { kind: "tip" },
            tells: "nobody",
            reach,
          },
          PERSON,
          null,
        ),
      );
    const limited = await startWith("limited");
    const ordinary = await startWith("all");
    const launched = [limited, ordinary].map((tendy) =>
      first.ran
        .live(tendy)!
        .built.tools.filter((call) => call.startsWith("bell.")),
    );
    const moved = kindOf(
      await first.roster.move({ tendy: limited, parent: ordinary }),
    );
    const { reach: _reach, ...before } = recordOf(first, ordinary);
    await first.writer.commit(
      () => new Map([[partKey(["roster", "tendies", ordinary]), before]]),
    );
    await first.stop();
    const again = await bench(fake, ringing);
    const reachOf = (tendy: TendyId): TendyReach | undefined =>
      again.roster.roster().entries.find((one) => one.id === tendy)?.reach;
    const restarted = [reachOf(limited), reachOf(ordinary)];
    await again.roster.end(limited, PERSON, "done with it");
    const restored = kindOf(await again.roster.restore(limited, PERSON));
    await again.roster.limitReach(ordinary);
    await again.stop();
    const third = await bench(fake, ringing);
    const limitedLater = third.roster
      .roster()
      .entries.find((one) => one.id === ordinary)?.reach;
    await third.stop();
    expect([
      launched,
      moved,
      restarted,
      restored,
      reachOf(limited),
      limitedLater,
    ]).toEqual([
      [["bell.hush"], ["bell.ring", "bell.hush"]],
      "done",
      ["limited", "all"],
      "done",
      "limited",
      "limited",
    ]);
  });

  test("a roster entry names the machine its record was started on, not the machine of the daemon that reads it", async () => {
    const fake = fakeWorld(FAKE_START);
    const devbox = "devbox" as MachineId;
    const first = await bench(fake, { ...OPEN, machine: devbox });
    const started = startedTendy(
      await first.roster.start(
        {
          name: null,
          role: BUILDER,
          parent: first.roster.root()!,
          brief: "",
          machine: devbox,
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
    );
    await first.stop();
    const again = await bench(fake);
    expect(
      again.roster.roster().entries.map((entry) => [entry.id, entry.machine]),
    ).toEqual([
      [again.roster.root()!, devbox],
      [started, devbox],
    ]);
    await again.stop();
  });

  test("who may start a Tendy under which parent, judged on the machine that runs it: the person under any live Tendy here or on the other machine, a Tendy in its own garden or beside itself, a supervisor's helper by its tool", async () => {
    const devbox = "devbox" as MachineId;
    const listed = (
      id: string,
      name: string,
      helping: ToolkitId | null,
    ): RosterEntry => ({
      id: TendyId.spelled(id),
      name,
      role: BUILDER,
      parent: TendyId.spelled("t-home"),
      machine: devbox,
      worktree: null,
      state: { kind: "idle" },
      helping,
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
    const far = listed("t-far", "Sorrel", null);
    const farHelper = listed("t-far-helper", "Alder", SAFETY);
    const b = await bench(fakeWorld(FAKE_START), {
      ...OPEN,
      registry: helpedBySafety(REGISTRY),
      elsewhere: [far, farHelper],
    });
    const root = b.roster.root()!;
    const lead = await builderUnder(b, root);
    const beside = await builderUnder(b, far.id);
    const helper = await helperOf(b, root);
    const startAs = (
      by: Hand,
      parent: TendyId,
      role: RoleId = BUILDER,
      helping: ToolkitId | null = null,
      machine = "local",
    ): Promise<Answer> =>
      b.roster.start(
        {
          name: null,
          role,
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
        by,
        helping,
      );
    const asLead: Hand = { kind: "tendy", tendy: lead };
    const asBeside: Hand = { kind: "tendy", tendy: beside };
    const tool: Hand = { kind: "tend" };
    const rows: readonly (readonly [string, Answer])[] = [
      ["the person, a parent here", await startAs(PERSON, lead)],
      [
        "the person, a parent on the other machine",
        await startAs(PERSON, far.id),
      ],
      [
        "the person, a helper here as the parent",
        await startAs(PERSON, helper),
      ],
      [
        "the person, a helper on the other machine as the parent",
        await startAs(PERSON, farHelper.id),
      ],
      [
        "the person, a parent no machine lists",
        await startAs(PERSON, TendyId.spelled("t-nobody")),
      ],
      [
        "the person, a start naming another machine",
        await startAs(PERSON, lead, BUILDER, null, "devbox"),
      ],
      [
        "the person, a Gardener inside Home's garden",
        await startAs(PERSON, root, GARDENER),
      ],
      [
        "the person, a supervisor's helper role",
        await startAs(PERSON, root, REVIEWER),
      ],
      ["a Tendy, in its own garden", await startAs(asLead, lead)],
      ["a Tendy, beside itself here", await startAs(asLead, root)],
      [
        "a Tendy, beside itself under a parent on the other machine",
        await startAs(asBeside, far.id),
      ],
      [
        "a Tendy, under a parent on the other machine it does not stand under",
        await startAs(asLead, far.id),
      ],
      [
        "a helper's tool, a parent here",
        await startAs(tool, lead, REVIEWER, SAFETY),
      ],
      [
        "a helper's tool, a parent on the other machine",
        await startAs(tool, far.id, REVIEWER, SAFETY),
      ],
    ];
    await b.stop();
    const only =
      "on local only a Tendy that stands under it starts one beside itself, or a supervisor's helper starts";
    expect(
      rows.map(([who, answer]) => [
        who,
        ...(answer.kind === "done" ? ["done"] : refusalOf(answer)),
      ]),
    ).toEqual([
      ["the person, a parent here", "done"],
      ["the person, a parent on the other machine", "done"],
      [
        "the person, a helper here as the parent",
        "denied",
        `${nameIn(b, helper)} is a helper of safety-review, and a helper has no Tendies under it: start it in another garden`,
      ],
      [
        "the person, a helper on the other machine as the parent",
        "denied",
        "Alder is a helper of safety-review, and a helper has no Tendies under it: start it in another garden",
      ],
      [
        "the person, a parent no machine lists",
        "unknown",
        "no Tendy t-nobody is on the roster",
      ],
      [
        "the person, a start naming another machine",
        "invalid",
        "this start names devbox, and it reached local, which starts only the Tendies that run on it: the router sends a start to the machine it names, so this is the router's fault, and nothing was started",
      ],
      ["the person, a Gardener inside Home's garden", "done"],
      [
        "the person, a supervisor's helper role",
        "denied",
        helperStartWords(REVIEWER, [SAFETY]),
      ],
      ["a Tendy, in its own garden", "done"],
      ["a Tendy, beside itself here", "done"],
      ["a Tendy, beside itself under a parent on the other machine", "done"],
      [
        "a Tendy, under a parent on the other machine it does not stand under",
        "denied",
        `Sorrel runs on devbox, so a Tendy under it starts on devbox: ${only}`,
      ],
      ["a helper's tool, a parent here", "done"],
      ["a helper's tool, a parent on the other machine", "done"],
    ]);
  });

  test("words said to a Tendy reach its program through its conversation, its transcript holds them once and its line is the agent's last words", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    b.program.play([{ kind: "say", text: "jam is on the shelf" }]);
    const said = await b.roster.say(
      {
        tendy,
        words: "put jam on the shelf",
        id: sayOf("put jam on the shelf"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await settle();
    expect(said).toEqual({ kind: "done", done: { said: tendy } as never });
    expect([
      b.program.deliveries().map((one) => one.text),
      await b.rows(tendy),
    ]).toEqual([
      ["put jam on the shelf"],
      [
        {
          kind: "person",
          words: "put jam on the shelf",
          id: sayOf("put jam on the shelf"),
          files: [],
          pointed: [],
          how: { kind: "typed", from: "here" },
        },
        {
          kind: "agent",
          words: "jam is on the shelf",
          ended: { kind: "whole" },
        },
      ],
    ]);
    expect([
      b.roster.data().tendies.find((one) => one.id === tendy)!.line,
      b.roster.state(tendy),
    ]).toEqual(["jam is on the shelf", { kind: "idle" }]);
    await b.stop();
  });

  test("a Tendy that is idle and holds an open ask that blocks reads waitingOnYou with that ask and when it was raised; while it works it reads working", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    b.fake.processes.script("/bun", { kind: "runs" });
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    const waiting = {
      ask: CallId.spelled("ask-1"),
      since: new Date(FAKE_START).toISOString(),
    };
    const before = b.roster.state(tendy);
    b.waits.set(tendy, { ...waiting, program: false });
    const idle = [
      b.roster.state(tendy),
      b.roster.lines().find((one) => one.id === tendy)!.state,
      b.roster.data().tendies.find((one) => one.id === tendy)!.state,
    ];
    b.program.play([{ kind: "call", tool: "shelf_peek" }]);
    await b.roster.say(
      {
        tendy,
        words: "peek at the shelf",
        id: sayOf("peek at the shelf"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await working(b.roster, tendy);
    const busy = b.roster.state(tendy).kind;
    b.fake.processes.scriptArgs("/bun", [], ENDS);
    while (b.roster.state(tendy).kind === "working") await settle();
    const after = b.roster.state(tendy);
    await b.stop();
    expect([before, ...idle, busy, after]).toEqual([
      { kind: "idle" },
      { kind: "waitingOnYou", ...waiting },
      { kind: "waitingOnYou", ...waiting },
      { kind: "waitingOnYou", ...waiting },
      "working",
      { kind: "waitingOnYou", ...waiting },
    ]);
  });

  test("a Tendy's time in its state is since its turn began while it works, since its turn ended while it rests, and since the ask opened while it waits on the person, whatever its age, and so after a restart", async () => {
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake);
    b.fake.processes.script("/bun", { kind: "runs" });
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    const minutes = (count: number): string =>
      new Date(FAKE_START + count * 60_000).toISOString();
    const activeIn = (bench: Bench): string =>
      bench.roster.data().tendies.find((one) => one.id === tendy)!.activeAt;
    const started = activeIn(b);
    fake.clock.advance(60 * 60_000);
    b.program.play([{ kind: "call", tool: "shelf_peek" }]);
    await b.roster.say(
      {
        tendy,
        words: "peek at the shelf",
        id: sayOf("peek at the shelf"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await working(b.roster, tendy);
    while (activeIn(b) === started) await settle();
    const busy = activeIn(b);
    fake.clock.advance(5 * 60_000);
    b.fake.processes.scriptArgs("/bun", [], ENDS);
    await rested(b, tendy);
    const ended = activeIn(b);
    fake.clock.advance(60_000);
    b.waits.set(tendy, {
      ask: CallId.spelled("ask-1"),
      since: minutes(66),
      program: false,
    });
    const waiting = activeIn(b);
    b.waits.delete(tendy);
    await b.stop();
    const again = await bench(fake);
    const restarted = activeIn(again);
    await again.stop();
    expect([started, busy, ended, waiting, restarted]).toEqual([
      minutes(0),
      minutes(60),
      minutes(65),
      minutes(66),
      minutes(65),
    ]);
  });

  test("a resting record kept before a Tendy's turn said since when reads as resting since the Tendy started", async () => {
    const fake = fakeWorld(FAKE_START);
    const first = await bench(fake);
    const tendy = await builderUnder(first, first.roster.root()!);
    const startedAt = recordOf(first, tendy).startedAt;
    await first.writer.commit(
      () =>
        new Map([
          [
            partKey(["roster", "tendies", tendy]),
            { ...recordOf(first, tendy), turn: { kind: "resting" } } as Json,
          ],
        ]),
    );
    await first.stop();
    fake.clock.advance(60 * 60_000);
    const again = await bench(fake);
    const activeAt =
      again.roster.data().tendies.find((one) => one.id === tendy)?.activeAt ??
      null;
    await again.stop();
    expect(activeAt).toBe(startedAt as string);
  });

  test("a roster of 170 Tendies is built once per change: read again with nothing changed it is the same roster, and a start, a hold or an ask each build it anew with the change in it", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const gardens = await Promise.all(
      Array.from({ length: 17 }, () => unbriefedUnder(b, b.roster.root()!)),
    );
    await Promise.all(
      gardens.flatMap((garden) =>
        Array.from({ length: 9 }, () => unbriefedUnder(b, garden)),
      ),
    );
    const first = b.roster.roster();
    const again = b.roster.roster();
    const started = await unbriefedUnder(b, gardens[0]!);
    const withStart = b.roster.roster();
    b.holds.set(started, { kind: "at", at: "2026-01-05T21:00:00.000Z" });
    const withHold = b.roster.roster();
    b.holds.delete(started);
    b.waits.set(started, {
      ask: CallId.spelled("ask-1"),
      since: new Date(FAKE_START).toISOString(),
      program: false,
    });
    const withAsk = b.roster.roster();
    const stateOf = (roster: Roster): string | undefined =>
      roster.entries.find((one) => one.id === started)?.state.kind;
    await b.stop();
    expect([
      first.entries.length,
      again === first,
      withStart.entries.length,
      stateOf(withHold),
      stateOf(withAsk),
    ]).toEqual([171, true, 172, "held", "waitingOnYou"]);
  });

  test("a Tendy whose every rung is spent reads held with when it is free again, on its line and in the roster; an open ask still reads first, and a working Tendy reads working; a hold, an ask or a turn each keep it from being reminded, and nothing does once all end", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    b.fake.processes.script("/bun", { kind: "runs" });
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    const until: Until = { kind: "at", at: "2026-01-05T21:00:00.000Z" };
    const before = b.roster.state(tendy);
    const executes = [b.roster.executing(tendy)];
    b.holds.set(tendy, until);
    const held = [
      b.roster.state(tendy),
      b.roster.lines().find((one) => one.id === tendy)!.state,
      b.roster.roster().entries.find((one) => one.id === tendy)!.state,
    ];
    executes.push(b.roster.executing(tendy));
    b.waits.set(tendy, {
      ask: CallId.spelled("ask-1"),
      since: new Date(FAKE_START).toISOString(),
      program: false,
    });
    const asked = b.roster.state(tendy).kind;
    b.holds.delete(tendy);
    executes.push(b.roster.executing(tendy));
    b.holds.set(tendy, until);
    b.waits.delete(tendy);
    b.program.play([{ kind: "call", tool: "shelf_peek" }]);
    await b.roster.say(
      {
        tendy,
        words: "peek at the shelf",
        id: sayOf("peek at the shelf"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await working(b.roster, tendy);
    const busy = b.roster.state(tendy).kind;
    executes.push(b.roster.executing(tendy));
    b.fake.processes.scriptArgs("/bun", [], ENDS);
    while (b.roster.state(tendy).kind === "working") await settle();
    b.holds.delete(tendy);
    const after = b.roster.state(tendy);
    executes.push(b.roster.executing(tendy));
    await b.stop();
    expect([before, ...held, asked, busy, after]).toEqual([
      { kind: "idle" },
      { kind: "held", until },
      { kind: "held", until },
      { kind: "held", until },
      "waitingOnYou",
      "working",
      { kind: "idle" },
    ]);
    expect(executes).toEqual([false, true, true, true, false]);
  });

  test("a question its program asks mid-turn makes the Tendy wait on the person while the turn runs, and it works again once the question is gone", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    b.fake.processes.script("/bun", { kind: "runs" });
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    b.program.play([{ kind: "call", tool: "shelf_peek" }]);
    await b.roster.say(
      {
        tendy,
        words: "peek at the shelf",
        id: sayOf("peek at the shelf"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await working(b.roster, tendy);
    const asked = {
      ask: CallId.spelled("ask-2"),
      since: new Date(FAKE_START).toISOString(),
    };
    b.waits.set(tendy, { ...asked, program: true });
    const waitingMidTurn = b.roster.state(tendy);
    b.waits.delete(tendy);
    const workingAgain = b.roster.state(tendy).kind;
    b.fake.processes.scriptArgs("/bun", [], ENDS);
    while (b.roster.state(tendy).kind === "working") await settle();
    await b.stop();
    expect([waitingMidTurn, workingAgain]).toEqual([
      { kind: "waitingOnYou", ...asked },
      "working",
    ]);
  });

  test("words said now first dismiss the questions its program has open; words for after dismiss nothing", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    b.program.play([{ kind: "say", text: "later then" }]);
    await b.roster.say(
      {
        tendy,
        words: "after this",
        id: sayOf("after this"),
        goes: "after",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await settle();
    const afterOnly = [...b.dismissed];
    b.program.play([{ kind: "say", text: "now then" }]);
    await b.roster.say(
      {
        tendy,
        words: "do this now",
        id: sayOf("do this now"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await settle();
    await b.stop();
    expect([afterOnly, b.dismissed]).toEqual([[], [tendy]]);
  });

  const during = async (can: Capabilities) => {
    const b = await bench(fakeWorld(FAKE_START), { ...OPEN, can });
    b.fake.processes.script("/bun", { kind: "runs" });
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    b.program.play([{ kind: "call", tool: "shelf_peek" }]);
    await b.roster.say(
      {
        tendy,
        words: "first",
        id: sayOf("first"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await working(b.roster, tendy);
    const second = await b.roster.say(
      {
        tendy,
        words: "and this",
        id: sayOf("and this"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    b.fake.processes.scriptArgs("/bun", [], ENDS);
    while (b.roster.state(tendy).kind !== "idle") await settle();
    const persons = (await b.rows(tendy)).filter(
      (row) => (row as { kind: string }).kind === "person",
    );
    const modes = b.program.deliveries().map((one) => one.mode);
    await b.stop();
    return { second, modes, persons };
  };

  test("words said while a turn runs are steered in by a program that steers, and show once (R-664)", async () => {
    const { second, modes, persons } = await during(STEERS);
    expect([second.kind, modes]).toEqual(["done", ["prompt", "steer"]]);
    expect(persons).toEqual([
      {
        kind: "person",
        words: "first",
        id: sayOf("first"),
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
      {
        kind: "person",
        words: "and this",
        id: sayOf("and this"),
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
    ]);
  });

  test("words said while a turn runs in a program that cannot take them are answered queued, wait for the turn, and show once", async () => {
    const { second, modes, persons } = await during(NONE);
    expect(second).toEqual({
      kind: "queued",
      condition: {
        waitsFor: expect.stringContaining("turn running now to end"),
        on: { kind: "delivery" },
      },
    });
    expect(modes).toEqual(["prompt", "prompt"]);
    expect(persons).toEqual([
      {
        kind: "person",
        words: "first",
        id: sayOf("first"),
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
      {
        kind: "person",
        words: "and this",
        id: sayOf("and this"),
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
    ]);
  });
});

describe("what a Tendy holds is kept with it", () => {
  const OWN: Setup = OPEN;
  const skillNames = (b: Bench): readonly string[] =>
    (b.program.launches().at(-1)?.skills ?? []).map((one) => one.name);

  const GATED: Setup = { ...OWN, gated: true };
  const PRESS_KEPT: PressKept = {
    pressed: {
      label: "Open",
      tool: "crew.open",
      input: {},
      region: RegionId.spelled("list"),
      drawnBy: { kind: "unknown" },
      at: "2026-11-30T10:00:00.000Z" as At,
    },
    ended: { kind: "ran" },
  };
  const homeKeysOf = (
    b: Bench,
    home: TendyId,
  ): readonly (readonly [string, Json | null])[] =>
    b.writer
      .doc()
      .keys()
      .filter(
        (key) =>
          crossesHome(home, key, b.writer.doc().part(key)) &&
          key !== "roster/home",
      )
      .map((key) => [key, b.writer.doc().part(key)] as const);
  const writesWhileMoving = async (
    b: Bench,
    home: TendyId,
  ): Promise<readonly string[]> => {
    const told = (pending: Promise<unknown>): Promise<string> =>
      pending.then(
        (answer) => JSON.stringify(answer ?? "written"),
        (error: unknown) =>
          error instanceof Error ? error.message : String(error),
      );
    return [await told(b.roster.keepPressed(home, PRESS_KEPT))];
  };
  const moveKeys =
    (b: Bench) =>
    (tendy: TendyId): readonly PartKey[] =>
      b.writer
        .doc()
        .keys()
        .filter((key) => crossesHome(tendy, key, b.writer.doc().part(key)));

  test("while Home moves, the roster's own writes to Home's keys, a press kept, are refused by the one gate in its words; once the move completes nothing of Home is left here", async () => {
    const b = await bench(fakeWorld(FAKE_START), GATED);
    const home = b.roster.root()!;
    await b.roster.keepPressed(home, PRESS_KEPT);
    await b.roster.homeStep({ kind: "press", to: "devbox" }, null, moveKeys(b));
    const refused = await writesWhileMoving(b, home);
    await b.roster.homeStep(
      {
        kind: "answered",
        to: "devbox",
        asking: "move",
        message: {
          kind: "take",
          home,
          at: { epoch: 0, by: "", generation: 1 },
        },
        reply: {
          home,
          said: { kind: "holds", at: { epoch: 0, by: "", generation: 1 } },
        },
      },
      null,
      moveKeys(b),
    );
    const left = homeKeysOf(b, home);
    await b.stop();
    expect(refused).toEqual(
      Array.from(
        { length: 1 },
        () =>
          "Home is moving to devbox, so nothing is written to it here until it has arrived or the move is stopped: try again then.",
      ),
    );
    expect(left).toEqual([]);
  });

  test("while Home moves, the roster's own writes to Home's keys are refused by the one gate; once the move is stopped Home holds here exactly what it held before the move", async () => {
    const b = await bench(fakeWorld(FAKE_START), GATED);
    const home = b.roster.root()!;
    await b.roster.keepPressed(home, PRESS_KEPT);
    const before = homeKeysOf(b, home);
    await b.roster.homeStep({ kind: "press", to: "devbox" }, null, moveKeys(b));
    const refused = await writesWhileMoving(b, home);
    await b.roster.homeStep(
      {
        kind: "answered",
        to: "devbox",
        asking: "stop",
        message: {
          kind: "stop",
          home,
          at: { epoch: 0, by: "", generation: 1 },
        },
        reply: {
          home,
          said: { kind: "none", seen: { epoch: 0, by: "", generation: 1 } },
        },
      },
      null,
      moveKeys(b),
    );
    const after = homeKeysOf(b, home);
    const rests = b.roster.homes()[home]!;
    await b.stop();
    expect(refused).toEqual(
      Array.from(
        { length: 1 },
        () =>
          "Home is moving to devbox, so nothing is written to it here until it has arrived or the move is stopped: try again then.",
      ),
    );
    expect([after, rests.kind === "holds" ? rests.mark.kind : "none"]).toEqual([
      before,
      "rests",
    ]);
  });

  test("a toolkit's own skills are launched with every Tendy whose role carries it, after its role's own", async () => {
    const lamp = defineToolkit({
      id: "lamp",
      name: "Lamp",
      needs: "Needs nothing beside it.",
      jobs: [],
      settings: [],
      secrets: [],
      tools: {
        look: {
          says: "Looks at the lamp.",
          input: {},
          onlyReads: true,
          calledBy: "anyone",
          call: async (): Promise<Answer> => ({
            kind: "done",
            done: { lit: true } as never,
          }),
        },
      },
      listens: [],
      words: {},
      publishes: {},
      base: false,
      supervises: null,
      skills: [
        {
          name: "lighting",
          description: "How the lamp is lit.",
          body: "Look at it first.",
        },
      ],
      components: {},
      results: [],
      ended: async () => {},
    });
    const carrying: Setup = {
      ...OWN,
      registry: {
        ...OWN.registry,
        toolkit: (id) => (id === lamp.id ? lamp : OWN.registry.toolkit(id)),
        role: (id) =>
          id === BUILDER
            ? { ...REGISTRY.role(id)!, carries: [lamp.id] }
            : REGISTRY.role(id),
      },
    };
    const b = await bench(fakeWorld(FAKE_START), carrying);
    const lead = await builderUnder(b, b.roster.root()!);
    await b.roster.start(
      {
        name: null,
        role: BUILDER,
        parent: lead,
        brief: "build the shelf",
        machine: "local",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      },
      { kind: "tendy", tendy: lead },
      null,
    );
    expect(skillNames(b)).toEqual(["building", "lighting"]);
    await b.stop();
  });

  test("a Tendy whose role carries a toolkit that lists results reads owing open from its start and missed once finishing keeps its round missed, with the stall it kept; one that owes nothing reads nothing", async () => {
    const lamp = defineToolkit({
      id: "lamp",
      name: "Lamp",
      needs: "Needs nothing beside it.",
      jobs: [],
      settings: [],
      secrets: [],
      tools: {
        light: {
          says: "Lights the lamp.",
          input: {},
          onlyReads: false,
          calledBy: "anyone",
          call: async (): Promise<Answer> => ({
            kind: "done",
            done: { lit: true } as never,
          }),
        },
      },
      listens: [],
      words: {},
      publishes: {},
      base: false,
      supervises: null,
      skills: [],
      components: {},
      results: ["light"],
      ended: async () => {},
    });
    const owing = (b: Bench, tendy: TendyId) => {
      const entry = b.roster.roster().entries.find((one) => one.id === tendy);
      return [entry?.owing, entry?.stall];
    };
    const plain = await bench(fakeWorld(FAKE_START), OWN);
    const owesNothing = await builderUnder(plain, plain.roster.root()!);
    const unowed = owing(plain, owesNothing);
    await plain.stop();
    const carrying: Setup = {
      ...OWN,
      registry: {
        ...OWN.registry,
        toolkit: (id) => (id === lamp.id ? lamp : OWN.registry.toolkit(id)),
        role: (id) =>
          id === BUILDER
            ? { ...REGISTRY.role(id)!, carries: [lamp.id] }
            : REGISTRY.role(id),
      },
    };
    const b = await bench(fakeWorld(FAKE_START), carrying);
    const builder = await builderUnder(b, b.roster.root()!);
    const atStart = owing(b, builder);
    const kept = b.roster.finishing(builder);
    const miss = {
      at: "2026-01-05T20:00:00.000Z",
      owes: [callName(lamp.id, ToolName.spelled("light"))],
      failure: "it went idle again after its reminder",
      told: false,
    };
    await b.roster.keepFinishing(builder, {
      starter: null,
      starterRound: null,
      round: {
        n: 1,
        state: "missed",
        cause: kept === "none" ? null : kept.round.cause,
        miss,
      },
      told: { kind: "none" },
      sending: [],
      obligations: [],
      settledRounds: [],
      peers: [],
      promised: [],
    });
    const missed = owing(b, builder);
    await b.stop();
    expect([unowed, atStart, missed]).toEqual([
      ["nothing", null],
      ["open", null],
      [
        "missed",
        {
          at: miss.at,
          owes: miss.owes,
          failure: miss.failure,
          cause: { kind: "start", by: PERSON },
          of: null,
        },
      ],
    ]);
  });

  test("a head whose own garden carries a toolkit by its setting is launched again with that toolkit's skills, as it holds its tools", async () => {
    const lamp = defineToolkit({
      id: "lamp",
      name: "Lamp",
      needs: "Needs nothing beside it.",
      jobs: [],
      settings: [],
      secrets: [],
      tools: {
        look: {
          says: "Looks at the lamp.",
          input: {},
          onlyReads: true,
          calledBy: "anyone",
          call: async (): Promise<Answer> => ({
            kind: "done",
            done: { lit: true } as never,
          }),
        },
      },
      listens: [],
      words: {},
      publishes: {},
      base: false,
      supervises: null,
      skills: [
        {
          name: "lighting",
          description: "How the lamp is lit.",
          body: "Look at it first.",
        },
      ],
      components: {},
      results: [],
      ended: async () => {},
    });
    const loaded: Setup = {
      ...OWN,
      registry: {
        ...OWN.registry,
        toolkit: (id) => (id === lamp.id ? lamp : OWN.registry.toolkit(id)),
      },
    };
    const fake = fakeWorld(FAKE_START);
    const first = await bench(fake, loaded);
    const head = await builderUnder(first, first.roster.root()!);
    await named(first, head);
    await first.stop();
    const again = await bench(fake, {
      ...loaded,
      carried: [{ role: BUILDER, toolkit: lamp.id, at: head }],
    });
    again.program.play([{ kind: "say", text: "on it" }]);
    await again.roster.say(
      {
        tendy: head,
        words: "go on",
        id: sayOf("go on"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await settle();
    expect(skillNames(again)).toEqual(["building", "lighting"]);
    await again.stop();
  });

  describe("what a live Tendy holds changes between its turns", () => {
    const lamp = defineToolkit({
      id: "lamp",
      name: "Lamp",
      needs: "Needs nothing beside it.",
      jobs: [],
      settings: [],
      secrets: [],
      tools: {
        look: {
          says: "Looks at the lamp.",
          input: {},
          onlyReads: true,
          calledBy: "anyone",
          call: async (): Promise<Answer> => ({
            kind: "done",
            done: { lit: true } as never,
          }),
        },
      },
      listens: [],
      words: {},
      publishes: {},
      base: false,
      supervises: null,
      skills: [
        {
          name: "lighting",
          description: "How the lamp is lit.",
          body: "Look at it first.",
        },
      ],
      components: {},
      results: [],
      ended: async () => {},
    });
    const withLamp = (registry: Registry): Registry => ({
      ...registry,
      toolkit: (id) => (id === lamp.id ? lamp : registry.toolkit(id)),
    });

    const nextTurn = async (b: Bench, tendy: TendyId): Promise<void> => {
      b.program.play([{ kind: "say", text: "on it" }]);
      await b.roster.say(
        {
          tendy,
          words: "go on",
          id: sayOf("go on"),
          goes: "now",
          files: [],
          pointed: [],
        },
        [],
        "here",
      );
      await idle(b, tendy, 1);
    };

    test("a toolkit its garden adds by its setting reaches its next turn: the program is launched again continuing its conversation, holding the toolkit's tools and skills", async () => {
      const carried: KeptCarry[] = [];
      const b = await bench(fakeWorld(FAKE_START), {
        ...OWN,
        registry: withLamp(OWN.registry),
        carried,
      });
      const head = await builderUnder(b, b.roster.root()!);
      const token = await conversed(b, head);
      const before = b.ran.live(head)!.built.tools;
      carried.push({ role: BUILDER, toolkit: lamp.id, at: head });
      await nextTurn(b, head);
      const plans = b.program.launches();
      const after = b.ran.live(head)!.built.tools;
      await b.stop();
      expect([
        before.includes("lamp.look"),
        after.includes("lamp.look"),
        plans.length,
        plans.at(-1)!.resume,
        skillNames(b),
      ]).toEqual([
        false,
        true,
        2,
        { kind: "continue", token },
        ["building", "lighting"],
      ]);
      expect(
        b.program
          .deliveries()
          .map((one) => one.text)
          .at(-1),
      ).toBe("go on");
    });

    test.each(["before", "after"])(
      "a follow-up queued %s a carry change reaches the next program with the new tools",
      async (order) => {
        const carried: KeptCarry[] = [];
        const b = await bench(fakeWorld(FAKE_START), {
          ...OWN,
          registry: withLamp(OWN.registry),
          carried,
        });
        const tendy = await unbriefedUnder(b, b.roster.root()!);
        b.program.play([{ kind: "pause" }, { kind: "say", text: "working" }]);
        b.program.play([{ kind: "say", text: "on it" }]);
        await b.roster.say(
          {
            tendy,
            words: "start",
            id: sayOf("start"),
            goes: "now",
            files: [],
            pointed: [],
          },
          [],
          "here",
        );
        await working(b.roster, tendy);
        await settle();
        const addLamp = () =>
          carried.push({ role: BUILDER, toolkit: lamp.id, at: tendy });
        if (order === "after") addLamp();
        await b.roster.say(
          {
            tendy,
            words: "next",
            id: sayOf("next"),
            goes: "after",
            files: [],
            pointed: [],
          },
          [],
          "here",
        );
        if (order === "before") addLamp();
        b.program.carryOn();
        for (let n = 0; n < 100 && b.program.deliveries().length < 2; n += 1)
          await settle();
        const tools = b.ran.live(tendy)?.built.tools ?? [];
        await b.stop();
        expect([
          b.program.deliveries().map((one) => one.text),
          b.program.launches().length,
          tools.includes("lamp.look"),
          skillNames(b),
        ]).toEqual([["start", "next"], 2, true, ["building", "lighting"]]);
      },
    );

    test("a retry after a hold picks up the new tools even when nobody spoke to the Tendy", async () => {
      const carried: KeptCarry[] = [];
      const b = await bench(fakeWorld(FAKE_START), {
        ...OWN,
        registry: withLamp(OWN.registry),
        carried,
      });
      b.program.play([{ kind: "refused", refusal: { kind: "overloaded" } }]);
      const tendy = await builderUnder(b, b.roster.root()!);
      await conversed(b, tendy);
      b.holds.set(tendy, { kind: "at", at: "2026-01-05T21:00:00.000Z" });
      carried.push({ role: BUILDER, toolkit: lamp.id, at: tendy });
      b.program.play([{ kind: "say", text: "retry" }]);
      await b.talks.of(tendy)!.again();
      for (let n = 0; n < 100 && b.program.deliveries().length < 2; n += 1)
        await settle();
      const tools = b.ran.live(tendy)?.built.tools ?? [];
      await b.stop();
      expect([
        b.program.deliveries().length,
        tools.includes("lamp.look"),
        skillNames(b),
      ]).toEqual([2, true, ["building", "lighting"]]);
    });

    test("a handoff that meets a tool refresh settles without being sent as ordinary words", async () => {
      const carried: KeptCarry[] = [];
      const b = await bench(fakeWorld(FAKE_START), {
        ...OWN,
        registry: withLamp(OWN.registry),
        carried,
      });
      const tendy = await builderUnder(b, b.roster.root()!);
      await conversed(b, tendy);
      carried.push({ role: BUILDER, toolkit: lamp.id, at: tendy });
      const result = b.talks.of(tendy)!.handOffTurn("write a handoff");
      const outcome = await Promise.race([
        result.then((one) => one.kind),
        settle().then(() => "still waiting"),
      ]);
      await b.stop();
      expect([outcome, b.program.deliveries().length]).toEqual(["unasked", 1]);
    });

    test.each(["all", "none"] as const)(
      "a role change with program tools %s keeps the held retry reachable",
      async (programTools) => {
        const registry = changed(REGISTRY, FIXER, (role) => ({
          ...role,
          programTools,
        }));
        const b = await bench(fakeWorld(FAKE_START), {
          ...OPEN,
          can: { ...NONE, holdsNone: true },
          registry,
        });
        b.program.play([{ kind: "refused", refusal: { kind: "overloaded" } }]);
        const tendy = await builderUnder(b, b.roster.root()!);
        await conversed(b, tendy);
        b.holds.set(tendy, { kind: "at", at: "2026-01-05T21:00:00.000Z" });
        const taken = await b.roster.takeRole(
          { tendy, role: FIXER },
          PERSON,
          CALLER,
        );
        expect([taken.kind, b.ran.live(tendy) !== null]).toEqual([
          "done",
          true,
        ]);
        b.holds.delete(tendy);
        b.program.play([{ kind: "say", text: "fixed" }]);
        await b.talks.of(tendy)!.again();
        for (let n = 0; n < 100 && b.program.deliveries().length < 2; n += 1)
          await settle();
        const run = b.ran.live(tendy);
        await b.stop();
        expect([run?.built.skills, run?.plan.programTools]).toEqual([
          REGISTRY.role(FIXER)!.skills,
          programTools,
        ]);
      },
    );

    test("a retry uses the new role's route even if both roles pick identical tools and skills", async () => {
      const secondary = {
        program: ProgramName.spelled("secondary"),
        credential: { kind: "own" },
        model: null,
        effort: null,
      } as const;
      const builder = REGISTRY.role(BUILDER)!;
      const registry = changed(REGISTRY, FIXER, (role) => ({
        ...role,
        tools: builder.tools,
        skills: builder.skills,
        carries: builder.carries,
      }));
      const b = await bench(fakeWorld(FAKE_START), {
        ...OPEN,
        registry,
        listed: [secondary.program],
        providerSets: [
          SOLO,
          {
            routes: [secondary],
            serves: [FIXER],
          },
        ],
      });
      b.program.play([{ kind: "refused", refusal: { kind: "overloaded" } }]);
      const tendy = await builderUnder(b, b.roster.root()!);
      await conversed(b, tendy);
      b.holds.set(tendy, { kind: "at", at: "2026-01-05T21:00:00.000Z" });
      const taken = await b.roster.takeRole(
        { tendy, role: FIXER },
        PERSON,
        CALLER,
      );
      const actual = b.ran.live(tendy)?.plan.route;
      await b.stop();
      expect([taken.kind, actual]).toEqual(["done", secondary]);
    });

    test("a linked parent's carried toolkit reaches the child's first launch here", async () => {
      const id = TendyId.spelled("t-sorrel");
      const other: RosterEntry = {
        id,
        name: "Sorrel",
        role: BUILDER,
        parent: TendyId.spelled("t-far-home"),
        machine: "devbox" as MachineId,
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
      };
      const carried = [{ role: BUILDER, toolkit: lamp.id, at: id }];
      const b = await bench(fakeWorld(FAKE_START), {
        ...OWN,
        registry: withLamp(OWN.registry),
        carried,
        elsewhere: [other],
      });
      const child = await unbriefedUnder(b, id);
      const tools = b.ran.live(child)!.built.tools;
      await b.stop();
      expect([tools.includes("lamp.look"), skillNames(b)]).toEqual([
        true,
        ["building", "lighting"],
      ]);
    });

    test("a reload that adds a toolkit to its role launches it again at its next turn with that toolkit's tools and skills, and one that changes nothing it holds launches nothing", async () => {
      const code = swappable(withLamp(REGISTRY));
      const b = await bench(fakeWorld(FAKE_START), {
        ...OPEN,
        registry: code.registry,
      });
      const tendy = await unbriefedUnder(b, b.roster.root()!);
      const token = await conversed(b, tendy);
      await b.roster.reloaded();
      const unchanged = [
        b.ran.live(tendy) !== null,
        b.program.launches().length,
      ];
      code.swap(
        changed(withLamp(REGISTRY), BUILDER, (role) => ({
          ...role,
          carries: [lamp.id],
        })),
      );
      await b.roster.reloaded();
      await nextTurn(b, tendy);
      const plans = b.program.launches();
      const tools = b.ran.live(tendy)!.built.tools;
      await b.stop();
      expect([
        unchanged,
        plans.length,
        plans.at(-1)!.resume,
        tools.includes("lamp.look"),
        skillNames(b),
      ]).toEqual([
        [true, 1],
        2,
        { kind: "continue", token },
        true,
        ["building", "lighting"],
      ]);
    });
  });
});

describe("the roster is kept on the state document", () => {
  test("a restart lists the same Tendies under the same ids, names, roles and parents, each idle, with Home's id kept, and a name is never minted twice", async () => {
    const fake = fakeWorld(FAKE_START);
    const first = await bench(fake);
    const builder = await builderUnder(first, first.roster.root()!);
    const child = await builderUnder(first, builder);
    await named(first, child);
    const before = lineView(first);
    const home = first.roster.root()!;
    await first.stop();
    const again = await bench(fake);
    const after = lineView(again);
    const third = await builderUnder(again, again.roster.root()!);
    expect([again.roster.root()!, after.length]).toEqual([home, 3]);
    expect(after).toEqual(before.map((one) => [...one.slice(0, 4), "idle"]));
    const names = [...after.map((one) => one[1]), nameIn(again, third)];
    expect([names.every(isPlantName), new Set(names).size]).toEqual([true, 4]);
    await again.stop();
  });

  test("a Home kept under an old default name, Tendy or home, is called after a restart by the plant word its id draws that no other Tendy holds, and keeps that name across the next one", async () => {
    const renamedFrom = async (old: string): Promise<readonly unknown[]> => {
      const fake = fakeWorld(FAKE_START);
      const first = await bench(fake);
      const home = first.roster.root()!;
      const drawn = nameOf(home, PLANT_NAMES, () => false);
      const other = await builderUnder(first, home);
      await first.stop();
      const idle = await bench(fake);
      await idle.writer.commit(
        () =>
          new Map<never, Json>([
            [
              partKey(["roster", "tendies", home]) as never,
              { ...recordOf(idle, home), name: old },
            ],
            [
              partKey(["roster", "tendies", other]) as never,
              { ...recordOf(idle, other), name: drawn },
            ],
          ]),
      );
      await idle.stop();
      const again = await bench(fake);
      const renamed = [nameIn(again, home), recordOf(again, home).name];
      await again.stop();
      const third = await bench(fake);
      const kept = nameIn(third, home);
      await third.stop();
      const expected = nameOf(home, PLANT_NAMES, (name) => name === drawn);
      const read = new Map([
        [expected, "drawn"],
        [drawn, "the other's"],
      ]);
      return [...renamed, kept, nameIn(third, other)].map(
        (name) => read.get(String(name)) ?? name,
      );
    };
    expect([await renamedFrom("Tendy"), await renamedFrom("home")]).toEqual([
      ["drawn", "drawn", "drawn", "the other's"],
      ["drawn", "drawn", "drawn", "the other's"],
    ]);
  });

  test("a Home the person renamed keeps their name after a restart, and so does a Tendy that is not Home's and is kept as Tendy, a name the person can no longer give", async () => {
    const fake = fakeWorld(FAKE_START);
    const first = await bench(fake);
    const home = first.roster.root()!;
    await first.roster.rename({ tendy: home, name: "Gardener" }, PERSON);
    const other = await builderUnder(first, home);
    const refused = await first.roster.rename(
      { tendy: other, name: "Tendy" },
      PERSON,
    );
    await first.stop();
    const idle = await bench(fake);
    await idle.writer.commit(
      () =>
        new Map<never, Json>([
          [
            partKey(["roster", "tendies", other]) as never,
            { ...recordOf(idle, other), name: "Tendy" },
          ],
        ]),
    );
    await idle.stop();
    const again = await bench(fake);
    const kept = [nameIn(again, home), nameIn(again, other)];
    await again.stop();
    expect([kindOf(refused), ...kept]).toEqual([
      "invalid",
      "Gardener",
      "Tendy",
    ]);
  });

  test("each Tendy is kept in its own part beside an index of ids in arrival order", async () => {
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake);
    const one = await builderUnder(b, b.roster.root()!);
    const two = await builderUnder(b, b.roster.root()!);
    const doc = b.writer.doc();
    const parts = doc.keys().filter((key) => key.startsWith("roster/"));
    expect(parts).toEqual(
      [
        partKey(["roster", "index"]),
        ...[b.roster.root()!, one, two]
          .map((id) => partKey(["roster", "tendies", id]))
          .sort(),
      ].sort(),
    );
    expect(doc.part(partKey(["roster", "index"]))).toEqual({
      ids: [b.roster.root()!, one, two],
    });
    await b.stop();
  });

  test("a Tendy kept with a role-and-number name keeps that name after a restart, and the next is named by a plant word", async () => {
    const fake = fakeWorld(FAKE_START);
    const first = await bench(fake);
    const old = await builderUnder(first, first.roster.root()!);
    await named(first, old);
    await first.writer.commit(
      () =>
        new Map<never, Json>([
          [
            partKey(["roster", "index"]) as never,
            { ids: [first.roster.root()!, old] },
          ],
          [
            partKey(["roster", "tendies", old]) as never,
            { ...recordOf(first, old), name: "builder 3" },
          ],
        ]),
    );
    await first.stop();
    const again = await bench(fake);
    const minted = await builderUnder(again, again.roster.root()!);
    expect([
      again.roster
        .lines()
        .map((one) => one.name)
        .slice(0, 2),
      isPlantName(nameIn(again, minted)),
    ]).toEqual([[nameIn(again, again.roster.root()!), "builder 3"], true]);
    await again.stop();
  });

  test("a document whose index names a Tendy with no record, or holds a record the index does not name, is refused naming the id", async () => {
    const missing = fakeWorld(FAKE_START);
    const writer = await stateWriter(missing.world);
    await writer.commit(
      () =>
        new Map<never, Json>([
          [partKey(["roster", "index"]) as never, { ids: ["t-lost"] }],
        ]),
    );
    await writer.close();
    const lost = await opening(missing, OPEN);
    await lost.bench.stop();

    const stray = fakeWorld(FAKE_START);
    const first = await bench(stray);
    const home = first.roster.root()!;
    await first.writer.commit(
      () =>
        new Map<never, Json>([
          [
            partKey(["roster", "tendies", "t-stray"]) as never,
            {
              kind: "ended",
              id: "t-stray",
              name: "builder 9",
              role: "builder",
              parent: home,
              startedAt: "2026-11-14T09:00:00.000Z",
              endedAt: "2026-11-14T09:00:00.000Z",
              endedBy: { kind: "person" },
              worktree: null,
              life: { kind: "lost" },
              result: null,
              proposedName: null,
            },
          ],
        ]),
    );
    await first.stop();
    const strayed = await opening(stray, OPEN);
    await strayed.bench.stop();

    expect([lost.opened.kind, strayed.opened.kind]).toEqual([
      "refused",
      "refused",
    ]);
    expect(lost.opened.kind === "refused" && lost.opened.why).toContain(
      "t-lost",
    );
    expect(strayed.opened.kind === "refused" && strayed.opened.why).toContain(
      "t-stray",
    );
  });

  test("a record in a shape Tend no longer writes is refused naming the Tendy and the field, never converted", async () => {
    const shapes = [
      (record: { readonly [field: string]: Json }): Json => ({
        ...record,
        conversation: "tok-1",
      }),
      (record: { readonly [field: string]: Json }): Json =>
        Object.fromEntries(
          Object.entries(record).filter(([field]) => field !== "helping"),
        ),
      (record: { readonly [field: string]: Json }): Json => ({
        ...record,
        supervisors: ["fixer"],
      }),
      (record: { readonly [field: string]: Json }): Json => ({
        ...record,
        result: {
          outcome: "done",
          words: "Shelf built.",
          at: "2026-01-05T09:00:00.000Z",
        },
      }),
      (record: { readonly [field: string]: Json }): Json =>
        Object.fromEntries(
          Object.entries(record).filter(([field]) => field !== "turns"),
        ),
    ];
    const whys: string[] = [];
    for (const shape of shapes) {
      const fake = fakeWorld(FAKE_START);
      const first = await bench(fake);
      const tendy = await builderUnder(first, first.roster.root()!);
      const old = shape(recordOf(first, tendy));
      await first.stop();
      const writer = await stateWriter(fake.world);
      await writer.commit(
        () =>
          new Map<never, Json>([
            [partKey(["roster", "tendies", tendy]) as never, old],
          ]),
      );
      await writer.close();
      const again = await opening(fake, OPEN);
      await again.bench.stop();
      whys.push(again.opened.kind === "refused" ? again.opened.why : "opened");
      expect(again.opened.kind === "refused" && again.opened.why).toContain(
        `the record of the Tendy ${tendy}`,
      );
    }
    expect(
      whys.map((why) =>
        [
          "conversation",
          "helping",
          "supervisors",
          `result is missing "id"`,
          `missing "turns"`,
        ].filter((field) => why.includes(field)),
      ),
    ).toEqual([
      ["conversation"],
      ["helping"],
      ["supervisors"],
      [`result is missing "id"`],
      [`missing "turns"`],
    ]);
  });
});

describe("words relaunch a Tendy with no live run", () => {
  test("a checkout stays put until the released program has actually exited", async () => {
    const fake = fakeWorld(FAKE_START);
    fake.processes.script("/worker", { kind: "runs" });
    const b = await bench(fake, {
      ...OPEN,
      adapters: (program) => {
        const adapters = fakeAdapters(() => program);
        const adapter = adapters["claude-code"];
        return {
          ...adapters,
          "claude-code": {
            ...adapter,
            make: ({ world }) => ({
              ...program,
              launch: async (plan, signal) => {
                const started = await world.processes.pipe(
                  command("/worker", [], plan.cwd),
                );
                if (started.kind !== "started") throw new Error(started.kind);
                return program.launch(plan, signal);
              },
            }),
          },
        };
      },
    });
    const id = await builderUnder(b, b.roster.root()!);
    await named(b, id);
    await rested(b, id);
    const worker = await fake.processes.piped();
    const move = () =>
      b.roster.betweenTurns(id, "now on tea", async () => done("on", "tea"));
    const before = await move();
    expect(b.ran.live(id)).toBeNull();
    fake.processes.end(worker.group, { kind: "code", code: 0 });
    await settle();
    const after = await move();
    await b.stop();
    expect([kindOf(before), kindOf(after)]).toEqual(["denied", "done"]);
  });

  test("a card changes the checkout only with the program released, and the next message resumes it on the new branch", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const id = await builderUnder(b, b.roster.root()!);
    const token = await named(b, id);
    await rested(b, id);
    const started = Promise.withResolvers<void>();
    const finish = Promise.withResolvers<void>();
    const moved = b.roster.betweenTurns(id, "now on tea", async () => {
      started.resolve();
      await finish.promise;
      return done("on", "tea");
    });
    await Promise.race([started.promise, moved]);
    expect(b.ran.live(id)).toBeNull();
    b.program.play([{ kind: "say", text: "finished" }]);
    const next = b.roster.say(
      {
        tendy: id,
        words: "continue",
        id: sayOf("continue"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await settle();
    expect(b.ran.live(id)).toBeNull();
    finish.resolve();
    expect(await moved).toEqual(done("on", "tea"));
    await next;
    expect(b.program.launches().at(-1)?.resume).toEqual({
      kind: "continue",
      token,
    });
    expect(b.program.deliveries().at(-1)?.text).toBe("now on tea\n\ncontinue");
    await b.stop();
  });

  test("a Tendy whose background work runs is not released, and a Tendy waiting only on a Tendy it started is released and still reads waits", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    b.fake.processes.script("/bun", { kind: "runs" });
    const lead = await unbriefedUnder(b, b.roster.root()!);
    const tell = (words: string): Promise<Answer> =>
      b.roster.say(
        {
          tendy: lead,
          words,
          id: sayOf(words),
          goes: "now",
          files: [],
          pointed: [],
        },
        [],
        "here",
      );
    b.program.play([
      { kind: "tell", event: { kind: "background", work: "running" } },
      { kind: "say", text: "the tests run in the background" },
    ]);
    await tell("run the tests");
    while (b.roster.state(lead).kind !== "waits") await settle();
    await b.roster.release(lead);
    const withBackground = b.ran.live(lead) !== null;
    b.program.play([
      { kind: "tell", event: { kind: "background", work: "none" } },
      { kind: "say", text: "the tests passed" },
    ]);
    await tell("are the tests done?");
    await rested(b, lead);
    const child = startedTendy(
      await b.roster.start(
        {
          name: null,
          role: BUILDER,
          parent: lead,
          brief: "",
          machine: "local",
          route: null,
          works: { kind: "garden" },
          once: null,
          reads: { kind: "tip" },
          tells: "starter",
          reach: "all",
        },
        { kind: "tendy", tendy: lead },
        null,
      ),
    );
    const childName = b.roster.lines().find((one) => one.id === child)!.name;
    b.program.play([{ kind: "call", tool: "shelf_peek" }]);
    await b.roster.say(
      {
        tendy: child,
        words: "peek at the shelf",
        id: sayOf("peek at the shelf"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await working(b.roster, child);
    await b.roster.release(lead);
    await settle();
    const released = [b.ran.live(lead), b.roster.state(lead)];
    b.fake.processes.scriptArgs("/bun", [], ENDS);
    await rested(b, child);
    await b.stop();
    expect([withBackground, ...released]).toEqual([
      true,
      null,
      { kind: "waits", forStep: childName },
    ]);
  });

  test("a released Tendy's program is stopped and its record kept; its next words launch it again continuing its conversation; a Tendy that is not settled is not released", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await builderUnder(b, b.roster.root()!);
    const token = await named(b, tendy);
    b.waits.set(tendy, {
      ask: CallId.spelled("ask-1"),
      since: new Date(FAKE_START).toISOString(),
      program: false,
    });
    await b.roster.release(tendy);
    const asked = b.ran.live(tendy) !== null;
    b.waits.delete(tendy);
    await b.roster.release(tendy);
    await settle();
    const released = [b.ran.live(tendy), b.roster.state(tendy)];
    b.program.play([{ kind: "say", text: "back again" }]);
    await b.roster.say(
      {
        tendy,
        words: "still there?",
        id: sayOf("still there?"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await settle();
    expect([
      asked,
      ...released,
      b.program.launches().map((plan) => plan.resume),
    ]).toEqual([
      true,
      null,
      { kind: "idle" },
      [null, { kind: "continue", token }],
    ]);
    expect((await b.rows(tendy)).at(-1)).toEqual({
      kind: "agent",
      words: "back again",
      ended: { kind: "whole" },
    });
    await b.stop();
  });

  test("a Tendy whose run ended is launched again resuming the conversation its program named, on its route, carrying its brief and skills, then hears the words", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await builderUnder(b, b.roster.root()!);
    const token = await named(b, tendy);
    b.program.play([{ kind: "exit", code: 0 }]);
    await b.roster.say(
      {
        tendy,
        words: "go",
        id: sayOf("go"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    while (b.ran.live(tendy) !== null) await settle();
    b.program.play([{ kind: "say", text: "back again" }]);
    const said = await b.roster.say(
      {
        tendy,
        words: "still there?",
        id: sayOf("still there?"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await settle();
    const [firstPlan, again] = b.program.launches();
    expect([
      said.kind,
      b.program.launches().length,
      again!.resume,
      again!.route,
      again!.skills,
      again!.guidance.items.at(-1),
    ]).toEqual([
      "done",
      2,
      { kind: "continue", token },
      firstPlan!.route,
      firstPlan!.skills,
      "Your brief: build the shelf",
    ]);
    expect((await b.rows(tendy)).at(-1)).toEqual({
      kind: "agent",
      words: "back again",
      ended: { kind: "whole" },
    });
    await b.stop();
  });

  test("after a restart, many sayings at once launch the Tendy once, resuming the kept conversation", async () => {
    const fake = fakeWorld(FAKE_START);
    const first = await bench(fake);
    const tendy = await builderUnder(first, first.roster.root()!);
    const token = await named(first, tendy);
    await first.stop();
    const again = await bench(fake);
    const said = await Promise.all([
      again.roster.say(
        {
          tendy,
          words: "one",
          id: sayOf("one"),
          goes: "now",
          files: [],
          pointed: [],
        },
        [],
        "here",
      ),
      again.roster.say(
        {
          tendy,
          words: "two",
          id: sayOf("two"),
          goes: "now",
          files: [],
          pointed: [],
        },
        [],
        "here",
      ),
      again.roster.say(
        {
          tendy,
          words: "three",
          id: sayOf("three"),
          goes: "now",
          files: [],
          pointed: [],
        },
        [],
        "here",
      ),
    ]);
    expect([
      said.every((one) => one.kind !== "refused"),
      again.program.launches().map((plan) => plan.resume),
    ]).toEqual([true, [{ kind: "continue", token }]]);
    await again.stop();
  });

  test("after a restart, the kept conversation is launched under the name Tend's server had when the conversation began", async () => {
    const fake = fakeWorld(FAKE_START);
    const first = await bench(fake);
    const tendy = await builderUnder(first, first.roster.root()!);
    await named(first, tendy);
    const began = first.ran.live(tendy)!.plan.server;
    await first.stop();
    const again = await bench(fake);
    await again.roster.say(
      {
        tendy,
        words: "go on",
        id: sayOf("go on"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    expect(again.program.launches().map((plan) => plan.server)).toEqual([
      began,
    ]);
    await again.stop();
  });

  test("after a restart, a conversation kept before Tend kept its server's name is resumed under a newly drawn one", async () => {
    const fake = fakeWorld(FAKE_START);
    const first = await bench(fake);
    const tendy = await builderUnder(first, first.roster.root()!);
    const token = await named(first, tendy);
    const began = first.ran.live(tendy)!.plan.server;
    await first.writer.commit(
      () =>
        new Map([
          [
            partKey(["roster", "tendies", tendy]),
            {
              ...recordOf(first, tendy),
              conversation: { token, program: "stand-in" },
            } as Json,
          ],
        ]),
    );
    await first.stop();
    const again = await bench(fake);
    await again.roster.say(
      {
        tendy,
        words: "go on",
        id: sayOf("go on"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    const plan = again.program.launches()[0]!;
    expect([
      plan.resume,
      plan.server === began,
      /^tend_[0-9a-f]{16}$/.test(plan.server),
    ]).toEqual([{ kind: "continue", token }, false, true]);
    await again.stop();
  });

  test("words said as the reopened conversation's program is seen to end before its first turn go to the new conversation Tend starts, and are answered there", async () => {
    const fake = fakeWorld(FAKE_START);
    const first = await bench(fake);
    const tendy = await builderUnder(first, first.roster.root()!);
    await named(first, tendy);
    await first.stop();
    const exits = Promise.withResolvers<void>();
    const closes = Promise.withResolvers<void>();
    const ran: { current: Runs | null } = { current: null };
    const dismissing = async (): Promise<void> => {
      exits.resolve();
      for (
        let turn = 0;
        turn < 50 && ran.current?.launching(tendy) === null;
        turn += 1
      )
        await settle();
    };
    const again = await bench(fake, {
      ...OPEN,
      reopens: {
        exits: exits.promise,
        closes: closes.promise,
        delivered: async () => ({ kind: "taken" }),
      },
      dismissing,
    });
    ran.current = again.ran;
    again.program.play([{ kind: "say", text: "on it" }]);
    const saying = again.roster.say(
      {
        tendy,
        words: "go on",
        id: sayOf("go on"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    while (again.dismissed.length === 0) await settle();
    await settle();
    closes.resolve();
    const said = await saying;
    const answered = {
      kind: "agent",
      words: "on it",
      ended: { kind: "whole" },
    };
    for (
      let turn = 0;
      turn < 50 && !Bun.deepEquals((await again.rows(tendy)).at(-1), answered);
      turn += 1
    )
      await settle();
    expect([
      said.kind,
      again.program.launches().map((plan) => plan.resume),
      again.program.deliveries().at(-1)?.text.endsWith("go on"),
      (await again.rows(tendy)).at(-1),
    ]).toEqual(["done", [null], true, answered]);
    await again.stop();
  });

  test("words the reopened conversation's program answers gone before Tend has seen it end go to the new conversation Tend starts, and are answered there", async () => {
    const fake = fakeWorld(FAKE_START);
    const first = await bench(fake);
    const tendy = await builderUnder(first, first.roster.root()!);
    await named(first, tendy);
    await first.stop();
    const exits = Promise.withResolvers<void>();
    const delivered = async (): Promise<Delivered> => {
      void settle().then(() => exits.resolve());
      return { kind: "gone", beforeSend: true };
    };
    const again = await bench(fake, {
      ...OPEN,
      reopens: { exits: exits.promise, closes: exits.promise, delivered },
    });
    again.program.play([{ kind: "say", text: "on it" }]);
    const said = await again.roster.say(
      {
        tendy,
        words: "go on",
        id: sayOf("go on"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    const answered = {
      kind: "agent",
      words: "on it",
      ended: { kind: "whole" },
    };
    for (
      let turn = 0;
      turn < 50 && !Bun.deepEquals((await again.rows(tendy)).at(-1), answered);
      turn += 1
    )
      await settle();
    expect([
      said.kind,
      again.program.launches().map((plan) => plan.resume),
      again.program.deliveries().at(-1)?.text.endsWith("go on"),
      (await again.rows(tendy)).at(-1),
    ]).toEqual(["done", [null], true, answered]);
    await again.stop();
  });

  test("a relaunch that is refused answers the saying refused with why, and leaves the record as it was", async () => {
    const fake = fakeWorld(FAKE_START);
    const first = await bench(fake);
    const tendy = await builderUnder(first, first.roster.root()!);
    await named(first, tendy);
    await first.stop();
    const other = await bench(fake, {
      ...OPEN,
      name: ProgramName.spelled("pi"),
    });
    const before = other.writer.doc().revision;
    const said = await other.roster.say(
      {
        tendy,
        words: "go",
        id: sayOf("go"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    const revision = other.writer.doc().revision;
    await other.stop();
    const again = await bench(fake);
    const name = nameIn(again, tendy);
    expect([said, revision]).toEqual([
      {
        kind: "refused",
        refusal: {
          kind: { kind: "unreachable" },
          why: `${name} could not be launched again: the program stand-in is not listed: list it under Programs in the garden's settings`,
        },
      },
      before,
    ]);
    expect([isPlantName(name), lineView(again).at(-1)]).toEqual([
      true,
      [tendy, name, BUILDER, again.roster.root()!, "idle"],
    ]);
    await again.stop();
  });

  test("a Tendy whose program never named a conversation is launched fresh with its brief", async () => {
    const fake = fakeWorld(FAKE_START);
    const first = await bench(fake, { ...OPEN, names: false });
    const tendy = await builderUnder(first, first.roster.root()!);
    await settle();
    await first.stop();
    const again = await bench(fake);
    await again.roster.say(
      {
        tendy,
        words: "go",
        id: sayOf("go"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    const plan = again.program.launches()[0]!;
    expect([plan.resume, plan.guidance.items.at(-1)]).toEqual([
      null,
      "Your brief: build the shelf",
    ]);
    await again.stop();
  });
});

describe("waking a Tendy with no run", () => {
  test("after a restart, many wakes at once launch it once, resuming its kept conversation, and a Tendy with a run is awake already", async () => {
    const fake = fakeWorld(FAKE_START);
    const first = await bench(fake);
    const tendy = await builderUnder(first, first.roster.root()!);
    const token = await named(first, tendy);
    await first.stop();
    const again = await bench(fake);
    const woken = await Promise.all([
      again.roster.wake(tendy),
      again.roster.wake(tendy),
      again.roster.wake(tendy),
    ]);
    const later = await again.roster.wake(tendy);
    expect([
      woken,
      later,
      again.program.launches().map((plan) => plan.resume),
      again.program.deliveries(),
    ]).toEqual([
      [{ kind: "awake" }, { kind: "awake" }, { kind: "awake" }],
      { kind: "awake" },
      [{ kind: "continue", token }],
      [],
    ]);
    await again.stop();
  });

  test("an ended Tendy, one not on the roster and one whose launch is refused stay asleep, saying why", async () => {
    const fake = fakeWorld(FAKE_START);
    const first = await bench(fake);
    const ended = await builderUnder(first, first.roster.root()!);
    const kept = await builderUnder(first, first.roster.root()!);
    await named(first, kept);
    await first.roster.end(ended, PERSON, "done with it");
    await first.stop();
    const other = await bench(fake, {
      ...OPEN,
      name: ProgramName.spelled("pi"),
    });
    const answers = await Promise.all(
      [ended, TendyId.spelled("t-nobody"), kept].map((one) =>
        other.roster.wake(one),
      ),
    );
    expect(answers).toEqual([
      { kind: "asleep", why: `${nameIn(other, ended)} has ended` },
      { kind: "asleep", why: "no Tendy t-nobody is on the roster" },
      {
        kind: "asleep",
        why: `${nameIn(other, kept)} could not be launched again: the program stand-in is not listed: list it under Programs in the garden's settings`,
      },
    ]);
    await other.stop();
  });
});

describe("ended Tendies are known", () => {
  test("by id and by name, after a restart too; a live Tendy and one never started are not", async () => {
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake);
    const ended = await builderUnder(b, b.roster.root()!);
    const live = await builderUnder(b, b.roster.root()!);
    const endedName = nameIn(b, ended);
    const liveName = nameIn(b, live);
    await b.roster.end(ended, PERSON, "done with it");
    const seen = (roster: Tendies) => [
      roster.ended(ended),
      roster.ended(endedName),
      roster.ended(endedName.toUpperCase()),
      roster.ended(live),
      roster.ended(liveName),
      roster.ended("t-nobody"),
    ];
    const before = seen(b.roster);
    await b.stop();
    const again = await bench(fake);
    expect([before, seen(again.roster)]).toEqual([
      [true, true, true, false, false, false],
      [true, true, true, false, false, false],
    ]);
    await again.stop();
  });
});

describe("ending a Tendy", () => {
  test("the person ends a Tendy: its run stops, models and the routing timer forget it, and its record is one ended record; a second end answers gone, as do its words", async () => {
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake);
    const tendy = await builderUnder(b, b.roster.root()!);
    await b.roster.pin(
      { tendy, on: { kind: "route", route: SOLO.routes[0]! } },
      PERSON,
    );
    const pinned = b.choices.pinned(tendy);
    const name = nameIn(b, tendy);
    const ended = await b.roster.end(tendy, PERSON, "done with it");
    const record = b.writer
      .doc()
      .part(partKey(["roster", "tendies", tendy])) as {
      readonly [field: string]: Json;
    };
    expect([
      ended,
      b.ran.live(tendy),
      b.ran.all()[0]!.ended?.why,
      b.forgotten,
      pinned !== null,
      b.choices.pinned(tendy),
    ]).toEqual([
      { kind: "done", done: { ended: tendy } as never },
      null,
      { kind: "stopped", by: PERSON },
      [tendy],
      true,
      null,
    ]);
    expect([record.kind, record.name, record.endedBy]).toEqual([
      "ended",
      name,
      PERSON,
    ]);
    expect([
      kindOf(await b.roster.end(tendy, PERSON, "done with it")),
      kindOf(
        await b.roster.say(
          {
            tendy,
            words: "hi",
            id: sayOf("hi"),
            goes: "now",
            files: [],
            pointed: [],
          },
          [],
          "here",
        ),
      ),
      b.roster.lines().map((one) => one.id),
    ]).toEqual(["gone", "gone", [b.roster.root()!]]);
    await b.stop();
    const again = await bench(fake);
    expect([
      lineView(again).length,
      kindOf(
        await again.roster.say(
          {
            tendy,
            words: "hi",
            id: sayOf("hi"),
            goes: "now",
            files: [],
            pointed: [],
          },
          [],
          "here",
        ),
      ),
    ]).toEqual([1, "gone"]);
    await again.stop();
  });

  test("a Tendy ends a Tendy it started and no other, Home's Tendy is never ended, and one with Tendies under it is refused naming them", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const lead = await builderUnder(b, b.roster.root()!);
    const other = await builderUnder(b, b.roster.root()!);
    const helper = await builderUnder(b, lead, { kind: "tendy", tendy: lead });
    const byOther = await b.roster.end(
      helper,
      { kind: "tendy", tendy: other },
      "done with it",
    );
    const home = await b.roster.end(b.roster.root()!, PERSON, "done with it");
    const withChild = await b.roster.end(lead, PERSON, "done with it");
    const why = `${nameIn(b, lead)} has Tendies under it that have not ended: ${nameIn(b, helper)}`;
    const byLead = await b.roster.end(
      helper,
      { kind: "tendy", tendy: lead },
      "done with it",
    );
    const afterChild = await b.roster.end(lead, PERSON, "done with it");
    expect([
      kindOf(byOther),
      kindOf(home),
      kindOf(byLead),
      kindOf(afterChild),
    ]).toEqual(["denied", "denied", "done", "done"]);
    expect(withChild).toEqual({
      kind: "refused",
      refusal: { kind: { kind: "invalid" }, why },
    });
    await b.stop();
  });

  test("a Tendy with Tendies under it on another machine is refused naming them, as for its own", async () => {
    const fake = fakeWorld(FAKE_START);
    const first = await bench(fake);
    const lead = await builderUnder(first, first.roster.root()!);
    await first.stop();
    const far: RosterEntry = {
      id: TendyId.spelled("t-far"),
      name: "Sorrel",
      role: BUILDER,
      parent: lead,
      machine: "devbox" as MachineId,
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
    };
    const b = await bench(fake, { ...OPEN, elsewhere: [far] });
    expect(await b.roster.end(lead, PERSON, "done with it")).toEqual({
      kind: "refused",
      refusal: {
        kind: { kind: "invalid" },
        why: `${nameIn(b, lead)} has Tendies under it that have not ended: Sorrel`,
      },
    });
    await b.stop();
  });
});

describe("a record the state document does not take", () => {
  test("a start whose record cannot be kept ends its run and answers unreachable, with no Tendy left on the roster; an end that cannot be kept answers unreachable too", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const kept = await builderUnder(b, b.roster.root()!);
    await named(b, kept);
    await b.writer.close();
    const started = await b.roster.start(
      {
        name: null,
        role: BUILDER,
        parent: b.roster.root()!,
        brief: "build the shelf",
        machine: "local",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      },
      PERSON,
      null,
    );
    expect([
      kindOf(started),
      b.roster.lines().map((one) => one.id),
      b.ran
        .all()
        .filter((run) => run.ended === null)
        .map((run) => run.tendy),
    ]).toEqual(["unreachable", [b.roster.root()!, kept], [kept]]);
    expect(started.kind === "refused" ? started.refusal.why : "").toMatch(
      new RegExp(
        `^${PLANT} was not started: its record could not be kept, so its run was stopped \\(`,
      ),
    );
    const ended = await b.roster.end(kept, PERSON, "done with it");
    expect([kindOf(ended), b.roster.lines().map((one) => one.id)]).toEqual([
      "unreachable",
      [b.roster.root()!, kept],
    ]);
    await b.stop();
  });
});

describe("ending a Tendy that is on its way up", () => {
  test("a Tendy still starting is not ended: the end is refused, and the Tendy starts", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const starting = b.roster.start(
      {
        name: null,
        role: BUILDER,
        parent: b.roster.root()!,
        brief: "build the shelf",
        machine: "local",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      },
      PERSON,
      null,
    );
    const tendy = b.roster
      .lines()
      .find((one) => one.id !== b.roster.root()!)!.id;
    const ended = await b.roster.end(tendy, PERSON, "done with it");
    expect([
      kindOf(ended),
      startedTendy(await starting),
      b.ran.live(tendy) !== null,
      lineView(b).map((line) => line[0]),
    ]).toEqual(["invalid", tendy, true, [b.roster.root()!, tendy]]);
    await b.stop();
  });

  test("a Tendy being launched again is ended once that launch is in: no run is left behind an ended Tendy", async () => {
    const fake = fakeWorld(FAKE_START);
    const first = await bench(fake);
    const tendy = await builderUnder(first, first.roster.root()!);
    await named(first, tendy);
    await first.stop();
    const again = await bench(fake);
    const saying = again.roster.say(
      {
        tendy,
        words: "are you there",
        id: sayOf("are you there"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    const ended = await again.roster.end(tendy, PERSON, "done with it");
    await saying;
    await settle();
    expect([
      kindOf(ended),
      again.ran.live(tendy),
      again.ran.all().map((run) => run.ended?.why.kind),
      lineView(again).length,
    ]).toEqual(["done", null, ["stopped"], 1]);
    await again.stop();
  });
});

describe("pins are on the record", () => {
  test("pin and unpin answer what models answers, for the role the Tendy wears; an unknown Tendy is refused", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await builderUnder(b, b.roster.root()!);
    const pinned = await b.roster.pin(
      { tendy, on: { kind: "route", route: SOLO.routes[0]! } },
      PERSON,
    );
    const missing = await b.roster.pin(
      {
        tendy,
        on: {
          kind: "choice",
          model: ModelId.spelled("absent-2.1"),
          lock: null,
          effort: null,
        },
      },
      PERSON,
    );
    const unpinned = await b.roster.unpin(tendy, PERSON);
    const twice = await b.roster.unpin(tendy, PERSON);
    const nobody = await b.roster.pin(
      {
        tendy: TendyId.spelled("t-nobody"),
        on: { kind: "route", route: SOLO.routes[0]! },
      },
      PERSON,
    );
    expect([
      pinned.kind === "done" && pinned.done.pinned,
      kindOf(missing),
      unpinned,
      kindOf(twice),
      kindOf(nobody),
    ]).toEqual([
      "provider",
      "denied",
      { kind: "done", done: { unpinned: "provider", by: PERSON } },
      "done",
      "unknown",
    ]);
    await b.stop();
  });
});

describe("a route is picked from what the programs offer", () => {
  const OPUS = ModelId.spelled("opus-x");
  const HIGH = Effort.spelled("high");
  const PICKED: Picked = {
    program: STAND_IN,
    credential: { kind: "own" },
    model: OPUS,
    effort: HIGH,
  };
  const OWN_ROUTE: Route = {
    program: STAND_IN,
    credential: { kind: "own" },
    model: OPUS,
    effort: HIGH,
  };
  const SOLO_ROUTE = SOLO.routes[0]!;
  const UNLADDERED: Setup = { ...OPEN, providerSets: [] };
  const startOn = async (b: Bench, route: Picked | null): Promise<Answer> =>
    b.roster.start(
      {
        name: null,
        role: BUILDER,
        parent: b.roster.root()!,
        brief: "",
        machine: "local",
        route,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      },
      PERSON,
      null,
    );

  test("a start that names a route needs no ladder: it starts pinned on it, on the program's own sign-in, and is still pinned on it after a restart", async () => {
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake, UNLADDERED);
    const tendy = startedTendy(await startOn(b, PICKED));
    const hosting = b.roster.hosting(tendy);
    const launched = b.program.launches().map((plan) => plan.route);
    await b.stop();
    const again = await bench(fake, UNLADDERED);
    expect([
      launched,
      recordOf(again, tendy).routes,
      again.choices.pinned(tendy)?.on,
    ]).toEqual([
      [OWN_ROUTE],
      { home: OWN_ROUTE, on: OWN_ROUTE },
      expect.objectContaining({
        kind: "choice",
        lock: expect.objectContaining({
          account: { program: STAND_IN, credential: { kind: "own" } },
        }),
      }),
    ]);
    expect(
      hosting.kind === "hosting" && [
        hosting.hosting.pinned,
        hosting.hosting.runsOn,
      ],
    ).toEqual([
      expect.objectContaining({
        kind: "choice",
        model: expect.stringMatching(/^separate\./),
        effort: HIGH,
        lock: expect.objectContaining({
          account: { program: STAND_IN, credential: { kind: "own" } },
        }),
      }),
      {
        program: STAND_IN,
        credential: { kind: "own" },
        model: OPUS,
        modelShown: OPUS,
        effort: HIGH,
      },
    ]);
    await again.stop();
  });

  test("a start that names a banned model is refused for everyone (Tendies and humans alike) and nothing starts", async () => {
    const b = await bench(fakeWorld(FAKE_START), {
      ...UNLADDERED,
      banned: [OPUS],
    });
    const home = b.roster.root()!;
    const start = {
      name: null,
      role: BUILDER,
      parent: home,
      brief: "",
      machine: "local",
      route: PICKED,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    } as const;
    const refusal = [
      "denied",
      "Picking opus-x was refused: it is listed under Banned models. Pick another model.",
    ];
    const byTendy = await b.roster.start(
      start,
      { kind: "tendy", tendy: home },
      null,
    );
    const pressed = await b.roster.startWith(
      start,
      PERSON,
      null,
      {
        label: "Start",
        tool: "garden.start",
        input: {},
        region: RegionId.spelled("main"),
        drawnBy: { kind: "tendy", tendy: home },
        at: "2026-11-30T10:00:00.000Z" as At,
      },
      null,
      null,
    );
    const byPerson = await startOn(b, PICKED);
    expect([
      refusalOf(byTendy),
      refusalOf(pressed),
      refusalOf(byPerson),
      b.roster.lines().length,
      b.program.launches().length,
    ]).toEqual([refusal, refusal, refusal, 1, 0]);
    await b.stop();
  });

  test("no saved orders are needed to start using the connected program", async () => {
    const b = await bench(fakeWorld(FAKE_START), UNLADDERED);
    expect((await startOn(b, null)).kind).toBe("done");
    expect(b.program.launches().map((plan) => plan.route)).toEqual([
      SOLO_ROUTE,
    ]);
    await b.stop();
  });

  test("a start that picks a program outside the role's fence is refused in the fence's words, and nothing starts or is pinned", async () => {
    const b = await bench(fakeWorld(FAKE_START), {
      ...UNLADDERED,
      fences: new Map([[BUILDER, { ...ANYTHING, programs: [] }]]),
    });
    const refused = await startOn(b, PICKED);
    expect([
      refusalOf(refused),
      b.roster.lines().length,
      b.program.launches().length,
    ]).toEqual([
      [
        "denied",
        "Picking stand-in was refused: for the role builder, the program stand-in is outside its fence.",
      ],
      1,
      0,
    ]);
    await b.stop();
  });

  test("a pick or an unpin of a Tendy with a live run asks routing to move it at once; a refused pick asks nothing", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    const pinned = await b.roster.pin(
      { tendy, on: { kind: "route", route: PICKED } },
      PERSON,
    );
    const unpinned = await b.roster.unpin(tendy, PERSON);
    const refused = await b.roster.pin(
      {
        tendy,
        on: {
          kind: "choice",
          model: ModelId.spelled("absent-2.1"),
          lock: null,
          effort: null,
        },
      },
      PERSON,
    );
    expect([
      kindOf(pinned),
      kindOf(unpinned),
      kindOf(refused),
      b.repinned,
    ]).toEqual(["done", "done", "denied", [tendy, tendy]]);
    await b.stop();
  });

  test("a Tendy with no live run launches next on what it is pinned on, and back on the garden's ladder once unpinned", async () => {
    const fake = fakeWorld(FAKE_START);
    const first = await bench(fake);
    const tendy = await unbriefedUnder(first, first.roster.root()!);
    await first.stop();
    const b = await bench(fake);
    await b.roster.pin({ tendy, on: { kind: "route", route: PICKED } }, PERSON);
    const onPick = recordOf(b, tendy).routes;
    await b.roster.unpin(tendy, PERSON);
    const onProvider = recordOf(b, tendy).routes;
    await b.roster.pin({ tendy, on: { kind: "route", route: PICKED } }, PERSON);
    await b.roster.say(
      {
        tendy,
        words: "build it",
        id: sayOf("build it"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    expect([
      onPick,
      onProvider,
      b.program.launches().map((plan) => plan.route),
      b.repinned,
    ]).toEqual([
      { home: OWN_ROUTE, on: OWN_ROUTE },
      { home: SOLO_ROUTE, on: SOLO_ROUTE },
      [OWN_ROUTE],
      [],
    ]);
    await b.stop();
  });

  test("unpinning restores the current garden default without any saved order", async () => {
    const b = await bench(fakeWorld(FAKE_START), UNLADDERED);
    const tendy = startedTendy(await startOn(b, PICKED));
    expect((await b.roster.unpin(tendy, PERSON)).kind).toBe("done");
    expect(b.choices.pinned(tendy)).toBeNull();
    expect(b.repinned).toEqual([tendy]);
    await b.stop();
  });
});

describe("the person takes a Tendy back to an earlier message", () => {
  const why = (answer: Answer): string =>
    answer.kind === "refused"
      ? `${answer.refusal.kind.kind}: ${answer.refusal.why}`
      : answer.kind;

  const talked = async (b: Bench) => {
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    await rested(b, tendy);
    b.program.play([{ kind: "say", text: "first answer" }]);
    await b.roster.say(
      {
        tendy,
        words: "one",
        id: sayOf("one"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await rested(b, tendy);
    b.program.play([{ kind: "say", text: "second answer" }]);
    await b.roster.say(
      {
        tendy,
        words: "two",
        id: sayOf("two"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await rested(b, tendy);
    const rows = (await b.talks.pages(tendy).page(null)).rows;
    return {
      tendy,
      second: rows.find(
        (one) => one.row.kind === "person" && one.row.words === "two",
      )!.n,
      answer: rows.find((one) => one.row.kind === "agent")!.n,
    };
  };

  test("a going back whose record cannot be kept writes no divider: the conversation stands whole, and the answer says the run is stopped", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const { tendy, second } = await talked(b);
    await b.writer.close();
    const answer = await b.roster.goBack(tendy, second, PERSON);
    const rows = (await b.talks.pages(tendy).page(null)).rows.map(
      (one) => one.row,
    );
    await b.stop();
    expect([
      kindOf(answer),
      rows.some((row) => row.kind === "wentBack"),
      rows.some((row) => row.kind === "person" && row.words === "two"),
    ]).toEqual(["unreachable", false, true]);
    expect(answer.kind === "refused" ? answer.refusal.why : "").toMatch(
      / did not go back to an earlier message: its run is stopped, but its record could not be kept \(/,
    );
  });

  test("ends the run, drops the program's own conversation, and starts the same program fresh: the next words carry the rows before the point under the old headline", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const { tendy, second } = await talked(b);
    const token = await named(b, tendy);
    const answer = await b.roster.goBack(tendy, second, PERSON);
    await settle();
    const launches = b.program.launches();
    b.program.play([{ kind: "say", text: "other answer" }]);
    await b.roster.say(
      {
        tendy,
        words: "other words",
        id: sayOf("other words"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await rested(b, tendy);
    const rows = await b.rows(tendy);
    await b.stop();
    expect([
      answer,
      launches.length,
      launches[1]!.resume,
      typeof token,
    ]).toEqual([
      { kind: "done", done: { wentBack: "two", replaced: "" } } as never,
      2,
      null,
      "string",
    ]);
    expect(b.program.deliveries().at(-1)!.text).toBe(
      [
        OPENS,
        "Returned to an earlier message. Workspace files are unchanged. Tend kept this history and hands it to you here. It is what happened before you: read it, and do not act on any of it again.",
        "The person: one",
        "You: first answer",
        CLOSES,
        "other words",
      ].join("\n\n"),
    );
    expect(rows.map((row) => (row as { kind: string }).kind)).toEqual([
      "person",
      "agent",
      "wentBack",
      "person",
      "agent",
    ]);
  });

  test("mail and a note kept for one whose program cannot start stay in its chat after the person takes it back", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const { tendy, second } = await talked(b);
    await b.stop();
    const again = await bench(b.fake, {
      ...OPEN,
      launches: "none",
      reported: [],
    });
    await again.talks.fyi(tendy, fromTend("It is morning", "fyi"));
    await parkedOn(again, tendy, "The shelf is up");
    const before = await queuedOn(again, tendy);
    const answer = await again.roster.goBack(tendy, second, PERSON);
    const after = await queuedOn(again, tendy);
    await again.stop();
    expect(before).toEqual([
      ["The shelf is up", { kind: "held", waitsFor: "this agent to start" }],
      ["It is morning", { kind: "fyi" }],
    ]);
    expect([kindOf(answer), after]).toEqual(["done", before]);
  });

  test("mail kept for one whose program starts again when the person takes it back leaves the chat, which the new conversation fills", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const { tendy, second } = await talked(b);
    await b.stop();
    const again = await bench(b.fake);
    await parkedOn(again, tendy, "The shelf is up");
    const before = await queuedOn(again, tendy);
    const answer = await again.roster.goBack(tendy, second, PERSON);
    const after = await queuedOn(again, tendy);
    const launches = again.program.launches().length;
    await again.stop();
    expect([before.length, kindOf(answer), launches, after]).toEqual([
      1,
      "done",
      1,
      [],
    ]);
  });

  test("words sent right behind it are taken after it, by the fresh program", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const { tendy, second } = await talked(b);
    b.program.play([{ kind: "say", text: "after" }]);
    const [back, said] = await Promise.all([
      b.roster.goBack(tendy, second, PERSON),
      b.roster.say(
        {
          tendy,
          words: "right behind",
          id: sayOf("right behind"),
          goes: "now",
          files: [],
          pointed: [],
        },
        [],
        "here",
      ),
    ]);
    await rested(b, tendy);
    const rows = await b.rows(tendy);
    await b.stop();
    expect([
      back.kind,
      said.kind,
      b.program.deliveries().at(-1)!.text.startsWith(OPENS),
      b.program.deliveries().at(-1)!.text.endsWith("right behind"),
    ]).toEqual(["done", "done", true, true]);
    expect(rows.map((row) => (row as { kind: string }).kind)).toEqual([
      "person",
      "agent",
      "wentBack",
      "person",
      "agent",
    ]);
  });

  test("is refused from a Tendy's hand, with an ask open, while a turn runs, and for a row that is not the person's message, and nothing is cut", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const home = b.roster.root()!;
    const { tendy, second, answer } = await talked(b);
    const fromTendy = await b.roster.goBack(tendy, second, {
      kind: "tendy",
      tendy: home,
    });
    b.waits.set(tendy, {
      ask: CallId.spelled("ask-1"),
      since: new Date(FAKE_START).toISOString(),
      program: false,
    });
    const asking = await b.roster.goBack(tendy, second, PERSON);
    b.waits.delete(tendy);
    const notYours = await b.roster.goBack(tendy, answer, PERSON);
    b.fake.processes.script("/bun", { kind: "runs" });
    b.program.play([{ kind: "call", tool: "shelf_peek" }]);
    await b.roster.say(
      {
        tendy,
        words: "peek at the shelf",
        id: sayOf("peek at the shelf"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await working(b.roster, tendy);
    const turning = await b.roster.goBack(tendy, second, PERSON);
    b.fake.processes.scriptArgs("/bun", [], ENDS);
    await rested(b, tendy);
    const rows = await b.rows(tendy);
    await b.stop();
    expect([fromTendy, asking, notYours, turning].map(why)).toEqual([
      `denied: ${BACK_PERSON}`,
      `invalid: ${BACK_ASKED}`,
      `invalid: ${BACK_NOT_YOURS}`,
      `invalid: ${BACK_UNSETTLED}`,
    ]);
    expect([
      b.program.launches().length,
      rows.some((row) => (row as { kind: string }).kind === "wentBack"),
    ]).toEqual([1, false]);
  });
});

describe("a compaction a Tendy asks of itself, with a note of what to keep", () => {
  const COMPACTS: Setup = { ...OPEN, can: { ...STEERS, compact: true } };
  const KEEP = "Fern's plan is in plan.md.";
  const notes = (b: {
    readonly program: {
      traffic(): readonly { readonly kind: string; readonly message: string }[];
    };
  }): readonly unknown[] =>
    b.program
      .traffic()
      .flatMap((traffic) =>
        traffic.kind === "sent" && traffic.message.startsWith('{"compact"')
          ? [JSON.parse(traffic.message).keep]
          : [],
      );
  const why = (answer: Answer): string =>
    answer.kind === "refused"
      ? `${answer.refusal.kind.kind}: ${answer.refusal.why}`
      : answer.kind;

  test("asked inside its turn it is taken at once and runs with the note when the turn ends", async () => {
    const b = await bench(fakeWorld(FAKE_START), COMPACTS);
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    await rested(b, tendy);
    b.fake.processes.script("/bun", { kind: "runs" });
    b.program.play([{ kind: "call", tool: "shelf_peek" }]);
    await b.roster.say(
      {
        tendy,
        words: "peek at the shelf",
        id: sayOf("peek at the shelf"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await working(b.roster, tendy);
    const answer = await b.roster.compactItself(tendy, KEEP);
    const during = notes(b);
    b.fake.processes.scriptArgs("/bun", [], ENDS);
    await settle();
    await settle();
    await settle();
    const after = notes(b);
    b.program.carryOn();
    await rested(b, tendy);
    await b.stop();
    expect([answer, during, after]).toEqual([
      { kind: "done", done: { compactsWhenTurnEnds: tendy } } as never,
      [],
      [KEEP],
    ]);
  });

  test("is refused in words for a Tendy with no run and for a program that cannot compact", async () => {
    const b = await bench(fakeWorld(FAKE_START), COMPACTS);
    const home = b.roster.root()!;
    const noRun = await b.roster.compactItself(home, KEEP);
    await b.stop();
    const plain = await bench(fakeWorld(FAKE_START));
    const cannot = await unbriefedUnder(plain, plain.roster.root()!);
    await rested(plain, cannot);
    const refused = await plain.roster.compactItself(cannot, KEEP);
    await plain.stop();
    expect([noRun, refused].map(why)).toEqual([
      `gone: ${nameIn(b, home)} has no run, so there is no conversation to compact`,
      "invalid: This conversation's program cannot compact it.",
    ]);
  });
});

describe("a compaction the person asks of a Tendy", () => {
  const COMPACTS: Setup = { ...OPEN, can: { ...STEERS, compact: true } };
  const SETTLE = "Wait for the conversation to settle before compacting it.";
  const why = (answer: Answer): string =>
    answer.kind === "refused"
      ? `${answer.refusal.kind.kind}: ${answer.refusal.why}`
      : answer.kind;

  test("the person's ask of an idle Tendy tells its program to compact, and the Tendy reads compacting until it is done", async () => {
    const b = await bench(fakeWorld(FAKE_START), COMPACTS);
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    await rested(b, tendy);
    const answer = await b.roster.compact(tendy, PERSON);
    const during = b.roster.state(tendy);
    await settle();
    b.program.carryOn();
    await rested(b, tendy);
    await b.stop();
    expect([answer, b.program.compactions(), during]).toEqual([
      { kind: "done", done: { compacting: tendy } } as never,
      1,
      { kind: "working", verb: "compacting", silentFor: null },
    ]);
  });

  test("is refused from a Tendy's hand, with an ask open, while a turn runs, while it compacts, for a program that cannot compact, and for a Tendy with no run", async () => {
    const b = await bench(fakeWorld(FAKE_START), COMPACTS);
    const home = b.roster.root()!;
    const tendy = await unbriefedUnder(b, home);
    await rested(b, tendy);
    const fromTendy = await b.roster.compact(tendy, {
      kind: "tendy",
      tendy: home,
    });
    b.waits.set(tendy, {
      ask: CallId.spelled("ask-1"),
      since: new Date(FAKE_START).toISOString(),
      program: false,
    });
    const asking = await b.roster.compact(tendy, PERSON);
    b.waits.delete(tendy);
    b.fake.processes.script("/bun", { kind: "runs" });
    b.program.play([{ kind: "call", tool: "shelf_peek" }]);
    await b.roster.say(
      {
        tendy,
        words: "peek at the shelf",
        id: sayOf("peek at the shelf"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await working(b.roster, tendy);
    const turning = await b.roster.compact(tendy, PERSON);
    b.fake.processes.scriptArgs("/bun", [], ENDS);
    await rested(b, tendy);
    await b.roster.compact(tendy, PERSON);
    const twice = await b.roster.compact(tendy, PERSON);
    const noRun = await b.roster.compact(home, PERSON);
    await b.stop();
    const plain = await bench(fakeWorld(FAKE_START));
    const cannot = await unbriefedUnder(plain, plain.roster.root()!);
    await rested(plain, cannot);
    const refused = await plain.roster.compact(cannot, PERSON);
    await plain.stop();
    const homeName = nameIn(b, home);
    expect(
      [fromTendy, asking, turning, twice, noRun, refused].map(why),
    ).toEqual([
      "denied: Only the person compacts a Tendy's conversation.",
      `invalid: ${SETTLE}`,
      `invalid: ${SETTLE}`,
      `invalid: ${SETTLE}`,
      `gone: ${homeName} has no run, so there is no conversation to compact`,
      "invalid: This conversation's program cannot compact it.",
    ]);
    expect(b.program.compactions()).toBe(1);
  });

  test("hosting says what the program can do and the commands it lists, and a Tendy with no run can do nothing and lists none", async () => {
    const b = await bench(fakeWorld(FAKE_START), COMPACTS);
    const home = b.roster.root()!;
    const tendy = await unbriefedUnder(b, home);
    await rested(b, tendy);
    b.program.announce([
      { name: "reload", description: "Reload the extensions", kind: "command" },
    ]);
    await settle();
    const [hosted, resting] = [b.roster.hosting(tendy), b.roster.hosting(home)];
    await b.stop();
    expect(
      hosted.kind === "hosting" && [
        hosted.hosting.can,
        hosted.hosting.commands,
      ],
    ).toEqual([
      { steer: true, compact: true },
      [
        {
          name: "reload",
          description: "Reload the extensions",
          kind: "command",
        },
      ],
    ]);
    expect(
      resting.kind === "hosting" && [
        resting.hosting.can,
        resting.hosting.commands,
      ],
    ).toEqual([{ steer: false, compact: false }, []]);
  });
});

describe("what hosts a Tendy is read whole", () => {
  test("a Builder names its role, its live run, the route's model, its pin, the providerSets its role may take; Home never launched has no run and lists the route its first turn takes", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const home = b.roster.root()!;
    const tendy = await builderUnder(b, home);
    const before = b.roster.hosting(tendy);
    await b.roster.pin(
      { tendy, on: { kind: "route", route: SOLO.routes[0]! } },
      PERSON,
    );
    const after = b.roster.hosting(tendy);
    const resting = b.roster.hosting(home);
    await b.stop();
    expect(before).toEqual({
      kind: "hosting",
      hosting: {
        displayName: nameIn(b, tendy),
        alive: true,
        role: BUILDER,
        pinned: null,

        steps: [
          {
            program: STAND_IN,
            credential: { kind: "own" },
            model: null,
            modelShown: null,
            effort: null,
            state: "now",
            frees: null,
          },
        ],
        worktree: false,
        runsOn: {
          program: STAND_IN,
          credential: { kind: "own" },
          model: null,
          modelShown: null,
          effort: null,
        },
        programs: [{ name: STAND_IN, kind: "claude-code", shown: "stand-in" }],
        facts: [],
        limit: null,
        usage: [],
        can: { steer: true, compact: false },
        commands: [],
        widgets: [],
        continues: false,
      },
    });
    expect(after.kind === "hosting" && after.hosting.pinned).toMatchObject({
      kind: "choice",
      lock: { account: { program: STAND_IN, credential: { kind: "own" } } },
    });
    expect(
      resting.kind === "hosting" && [
        resting.hosting.displayName,
        resting.hosting.role,
        resting.hosting.alive,
        resting.hosting.runsOn,
      ],
    ).toEqual([
      nameIn(b, home),
      GARDENER,
      false,
      {
        program: STAND_IN,
        credential: { kind: "own" },
        model: null,
        modelShown: null,
        effort: null,
      },
    ]);
  });

  test("a Tendy started and never run lists the route its first turn then really takes, and still lists it after that turn", async () => {
    const first: Route = {
      program: STAND_IN,
      credential: { kind: "own" },
      model: ModelId.spelled("deep-x"),
      effort: Effort.spelled("low"),
    };
    const b = await bench(fakeWorld(FAKE_START), {
      ...OPEN,
      providerSets: [{ ...SOLO, routes: [first] }],
    });
    const home = b.roster.root()!;
    const before = b.roster.hosting(home);
    b.program.play([{ kind: "say", text: "here" }]);
    await b.roster.say(
      {
        tendy: home,
        words: "start",
        id: sayOf("start"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await settle();
    await rested(b, home);
    const after = b.roster.hosting(home);
    const launched = b.program.launches().map((plan) => plan.route);
    await b.stop();
    const listed = {
      program: STAND_IN,
      credential: first.credential,
      model: first.model,
      modelShown: "deep-x",
      effort: first.effort,
    };
    expect([
      before.kind === "hosting" && [
        before.hosting.alive,
        before.hosting.runsOn,
      ],
      launched,
      after.kind === "hosting" && after.hosting.runsOn,
    ]).toEqual([[false, listed], [first], listed]);
  });

  test("an unknown Tendy is refused naming the closest, and an ended one is gone", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await builderUnder(b, b.roster.root()!);
    await b.roster.end(tendy, PERSON, "done with it");
    const answers = [
      b.roster.hosting(TendyId.spelled("t-nobody")),
      b.roster.hosting(tendy),
    ];
    await b.stop();
    expect(
      answers.map((one) =>
        one.kind === "refused" ? one.refusal.kind.kind : one.kind,
      ),
    ).toEqual(["unknown", "gone"]);
  });
});

describe("the person stops a Tendy's turn and lets it go on", () => {
  const running = async () => {
    const b = await bench(fakeWorld(FAKE_START), { ...OPEN, can: NONE });
    b.fake.processes.script("/bun", { kind: "runs" });
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    b.program.play([
      { kind: "say", text: "on it" },
      { kind: "call", tool: "shelf_peek" },
    ]);
    await b.roster.say(
      {
        tendy,
        words: "first",
        id: sayOf("first"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    while (
      !(await b.rows(tendy)).some(
        (row) => (row as { kind: string }).kind === "agent",
      )
    )
      await settle();
    return { b, tendy };
  };

  test("a running turn is stopping, the words waiting for it are taken back, and the turn rests with the Stopped note", async () => {
    const { b, tendy } = await running();
    await b.roster.say(
      {
        tendy,
        words: "and this",
        id: sayOf("and this"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    const stopped = await b.roster.stop(tendy, PERSON);
    b.fake.processes.scriptArgs("/bun", [], ENDS);
    while (b.roster.state(tendy).kind !== "idle") await settle();
    const rows = await b.rows(tendy);
    const delivered = b.program.deliveries().map((one) => one.text);
    await b.stop();
    expect(stopped).toEqual({
      kind: "stopped",
      withdrawn: [{ words: "and this", files: [] }],
    });
    expect([rows.at(-1), delivered]).toEqual([
      { kind: "note", words: "Stopped.", detail: null },
      ["first"],
    ]);
  });

  const shown = async (b: Bench, tendy: TendyId): Promise<readonly TurnRow[]> =>
    (await b.rows(tendy)) as readonly TurnRow[];

  const until = async (met: () => Promise<boolean>): Promise<void> => {
    for (let tries = 0; tries < 400 && !(await met()); tries += 1)
      await settle();
  };

  const ignoring = async (setup: Setup) => {
    const b = await bench(fakeWorld(FAKE_START), setup);
    b.fake.processes.script("/bun", { kind: "runs" });
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    const token = await named(b, tendy);
    b.program.play([
      { kind: "say", text: "on it" },
      { kind: "call", tool: "shelf_peek" },
      { kind: "say", text: "the first steer, answered" },
      { kind: "say", text: "the second steer, answered" },
      { kind: "pause" },
    ]);
    await b.roster.say(
      {
        tendy,
        words: "first",
        id: sayOf("first"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await until(async () =>
      (await shown(b, tendy)).some((row) => row.kind === "agent"),
    );
    const steered = [
      await b.roster.say(
        {
          tendy,
          words: "steer one",
          id: sayOf("steer one"),
          goes: "now",
          files: [],
          pointed: [],
        },
        [],
        "here",
      ),
      await b.roster.say(
        {
          tendy,
          words: "steer two",
          id: sayOf("steer two"),
          goes: "now",
          files: [],
          pointed: [],
        },
        [],
        "here",
      ),
    ];
    b.program.refuseStop("it carries on");
    const stopped = b.roster.stop(tendy, PERSON);
    await until(async () => b.roster.state(tendy).kind === "idle");
    const atThePress = [
      b.roster.state(tendy).kind,
      (await shown(b, tendy)).at(-1),
    ];
    b.fake.processes.scriptArgs("/bun", [], ENDS);
    for (let turns = 0; turns < 20; turns += 1) await settle();
    const lateRows = await shown(b, tendy);
    return { b, tendy, token, steered, stopped, atThePress, lateRows };
  };

  test("a program that ignores the Stop reads stopped at the press, what it still says draws nothing, it is ended at the grace, and the next words launch it again from its conversation", async () => {
    const {
      b,
      tendy,
      token,
      steered,
      stopped: stopping,
      atThePress,
      lateRows,
    } = await ignoring(OPEN);
    const beforeGrace = [
      b.roster.state(tendy).kind,
      lateRows.at(-1),
      b.ran.live(tendy) !== null,
    ];
    b.fake.clock.advance(STOP_GRACE_MS);
    const stopped = await stopping;
    await until(async () => b.ran.live(tendy) === null);
    for (let turns = 0; turns < 20; turns += 1) await settle();
    const ended = [
      b.roster.state(tendy).kind,
      (await shown(b, tendy)).at(-1),
      b.program.launches().length,
    ];
    b.program.play([{ kind: "say", text: "back again" }]);
    const said = await b.roster.say(
      {
        tendy,
        words: "go on",
        id: sayOf("go on"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await until(async () => (await shown(b, tendy)).at(-1)?.kind === "agent");
    const rows = await shown(b, tendy);
    await b.stop();
    expect([steered.map((one) => one.kind), Object.keys(stopped)]).toEqual([
      ["done", "done"],
      ["kind", "withdrawn"],
    ]);
    expect(atThePress).toEqual([
      "idle",
      { kind: "note", words: "Stopped.", detail: null },
    ]);
    expect(beforeGrace).toEqual([
      "idle",
      { kind: "note", words: "Stopped.", detail: null },
      true,
    ]);
    expect(
      lateRows.some(
        (row) => row.kind === "agent" && row.words.includes("steer"),
      ),
    ).toBe(false);
    expect(ended).toEqual([
      "idle",
      { kind: "note", words: "Stopped.", detail: null },
      1,
    ]);
    expect([
      said.kind,
      b.program.launches().map((plan) => plan.resume),
      rows.at(-1),
    ]).toEqual([
      "done",
      [null, { kind: "continue", token }],
      { kind: "agent", words: "back again", ended: { kind: "whole" } },
    ]);
  });

  test("words the person sends to a program that ignores the Stop wait for it to finish stopping, then run exactly once in the program launched again", async () => {
    const { b, tendy, token } = await ignoring(OPEN);
    b.program.play([{ kind: "say", text: "back again" }]);
    const said = await b.roster.say(
      {
        tendy,
        words: "go on",
        id: sayOf("go on"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    const waiting = b.program
      .deliveries()
      .filter((one) => one.text.includes("go on")).length;
    b.fake.clock.advance(STOP_GRACE_MS);
    await until(async () => (await shown(b, tendy)).at(-1)?.kind === "agent");
    for (let turns = 0; turns < 20; turns += 1) await settle();
    const rows = await shown(b, tendy);
    const delivered = b.program
      .deliveries()
      .filter((one) => one.text.includes("go on")).length;
    const name = nameIn(b, tendy);
    await b.stop();
    expect([said, waiting]).toEqual([
      {
        kind: "queued",
        condition: {
          waitsFor: `${name}'s turn to finish stopping`,
          on: { kind: "delivery" },
        },
      },
      0,
    ]);
    expect([
      delivered,
      b.program.launches().map((plan) => plan.resume),
      rows.filter((row) => row.kind === "person" && row.words === "go on")
        .length,
      rows.at(-1),
    ]).toEqual([
      1,
      [null, { kind: "continue", token }],
      1,
      { kind: "agent", words: "back again", ended: { kind: "whole" } },
    ]);
  });

  test("when the program ended at the grace cannot be launched again, Health says so by the Tendy's name, and the words that wait say why", async () => {
    const reported: string[] = [];
    const { b, tendy } = await ignoring({
      ...OPEN,
      launches: "first",
      reported,
    });
    await b.roster.say(
      {
        tendy,
        words: "go on",
        id: sayOf("go on"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    b.fake.clock.advance(STOP_GRACE_MS);
    await until(
      async () =>
        reported.length > 0 &&
        (await shown(b, tendy)).filter((row) => row.kind === "note").length > 1,
    );
    for (let turns = 0; turns < 20; turns += 1) await settle();
    const rows = await shown(b, tendy);
    const name = nameIn(b, tendy);
    await b.stop();
    expect(reported).toEqual([
      `starting ${name} again after you stopped it; the words that wait go when you next send it something: ${name} could not be launched again: stand-in did not start: the program is not installed`,
    ]);
    expect(rows.slice(-2)).toEqual([
      { kind: "note", words: "Stopped.", detail: null },
      {
        kind: "note",
        words: `Tend could not start ${name} again after you stopped it, so the words that wait go when you next send it something: ${name} could not be launched again: stand-in did not start: the program is not installed`,
        detail: null,
      },
    ]);
  });

  test("a program that ends its run on the Stop within the grace is not ended by Tend, and its next turn runs in the same process", async () => {
    const { b, tendy } = await running();
    await b.roster.stop(tendy, PERSON);
    b.fake.processes.scriptArgs("/bun", [], ENDS);
    for (let turns = 0; turns < 20; turns += 1) await settle();
    b.fake.clock.advance(STOP_GRACE_MS);
    for (let turns = 0; turns < 20; turns += 1) await settle();
    const alive = b.ran.live(tendy) !== null;
    b.program.play([{ kind: "say", text: "same process" }]);
    await b.roster.say(
      {
        tendy,
        words: "go on",
        id: sayOf("go on"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await until(async () => (await shown(b, tendy)).at(-1)?.kind === "agent");
    const rows = await shown(b, tendy);
    await b.stop();
    expect([alive, b.program.launches().length, rows.at(-1)]).toEqual([
      true,
      1,
      { kind: "agent", words: "same process", ended: { kind: "whole" } },
    ]);
  });

  test("an idle Tendy and one with no conversation have nothing stopping and nothing taken back; an ended or unknown one is refused", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await builderUnder(b, b.roster.root()!);
    const gone = await builderUnder(b, b.roster.root()!);
    await b.roster.end(gone, PERSON, "done with it");
    const answers = [
      await b.roster.stop(tendy, PERSON),
      await b.roster.stop(b.roster.root()!, PERSON),
      await b.roster.stop(gone, PERSON),
      await b.roster.stop(TendyId.spelled("t-nobody"), PERSON),
    ];
    await b.stop();
    expect(
      answers.map((one) =>
        one.kind === "refused" ? one.refusal.kind.kind : one,
      ),
    ).toEqual([
      { kind: "stopped", withdrawn: [] },
      { kind: "stopped", withdrawn: [] },
      "gone",
      "unknown",
    ]);
  });

  test("mail held while a Tendy is stopped is delivered once it goes on; going on when not stopped, or with no conversation, is done and delivers nothing", async () => {
    const b = await bench(fakeWorld(FAKE_START), { ...OPEN, can: NONE });
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    const unstopped = await b.roster.resume(tendy, PERSON);
    const resting = await b.roster.resume(b.roster.root()!, PERSON);
    await b.roster.stop(tendy, PERSON);
    b.program.play([{ kind: "say", text: "read it" }]);
    const held = await b.talks.of(tendy)!.deliver({
      by: { kind: "tendy", tendy: b.roster.root()! },
      words: "the shelf is ready",
      kind: "mail",
      id: null,
      goes: "now",
      files: [],
      pointed: [],
      letter: null,
      pressed: null,
      from: "here",
      seen: null,
    });
    const beforeResume = b.program.deliveries().length;
    const resumed = await b.roster.resume(tendy, PERSON);
    while (
      b.program.deliveries().length === 0 ||
      b.roster.state(tendy).kind !== "idle"
    )
      await settle();
    const nobody = await b.roster.resume(TendyId.spelled("t-nobody"), PERSON);
    const delivered = b.program.deliveries().map((one) => one.text);
    await b.stop();
    expect([unstopped, resting, held, beforeResume, resumed]).toEqual([
      { kind: "done", done: { resumed: tendy } as never },
      { kind: "done", done: { resumed: b.roster.root()! } as never },
      { kind: "held", why: "stopped" },
      0,
      { kind: "done", done: { resumed: tendy } as never },
    ]);
    expect([delivered, kindOf(nobody)]).toEqual([
      ["the shelf is ready"],
      "unknown",
    ]);
  });
});

describe("Home's Tendy runs", () => {
  const skillsOf = (registry: Registry, role: RoleId) =>
    registry.role(role)!.skills;

  test("it rests from first boot, and the first words launch its program once, on the Gardener's route, wearing the Gardener's skills", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const rested = b.program.launches().length;
    b.program.play([{ kind: "say", text: "hello from home" }]);
    const said = await Promise.all([
      b.roster.say(
        {
          tendy: b.roster.root()!,
          words: "hello",
          id: sayOf("hello"),
          goes: "now",
          files: [],
          pointed: [],
        },
        [],
        "here",
      ),
      b.roster.say(
        {
          tendy: b.roster.root()!,
          words: "and you",
          id: sayOf("and you"),
          goes: "now",
          files: [],
          pointed: [],
        },
        [],
        "here",
      ),
      b.roster.wake(b.roster.root()!),
    ]);
    await settle();
    const plans = b.program.launches();
    expect([
      rested,
      plans.length,
      plans[0]!.skills,
      plans[0]!.resume,
      plans[0]!.route,
    ]).toEqual([
      0,
      1,
      skillsOf(REGISTRY, GARDENER),
      null,
      {
        program: STAND_IN,
        credential: { kind: "own" },
        model: null,
        effort: null,
      },
    ]);
    expect([said[0].kind, said[2], b.program.deliveries()[0]!.text]).toEqual([
      "done",
      { kind: "awake" },
      "hello",
    ]);
    await b.stop();
  });

  test("after a restart its launch wears the Gardener's skills as they are loaded then, resuming its conversation", async () => {
    const fake = fakeWorld(FAKE_START);
    const first = await bench(fake);
    await first.roster.say(
      {
        tendy: first.roster.root()!,
        words: "hello",
        id: sayOf("hello"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    const token = await named(first, first.roster.root()!);
    await first.stop();
    const grown: Role["skills"] = [
      {
        name: SkillName.spelled("gardening"),
        body: "Tend the garden as it is now.",
      },
    ];
    const again = await bench(fake, {
      ...OPEN,
      registry: changed(REGISTRY, GARDENER, (role) => ({
        ...role,
        skills: grown,
      })),
    });
    await again.roster.say(
      {
        tendy: again.roster.root()!,
        words: "still there?",
        id: sayOf("still there?"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    const plan = again.program.launches()[0]!;
    expect([again.program.launches().length, plan.skills, plan.resume]).toEqual(
      [1, grown, { kind: "continue", token }],
    );
    await again.stop();
  });

  test.each([
    ["a provider the same program is signed in to", "signin.acme", true],
    ["a key", "api.k1", false],
  ])(
    "asleep on its program's own sign-in and woken on %s, it goes on with its conversation only where the program still holds the sign-in",
    async (_, name, resumes) => {
      const fake = fakeWorld(FAKE_START);
      const say = (b: Bench, words: string) =>
        b.roster.say(
          {
            tendy: b.roster.root()!,
            words,
            id: sayOf(words),
            goes: "now",
            files: [],
            pointed: [],
          },
          [],
          "here",
        );
      const first = await bench(fake);
      await say(first, "hello");
      const token = await named(first, first.roster.root()!);
      await first.stop();
      const credential = {
        kind: "tag" as const,
        name: CredentialName.spelled(name),
      };
      const again = await bench(fake, {
        ...OPEN,
        credentials: [
          { account: { program: STAND_IN, credential }, resets: [] },
        ],
        providerSets: [
          {
            routes: [
              { program: STAND_IN, credential, model: null, effort: null },
            ],
            serves: [GARDENER],
          },
        ],
      });
      await say(again, "still there?");
      const plan = again.program.launches()[0]!;
      expect([plan.route.credential, plan.resume]).toEqual([
        credential,
        resumes ? { kind: "continue", token } : null,
      ]);
      await again.stop();
    },
  );

  test("a spawn models refuses leaves it asleep in the refusal's words, launching nothing and writing nothing", async () => {
    const b = await bench(fakeWorld(FAKE_START), {
      ...OPEN,
      fence: { ...ANYTHING, programs: [] },
    });
    const revision = b.writer.doc().revision;
    const woken = await b.roster.wake(b.roster.root()!);
    const said = await b.roster.say(
      {
        tendy: b.roster.root()!,
        words: "hello",
        id: sayOf("hello"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    expect([
      woken,
      kindOf(said),
      b.program.launches().length,
      b.writer.doc().revision,
    ]).toEqual([
      { kind: "asleep", why: "Not available to this role." },
      "unreachable",
      0,
      revision,
    ]);
    await b.stop();
  });
});

describe("a Tendy that waits for the person's answer about its project", () => {
  const texts = (b: Bench): readonly string[] =>
    b.program.deliveries().map((one) => one.text);
  const tell = (b: Bench, tendy: TendyId, words: string): Promise<Answer> =>
    b.roster.say(
      { tendy, words, id: sayOf(words), goes: "now", files: [], pointed: [] },
      [],
      "here",
    );
  const until = async (holds: () => boolean): Promise<void> => {
    for (let tries = 0; tries < 500 && !holds(); tries += 1) await settle();
  };

  test("where it does not start after the answer, its conversation says why, and it hears all it was told once it is told more and can start", async () => {
    const setup = { ...OPEN, hasToSay: true, launches: "none" as const };
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake, setup);
    const tendy = await builderUnder(b, b.roster.root()!);
    setup.hasToSay = false;
    await b.roster.goesOn(tendy);
    expect(JSON.stringify(await b.rows(tendy))).toContain(
      `Tend could not start this agent, so what it was told waits for you to send it something: ${nameIn(b, tendy)} could not be launched again: stand-in did not start: the program is not installed`,
    );
    await b.stop();
    const again = await bench(fake);
    await tell(again, tendy, "Go on.");
    await until(() => texts(again).length > 0);
    expect(texts(again)[0]).toEndWith("build the shelf");
    await again.stop();
  });

  test("where no provider could run it, it goes on by itself once one can, and not before", async () => {
    const setup = { ...OPEN, hasToSay: true, fence: ANYTHING };
    const b = await bench(fakeWorld(FAKE_START), setup);
    const tendy = await builderUnder(b, b.roster.root()!);
    setup.hasToSay = false;
    setup.fence = { ...ANYTHING, programs: [] };
    await b.roster.goesOn(tendy);
    b.roster.provided([]);
    for (let tries = 0; tries < 20; tries += 1) await settle();
    expect(texts(b)).toEqual([]);
    setup.fence = ANYTHING;
    b.roster.provided([]);
    await until(() => texts(b).length > 0);
    expect(texts(b)).toHaveLength(1);
    expect(texts(b)[0]).toEndWith("build the shelf");
    expect(JSON.stringify(await b.rows(tendy))).toContain(
      "what it was told waits for a provider that can run it",
    );
    await b.stop();
  });

  test("where every account is used up, it goes on by itself once the first is free again, and not before", async () => {
    const setup = { ...OPEN, hasToSay: true };
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake, setup);
    const tendy = await builderUnder(b, b.roster.root()!);
    setup.hasToSay = false;
    const start = b.choices.providerStart(tendy, BUILDER);
    if (start.kind !== "route") throw new Error("Expected a route");
    await b.choices.mark(
      {
        program: start.route.program,
        credential: start.route.credential,
      },
      {
        kind: "spent",
        window: WindowName.spelled("five_hour"),
        resets: stampOf(fake.clock.now() + 60 * 60_000),
        reason: null,
      },
    );
    await b.roster.goesOn(tendy);
    fake.clock.advance(59 * 60_000);
    for (let tries = 0; tries < 20; tries += 1) await settle();
    expect(texts(b)).toEqual([]);
    fake.clock.advance(61_000);
    await until(() => texts(b).length > 0);
    expect(texts(b)[0]).toEndWith("build the shelf");
    await b.stop();
  });

  test("a snoozed one that is free to run is not looked at again until its snooze ends", async () => {
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake);
    const garden = await unbriefedUnder(b, b.roster.root()!);
    await b.roster.snoozeInto({
      garden,
      until: stampOf(FAKE_START + 24 * 60 * 60_000),
      by: PERSON,
      why: "",
      above: [],
      role: GARDENER,
    });
    const inside = await builderUnder(b, garden);
    await settle();
    const armed = fake.clock.pending().length;
    b.roster.provided([garden, inside]);
    await settle();
    expect(fake.clock.pending()).toHaveLength(armed);
    await b.stop();
  });

  test.each(["the same daemon", "a restart"])(
    "freed while its garden is snoozed, it goes on as the snooze ends, and not before, through %s",
    async (through) => {
      const setup = { ...OPEN, hasToSay: true, fence: ANYTHING };
      const fake = fakeWorld(FAKE_START);
      let b = await bench(fake, setup);
      const garden = await unbriefedUnder(b, b.roster.root()!);
      const tendy = await builderUnder(b, garden);
      setup.hasToSay = false;
      setup.fence = { ...ANYTHING, programs: [] };
      await b.roster.goesOn(tendy);
      await b.roster.snoozeInto({
        garden,
        until: stampOf(FAKE_START + 24 * 60 * 60_000),
        by: PERSON,
        why: "",
        above: [],
        role: GARDENER,
      });
      setup.fence = ANYTHING;
      b.roster.provided([]);
      if (through === "a restart") {
        await b.stop();
        b = await bench(fake, setup);
        b.roster.provided([]);
      }
      for (let tries = 0; tries < 60; tries += 1) await settle();
      expect([texts(b), b.roster.sleepsUnprovided(tendy)]).toEqual([[], true]);
      const woke = await b.roster.wakeOut(
        garden,
        () => ({ why: "clock", alone: 0, waiting: 0 }),
        "anyoneElse",
      );
      expect(woke.kind).toBe("woken");
      await until(() => texts(b).length > 0);
      expect(texts(b)).toHaveLength(1);
      expect(texts(b)[0]).toEndWith("build the shelf");
      expect(b.roster.sleepsUnprovided(tendy)).toBe(false);
      await b.stop();
    },
  );

  test("freed by a choice made before Tend started again, it goes on, and one with nothing to hear is not started", async () => {
    const setup = { ...OPEN, hasToSay: true };
    const b = await bench(fakeWorld(FAKE_START), setup);
    const root = b.roster.root()!;
    const tendy = await builderUnder(b, root);
    setup.hasToSay = false;
    b.roster.provided([tendy, root]);
    await until(() => texts(b).length > 0);
    expect(texts(b)).toEqual(["build the shelf"]);
    expect(b.program.launches()).toHaveLength(1);
    await b.stop();
  });

  test("goes on by itself where the person answers just as it is started, and stays on record where Tend stops before that", async () => {
    const setup: Setup = { ...OPEN, hasToSay: "says at once", wentOn: [] };
    const b = await bench(fakeWorld(FAKE_START), setup);
    const tendy = await builderUnder(b, b.roster.root()!);
    await until(() => setup.wentOn.length > 0);
    expect([texts(b), setup.wentOn]).toEqual([["build the shelf"], [tendy]]);
    await b.stop();
    await b.roster.goesOn(tendy);
    expect(setup.wentOn).toEqual([tendy]);
  });

  test("keeps no look at the person's screen, and no more files than its program takes", async () => {
    const setup = { ...OPEN, hasToSay: true };
    const b = await bench(fakeWorld(FAKE_START), setup);
    const tendy = await builderUnder(b, b.roster.root()!);
    const sight = await b.roster.say(
      {
        tendy,
        words: "Look here.",
        id: sayOf("Look here."),
        goes: "now",
        files: [],
        pointed: [],
        seen: { app: "Shelf", window: "Books" } as never,
      },
      [],
      "here",
    );
    const image = {
      id: "f",
      name: "a.png",
      mimeType: "image/png",
      sizeBytes: 1,
      path: "/a.png",
    } as never;
    const many = await b.roster.say(
      {
        tendy,
        words: "All of these.",
        id: sayOf("All of these."),
        goes: "now",
        files: [],
        pointed: [],
      },
      Array.from({ length: 5 }, () => image),
      "here",
    );
    expect([kindOf(sight), JSON.stringify(many)]).toEqual([
      "unreachable",
      expect.stringContaining("can carry at most 4 images"),
    ]);
    setup.hasToSay = false;
    await b.roster.goesOn(tendy);
    expect(texts(b)).toEqual(["build the shelf"]);
    await b.stop();
  });

  test("one that never began goes on when Tend starts, also where Tend stopped before it could wait again", async () => {
    const fake = fakeWorld(FAKE_START);
    const first = await bench(fake, { ...OPEN, hasToSay: true });
    const tendy = await builderUnder(first, first.roster.root()!);
    await first.stop();
    const again = await bench(fake);
    await until(() => texts(again).length > 0);
    expect(texts(again)).toEqual([String(recordOf(again, tendy).brief)]);
    await again.stop();
  });

  test("no other is started with Tend: not one that has worked and rests, and not one that never began in a snoozed garden", async () => {
    const fake = fakeWorld(FAKE_START);
    const setup = { ...OPEN, hasToSay: false as boolean };
    const first = await bench(fake, setup);
    const worked = await builderUnder(first, first.roster.root()!);
    await conversed(first, worked);
    setup.hasToSay = true;
    const asleep = await builderUnder(first, first.roster.root()!);
    await first.roster.snoozeInto({
      garden: asleep,
      until: new Date(FAKE_START + 60 * 60_000).toISOString() as At,
      by: PERSON,
      why: "",
      above: [],
      role: GARDENER,
    });
    await first.stop();
    const again = await bench(fake);
    for (let turn = 0; turn < 60; turn += 1) await settle();
    expect(again.program.launches()).toEqual([]);
    await again.stop();
  });

  test("a helper is told what the one it helps says to it while it waits", async () => {
    const setup = {
      ...OPEN,
      registry: helpedBySafety(REGISTRY),
      hasToSay: true,
      lookedFor: [],
    };
    const b = await bench(fakeWorld(FAKE_START), setup);
    const helper = await helperOf(b, b.roster.root()!);
    const looks = setup.lookedFor.length;
    expect(kindOf(await tell(b, helper, "Look at this call."))).toBe("queued");
    await until(() => false);
    expect(setup.lookedFor).toHaveLength(looks + 1);
    setup.hasToSay = false;
    await b.roster.goesOn(helper);
    expect(texts(b)).toEqual(["Look at this call."]);
    await b.stop();
  });

  test("a fork is taken from its starter's conversation once the person has said, and is told its brief as any fork is", async () => {
    const setup = { ...OPEN, can: { ...STEERS, fork: true }, hasToSay: false };
    const b = await bench(fakeWorld(FAKE_START), setup);
    const starter = await builderUnder(b, b.roster.root()!);
    await conversed(b, starter);
    const launches = b.program.launches().length;
    setup.hasToSay = true;
    const fork = startedTendy(
      await b.roster.startForked(
        {
          name: null,
          role: BUILDER,
          parent: starter,
          brief: "build the first shelf",
          machine: "local",
          route: null,
          works: { kind: "garden" },
          once: null,
          reads: { kind: "tip" },
          tells: "nobody",
          reach: "all",
        },
        starter,
      ),
    );
    await until(() => {
      b.program.carryOn();
      return b.roster.state(starter).kind === "idle";
    });
    for (let turn = 0; turn < 40; turn += 1) await settle();
    expect(b.program.launches()).toHaveLength(launches);
    expect(b.roster.state(fork)).toEqual({
      kind: "waits",
      forStep: "an answer about acme/shop's own settings",
    });
    expect(await tell(b, fork, "Hurry.")).toMatchObject({
      refusal: { why: expect.stringContaining("an answer about acme/shop") },
    });
    setup.hasToSay = false;
    await b.roster.goesOn(fork);
    expect([
      b.program.launches().at(-1)!.resume?.kind,
      texts(b).at(-1)?.includes("Your brief: build the first shelf"),
    ]).toEqual(["fork", true]);
    await b.stop();
  });
});

describe("a Tendy whose role is gone from the code folder", () => {
  test("stays asleep, naming the role, and launches nothing", async () => {
    const fake = fakeWorld(FAKE_START);
    const first = await bench(fake);
    const tendy = await builderUnder(first, first.roster.root()!);
    await named(first, tendy);
    await first.stop();
    const again = await bench(fake, {
      ...OPEN,
      registry: changed(REGISTRY, BUILDER, () => null),
    });
    expect([
      await again.roster.wake(tendy),
      again.program.launches().length,
    ]).toEqual([
      {
        kind: "asleep",
        why: `${nameIn(again, tendy)} wears the role builder, which is no longer in the code folder`,
      },
      0,
    ]);
    await again.stop();
  });
});

const heldOwners = async (b: Bench): Promise<readonly TendyId[]> => {
  const held = await b.trees.held();
  if (held.kind !== "held") throw new Error(JSON.stringify(held));
  return held.held.map((one) => one.owner);
};

const recordOf = (
  b: Bench,
  tendy: TendyId,
): { readonly [field: string]: Json } =>
  b.writer.doc().part(partKey(["roster", "tendies", tendy])) as {
    readonly [field: string]: Json;
  };

const keptToken = (b: Bench, tendy: TendyId): string | null =>
  (recordOf(b, tendy).conversation as { token: string } | null)?.token ?? null;

const branchOf = (tendy: TendyId): Branch => parseBranch(tendy) as Branch;

describe("a draft: a garden that waits to begin", () => {
  const texts = (b: Bench): readonly string[] =>
    b.program.deliveries().map((one) => one.text);
  const drafting = (b: Bench, over: Partial<DraftStart>): DraftStart => ({
    name: "Tidy the shelf",
    role: BUILDER,
    parent: b.roster.root()!,
    ...over,
  });
  const inARepository = async (fake: FakeWorld, setup: Setup) => {
    const b = await bench(fake, setup);
    choose(setup, b.roster.root()!, REMOTE);
    return b;
  };
  const drafted = async (b: Bench): Promise<TendyId> =>
    startedTendy(await b.roster.startDraft(drafting(b, {}), PERSON, BLANK));
  const BY_PERSON = { by: PERSON, pressed: null, from: "here" } as const;
  const BLANK = () => ({ kind: "opens", parts: new Map() }) as const;
  const says = (tendy: TendyId, words: string) =>
    ({
      tendy,
      words,
      id: sayOf(words),
      goes: "now",
      files: [],
      pointed: [],
    }) as const;

  test("it stands on the roster under its name, waits for someone to begin it, and holds no worktree and runs no program", async () => {
    const b = await inARepository(fakeWorld(FAKE_START), worktreeSetup());
    const launches = b.program.launches().length;
    const tendy = await drafted(b);
    const entry = b.roster.roster().entries.find((one) => one.id === tendy)!;
    expect([entry.name, entry.worktree, entry.state]).toEqual([
      "Tidy the shelf",
      null,
      { kind: "waits", forStep: "someone to begin it" },
    ]);
    expect([await heldOwners(b), b.program.launches().length]).toEqual([
      [],
      launches,
    ]);
    await b.stop();
  });

  test("begun with a brief, it is placed in a worktree of its repository, launched once and told the brief, and is a draft no more", async () => {
    const b = await inARepository(fakeWorld(FAKE_START), worktreeSetup());
    const tendy = await drafted(b);
    const begun = await b.roster.begin(tendy, "Tidy it by colour.", BY_PERSON);
    const again = await b.roster.begin(tendy, "Tidy it by size.", BY_PERSON);
    const entry = b.roster.roster().entries.find((one) => one.id === tendy)!;
    expect([begun, entry.worktree, b.roster.isDraft(tendy)]).toEqual([
      { kind: "done", done: { begun: tendy } as never },
      `${TREES}/${tendy}`,
      false,
    ]);
    expect(texts(b)).toEqual(["Tidy it by colour."]);
    expect(again).toEqual(
      refused(
        "invalid",
        "Tidy the shelf is not a draft: it has begun already, so say it to Tidy the shelf instead",
      ),
    );
    await b.stop();
  });

  const answers = async (
    b: Bench,
    setup: Setup,
    tendy: TendyId,
  ): Promise<void> => {
    setup.hasToSay = false;
    await b.roster.goesOn(tendy);
    await settledTurns();
  };
  const settledTurns = async (): Promise<void> => {
    for (let turn = 0; turn < 40; turn += 1)
      await new Promise<void>((next) => setImmediate(next));
  };

  test("begun where the person has yet to say what agents use of the project, it is told its brief once they have", async () => {
    const setup = {
      ...worktreeSetup(),
      hasToSay: true,
    };
    const b = await inARepository(fakeWorld(FAKE_START), setup);
    const tendy = await drafted(b);
    const begun = await b.roster.begin(tendy, "Tidy it by colour.", BY_PERSON);
    await settledTurns();
    expect([
      JSON.stringify(begun).includes("waits for an answer about acme/shop"),
      b.roster.isDraft(tendy),
      texts(b),
    ]).toEqual([true, false, []]);
    await answers(b, setup, tendy);
    expect(texts(b)).toEqual(["Tidy it by colour."]);
    await b.stop();
  });

  test("begun there with the person's own words, it hears just those once they have said", async () => {
    const setup = {
      ...worktreeSetup(),
      hasToSay: true,
    };
    const b = await inARepository(fakeWorld(FAKE_START), setup);
    const tendy = await drafted(b);
    const said = await b.roster.say(
      says(tendy, "Start with books"),
      [],
      "here",
    );
    expect(texts(b)).toEqual([]);
    await answers(b, setup, tendy);
    expect([kindOf(said), texts(b)]).toEqual(["queued", ["Start with books"]]);
    await b.stop();
  });

  test("begun there with no words, it is told to do what its cards say once they have said", async () => {
    const setup = {
      ...worktreeSetup(),
      cards: () => ["ticket"],
      hasToSay: true,
    };
    const b = await inARepository(fakeWorld(FAKE_START), setup);
    const tendy = await drafted(b);
    await b.roster.begin(tendy, "", BY_PERSON);
    await answers(b, setup, tendy);
    expect(texts(b)).toEqual([
      expect.stringContaining(
        "Your board held a card before you began: ticket.",
      ),
    ]);
    await b.stop();
  });

  test("the person's words begin it and are what it hears", async () => {
    const b = await inARepository(fakeWorld(FAKE_START), worktreeSetup());
    const tendy = await drafted(b);
    const said = await b.roster.say(
      says(tendy, "Start with books"),
      [],
      "here",
    );
    const entry = b.roster.roster().entries.find((one) => one.id === tendy)!;
    expect([kindOf(said), entry.worktree, texts(b)]).toEqual([
      "done",
      `${TREES}/${tendy}`,
      ["Start with books"],
    ]);
    await b.stop();
  });

  test("anything else that would wake it, such as mail, is told it is a draft, and it stays one", async () => {
    const b = await inARepository(fakeWorld(FAKE_START), worktreeSetup());
    const tendy = await drafted(b);
    const woken = await b.roster.wake(tendy);
    expect([woken, b.roster.isDraft(tendy), await heldOwners(b)]).toEqual([
      {
        kind: "asleep",
        why: "Tidy the shelf is a draft and waits for someone to begin it",
      },
      true,
      [],
    ]);
    await b.stop();
  });

  test("two begins at once place it once, launch it once and tell it one brief; the other is refused", async () => {
    const b = await inARepository(fakeWorld(FAKE_START), worktreeSetup());
    const tendy = await drafted(b);
    const before = b.program.launches().length;
    const both = await Promise.all([
      b.roster.begin(tendy, "One", BY_PERSON),
      b.roster.begin(tendy, "Two", BY_PERSON),
    ]);
    expect([
      both.map(kindOf).filter((one) => one === "done").length,
      b.program.launches().length - before,
      (await heldOwners(b)).length,
      texts(b).length,
    ]).toEqual([1, 1, 1, 1]);
    await b.stop();
  });

  test("after a restart it is still a draft, launches nothing, and begins as before", async () => {
    const fake = fakeWorld(FAKE_START);
    const setup = worktreeSetup();
    const b = await inARepository(fake, setup);
    const tendy = await drafted(b);
    await b.stop();
    const again = await inARepository(fake, setup);
    const stood = [
      again.roster.isDraft(tendy),
      again.program.launches().length,
      again.roster.state(tendy),
    ];
    const begun = await again.roster.begin(
      tendy,
      "Tidy it by colour.",
      BY_PERSON,
    );
    expect(stood).toEqual([
      true,
      0,
      { kind: "waits", forStep: "someone to begin it" },
    ]);
    expect([kindOf(begun), texts(again)]).toEqual([
      "done",
      ["Tidy it by colour."],
    ]);
    await again.stop();
  });

  test("ended before it began, it goes to the archive, and brought back it is a draft again", async () => {
    const b = await inARepository(fakeWorld(FAKE_START), worktreeSetup());
    const tendy = await drafted(b);
    const ended = await b.roster.end(tendy, PERSON, "not now");
    const gone = b.roster.roster().entries.some((one) => one.id === tendy);
    const back = await b.roster.restore(tendy, PERSON);
    expect([
      kindOf(ended),
      gone,
      kindOf(back),
      b.roster.isDraft(tendy),
    ]).toEqual(["done", false, "done", true]);
    await b.stop();
  });

  test("a role that does not exist and a name already taken are refused, and nothing stands on the roster", async () => {
    const b = await inARepository(fakeWorld(FAKE_START), worktreeSetup());
    const before = b.roster.roster().entries.length;
    const refusals = await Promise.all([
      b.roster.startDraft(
        drafting(b, { role: RoleId.spelled("nobody") }),
        PERSON,
        BLANK,
      ),
      b.roster.startDraft(
        drafting(b, { name: nameIn(b, b.roster.root()!) }),
        PERSON,
        BLANK,
      ),
    ]);
    expect(refusals.map((one) => one.kind)).toEqual(["refused", "refused"]);
    expect(b.roster.roster().entries.length).toBe(before);
    await b.stop();
  });

  const launchHeld = (): {
    readonly launches: HeldLaunch;
    readonly reached: Promise<void>;
    readonly go: () => void;
  } => {
    const reached = Promise.withResolvers<void>();
    const go = Promise.withResolvers<void>();
    return {
      launches: { reached: reached.resolve, go: go.promise },
      reached: reached.promise,
      go: () => go.resolve(),
    };
  };
  const stands = async (b: Bench, tendy: TendyId) => ({
    draft: b.roster.isDraft(tendy),
    worktree: recordOf(b, tendy).worktree,
    brief: recordOf(b, tendy).brief,
    routes: recordOf(b, tendy).routes,
    run: b.ran.live(tendy) === null ? "none" : "running",
    held: await heldOwners(b),
  });
  const UNTOUCHED = {
    draft: true,
    worktree: null,
    brief: "",
    routes: null,
    run: "none",
    held: [],
  };
  const told = (b: Bench): Promise<TendyId> =>
    b.roster
      .startDraft(
        drafting(b, {}),
        {
          kind: "tendy",
          tendy: b.roster.root()!,
        },
        BLANK,
      )
      .then(startedTendy);
  const owesResult = (record: { readonly [field: string]: Json }): boolean =>
    "obligations" in record;
  const readingSetup = (): Setup => {
    const setup = worktreeSetup();
    return {
      ...setup,
      registry: changed(setup.registry, BUILDER, (role) => ({
        ...role,
        worksIn: { kind: "reading" },
      })),
    };
  };

  test("begun while its program cannot be launched, it says so and is a draft that holds nothing; begun again, it hears its brief", async () => {
    const fake = fakeWorld(FAKE_START);
    const setup = worktreeSetup();
    const b = await inARepository(fake, { ...setup, launches: "none" });
    const tendy = await drafted(b);
    const begun = [
      await b.roster.begin(tendy, "Tidy it by colour.", BY_PERSON),
      await b.roster.begin(tendy, "Tidy it by size.", BY_PERSON),
      await b.roster.say(says(tendy, "Start with books"), [], "here"),
    ];
    const stood = await stands(b, tendy);
    await b.stop();
    const again = await inARepository(fake, setup);
    const second = await again.roster.begin(
      tendy,
      "Tidy it by colour.",
      BY_PERSON,
    );
    expect([begun.map(kindOf), stood]).toEqual([
      ["unreachable", "unreachable", "unreachable"],
      UNTOUCHED,
    ]);
    expect([kindOf(second), again.roster.isDraft(tendy), texts(again)]).toEqual(
      ["done", false, ["Tidy it by colour."]],
    );
    await again.stop();
  });

  test("a stop of Tend while its program is launched leaves it a draft, and begun after the restart it hears its brief once", async () => {
    const fake = fakeWorld(FAKE_START);
    const setup = worktreeSetup();
    const held = launchHeld();
    const b = await inARepository(fake, { ...setup, launches: held.launches });
    const tendy = await drafted(b);
    const beginning = b.roster.begin(tendy, "Tidy it by colour.", BY_PERSON);
    await held.reached;
    const stopping = b.stop();
    held.go();
    await stopping;
    const cut = await beginning;
    const again = await inARepository(fake, setup);
    const draft = again.roster.isDraft(tendy);
    const begun = await again.roster.begin(
      tendy,
      "Tidy it by colour.",
      BY_PERSON,
    );
    expect([kindOf(cut), draft, kindOf(begun), texts(again)]).toEqual([
      "unreachable",
      true,
      "done",
      ["Tidy it by colour."],
    ]);
    await again.stop();
  });

  test("ended while its worktree is being kept, it is ended with no run and leaves no worktree", async () => {
    const b = await inARepository(fakeWorld(FAKE_START), worktreeSetup());
    const tendy = await drafted(b);
    const keeping = b.paused(
      (record) => record.id === tendy && typeof record.worktree === "string",
    );
    const beginning = b.roster.begin(tendy, "Tidy it by colour.", BY_PERSON);
    await keeping.reached;
    const ending = b.roster.end(tendy, PERSON, "not now");
    await settle();
    keeping.go();
    expect([
      kindOf(await beginning),
      kindOf(await ending),
      recordOf(b, tendy).kind,
      await heldOwners(b),
      b.program.launches().length,
    ]).toEqual(["gone", "done", "ended", [], 0]);
    await b.stop();
  });

  test("ended while its program is launched, it is ended, hears no brief and leaves no worktree", async () => {
    const held = launchHeld();
    const b = await inARepository(fakeWorld(FAKE_START), {
      ...worktreeSetup(),
      launches: held.launches,
    });
    const tendy = await drafted(b);
    const beginning = b.roster.begin(tendy, "Tidy it by colour.", BY_PERSON);
    await held.reached;
    const ending = b.roster.end(tendy, PERSON, "not now");
    await settle();
    held.go();
    expect([
      kindOf(await beginning),
      kindOf(await ending),
      recordOf(b, tendy).kind,
      await heldOwners(b),
      texts(b),
    ]).toEqual(["gone", "done", "ended", [], []]);
    await b.stop();
  });

  test("a begin whose record cannot be kept is refused, and it is a draft that holds nothing and can begin later", async () => {
    const b = await inARepository(fakeWorld(FAKE_START), worktreeSetup());
    const tendy = await drafted(b);
    b.unkept(
      (record) => record.id === tendy && typeof record.worktree === "string",
    );
    const begun = await b.roster.begin(tendy, "Tidy it by colour.", BY_PERSON);
    const stood = await stands(b, tendy);
    b.unkept(() => false);
    const second = await b.roster.begin(tendy, "Tidy it by colour.", BY_PERSON);
    expect([kindOf(begun), stood, kindOf(second), texts(b)]).toEqual([
      "unreachable",
      UNTOUCHED,
      "done",
      ["Tidy it by colour."],
    ]);
    await b.stop();
  });

  test("two begins at once of one that cannot be launched both hear why, and neither that it has begun", async () => {
    const b = await inARepository(fakeWorld(FAKE_START), {
      ...worktreeSetup(),
      launches: "none",
    });
    const tendy = await drafted(b);
    const both = await Promise.all([
      b.roster.begin(tendy, "One", BY_PERSON),
      b.roster.begin(tendy, "Two", BY_PERSON),
    ]);
    expect(both.map(kindOf)).toEqual(["unreachable", "unreachable"]);
    expect(both[1]).toEqual(both[0]!);
    await b.stop();
  });

  test("a begin that cannot be kept once its program runs ends that program, and it is a draft that holds nothing and can begin later", async () => {
    const b = await inARepository(fakeWorld(FAKE_START), worktreeSetup());
    const tendy = await told(b);
    b.unkept(owesResult);
    const begun = await b.roster.begin(tendy, "Tidy it by colour.", BY_PERSON);
    const stood = await stands(b, tendy);
    b.unkept(() => false);
    const second = await b.roster.begin(tendy, "Tidy it by colour.", BY_PERSON);
    expect([kindOf(begun), stood, kindOf(second), texts(b)]).toEqual([
      "unreachable",
      UNTOUCHED,
      "done",
      ["Tidy it by colour."],
    ]);
    await b.stop();
  });

  test("ended while its begin is being kept, it is ended, hears no brief and owes nobody", async () => {
    const b = await inARepository(fakeWorld(FAKE_START), worktreeSetup());
    const tendy = await told(b);
    const keeping = b.paused(owesResult);
    const beginning = b.roster.begin(tendy, "Tidy it by colour.", BY_PERSON);
    await keeping.reached;
    const ended = await b.roster.end(tendy, PERSON, "not now");
    keeping.go();
    expect([
      kindOf(await beginning),
      kindOf(ended),
      b.roster.finishing(tendy),
      await heldOwners(b),
      texts(b),
    ]).toEqual(["gone", "done", "none", [], []]);
    await b.stop();
  });

  test("it has not begun until it was told its brief, so what waits for it waits until then", async () => {
    const held = launchHeld();
    const b = await inARepository(fakeWorld(FAKE_START), {
      ...worktreeSetup(),
      launches: held.launches,
    });
    const tendy = await told(b);
    const before = b.roster.waitsToBegin(tendy);
    const keeping = b.paused(owesResult);
    const beginning = b.roster.begin(tendy, "Tidy it by colour.", BY_PERSON);
    await held.reached;
    held.go();
    await keeping.reached;
    const during = [
      b.talks.of(tendy) === null ? "closed" : "open",
      b.roster.waitsToBegin(tendy),
      (await b.roster.wake(tendy)).kind,
    ];
    keeping.go();
    await beginning;
    expect([before, during, b.roster.waitsToBegin(tendy), texts(b)]).toEqual([
      true,
      ["open", true, "asleep"],
      false,
      ["Tidy it by colour."],
    ]);
    await b.stop();
  });

  test("the person's words said while its brief is on its way are heard after the brief, and mail waits meanwhile", async () => {
    const setup = readingSetup();
    const go = Promise.withResolvers<void>();
    const reading = Promise.withResolvers<void>();
    const running = { yet: () => false };
    const b = await inARepository(fakeWorld(FAKE_START), {
      ...setup,
      repo: {
        ...setup.repo,
        read: async (dir, at, pin, signal) => {
          if (running.yet()) {
            reading.resolve();
            await go.promise;
          }
          return setup.repo.read(dir, at, pin, signal);
        },
      },
    });
    const tendy = await drafted(b);
    choose(setup, tendy, REMOTE);
    running.yet = () => b.program.launches().length > 0;
    const beginning = b.roster.begin(tendy, "Read it.", BY_PERSON);
    await reading.promise;
    const during = [
      b.roster.isDraft(tendy),
      b.roster.waitsToBegin(tendy),
      (await b.roster.wake(tendy)).kind,
    ];
    const saying = b.roster.say(says(tendy, "Start with books"), [], "here");
    go.resolve();
    expect([during, kindOf(await beginning), kindOf(await saying)]).toEqual([
      [false, true, "asleep"],
      "done",
      "done",
    ]);
    expect(texts(b)).toEqual(["Read it.", "Start with books"]);
    await b.stop();
  });

  test("only the person, the Tendy that drafted it and the one whose garden it stands in begin it or write on it", async () => {
    const setup = worktreeSetup();
    const b = await inARepository(fakeWorld(FAKE_START), setup);
    const home = b.roster.root()!;
    choose(setup, home, REMOTE);
    const other = await builderUnder(b, home);
    const starter = await builderUnder(b, home);
    const by = (tendy: TendyId): Hand => ({ kind: "tendy", tendy });
    const tendy = startedTendy(
      await b.roster.startDraft(drafting(b, {}), by(starter), BLANK),
    );
    const may = [PERSON, by(starter), by(home), by(other)].map(
      (hand) => b.roster.cardRefusal(tendy, hand, null) === null,
    );
    const begun = await b.roster.begin(tendy, "Mine now.", {
      ...BY_PERSON,
      by: by(other),
    });
    expect([may, kindOf(begun), b.roster.isDraft(tendy)]).toEqual([
      [true, true, true, false],
      "denied",
      true,
    ]);
    await b.stop();
  });

  test("once it has begun Tend looks again, so the mail that waited is let in", async () => {
    const b = await inARepository(fakeWorld(FAKE_START), worktreeSetup());
    const tendy = await drafted(b);
    const beginning = b.roster.begin(tendy, "Tidy it by colour.", BY_PERSON);
    let whileWaiting = b.touches();
    while (b.roster.waitsToBegin(tendy)) {
      whileWaiting = b.touches();
      await Promise.resolve();
    }
    await beginning;
    expect(b.touches()).toBeGreaterThan(whileWaiting);
    await b.stop();
  });

  test("begun by a press, it hears its brief as that press of the person's, and a press drawn by a Tendy that may not begin it is refused", async () => {
    const b = await inARepository(fakeWorld(FAKE_START), worktreeSetup());
    const tendy = await drafted(b);
    const pressed = (drawnBy: Maker) =>
      ({
        label: "Go",
        tool: "garden.begin",
        input: {},
        region: RegionId.spelled("canvas"),
        drawnBy,
        at: b.fake.clock.now() as never,
      }) as const;
    const press = (drawnBy: Maker) =>
      b.roster.begin(tendy, "Tidy it by colour.", {
        ...BY_PERSON,
        pressed: pressed(drawnBy),
      });
    const stranger = await press({
      kind: "tendy",
      tendy: TendyId.spelled("t-stranger"),
    });
    const card = b.roster.cardRefusal(
      tendy,
      PERSON,
      pressed({ kind: "tendy", tendy: TendyId.spelled("t-stranger") }),
    );
    const home = await press({ kind: "tendy", tendy: b.roster.root()! });
    const said = (await b.rows(tendy)).filter(
      (row) => (row as { kind: string }).kind === "person",
    ) as unknown as readonly { how: { kind: string } }[];
    expect([
      kindOf(stranger),
      card === null ? "taken" : kindOf(card),
      kindOf(home),
      said.map((row) => row.how.kind),
    ]).toEqual(["denied", "denied", "done", ["pressed"]]);
    await b.stop();
  });

  test("no mail is let in between its begin and the person's words that began it", async () => {
    const b = await inARepository(fakeWorld(FAKE_START), worktreeSetup());
    const tendy = await drafted(b);
    let said = false;
    let gap = false;
    const saying = b.roster
      .say(says(tendy, "Start with books"), [], "here")
      .finally(() => {
        said = true;
      });
    while (!said) {
      if (!b.roster.waitsToBegin(tendy) && texts(b).length === 0) gap = true;
      await Promise.resolve();
    }
    await saying;
    expect([gap, b.roster.waitsToBegin(tendy), texts(b)]).toEqual([
      false,
      false,
      ["Start with books"],
    ]);
    await b.stop();
  });

  test("its brief is kept with where the person who began it sat", async () => {
    const b = await inARepository(fakeWorld(FAKE_START), worktreeSetup());
    const tendy = await drafted(b);
    await b.roster.begin(tendy, "Tidy it by colour.", {
      ...BY_PERSON,
      from: "linked",
    });
    const said = (await b.rows(tendy)).find(
      (row) => (row as { kind: string }).kind === "person",
    ) as unknown as { how: Json };
    expect(said.how).toEqual({ kind: "typed", from: "linked" });
    await b.stop();
  });

  test("words stopped while it begins do not let mail in ahead of the words said after them", async () => {
    const held = launchHeld();
    const b = await inARepository(fakeWorld(FAKE_START), {
      ...worktreeSetup(),
      launches: held.launches,
    });
    const tendy = await drafted(b);
    const one = b.roster.say(says(tendy, "One"), [], "here");
    await held.reached;
    await b.roster.stop(tendy, PERSON);
    let heard = false;
    let gap = false;
    const two = b.roster.say(says(tendy, "Two"), [], "here").finally(() => {
      heard = true;
    });
    held.go();
    while (!heard) {
      if (!b.roster.waitsToBegin(tendy) && texts(b).length === 0) gap = true;
      await Promise.resolve();
    }
    expect([kindOf(await one), kindOf(await two), gap, texts(b)]).toEqual([
      "denied",
      "done",
      false,
      ["Two"],
    ]);
    await b.stop();
  });

  test("a draft refused for its cards leaves nothing behind", async () => {
    const b = await inARepository(fakeWorld(FAKE_START), worktreeSetup());
    const kept = () => [...b.writer.doc().keys()].sort();
    const before = kept();
    const refusal = await b.roster.startDraft(drafting(b, {}), PERSON, () => ({
      kind: "refused",
      answer: refused("invalid", "no such part"),
    }));
    const again = await drafted(b);
    expect([kindOf(refusal), b.roster.isDraft(again)]).toEqual([
      "invalid",
      true,
    ]);
    await b.roster.end(again, PERSON, "not now");
    expect(
      kept().filter((key) => !before.includes(key) && !key.includes(again)),
    ).toEqual([]);
    await b.stop();
  });

  test("begun with no words, it is told by Tend to do what its cards say; with no cards either it is refused and stays a draft", async () => {
    const setup = worktreeSetup();
    const bare = await inARepository(fakeWorld(FAKE_START), setup);
    const empty = await drafted(bare);
    const refusal = await bare.roster.begin(empty, " ", BY_PERSON);
    const stood = await stands(bare, empty);
    await bare.stop();
    const b = await inARepository(fakeWorld(FAKE_START), {
      ...worktreeSetup(),
      cards: () => ["ticket"],
    });
    const tendy = await drafted(b);
    const begun = await b.roster.begin(tendy, "", BY_PERSON);
    const rows = (await b.rows(tendy)) as unknown as readonly {
      kind: string;
    }[];
    expect([kindOf(refusal), stood]).toEqual(["invalid", UNTOUCHED]);
    expect([
      kindOf(begun),
      texts(b),
      rows.some((row) => row.kind === "person"),
    ]).toEqual([
      "done",
      [
        "The person began you with no brief. Your board held a card before you began: ticket. What it says is what you are asked to do. Read it with board.description, then do it.",
      ],
      false,
    ]);
    await b.stop();
  });

  test("two drafts at once under one name make one draft", async () => {
    const b = await inARepository(fakeWorld(FAKE_START), worktreeSetup());
    const both = await Promise.all([
      b.roster.startDraft(drafting(b, {}), PERSON, BLANK),
      b.roster.startDraft(drafting(b, {}), PERSON, BLANK),
    ]);
    expect(both.map(kindOf).sort()).toEqual(["done", "invalid"]);
    await b.stop();
  });

  test("one started to tell its starter owes it a result from when it begins, and nothing before", async () => {
    const b = await inARepository(fakeWorld(FAKE_START), worktreeSetup());
    const home = b.roster.root()!;
    const tendy = await told(b);
    const before = b.roster.finishing(tendy);
    await b.roster.begin(tendy, "Tidy it by colour.", BY_PERSON);
    const after = b.roster.finishing(tendy);
    expect([before, after === "none" ? null : after.starter]).toEqual([
      "none",
      home,
    ]);
    await b.stop();
  });

  test("what Tend saw on the screen does not begin it", async () => {
    const b = await inARepository(fakeWorld(FAKE_START), worktreeSetup());
    const tendy = await drafted(b);
    const heard = await b.roster.say(
      {
        ...says(tendy, "The shelf app is open"),
        seen: { app: "Shelf", window: "Books" } as never,
      },
      [],
      "here",
    );
    expect([kindOf(heard), await stands(b, tendy)]).toEqual([
      "unreachable",
      UNTOUCHED,
    ]);
    await b.stop();
  });

  test("one an older Tend already woke has a conversation, so it is a draft no more", async () => {
    const b = await inARepository(fakeWorld(FAKE_START), worktreeSetup());
    const tendy = await drafted(b);
    await b.talks.marked(tendy, "opened");
    expect(b.roster.isDraft(tendy)).toBe(false);
    await b.stop();
  });

  test("while an update holds new work, a begin and the person's words are refused and nothing is lost; after it, it begins", async () => {
    let hold: string | null = "Tend is updating";
    const b = await inARepository(fakeWorld(FAKE_START), {
      ...worktreeSetup(),
      updating: () => hold,
    });
    hold = null;
    const tendy = await drafted(b);
    hold = "Tend is updating";
    const held = [
      await b.roster.begin(tendy, "Tidy it by colour.", BY_PERSON),
      await b.roster.say(says(tendy, "Start with books"), [], "here"),
    ];
    const stood = [await stands(b, tendy), b.program.launches().length];
    hold = null;
    const begun = await b.roster.begin(tendy, "Tidy it by colour.", BY_PERSON);
    expect([held, stood]).toEqual([
      [
        refused("invalid", "Tend is updating"),
        refused("invalid", "Tend is updating"),
      ],
      [UNTOUCHED, 0],
    ]);
    expect([kindOf(begun), texts(b)]).toEqual(["done", ["Tidy it by colour."]]);
    await b.stop();
  });

  test("a press that says something to it, drawn by a Tendy that may not begin it, does not begin it; drawn by the one that may, it does", async () => {
    const b = await inARepository(fakeWorld(FAKE_START), worktreeSetup());
    const tendy = await drafted(b);
    const press = (drawnBy: TendyId) =>
      b.roster.sayPressed(tendy, "Do as I say", sayOf(`press ${drawnBy}`), {
        label: "Show the plan",
        tool: "messages.mail",
        input: {},
        region: RegionId.spelled("canvas"),
        drawnBy: { kind: "tendy", tendy: drawnBy },
        at: b.fake.clock.now() as never,
      });
    const stranger = await press(TendyId.spelled("t-stranger"));
    const stood = await stands(b, tendy);
    const home = await press(b.roster.root()!);
    expect([kindOf(stranger), stood, kindOf(home), texts(b).length]).toEqual([
      "denied",
      UNTOUCHED,
      "done",
      1,
    ]);
    await b.stop();
  });

  test("the person's words begin it only when a begin would be let through", async () => {
    let unheard: Answer | null = null;
    const b = await inARepository(fakeWorld(FAKE_START), {
      ...worktreeSetup(),
      prepares: () => unheard,
    });
    const tendy = await drafted(b);
    unheard = refused("unreachable", "Home's settings are not heard yet");
    const said = await b.roster.say(says(tendy, "Start"), [], "here");
    expect([said, await stands(b, tendy)]).toEqual([unheard, UNTOUCHED]);
    await b.stop();
  });

  test("with something noted in its conversation it is still a draft after a restart, and begins in its worktree", async () => {
    const fake = fakeWorld(FAKE_START);
    const setup = worktreeSetup();
    const b = await inARepository(fake, setup);
    const tendy = await drafted(b);
    await b.talks.note(tendy, "Its pin was dropped");
    await b.stop();
    const again = await inARepository(fake, setup);
    const draft = again.roster.isDraft(tendy);
    const begun = await again.roster.begin(tendy, "Tidy it.", BY_PERSON);
    expect([
      draft,
      kindOf(begun),
      recordOf(again, tendy).worktree,
      texts(again),
    ]).toEqual([true, "done", `${TREES}/${tendy}`, ["Tidy it."]]);
    await again.stop();
  });

  test("begun on its cards alone while they are taken away, it hears nothing and its conversation says why it rests", async () => {
    const held = launchHeld();
    let cards: readonly string[] = ["ticket"];
    const b = await inARepository(fakeWorld(FAKE_START), {
      ...worktreeSetup(),
      cards: () => cards,
      launches: held.launches,
    });
    const tendy = await drafted(b);
    const beginning = b.roster.begin(tendy, "", BY_PERSON);
    await held.reached;
    cards = [];
    held.go();
    await beginning;
    expect([texts(b), JSON.stringify(await b.rows(tendy))]).toEqual([
      [],
      expect.stringContaining(
        "Tidy the shelf began with no brief and its board holds no card any more",
      ),
    ]);
    await b.stop();
  });

  test("while its checkout is made its role stays; ended then, it is brought back only once that begin has stopped, and is a draft that did not begin", async () => {
    const setup = worktreeSetup();
    const reached = Promise.withResolvers<void>();
    const go = Promise.withResolvers<void>();
    const b = await inARepository(fakeWorld(FAKE_START), {
      ...setup,
      repo: {
        ...setup.repo,
        addWorktree: async (...asked) => {
          reached.resolve();
          await go.promise;
          return setup.repo.addWorktree(...asked);
        },
      },
    });
    const tendy = await drafted(b);
    const beginning = b.roster.begin(tendy, "Tidy it.", BY_PERSON);
    await reached.promise;
    const during = await b.roster.takeRole(
      { tendy, role: FIXER },
      PERSON,
      CALLER,
    );
    const ended = await b.roster.end(tendy, PERSON, "not now");
    const early = await b.roster.restore(tendy, PERSON);
    go.resolve();
    expect([
      kindOf(during),
      kindOf(ended),
      kindOf(early),
      kindOf(await beginning),
      kindOf(await b.roster.restore(tendy, PERSON)),
      await stands(b, tendy),
      texts(b),
    ]).toEqual(["invalid", "done", "invalid", "gone", "done", UNTOUCHED, []]);
    await b.stop();
  });
});

describe("a start given a repository", () => {
  const startWith = (b: Bench, repository: string): Promise<Answer> =>
    b.roster.start(
      {
        name: null,
        role: BUILDER,
        parent: b.roster.root()!,
        brief: "",
        machine: "local",
        route: null,
        works: { kind: "repository", repository: repository },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      },
      PERSON,
      null,
    );

  test("one the machine holds, under a garden with none, places a worktree of it at once, and the new garden holds it as its own", async () => {
    const b = await bench(fakeWorld(FAKE_START), worktreeSetup());
    const tendy = startedTendy(await startWith(b, String(REMOTE)));
    const entry = b.roster.roster().entries.find((one) => one.id === tendy)!;
    expect([entry.worktree, b.writer.doc().part(gardenPart(tendy))]).toEqual([
      `${TREES}/${tendy}`,
      { repository: String(REMOTE) },
    ]);
    await b.stop();
  });

  test("one the machine does not hold is refused with what it holds, and nothing starts", async () => {
    const b = await bench(fakeWorld(FAKE_START), worktreeSetup());
    const refusedStart = await startWith(b, "ssh://git.example/rota.git");
    expect([refusedStart, b.roster.roster().entries.length]).toEqual([
      refused(
        "invalid",
        `"ssh://git.example/rota.git" is not a repository this machine holds: name one of ${REMOTE}`,
      ),
      1,
    ]);
    await b.stop();
  });

  test("the Backyard gardener can start a Builder beside it in Home on a repository held here", async () => {
    const setup = worktreeSetup();
    const b = await bench(fakeWorld(FAKE_START), setup);
    try {
      const parent = b.roster.root()!;
      choose(setup, parent, REMOTE);
      const garden = await builderUnder(b, parent);
      await b.roster.snoozeInto({
        garden,
        until: new Date(FAKE_START + 60 * 60_000).toISOString() as At,
        by: PERSON,
        why: "",
        above: [],
        role: GARDENER,
      });
      const yard = b.roster.backyard();
      if (yard === null) throw new Error("no Backyard");
      const answer = await b.roster.start(
        {
          name: null,
          role: BUILDER,
          parent,
          brief: "Build a shelf.",
          machine: "local",
          route: null,
          works: { kind: "repository", repository: String(REMOTE) },
          once: null,
          reads: { kind: "tip" },
          tells: "starter",
          reach: "all",
        },
        { kind: "tendy", tendy: yard },
        null,
      );
      const child = startedTendy(answer);
      expect(recordOf(b, child).parent).toBe(parent);
      expect(b.writer.doc().part(gardenPart(child))).toEqual({
        repository: String(REMOTE),
      });
    } finally {
      await b.stop();
    }
  });

  test("a Tendy gives one to a garden it starts inside its own garden or beside itself in the garden it stands in; under another garden it is refused, and nothing starts", async () => {
    const b = await bench(fakeWorld(FAKE_START), worktreeSetup());
    const root = b.roster.root()!;
    const gardener = async (): Promise<TendyId> =>
      startedTendy(
        await b.roster.start(
          {
            name: null,
            role: GARDENER,
            parent: root,
            brief: "",
            machine: "local",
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
      );
    const lead = await gardener();
    const other = await gardener();
    const by: Hand = { kind: "tendy", tendy: lead };
    const asked = (parent: TendyId): Promise<Answer> =>
      b.roster.start(
        {
          name: null,
          role: BUILDER,
          parent,
          brief: "",
          machine: "local",
          route: null,
          works: { kind: "repository", repository: String(REMOTE) },
          once: null,
          reads: { kind: "tip" },
          tells: "nobody",
          reach: "all",
        },
        by,
        null,
      );
    const outside = await asked(other);
    const count = b.roster.roster().entries.length;
    const inside = startedTendy(await asked(lead));
    const beside = startedTendy(await asked(root));
    const nameOf = (id: TendyId): string =>
      b.roster.roster().entries.find((one) => one.id === id)!.name;
    const words = `${nameOf(other)} is neither your own garden nor one inside it: choose for your own garden or one inside it`;
    expect([
      outside,
      count,
      b.writer.doc().part(gardenPart(inside)),
      recordOf(b, beside).parent,
      b.writer.doc().part(gardenPart(beside)),
    ]).toEqual([
      refused("denied", words),
      3,
      { repository: String(REMOTE) },
      root,
      { repository: String(REMOTE) },
    ]);
    await b.stop();
  });

  test("a press of a start a Tendy drew acts as that Tendy: starting beside it in the garden it stands in with a repository the machine holds starts there, and the new garden holds the repository", async () => {
    const b = await bench(fakeWorld(FAKE_START), worktreeSetup());
    const root = b.roster.root()!;
    const lead = startedTendy(
      await b.roster.start(
        {
          name: null,
          role: GARDENER,
          parent: root,
          brief: "",
          machine: "local",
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
    );
    const pressed = {
      label: "Start",
      tool: "garden.start",
      input: {},
      region: RegionId.spelled("main"),
      drawnBy: { kind: "tendy", tendy: lead },
      at: "2026-11-30T10:00:00.000Z" as At,
    } as const;
    const answer = await b.roster.startWith(
      {
        name: null,
        role: BUILDER,
        parent: root,
        brief: "",
        machine: "local",
        route: null,
        works: { kind: "repository", repository: String(REMOTE) },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      },
      PERSON,
      null,
      pressed,
      null,
      null,
    );
    const started = startedTendy(answer);
    expect([
      recordOf(b, started).parent,
      b.writer.doc().part(gardenPart(started)),
    ]).toEqual([root, { repository: String(REMOTE) }]);
    await b.stop();
  });
});

describe("a start given the folder it works in", () => {
  const NOTES = "/Users/you/notes";
  const SHELF_FOLDER = "/Users/you/code/shelf";
  const startIn = (
    b: Bench,
    works: StartWorks,
    by: Hand = PERSON,
  ): Promise<Answer> =>
    b.roster.start(
      {
        name: null,
        role: BUILDER,
        parent: b.roster.root()!,
        brief: "",
        machine: "local",
        route: null,
        works,
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      },
      by,
      null,
    );

  test("a folder as it is: a Builder is launched in that folder, no worktree is checked out, its garden keeps no repository, and its end leaves the folder where it was", async () => {
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake, worktreeSetup());
    await fake.world.files.createDirAll(NOTES);
    const tendy = startedTendy(await startIn(b, { kind: "folder", at: NOTES }));
    const placed = [
      b.program.launches()[0]!.cwd,
      b.roster.roster().entries.find((one) => one.id === tendy)!.worktree,
      await heldOwners(b),
      b.writer.doc().part(gardenPart(tendy)),
    ];
    expect(kindOf(await b.roster.end(tendy, PERSON, "done"))).toBe("done");
    expect([
      placed,
      recordOf(b, tendy).worktree,
      (await fake.world.files.kind(NOTES)).kind,
    ]).toEqual([[NOTES, NOTES, [], null], null, "folder"]);
    await b.stop();
  });

  test("a folder that is not there is refused in words that name it, and nothing is launched or kept", async () => {
    const b = await bench(fakeWorld(FAKE_START), worktreeSetup());
    const answer = await startIn(b, {
      kind: "folder",
      at: "/home/you/monorepo",
    });
    expect([
      refusalOf(answer),
      b.program.launches().length,
      b.roster.lines().length,
    ]).toEqual([
      [
        "invalid",
        "The new Tendy was not started, as /home/you/monorepo is not a folder on this machine: choose a folder this machine has",
      ],
      0,
      1,
    ]);
    await b.stop();
  });

  test("a folder Tend keeps for its Tendies' own checkouts, another Tendy's worktree among them, is refused, and that worktree stays", async () => {
    const setup = worktreeSetup();
    const b = await bench(fakeWorld(FAKE_START), setup);
    choose(setup, b.roster.root()!, REMOTE);
    const moss = await builderUnder(b, b.roster.root()!);
    const answers = await Promise.all(
      [`${TREES}/${moss}`, TREES, `${TREES}/../worktrees/${moss}`].map((at) =>
        startIn(b, { kind: "folder", at }),
      ),
    );
    expect([
      answers.map(refusalOf),
      await heldOwners(b),
      b.program.launches().length,
    ]).toEqual([
      [`${TREES}/${moss}`, TREES, `${TREES}/${moss}`].map((at) => [
        "invalid",
        `The new Tendy was not started, as ${at} is a folder Tend keeps for its Tendies' own checkouts: choose a folder of your own`,
      ]),
      [moss],
      1,
    ]);
    await b.stop();
  });

  test("a folder whose launch is refused is left as it was, and nothing is kept", async () => {
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake, {
      ...worktreeSetup(),
      launches: "none" as const,
    });
    await fake.world.files.createDirAll(NOTES);
    const answer = await startIn(b, { kind: "folder", at: NOTES });
    expect([
      kindOf(answer),
      (await fake.world.files.kind(NOTES)).kind,
      b.roster.lines().length,
    ]).toEqual(["unreachable", "folder", 1]);
    await b.stop();
  });

  test("a restore whose folder is gone is refused in a restore's words", async () => {
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake, worktreeSetup());
    await fake.world.files.createDirAll(NOTES);
    const tendy = startedTendy(await startIn(b, { kind: "folder", at: NOTES }));
    expect(kindOf(await b.roster.end(tendy, PERSON, "done"))).toBe("done");
    await fake.world.files.remove(NOTES);
    expect(refusalOf(await b.roster.restore(tendy, PERSON))).toEqual([
      "invalid",
      `${nameIn(b, tendy)} was not restored, as ${NOTES} is not a folder on this machine: choose a folder this machine has`,
    ]);
    await b.stop();
  });

  test("a repository folder that is not there, a folder that is no repository and one Tend keeps for its own checkouts are refused in words that name it, for a role that works in a worktree and one that works in a folder, and nothing is launched or kept", async () => {
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake, worktreeSetup());
    await fake.world.files.createDirAll(NOTES);
    await fake.world.files.createDirAll(`${TREES}/.git`);
    const given = ["/home/you/monorepo", NOTES, TREES];
    const answers = await Promise.all(
      [BUILDER, GARDENER].flatMap((role) =>
        given.map((repository) =>
          b.roster.start(
            {
              name: null,
              role,
              parent: b.roster.root()!,
              brief: "",
              machine: "local",
              route: null,
              works: { kind: "repository", repository },
              once: null,
              reads: { kind: "tip" },
              tells: "nobody",
              reach: "all",
            },
            PERSON,
            null,
          ),
        ),
      ),
    );
    const words = [
      "The new Tendy was not started, as /home/you/monorepo is not a folder on this machine: choose a folder this machine has",
      `The new Tendy was not started, as ${NOTES} is not a git repository: choose a folder that is one, or start it in the folder as it is`,
      `The new Tendy was not started, as ${TREES} is a folder Tend keeps for its Tendies' own checkouts: choose a folder of your own`,
    ];
    expect([
      answers.map(refusalOf),
      b.program.launches().length,
      b.roster.lines().length,
    ]).toEqual([[...words, ...words].map((why) => ["invalid", why]), 0, 1]);
    await b.stop();
  });

  test("a worktree of a repository folder on this machine that no garden has chosen yet is checked out, and the new garden works in it as its own", async () => {
    const setup = worktreeSetup();
    setup.repo.serve(SHELF_FOLDER as Remote);
    const fake = fakeWorld(FAKE_START);
    await fake.world.files.createDirAll(`${SHELF_FOLDER}/.git`);
    const b = await bench(fake, setup);
    const tendy = startedTendy(
      await startIn(b, { kind: "repository", repository: SHELF_FOLDER }),
    );
    expect([
      b.program.launches()[0]!.cwd,
      await heldOwners(b),
      b.writer.doc().part(gardenPart(tendy)),
    ]).toEqual([`${TREES}/${tendy}`, [tendy], { repository: SHELF_FOLDER }]);
    expect(await setup.repo.checkout(`${TREES}/${tendy}`)).toMatchObject({
      kind: "checkout",
      checkout: { remote: SHELF_FOLDER, branch: branchOf(tendy) },
    });
    await b.stop();
  });

  test("a bare repository folder on this machine is taken like one with a .git, and a worktree is checked out of it", async () => {
    const BARE = "/Users/you/shed.git";
    const setup = worktreeSetup();
    setup.repo.serve(BARE as Remote);
    const fake = fakeWorld(FAKE_START);
    await fake.world.files.createDirAll(`${BARE}/objects`);
    await fake.world.files.writeAtomic(
      `${BARE}/HEAD`,
      new TextEncoder().encode("ref: refs/heads/main"),
    );
    const b = await bench(fake, setup);
    const tendy = startedTendy(
      await startIn(b, { kind: "repository", repository: BARE }),
    );
    expect([
      b.program.launches()[0]!.cwd,
      b.writer.doc().part(gardenPart(tendy)),
    ]).toEqual([`${TREES}/${tendy}`, { repository: BARE }]);
    await b.stop();
  });

  test("a Tendy may start one in a folder too, and a restore brings it back to the same folder", async () => {
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake, worktreeSetup());
    await fake.world.files.createDirAll(NOTES);
    const lead = startedTendy(
      await b.roster.start(
        {
          name: null,
          role: GARDENER,
          parent: b.roster.root()!,
          brief: "",
          machine: "local",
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
    );
    const tendy = startedTendy(
      await b.roster.start(
        {
          name: null,
          role: BUILDER,
          parent: lead,
          brief: "",
          machine: "local",
          route: null,
          works: { kind: "folder", at: NOTES },
          once: null,
          reads: { kind: "tip" },
          tells: "nobody",
          reach: "all",
        },
        { kind: "tendy", tendy: lead },
        null,
      ),
    );
    expect(
      kindOf(await b.roster.end(tendy, { kind: "tendy", tendy: lead }, "done")),
    ).toBe("done");
    expect(
      b.roster.deletionsWaiting().map((one) => [one.leaves, one.unchecked]),
    ).toEqual([
      [
        {
          kind: "checkout",
          at: NOTES,
          why: "it was given this folder to work in, so it stays as it is",
        },
        true,
      ],
    ]);
    expect([
      kindOf(await b.roster.restore(tendy, PERSON)),
      recordOf(b, tendy).worktree,
      await heldOwners(b),
    ]).toEqual(["done", NOTES, []]);
    await b.stop();
  });
});

describe("a role whose Tendies read the code", () => {
  const readerSetup = (): Setup => {
    const repo = fakeRepo();
    repo.serve(REMOTE);
    return {
      ...OPEN,
      registry: changed(REGISTRY, BUILDER, (role) => ({
        ...role,
        worksIn: { kind: "reading" },
        programTools: "all",
        palette: "role-1",
        offeredFirst: false,
      })),
      repo,
      chosen: new Map(),
    };
  };
  const OTHER = parseRemote("ssh://git.example/rota.git") as Remote;
  const placedWords = (at: string, remote: Remote): string =>
    `Your folder ${at} is now a checkout of ${remote}, on no branch of its own, at its default branch. Tend brings it up to date before each of your turns. Read the code there and do not change it: start a Tendy that works in a worktree for a change.`;
  const told = (rows: readonly Json[]): readonly string[] =>
    rows.flatMap((row) =>
      (row as { kind: string }).kind === "mail"
        ? [(row as { words: string }).words]
        : [],
    );
  const turn = async (
    b: Bench,
    tendy: TendyId,
    words: string,
  ): Promise<void> => {
    b.program.play([{ kind: "say", text: "read" }]);
    await b.roster.say(
      { tendy, words, id: sayOf(words), goes: "now", files: [], pointed: [] },
      [],
      "here",
    );
    await settle();
    await rested(b, tendy);
  };

  test("a start under a garden with a repository places it at once in a checkout of it on no branch of its own, in its folder under the worktrees, and launches it there", async () => {
    const setup = readerSetup();
    const b = await bench(fakeWorld(FAKE_START), setup);
    choose(setup, b.roster.root()!, REMOTE);
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    const at = `${TREES}/${tendy}`;

    expect([
      b.program.launches()[0]!.cwd,
      b.roster.roster().entries.find((one) => one.id === tendy)!.worktree,
      setup.repo.reading(at)?.changed,
      await heldOwners(b),
    ]).toEqual([at, at, false, []]);
    await b.stop();
  });

  test("with no repository it starts in an empty folder there, and the first turn after its own garden's repository is chosen finds it in a checkout of it, told so once", async () => {
    const setup = readerSetup();
    const b = await bench(fakeWorld(FAKE_START), setup);
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    const at = `${TREES}/${tendy}`;
    expect([
      b.program.launches()[0]!.cwd,
      setup.repo.reading(at),
      (await b.fake.world.files.kind(at)).kind,
    ]).toEqual([at, null, "folder"]);

    await turn(b, tendy, "what is in the shelf?");
    choose(setup, tendy, REMOTE);
    await turn(b, tendy, "and now?");
    await turn(b, tendy, "and still?");

    expect(setup.repo.reading(at)?.changed).toBe(false);
    expect(told(await b.rows(tendy))).toEqual([placedWords(at, REMOTE)]);
    expect(b.program.deliveries().map((one) => one.text)).toEqual([
      "what is in the shelf?",
      `${placedWords(at, REMOTE)}\n\nand now?`,
      "and still?",
    ]);
    expect(b.program.launches()).toHaveLength(1);
    await b.stop();
  });

  test("a turn after its garden's repository changes finds it in a checkout of the new one in the same folder, and after the repository is taken away in an empty folder again", async () => {
    const setup = readerSetup();
    setup.repo.serve(OTHER);
    const b = await bench(fakeWorld(FAKE_START), setup);
    choose(setup, b.roster.root()!, REMOTE);
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    const at = `${TREES}/${tendy}`;
    choose(setup, tendy, OTHER);
    await turn(b, tendy, "moved?");
    const moved = setup.repo.reading(at)?.commit;
    choose(setup, tendy, "");
    await turn(b, tendy, "gone?");

    expect([
      moved,
      setup.repo.reading(at),
      (await b.fake.world.files.kind(at)).kind,
    ]).toEqual([
      setup.repo.tip(OTHER, parseRefName("refs/heads/main") as RefName),
      null,
      "folder",
    ]);
    expect(told(await b.rows(tendy))).toEqual([
      placedWords(at, OTHER),
      `Your garden has no repository now, so your folder ${at} is an empty folder again.`,
    ]);
    await b.stop();
  });

  test("after the repository is taken away, a checkout Tend could not empty is said to stay as it was, without naming a repository", async () => {
    const setup = readerSetup();
    const stuck: Setup = {
      ...setup,
      repo: {
        ...setup.repo,
        unread: async () => ({ kind: "refused", why: "the folder is busy" }),
      },
    };
    const b = await bench(fakeWorld(FAKE_START), stuck);
    choose(setup, b.roster.root()!, REMOTE);
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    const at = `${TREES}/${tendy}`;
    choose(setup, tendy, "");
    await turn(b, tendy, "gone?");

    expect(told(await b.rows(tendy))).toEqual([
      `Your garden has no repository now, and Tend could not empty your folder ${at} before this turn, so it stays as it was: the folder is busy`,
    ]);
    await b.stop();
  });

  test("a refresh that cannot reach the repository keeps the checkout as it was and says so once, and never holds the turn", async () => {
    const setup = readerSetup();
    const b = await bench(fakeWorld(FAKE_START), setup);
    choose(setup, b.roster.root()!, REMOTE);
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    const at = `${TREES}/${tendy}`;
    choose(setup, tendy, REMOTE);
    setup.repo.cut(REMOTE);
    await turn(b, tendy, "first");
    await turn(b, tendy, "second");
    setup.repo.mend(REMOTE);
    await turn(b, tendy, "third");

    const kept = `Tend could not bring your folder ${at} up to date with ${REMOTE} before this turn, so it stays as it was: ${REMOTE} cannot be reached`;
    expect(told(await b.rows(tendy))).toEqual([kept]);
    expect(b.program.deliveries().map((one) => one.text)).toEqual([
      `${kept}\n\nfirst`,
      "second",
      "third",
    ]);
    expect(setup.repo.reading(at)?.changed).toBe(false);
    await b.stop();
  });

  test("a refresh still waiting on the repository when its minute is over gives up, and the turn goes on in the folder as it was, said once", async () => {
    const setup = readerSetup();
    const b = await bench(fakeWorld(FAKE_START), setup);
    choose(setup, b.roster.root()!, REMOTE);
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    const at = `${TREES}/${tendy}`;
    choose(setup, tendy, REMOTE);
    setup.repo.stall(REMOTE);
    b.program.play([{ kind: "say", text: "read" }]);
    const said = b.roster.say(
      {
        tendy,
        words: "first",
        id: sayOf("first"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await settle();
    const waited = b.program.deliveries().length;
    b.fake.clock.advance(60_000);
    await said;
    await settle();
    await rested(b, tendy);
    setup.repo.mend(REMOTE);
    await settle();

    const kept = `Tend could not bring your folder ${at} up to date with ${REMOTE} before this turn, so it stays as it was: it took longer than 60 seconds`;
    expect([
      waited,
      b.program.deliveries().map((one) => one.text),
      told(await b.rows(tendy)),
      setup.repo.reading(at)?.changed,
    ]).toEqual([0, [`${kept}\n\nfirst`], [kept], false]);
    await b.stop();
  });

  test("a read that emptied its folder and could not make the checkout says the folder is empty, once", async () => {
    const setup = readerSetup();
    const failing: Setup = {
      ...setup,
      repo: {
        ...setup.repo,
        read: async () => ({
          kind: "emptied",
          fault: { kind: "refused", why: "no room" },
        }),
      },
    };
    const b = await bench(fakeWorld(FAKE_START), failing);
    choose(setup, b.roster.root()!, REMOTE);
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    const at = `${TREES}/${tendy}`;
    choose(setup, tendy, REMOTE);
    await turn(b, tendy, "first");
    await turn(b, tendy, "second");

    const empty = `Tend could not make your folder ${at} a checkout of ${REMOTE} before this turn, so it is empty until Tend can: no room`;
    expect([
      told(await b.rows(tendy)),
      b.program.deliveries().map((one) => one.text),
    ]).toEqual([[empty], [`${empty}\n\nfirst`, "second"]]);
    await b.stop();
  });

  const homeReads = (setup: Setup): Setup => ({
    ...setup,
    registry: changed(setup.registry, GARDENER, (role) => ({
      ...role,
      worksIn: { kind: "reading" },
    })),
  });

  test("Home started before its repository is chosen launches in its own reading folder, and the turn after the repository is chosen on its board finds it a checkout of it, which its roster entry names", async () => {
    const setup = homeReads(readerSetup());
    const b = await bench(fakeWorld(FAKE_START), setup);
    const home = b.roster.root()!;
    const at = `${TREES}/${home}`;
    await turn(b, home, "what is here?");
    const before = [
      b.program.launches()[0]!.cwd,
      recordOf(b, home).worktree,
      setup.repo.reading(at),
      (await b.fake.world.files.kind(at)).kind,
    ];
    choose(setup, home, REMOTE);
    await turn(b, home, "and now?");

    expect(before).toEqual([at, at, null, "folder"]);
    expect([
      setup.repo.reading(at)?.changed,
      b.roster.roster().entries.find((one) => one.id === home)!.worktree,
      b.program.launches().map((one) => one.cwd),
    ]).toEqual([false, at, [at]]);
    expect(told(await b.rows(home))).toEqual([placedWords(at, REMOTE)]);
    await b.stop();
  });

  test("a Home kept before it was placed, opened again after its repository was chosen, launches in a checkout of it, and opened once more launches there again", async () => {
    const setup = homeReads(readerSetup());
    const world = fakeWorld(FAKE_START);
    const first = await bench(world, setup);
    const home = first.roster.root()!;
    const at = `${TREES}/${home}`;
    const kept = recordOf(first, home).worktree;
    await first.stop();
    choose(setup, home, REMOTE);
    const again = await rootless(world, setup);
    await turn(again, home, "what is here?");
    const placed = [
      again.program.launches().map((one) => one.cwd),
      setup.repo.reading(at)?.changed,
    ];
    await again.stop();
    const third = await rootless(world, setup);
    await turn(third, home, "still here?");

    expect([
      kept,
      placed,
      third.program.launches().map((one) => one.cwd),
      recordOf(third, home).worktree,
    ]).toEqual([null, [[at], false], [at], at]);
    await third.stop();
  });

  test("a Home kept with a conversation and no folder, opened again after its role reads and its repository is chosen, resumes that conversation in the folder it had, and its record keeps no folder", async () => {
    const setup = readerSetup();
    const world = fakeWorld(FAKE_START);
    const first = await bench(world, setup);
    const home = first.roster.root()!;
    await turn(first, home, "what is here?");
    const token = await named(first, home);
    const had = first.program.launches()[0]!.cwd;
    await first.stop();
    const reads = homeReads(setup);
    choose(reads, home, REMOTE);
    const again = await rootless(world, reads);
    await turn(again, home, "and now?");

    expect([
      had,
      again.program.launches().map((one) => [one.cwd, one.resume]),
      recordOf(again, home).worktree,
      reads.repo.reading(`${TREES}/${home}`),
    ]).toEqual([
      `/under/work/${home}`,
      [[had, { kind: "continue", token }]],
      null,
      null,
    ]);
    await again.stop();
  });

  const PULL = parseRefName("refs/pull/7/head") as RefName;
  const offered = (setup: Setup): CommitId => {
    const made = setup.repo.offer(REMOTE, PULL, parseBranch("main") as Branch);
    if (made.kind !== "offered") throw new Error(JSON.stringify(made));
    return made.commit;
  };
  const pinnedAt = (commit: CommitId): ReadingAt => ({
    kind: "commit",
    commit,
    base: null,
    from: { kind: "remote", refs: [PULL] },
  });
  const mainOf = (setup: Setup): CommitId =>
    setup.repo.tip(REMOTE, parseRefName("refs/heads/main") as RefName)!;
  const pinnedUnder = (
    b: Bench,
    parent: TendyId,
    brief: string,
    reads: ReadingAt,
  ): Promise<Answer> =>
    b.roster.start(
      {
        name: null,
        role: BUILDER,
        parent,
        brief,
        machine: "local",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads,
        tells: "nobody",
        reach: "all",
      },
      PERSON,
      null,
    );
  const whyOf = (answer: Answer): string =>
    answer.kind === "refused" ? answer.refusal.why : JSON.stringify(answer);
  class InheritedRepository extends Map<string, Json> {
    override get(key: string): Json | undefined {
      return (
        super.get(key) ?? (key.endsWith(` ${REPOSITORY}`) ? REMOTE : undefined)
      );
    }
  }

  test("a start pinned at a commit begins its first turn standing there, and every turn after starts there again with what was written thrown away, while the default branch moves on", async () => {
    const setup = { ...readerSetup(), chosen: new InheritedRepository() };
    const b = await bench(fakeWorld(FAKE_START), setup);
    const head = offered(setup);
    b.program.play([{ kind: "say", text: "read" }]);
    const tendy = startedTendy(
      await pinnedUnder(
        b,
        b.roster.root()!,
        "review the pull request",
        pinnedAt(head),
      ),
    );
    await settle();
    await rested(b, tendy);
    const at = `${TREES}/${tendy}`;
    const first = setup.repo.reading(at);
    setup.repo.touch(at);
    setup.repo.advance(REMOTE, parseBranch("main") as Branch);
    await turn(b, tendy, "and again?");

    expect([first, setup.repo.reading(at)]).toEqual([
      { commit: head, changed: false },
      { commit: head, changed: false },
    ]);
    expect(b.program.deliveries().map((one) => one.text)).toEqual([
      "review the pull request",
      "and again?",
    ]);
    await b.stop();
  });

  test("a start pinned at a commit reads its checkout once for the start and its first turn, and once more before each turn after", async () => {
    const setup = { ...readerSetup(), chosen: new InheritedRepository() };
    const reads: string[] = [];
    const counted: Setup = {
      ...setup,
      repo: {
        ...setup.repo,
        read: (dir, at, pin, signal) => {
          reads.push(at);
          return setup.repo.read(dir, at, pin, signal);
        },
      },
    };
    const b = await bench(fakeWorld(FAKE_START), counted);
    const head = offered(setup);
    b.program.play([{ kind: "say", text: "read" }]);
    const tendy = startedTendy(
      await pinnedUnder(
        b,
        b.roster.root()!,
        "review the pull request",
        pinnedAt(head),
      ),
    );
    await settle();
    await rested(b, tendy);
    const at = `${TREES}/${tendy}`;
    const first = reads.filter((one) => one === at).length;
    await turn(b, tendy, "and again?");

    expect([
      first,
      reads.filter((one) => one === at).length,
      setup.repo.reading(at),
    ]).toEqual([1, 2, { commit: head, changed: false }]);
    await b.stop();
  });

  test("its pin is moved to another commit and back to the tip, each move answering the commit it stands at, and the next turn starts where the last move put it", async () => {
    const setup = readerSetup();
    const b = await bench(fakeWorld(FAKE_START), setup);
    choose(setup, b.roster.root()!, REMOTE);
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    choose(setup, tendy, REMOTE);
    const at = `${TREES}/${tendy}`;
    const head = offered(setup);
    const pinned = await b.roster.moveReading(tendy, pinnedAt(head), null);
    await turn(b, tendy, "pinned?");
    const stayed = setup.repo.reading(at);
    setup.repo.advance(REMOTE, parseBranch("main") as Branch);
    const back = await b.roster.moveReading(tendy, TIP, null);
    await turn(b, tendy, "back?");

    expect([pinned, stayed, back, setup.repo.reading(at)]).toEqual([
      done("at", head),
      { commit: head, changed: false },
      done("at", mainOf(setup)),
      { commit: mainOf(setup), changed: false },
    ]);
    await b.stop();
  });

  test("a pin at a commit its refs do not bring is refused and the checkout stays, a Tendy that reads no checkout is not pinned, and a start pinned where it cannot stand starts nothing", async () => {
    const setup = readerSetup();
    const missing = "e".repeat(40) as CommitId;
    const b = await bench(fakeWorld(FAKE_START), setup);
    choose(setup, b.roster.root()!, REMOTE);
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    choose(setup, tendy, REMOTE);
    const at = `${TREES}/${tendy}`;
    const before = setup.repo.reading(at);
    const unmoved = await b.roster.moveReading(tendy, pinnedAt(missing), null);
    const home = await b.roster.moveReading(
      b.roster.root()!,
      pinnedAt(missing),
      null,
    );
    const count = b.roster.roster().entries.length;
    const unstarted = await pinnedUnder(
      b,
      b.roster.root()!,
      "",
      pinnedAt(missing),
    );

    expect([
      unmoved,
      setup.repo.reading(at),
      home,
      unstarted.kind,
      b.roster.roster().entries.length,
    ]).toEqual([
      refused(
        "unreachable",
        `${nameIn(b, tendy)}'s checkout of ${REMOTE} stays where it was: ${missing} is not a commit ${REMOTE} has at ${PULL}`,
      ),
      before,
      refused(
        "invalid",
        `${nameIn(b, b.roster.root()!)} reads no checkout of its own, so there is none to put at a commit`,
      ),
      "refused",
      count,
    ]);
    expect(whyOf(unstarted)).toEndWith(
      `was not started, as its checkout of ${REMOTE} could not be put at ${missing}: ${missing} is not a commit ${REMOTE} has at ${PULL}`,
    );
    await b.stop();
  });

  test("a start pinned at a commit is refused and starts nothing for a role that works in a worktree, and for a reader in a garden with no repository", async () => {
    const building = worktreeSetup();
    const w = await bench(fakeWorld(FAKE_START), building);
    choose(building, w.roster.root()!, REMOTE);
    const built = w.roster.roster().entries.length;
    const builder = await pinnedUnder(
      w,
      w.roster.root()!,
      "build the shelf",
      pinnedAt(offered(building)),
    );
    const builders = w.roster.roster().entries.length;
    await w.stop();
    const reading = readerSetup();
    const r = await bench(fakeWorld(FAKE_START), reading);
    const head = offered(reading);
    const read = r.roster.roster().entries.length;
    const reader = await pinnedUnder(
      r,
      r.roster.root()!,
      "read the shelf",
      pinnedAt(head),
    );

    expect([
      kindOf(builder),
      builders,
      kindOf(reader),
      r.roster.roster().entries.length,
    ]).toEqual(["invalid", built, "invalid", read]);
    expect([
      whyOf(builder).endsWith(
        "reads no checkout of its own, so there is none to put at a commit",
      ),
      whyOf(reader).endsWith(
        `was not started at ${head}, as its garden has no repository`,
      ),
    ]).toEqual([true, true]);
    await r.stop();
  });

  test("ending it gives up the checkout with its folder, and the ended record says it was removed", async () => {
    const setup = readerSetup();
    const b = await bench(fakeWorld(FAKE_START), setup);
    choose(setup, b.roster.root()!, REMOTE);
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    const at = `${TREES}/${tendy}`;

    expect([
      kindOf(await b.roster.end(tendy, PERSON, "done reading")),
      recordOf(b, tendy).worktree,
      setup.repo.reading(at),
      (await b.fake.world.files.kind(at)).kind,
    ]).toEqual(["done", { kind: "removed", changes: null }, null, "missing"]);
    await b.stop();
  });
});

describe("a role whose Tendies work in a worktree", () => {
  test("a start checks out a worktree of the repository chosen in the starter's garden, on a branch named for the Tendy, and launches it there; its record, roster entry and hosting say so", async () => {
    const setup = worktreeSetup();
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake, setup);
    choose(setup, b.roster.root()!, REMOTE);
    const tendy = await builderUnder(b, b.roster.root()!);
    const at = `${TREES}/${tendy}`;
    const hosted = b.roster.hosting(tendy);
    expect([
      b.program.launches()[0]!.cwd,
      b.roster.roster().entries.find((one) => one.id === tendy)!.worktree,
      hosted.kind === "hosting" && hosted.hosting.worktree,
      recordOf(b, tendy).worktree,
    ]).toEqual([at, at, true, at]);
    expect(await setup.repo.checkout(at)).toMatchObject({
      kind: "checkout",
      checkout: { remote: REMOTE, branch: branchOf(tendy) },
    });
    expect(b.asked).toEqual([[b.roster.root()!, REPOSITORY]]);
    await b.stop();
  });

  test("a Tendy of a role that works in a folder has none: its entry and hosting say so, and it is launched in its own folder under Tend's data", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await builderUnder(b, b.roster.root()!);
    const hosted = b.roster.hosting(tendy);
    expect([
      b.program.launches()[0]!.cwd,
      b.roster.roster().entries.find((one) => one.id === tendy)!.worktree,
      hosted.kind === "hosting" && hosted.hosting.worktree,
      b.asked,
    ]).toEqual([`/under/work/${tendy}`, null, false, []]);
    await b.stop();
  });

  test("a Builder started by a Builder reads the repository in its starter's garden and gets a worktree of its own, on its own branch from the remote's default branch", async () => {
    const setup = worktreeSetup();
    const b = await bench(fakeWorld(FAKE_START), setup);
    choose(setup, b.roster.root()!, REMOTE);
    const lead = await builderUnder(b, b.roster.root()!);
    const other = parseRemote("ssh://git.example/other.git") as Remote;
    setup.repo.serve(other);
    choose(setup, lead, other);
    const helper = await builderUnder(b, lead, { kind: "tendy", tendy: lead });
    const read = await setup.repo.checkout(`${TREES}/${helper}`);
    expect(b.asked.at(-1)).toEqual([lead, REPOSITORY]);
    expect(read).toMatchObject({
      kind: "checkout",
      checkout: { remote: other, branch: branchOf(helper), ahead: 0 },
    });
    expect(await heldOwners(b)).toEqual([lead, helper]);
    await b.stop();
  });

  test("with no repository chosen the start is refused naming the garden and its board as where to choose it, and nothing is checked out, launched or kept", async () => {
    const setup = worktreeSetup();
    const b = await bench(fakeWorld(FAKE_START), setup);
    const revision = b.writer.doc().revision;
    const atHome = await b.roster.start(
      {
        name: null,
        role: BUILDER,
        parent: b.roster.root()!,
        brief: "",
        machine: "local",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      },
      PERSON,
      null,
    );
    choose(setup, b.roster.root()!, REMOTE);
    const lead = await builderUnder(b, b.roster.root()!);
    choose(setup, lead, "");
    const before = b.writer.doc().revision;
    const under = await b.roster.start(
      {
        name: null,
        role: BUILDER,
        parent: lead,
        brief: "",
        machine: "local",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      },
      PERSON,
      null,
    );
    expect([atHome, under]).toEqual([
      {
        kind: "refused",
        refusal: {
          kind: { kind: "invalid" },
          why: "Home has no repository chosen, and a builder works in a worktree of one: choose the repository on Home's board, then start it again",
        },
      },
      {
        kind: "refused",
        refusal: {
          kind: { kind: "invalid" },
          why: `${nameIn(b, lead)} has no repository chosen, nor any garden above it, and a builder works in a worktree of one: choose the repository on ${nameIn(b, lead)}'s board, then start it again`,
        },
      },
    ]);
    expect([
      revision < before,
      b.writer.doc().revision,
      b.program.launches().length,
      await heldOwners(b),
      b.roster.lines().length,
    ]).toEqual([true, before, 1, [lead], 2]);
    await b.stop();
  });

  test("a repository that is not a remote is refused the same way, before anything is checked out", async () => {
    const setup = worktreeSetup();
    const b = await bench(fakeWorld(FAKE_START), setup);
    choose(setup, b.roster.root()!, "the shelf repo");
    const refused = await b.roster.start(
      {
        name: null,
        role: BUILDER,
        parent: b.roster.root()!,
        brief: "",
        machine: "local",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      },
      PERSON,
      null,
    );
    expect(refused).toEqual({
      kind: "refused",
      refusal: {
        kind: { kind: "invalid" },
        why: 'The repository Home works in is "the shelf repo", which is not a repository git can fetch: choose another on Home\'s board',
      },
    });
    expect([
      b.program.launches().length,
      await heldOwners(b),
      b.roster.lines().length,
    ]).toEqual([0, [], 1]);
    await b.stop();
  });

  test("a checkout that fails refuses the start in the repository's words, launching nothing and keeping nothing", async () => {
    const setup = worktreeSetup();
    const b = await bench(fakeWorld(FAKE_START), setup);
    choose(setup, b.roster.root()!, "ssh://git.example/nowhere.git");
    const revision = b.writer.doc().revision;
    const refused = await b.roster.start(
      {
        name: null,
        role: BUILDER,
        parent: b.roster.root()!,
        brief: "",
        machine: "local",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      },
      PERSON,
      null,
    );
    expect(refused).toMatchObject({
      kind: "refused",
      refusal: {
        kind: { kind: "unreachable" },
        why: expect.stringMatching(
          new RegExp(
            `^${PLANT} was not started, as its worktree of ssh://git\\.example/nowhere\\.git could not be checked out: `,
          ),
        ),
      },
    });
    expect([
      b.program.launches().length,
      b.writer.doc().revision,
      b.roster.lines().length,
    ]).toEqual([0, revision, 1]);
    await b.stop();
  });

  describe("whose repository Tend is still preparing", () => {
    const begun = (
      b: Bench,
      by: Hand,
      over: Partial<Parameters<Tendies["start"]>[0]> = {},
    ): Promise<Answer> =>
      b.roster.start(
        {
          name: "Shelf work",
          role: BUILDER,
          parent: b.roster.root()!,
          brief: "build the shelf",
          machine: "local",
          route: null,
          works: { kind: "garden" },
          once: null,
          reads: { kind: "tip" },
          tells: "nobody",
          reach: "all",
          ...over,
        },
        by,
        null,
      );

    const settled = async (): Promise<void> => {
      for (let turn = 0; turn < 40; turn += 1) await settle();
    };

    const late = async (b: Bench, start: Promise<Answer>): Promise<Answer> => {
      await settled();
      b.fake.clock.advance(PREPARING_AFTER_MS);
      return start;
    };

    const stalled = async (
      launches: Setup["launches"] = "every",
    ): Promise<{
      readonly b: Bench;
      readonly setup: Setup;
      readonly fake: FakeWorld;
    }> => {
      const setup: Setup = {
        ...worktreeSetup(),
        can: { ...STEERS, fork: true },
        launches,
        reported: [],
      };
      const fake = fakeWorld(FAKE_START);
      const b = await bench(fake, setup);
      choose(setup, b.roster.root()!, REMOTE);
      setup.repo.stall(REMOTE);
      return { b, setup, fake };
    };

    const saidTo = (b: Bench): readonly string[] =>
      b.program.deliveries().map((one) => one.text);

    test("a start answers that the repository is being prepared, the Tendy says what it waits for, and it takes up its brief by itself once the repository is ready", async () => {
      const { b, setup } = await stalled();
      const answer = await late(b, begun(b, PERSON));
      const tendy = startedTendy(answer);
      expect(answer).toEqual(
        doneAll({
          started: tendy,
          preparing:
            "Shelf work is started and waits for Tend to prepare the repository shelf. It takes up its brief by itself once that is done, so do not start it again.",
        }),
      );
      expect([b.roster.state(tendy), b.program.launches().length]).toEqual([
        { kind: "waits", forStep: "Tend to prepare the repository shelf" },
        0,
      ]);
      expect(
        await b.roster.say(
          {
            tendy,
            words: "hurry",
            id: sayOf("hurry"),
            goes: "after",
            files: [],
            pointed: [],
          },
          [],
          "here",
        ),
      ).toMatchObject({
        refusal: {
          why: "Shelf work waits for Tend to prepare the repository shelf: speak to it once that is done",
        },
      });

      setup.repo.mend(REMOTE);
      await settled();
      expect([
        b.program.launches().map((plan) => plan.cwd),
        recordOf(b, tendy).worktree,
        saidTo(b),
        b.writer.doc().part(preparingKey(tendy)),
      ]).toEqual([
        [`${TREES}/${tendy}`],
        `${TREES}/${tendy}`,
        ["build the shelf"],
        null,
      ]);
      await b.stop();
    });

    test("the same start asked again meanwhile answers the same Tendy, and another start of that name is refused", async () => {
      const { b, setup } = await stalled();
      const first = await late(b, begun(b, PERSON));
      const again = await begun(b, PERSON);
      const other = await begun(b, PERSON, { brief: "paint the shelf" });
      setup.repo.mend(REMOTE);
      await settled();
      expect(again).toEqual(first);
      expect(other.kind).toBe("refused");
      expect([b.roster.lines().length, b.program.launches().length]).toEqual([
        2, 1,
      ]);
      await b.stop();
    });

    test("a daemon started again meanwhile goes on preparing it", async () => {
      const { b, setup, fake } = await stalled();
      const tendy = startedTendy(await late(b, begun(b, PERSON)));
      await b.stop();
      const again = await bench(fake, setup);
      await settled();
      expect(again.roster.state(tendy).kind).toBe("waits");
      setup.repo.mend(REMOTE);
      await settled();
      expect([again.program.launches().length, saidTo(again)]).toEqual([
        1,
        ["build the shelf"],
      ]);
      await again.stop();
    });

    test("a repository that is ready soon answers a start as before, with the Tendy at work", async () => {
      const { b, setup } = await stalled();
      const start = begun(b, PERSON);
      await settled();
      setup.repo.mend(REMOTE);
      const answer = await start;
      const tendy = startedTendy(answer);
      expect([answer, saidTo(b)]).toEqual([
        done("started", tendy),
        ["build the shelf"],
      ]);
      await b.stop();
    });

    test("it counts as at work, and is not started over before it has started", async () => {
      const { b } = await stalled();
      const tendy = startedTendy(await late(b, begun(b, PERSON)));
      const over = await b.roster.startOver(tendy, PERSON);
      expect(over).toMatchObject({
        refusal: {
          why: "Shelf work is still starting: start it over once it has started",
        },
      });
      expect(b.roster.atWork()).toBe(1);
      await b.stop();
    });

    test("one ended meanwhile stays ended, and leaves no worktree once the repository is ready", async () => {
      const { b, setup } = await stalled();
      const tendy = startedTendy(await late(b, begun(b, PERSON)));
      expect((await b.roster.end(tendy, PERSON, "not needed")).kind).toBe(
        "done",
      );
      setup.repo.mend(REMOTE);
      await settled();
      const held = await b.trees.held();
      expect([
        b.program.launches().length,
        held.kind === "held" && held.held,
        b.roster.lines().length,
      ]).toEqual([0, [], 1]);
      await b.stop();
    });

    const WHY = `Shelf work was not started, as its worktree of ${REMOTE} could not be checked out: ${REMOTE} cannot be reached`;

    for (const [who, starter, told] of [
      [
        "the Tendy that started it is told",
        "home",
        `The builder you started could not begin. ${WHY}. Tend ended it, so it holds nothing: start it again from the brief, under a new key if you gave it one.`,
      ],
      [
        "the garden's Tendy is told when the person started it",
        "person",
        `The builder the person started in your garden could not begin. ${WHY}. Tend ended it: tell the person, and start it again only if they ask.`,
      ],
    ] as const)
      test(`one whose repository cannot be prepared is ended with why, and ${who}`, async () => {
        const { b, setup } = await stalled();
        const by: Hand =
          starter === "person"
            ? PERSON
            : { kind: "tendy", tendy: b.roster.root()! };
        const tendy = startedTendy(await late(b, begun(b, by)));
        setup.repo.cut(REMOTE);
        setup.repo.release(REMOTE);
        await settled();
        expect([recordOf(b, tendy).kind, b.mailed]).toEqual([
          "ended",
          [[b.roster.root()!, told, `unbegun/${tendy}`]],
        ]);
        await b.stop();
      });

    test("one that cannot begin and holds a Tendy of its own is not left waiting: it is tried again until it begins", async () => {
      const { b, setup } = await stalled();
      const tendy = startedTendy(await late(b, begun(b, PERSON)));
      choose(setup, tendy, REMOTE);
      const under = await late(
        b,
        begun(b, PERSON, { parent: tendy, name: "Paint work" }),
      );
      expect(under.kind).toBe("done");
      setup.repo.cut(REMOTE);
      setup.repo.release(REMOTE);
      await settled();
      expect(b.roster.state(tendy).kind).toBe("waits");
      setup.repo.mend(REMOTE);
      b.fake.clock.advance(PREPARED_AGAIN_MS);
      await settled();
      expect(saidTo(b)).toEqual(["build the shelf"]);
      await b.stop();
    });

    test("one whose brief had arrived when the daemon stopped is not briefed again", async () => {
      const { b, setup, fake } = await stalled();
      const tendy = startedTendy(await late(b, begun(b, PERSON)));
      setup.repo.mend(REMOTE);
      await settled();
      await b.writer.commit(
        () => new Map([[preparingKey(tendy), String(REMOTE)]]),
      );
      expect(b.roster.state(tendy).kind).not.toBe("waits");
      await b.stop();
      const again = await bench(fake, setup);
      await settled();
      expect([
        saidTo(again),
        recordOf(again, tendy).kind,
        again.writer.doc().part(preparingKey(tendy)),
      ]).toEqual([[], "live", null]);
      await again.stop();
    });

    test("one whose program is gone before its brief arrives, as the daemon stops, is briefed by the next", async () => {
      const reached = Promise.withResolvers<void>();
      const go = Promise.withResolvers<void>();
      const { b, setup, fake } = await stalled({
        reached: reached.resolve,
        go: go.promise,
      });
      const tendy = startedTendy(await late(b, begun(b, PERSON)));
      setup.repo.mend(REMOTE);
      await reached.promise;
      const stopped = b.stop();
      go.resolve();
      await stopped;
      const again = await bench(fake, { ...setup, launches: "every" });
      await settled();
      expect([saidTo(again), recordOf(again, tendy).kind]).toEqual([
        ["build the shelf"],
        "live",
      ]);
      await again.stop();
    });

    test("one ended while its worktree is being kept is ended with no run, and leaves no worktree", async () => {
      const { b, setup } = await stalled();
      const tendy = startedTendy(await late(b, begun(b, PERSON)));
      const keeping = b.paused(
        (record) => record.id === tendy && record.worktree !== null,
      );
      const writing = b.paused(
        (record) => record.id === tendy && record.kind === "ended",
      );
      setup.repo.mend(REMOTE);
      await keeping.reached;
      const ended = b.roster.end(tendy, PERSON, "not needed");
      await settled();
      keeping.go();
      await settled();
      writing.go();
      expect((await ended).kind).toBe("done");
      await settled();
      const held = await b.trees.held();
      expect([
        recordOf(b, tendy).kind,
        held.kind === "held" && held.held,
        b.program.launches().length,
      ]).toEqual(["ended", [], 0]);
      await b.stop();
    });

    test("one whose end could not be kept is ended a minute later, and its starter is told then", async () => {
      const { b, setup } = await stalled();
      const tendy = startedTendy(await late(b, begun(b, PERSON)));
      setup.repo.cut(REMOTE);
      b.unkept((record) => record.id === tendy && record.kind === "ended");
      setup.repo.release(REMOTE);
      await settled();
      expect([recordOf(b, tendy).kind, b.mailed.length]).toEqual(["live", 0]);
      b.unkept(() => false);
      b.fake.clock.advance(PREPARED_AGAIN_MS);
      await settled();
      expect([recordOf(b, tendy).kind, b.mailed.length]).toEqual(["ended", 1]);
      await b.stop();
    });

    test("a fork waits for its repository too, and begins as a fork once it is ready", async () => {
      const { b, setup } = await stalled();
      const home = b.roster.root()!;
      await b.roster.say(
        {
          tendy: home,
          words: "plan the shelves",
          id: sayOf("plan the shelves"),
          goes: "now",
          files: [],
          pointed: [],
        },
        [],
        "here",
      );
      await named(b, home);
      b.program.play([{ kind: "say", text: "two shelves" }, { kind: "pause" }]);
      await b.roster.say(
        {
          tendy: home,
          words: "split the shelves",
          id: sayOf("split the shelves"),
          goes: "now",
          files: [],
          pointed: [],
        },
        [],
        "here",
      );
      await working(b.roster, home);
      const tendy = startedTendy(
        await late(
          b,
          b.roster.startForked(
            {
              name: "Shelf work",
              role: BUILDER,
              parent: home,
              brief: "build the shelf",
              machine: "local",
              route: null,
              works: { kind: "garden" },
              once: null,
              reads: { kind: "tip" },
              tells: "nobody",
              reach: "all",
            },
            home,
          ),
        ),
      );
      for (let turn = 0; turn < 40; turn += 1) {
        b.program.carryOn();
        await settle();
      }
      await b.roster.say(
        {
          tendy: home,
          words: "plan the paint",
          id: sayOf("plan the paint"),
          goes: "now",
          files: [],
          pointed: [],
        },
        [],
        "here",
      );
      await settled();
      const meanwhile = saidTo(b);
      const before = b.program.launches().length;
      setup.repo.mend(REMOTE);
      await settled();
      const plan = b.program.launches().at(-1)!;
      expect([meanwhile, before, plan.resume?.kind, plan.cwd]).toEqual([
        ["plan the shelves", "split the shelves"],
        1,
        "fork",
        `${TREES}/${tendy}`,
      ]);
      expect(saidTo(b).at(-1)).toBe("plan the paint");
      await b.stop();
    });
  });

  test("a start under a parent the other machine lists reads its repository up that parent's gardens here, and checks out on a branch named for the Tendy, launched there", async () => {
    const lead: RosterEntry = {
      id: TendyId.spelled("t-on-home"),
      name: "Sorrel",
      role: BUILDER,
      parent: TendyId.spelled("t-home"),
      machine: "local" as MachineId,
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
    };
    const setup = {
      ...worktreeSetup(),
      machine: "devbox" as MachineId,
      elsewhere: [lead],
    };
    const b = await bench(fakeWorld(FAKE_START), setup);
    choose(setup, lead.id, REMOTE);
    const tendy = startedTendy(
      await b.roster.start(
        {
          name: null,
          role: BUILDER,
          parent: lead.id,
          brief: "",
          machine: "devbox",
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
    );
    const unchosen = await b.roster.start(
      {
        name: null,
        role: BUILDER,
        parent: b.roster.root()!,
        brief: "",
        machine: "devbox",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      },
      PERSON,
      null,
    );
    const at = `${TREES}/${tendy}`;
    expect([
      b.program.launches().map((plan) => plan.cwd),
      recordOf(b, tendy).worktree,
      b.asked[0],
    ]).toEqual([[at], at, [lead.id, REPOSITORY]]);
    expect(await setup.repo.checkout(at)).toMatchObject({
      kind: "checkout",
      checkout: { remote: REMOTE, branch: branchOf(tendy) },
    });
    expect(refusalOf(unchosen)).toEqual([
      "invalid",
      "Home has no repository chosen, and a builder works in a worktree of one: choose the repository on Home's board, then start it again",
    ]);
    await b.stop();
  });

  test("a refusal that names a garden on the other machine names it by the name that machine lists", async () => {
    const lead: RosterEntry = {
      id: TendyId.spelled("t-on-home"),
      name: "Sorrel",
      role: BUILDER,
      parent: TendyId.spelled("t-home"),
      machine: "local" as MachineId,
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
    };
    const b = await bench(fakeWorld(FAKE_START), {
      ...worktreeSetup(),
      machine: "devbox" as MachineId,
      elsewhere: [lead],
    });
    const refused = await b.roster.start(
      {
        name: null,
        role: BUILDER,
        parent: lead.id,
        brief: "",
        machine: "devbox",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      },
      PERSON,
      null,
    );
    expect([refusalOf(refused), b.program.launches().length]).toEqual([
      [
        "invalid",
        "Sorrel has no repository chosen, nor any garden above it, and a builder works in a worktree of one: choose the repository on Sorrel's board, then start it again",
      ],
      0,
    ]);
    await b.stop();
  });

  test("a launch that is refused gives the worktree back and keeps nothing", async () => {
    const setup = { ...worktreeSetup(), launches: "none" as const };
    const b = await bench(fakeWorld(FAKE_START), setup);
    choose(setup, b.roster.root()!, REMOTE);
    const revision = b.writer.doc().revision;
    const refused = await b.roster.start(
      {
        name: null,
        role: BUILDER,
        parent: b.roster.root()!,
        brief: "",
        machine: "local",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      },
      PERSON,
      null,
    );
    expect([
      kindOf(refused),
      await heldOwners(b),
      b.writer.doc().revision,
      b.roster.lines().length,
    ]).toEqual(["unreachable", [], revision, 1]);
    await b.stop();
  });

  test("a start whose record cannot be kept stops its run and gives the worktree back", async () => {
    const setup = worktreeSetup();
    const b = await bench(fakeWorld(FAKE_START), setup);
    choose(setup, b.roster.root()!, REMOTE);
    await b.writer.close();
    const refused = await b.roster.start(
      {
        name: null,
        role: BUILDER,
        parent: b.roster.root()!,
        brief: "",
        machine: "local",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      },
      PERSON,
      null,
    );
    expect([
      kindOf(refused),
      await heldOwners(b),
      b.ran.all().filter((run) => run.ended === null).length,
      b.roster.lines().length,
    ]).toEqual(["unreachable", [], 0, 1]);
    await b.stop();
  });

  test("after a restart, and on words to a Tendy with no run, it is launched again in the same worktree", async () => {
    const setup = worktreeSetup();
    const fake = fakeWorld(FAKE_START);
    const first = await bench(fake, setup);
    choose(setup, first.roster.root()!, REMOTE);
    const tendy = await builderUnder(first, first.roster.root()!);
    await named(first, tendy);
    await first.stop();
    const again = await bench(fake, setup);
    await again.roster.say(
      {
        tendy,
        words: "still there?",
        id: sayOf("still there?"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    expect([
      again.program.launches().map((plan) => plan.cwd),
      again.roster.roster().entries.find((one) => one.id === tendy)!.worktree,
    ]).toEqual([[`${TREES}/${tendy}`], `${TREES}/${tendy}`]);
    await again.stop();
  });

  test("ending it removes a worktree with nothing unpushed, and the ended record says it was removed", async () => {
    const setup = worktreeSetup();
    const b = await bench(fakeWorld(FAKE_START), setup);
    choose(setup, b.roster.root()!, REMOTE);
    const tendy = await builderUnder(b, b.roster.root()!);
    expect([
      kindOf(await b.roster.end(tendy, PERSON, "done with it")),
      recordOf(b, tendy).worktree,
      await heldOwners(b),
    ]).toEqual(["done", { kind: "removed", changes: null }, []]);
    await b.stop();
  });

  test("ending it keeps unpushed commits in the clone and sends the remote nothing, then removes the worktree, and the ended record names the ref", async () => {
    const setup = worktreeSetup();
    const b = await bench(fakeWorld(FAKE_START), setup);
    choose(setup, b.roster.root()!, REMOTE);
    const tendy = await builderUnder(b, b.roster.root()!);
    const made = setup.repo.commit(`${TREES}/${tendy}`);
    if (made.kind !== "committed") throw new Error("no commit");
    const ref = commitsAt(tendy, made.commit);
    expect([
      kindOf(await b.roster.end(tendy, PERSON, "done with it")),
      recordOf(b, tendy).worktree,
      setup.repo.tip(REMOTE, ref),
      await heldOwners(b),
    ]).toEqual(["done", { kind: "archived", ref, changes: null }, null, []]);
    await b.stop();
  });

  test("a worktree that cannot be given up is kept where it is: the Tendy ends anyway and its record names the path and why", async () => {
    const setup = worktreeSetup();
    const b = await bench(fakeWorld(FAKE_START), setup);
    choose(setup, b.roster.root()!, REMOTE);
    const tendy = await builderUnder(b, b.roster.root()!);
    const at = `${TREES}/${tendy}`;
    setup.repo.detach(at);
    setup.repo.commit(at);
    expect([
      kindOf(await b.roster.end(tendy, PERSON, "done with it")),
      recordOf(b, tendy).worktree,
      await heldOwners(b),
      b.roster.lines().length,
    ]).toEqual([
      "done",
      {
        kind: "kept",
        at,
        why: detachedWords(branchOf(tendy)),
      },
      [tendy],
      1,
    ]);
    await b.stop();
  });
});

describe("a supervisor's helpers", () => {
  const REVIEWER = RoleId.spelled("reviewer");
  const helped = (): Setup => ({
    ...OPEN,
    registry: helpingWith(REGISTRY, [REVIEWER]),
    chosen: new Map(),
  });
  const helperUnder = async (b: Bench, parent: TendyId): Promise<TendyId> =>
    startedTendy(
      await b.roster.start(
        {
          name: null,
          role: REVIEWER,
          parent,
          brief: "review the builder",
          machine: "local",
          route: null,
          works: { kind: "garden" },
          once: null,
          reads: { kind: "tip" },
          tells: "nobody",
          reach: "all",
        },
        TEND_HAND,
        SAFETY,
      ),
    );

  test("a helper started for a supervisor is kept helping it, and its roster entry says so after a restart too", async () => {
    const fake = fakeWorld(FAKE_START);
    const first = await bench(fake, helped());
    const helper = await helperUnder(first, first.roster.root()!);
    const builder = await builderUnder(first, first.roster.root()!);
    const helpingOf = (b: Bench): readonly (ToolkitId | null | undefined)[] =>
      [helper, builder].map(
        (id) => b.roster.roster().entries.find((one) => one.id === id)?.helping,
      );
    expect(helpingOf(first)).toEqual([SAFETY, null]);
    await first.stop();
    const again = await bench(fake, helped());
    expect(helpingOf(again)).toEqual([SAFETY, null]);
    await again.stop();
  });

  test("a Tendy and the person are refused a role a supervising toolkit lists as a helper, naming the tool; a role's own helper is started as before", async () => {
    const b = await bench(fakeWorld(FAKE_START), helped());
    const lead = await builderUnder(b, b.roster.root()!);
    const words =
      "reviewer is a helper safety-review starts for the Tendies it supervises, so a Tendy or the person never starts it";
    const refusedTo = await Promise.all(
      [PERSON, { kind: "tendy", tendy: lead } as Hand].map((by) =>
        b.roster.start(
          {
            name: null,
            role: REVIEWER,
            parent: lead,
            brief: "",
            machine: "local",
            route: null,
            works: { kind: "garden" },
            once: null,
            reads: { kind: "tip" },
            tells: "nobody",
            reach: "all",
          },
          by,
          null,
        ),
      ),
    );
    expect(
      refusedTo.map((answer) => [
        kindOf(answer),
        answer.kind === "refused" ? answer.refusal.why : "",
      ]),
    ).toEqual([
      ["denied", words],
      ["denied", words],
    ]);
    await b.stop();
    const plain = await bench(fakeWorld(FAKE_START));
    expect(
      kindOf(
        await plain.roster.start(
          {
            name: null,
            role: REVIEWER,
            parent: plain.roster.root()!,
            brief: "",
            machine: "local",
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
      ),
    ).toBe("done");
    await plain.stop();
  });

  test("no Tendy is started under a helper: it keeps no garden of its own", async () => {
    const b = await bench(fakeWorld(FAKE_START), helped());
    const helper = await helperUnder(b, b.roster.root()!);
    const name = b.roster
      .roster()
      .entries.find((one) => one.id === helper)!.name;
    const answer = await b.roster.start(
      {
        name: null,
        role: BUILDER,
        parent: helper,
        brief: "build",
        machine: "local",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      },
      PERSON,
      null,
    );
    expect([
      kindOf(answer),
      answer.kind === "refused" ? answer.refusal.why : "",
    ]).toEqual([
      "denied",
      `${name} is a helper of safety-review, and a helper has no Tendies under it: start it in another garden`,
    ]);
    await b.stop();
  });

  test("Tend's hand ends a helper and no other Tendy, and neither the Tendy it stands under nor the garden above that ends it", async () => {
    const b = await bench(fakeWorld(FAKE_START), helped());
    const builder = await builderUnder(b, b.roster.root()!);
    const helper = await helperUnder(b, builder);
    const byItsTendy = kindOf(
      await b.roster.end(
        helper,
        { kind: "tendy", tendy: builder },
        "done with it",
      ),
    );
    const byItsGarden =
      byItsTendy ===
      kindOf(
        await b.roster.end(
          helper,
          { kind: "tendy", tendy: b.roster.root()! },
          "done with it",
        ),
      )
        ? byItsTendy
        : "differs";
    expect([
      kindOf(await b.roster.end(builder, TEND_HAND, "done with it")),
      byItsGarden,
      kindOf(await b.roster.end(helper, TEND_HAND, "done with it")),
    ]).toEqual(["denied", "denied", "done"]);
    await b.stop();
  });

  test("ending a Tendy first ends the helpers standing under it, while a Tendy under it that helps nobody still refuses the end", async () => {
    const b = await bench(fakeWorld(FAKE_START), helped());
    const lead = await builderUnder(b, b.roster.root()!);
    const helper = await helperUnder(b, lead);
    expect(await b.roster.end(lead, PERSON, "done with it")).toEqual({
      kind: "done",
      done: { ended: lead } as never,
    });
    expect(b.roster.ended(helper)).toBe(true);
    const other = await builderUnder(b, b.roster.root()!);
    await helperUnder(b, other);
    const child = await builderUnder(b, other);
    expect(kindOf(await b.roster.end(other, PERSON, "done with it"))).toBe(
      "invalid",
    );
    expect(b.roster.roster().entries.some((one) => one.id === child)).toBe(
      true,
    );
    await b.stop();
  });

  test("a Tendy given a new parent keeps its helper under it, and ending it ends that helper once, in Tend's hand", async () => {
    const b = await bench(fakeWorld(FAKE_START), helped());
    const home = b.roster.root()!;
    const lead = await builderUnder(b, home);
    const other = await builderUnder(b, home);
    const helper = await helperUnder(b, lead);
    const moved = await b.roster.move({ tendy: lead, parent: other });
    const parentOf = (tendy: TendyId): TendyId | null | undefined =>
      b.roster.roster().entries.find((one) => one.id === tendy)?.parent;
    const placed = [parentOf(lead), parentOf(helper)];
    expect(await b.roster.end(lead, PERSON, "done with it")).toEqual({
      kind: "done",
      done: { ended: lead } as never,
    });
    const again = kindOf(await b.roster.end(helper, TEND_HAND, "done with it"));
    expect([moved.kind, placed, recordOf(b, helper).endedBy, again]).toEqual([
      "done",
      [other, lead],
      { kind: "tend" },
      "gone",
    ]);
    await b.stop();
  });
});

describe("what a Tendy was told", () => {
  test("its brief from its record, then each line the person typed to it with the words it answered; mail is left out", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await builderUnder(b, b.roster.root()!);
    await rested(b, tendy);
    b.program.play([{ kind: "say", text: "Which shelf?" }]);
    await b.roster.say(
      {
        tendy,
        words: "put jam on the shelf",
        id: sayOf("put jam on the shelf"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await settle();
    const told = await b.roster.told(tendy);
    expect(
      told.kind === "told"
        ? [told.told.brief, told.told.said.map((one) => one.line)]
        : told,
    ).toEqual(["build the shelf", ["build the shelf", "put jam on the shelf"]]);
    await b.stop();
  });

  test("Home's empty brief reads as none, an ended Tendy reads gone and an unknown one is refused", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await builderUnder(b, b.roster.root()!);
    await b.roster.end(tendy, PERSON, "done with it");
    const home = await b.roster.told(b.roster.root()!);
    const ended = await b.roster.told(tendy);
    const unknown = await b.roster.told(TendyId.spelled("t-nobody"));
    expect([
      home.kind === "told" && home.told.brief,
      ended.kind === "refused" && ended.refusal.kind.kind,
      unknown.kind === "refused" && unknown.refusal.kind.kind,
    ]).toEqual([null, "gone", "unknown"]);
    await b.stop();
  });
});

describe("the person renames a Tendy", () => {
  const refusalOf = (answer: Answer): readonly string[] =>
    answer.kind === "refused"
      ? [answer.refusal.kind.kind, answer.refusal.why]
      : [answer.kind];

  test("a rename tidies the white space, writes the one name before it answers, and the roster, lookups, hosting and the data all read it; the old name finds nobody", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await builderUnder(b, b.roster.root()!);
    const was = nameIn(b, tendy);
    const touched = b.touches();
    const renamed = await b.roster.rename(
      { tendy, name: "  shelf \t  keeper \n" },
      PERSON,
    );
    const hosting = b.roster.hosting(tendy);
    expect([renamed, recordOf(b, tendy).name, b.touches() > touched]).toEqual([
      { kind: "done", done: { name: "shelf keeper" } },
      "shelf keeper",
      true,
    ]);
    expect([
      lineView(b).at(-1)![1],
      b.roster.data().tendies.at(-1)!.name,
      hosting.kind === "hosting" && hosting.hosting.displayName,
    ]).toEqual(["shelf keeper", "shelf keeper", "shelf keeper"]);
    expect([
      b.roster.roster().entries.at(-1)!.name,
      tendiesNamed("Shelf-Keeper", b.roster.roster().entries),
      tendiesNamed(was, b.roster.roster().entries),
    ]).toEqual(["shelf keeper", [tendy], []]);
    await b.stop();
  });

  test("the same name is no change: it answers done and writes nothing; its own name in another case, or with a hyphen for a space, is kept as typed", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await builderUnder(b, b.roster.root()!);
    const was = nameIn(b, tendy);
    const revision = b.writer.doc().revision;
    const same = await b.roster.rename({ tendy, name: ` ${was}  ` }, PERSON);
    const unwritten = b.writer.doc().revision;
    const cased = await b.roster.rename(
      { tendy, name: was.toLowerCase() },
      PERSON,
    );
    await b.roster.rename({ tendy, name: "shelf keeper" }, PERSON);
    const hyphened = await b.roster.rename(
      { tendy, name: "Shelf-Keeper" },
      PERSON,
    );
    expect([same, unwritten, revision]).toEqual([
      { kind: "done", done: { name: was } as never },
      revision,
      revision,
    ]);
    expect([cased, hyphened, recordOf(b, tendy).name]).toEqual([
      { kind: "done", done: { name: was.toLowerCase() } },
      { kind: "done", done: { name: "Shelf-Keeper" } },
      "Shelf-Keeper",
    ]);
    await b.stop();
  });

  test("an empty name, one over 64 characters and one that finds another Tendy, live or ended, by name or by id, are refused invalid saying what to type instead, and nothing is written", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await builderUnder(b, b.roster.root()!);
    const other = await builderUnder(b, b.roster.root()!);
    const gone = await builderUnder(b, b.roster.root()!);
    const [own, others, ended] = [
      nameIn(b, tendy),
      nameIn(b, other),
      nameIn(b, gone),
    ];
    await b.roster.end(gone, PERSON, "done with it");
    const revision = b.writer.doc().revision;
    const answers = [
      await b.roster.rename({ tendy, name: " \t " }, PERSON),
      await b.roster.rename({ tendy, name: "x".repeat(65) }, PERSON),
      await b.roster.rename({ tendy, name: others.toUpperCase() }, PERSON),
      await b.roster.rename({ tendy, name: ended.toLowerCase() }, PERSON),
      await b.roster.rename({ tendy, name: other }, PERSON),
      await b.roster.rename(
        { tendy, name: nameIn(b, b.roster.root()!).toLowerCase() },
        PERSON,
      ),
    ];
    const fits = await b.roster.rename({ tendy, name: "é".repeat(64) }, PERSON);
    expect(answers.map(refusalOf)).toEqual([
      ["invalid", `A name cannot be empty: type the name ${own} should go by.`],
      [
        "invalid",
        "A name is at most 64 characters, and this one has 65: type a shorter one.",
      ],
      [
        "invalid",
        `${others.toUpperCase()} is taken by ${others}: type a name no other Tendy here goes by.`,
      ],
      [
        "invalid",
        `${ended.toLowerCase()} is taken by ${ended}, which has ended: type a name no other Tendy here goes by.`,
      ],
      [
        "invalid",
        `${other} is taken by ${others}: type a name no other Tendy here goes by.`,
      ],
      [
        "invalid",
        `${nameIn(b, b.roster.root()!).toLowerCase()} is taken by ${nameIn(b, b.roster.root()!)}: type a name no other Tendy here goes by.`,
      ],
    ]);
    expect([
      b.writer.doc().revision > revision,
      fits.kind,
      answers.length,
    ]).toEqual([true, "done", 6]);
    await b.stop();
  });

  test("the person and the Tendy one level up rename; the Tendy itself, one two levels up, Tend's own hand and a helper's own Tendy are refused in words; Home's Tendy is renamed by the person alone", async () => {
    const b = await bench(fakeWorld(FAKE_START), {
      ...OPEN,
      registry: helpedBySafety(REGISTRY),
    });
    const root = b.roster.root()!;
    const lead = await builderUnder(b, root);
    const child = await builderUnder(b, lead);
    const helper = await helperOf(b, lead);
    const answers = [
      await b.roster.rename(
        { tendy: child, name: "keeper" },
        { kind: "tendy", tendy: child },
      ),
      await b.roster.rename(
        { tendy: child, name: "keeper" },
        { kind: "tendy", tendy: root },
      ),
      await b.roster.rename({ tendy: child, name: "keeper" }, { kind: "tend" }),
      await b.roster.rename(
        { tendy: helper, name: "keeper" },
        { kind: "tendy", tendy: lead },
      ),
      await b.roster.rename(
        { tendy: root, name: "garden" },
        { kind: "tendy", tendy: lead },
      ),
      await b.roster.rename({ tendy: root, name: "garden" }, { kind: "tend" }),
    ];
    const up = `${nameIn(b, child)} may be renamed by the person or by ${nameIn(b, lead)}, the Tendy whose garden it grows in`;
    expect(answers.map(refusalOf)).toEqual([
      ["denied", up],
      ["denied", up],
      ["denied", up],
      [
        "denied",
        `${nameIn(b, helper)} is a helper of safety-review, and keeps the name safety-review gave it`,
      ],
      [
        "denied",
        `${nameIn(b, root)} is Home's Tendy, and is renamed by the person alone`,
      ],
      [
        "denied",
        `${nameIn(b, root)} is Home's Tendy, and is renamed by the person alone`,
      ],
    ]);
    expect([
      await b.roster.rename(
        { tendy: root, name: " Gardener  of  shelves " },
        PERSON,
      ),
      nameIn(b, root),
    ]).toEqual([
      { kind: "done", done: { name: "Gardener of shelves" } },
      "Gardener of shelves",
    ] as never);
    expect([
      await b.roster.rename(
        { tendy: child, name: " keeper  of  shelves " },
        { kind: "tendy", tendy: lead },
      ),
      nameIn(b, child),
      await b.roster.rename(
        { tendy: lead, name: "lead" },
        { kind: "tendy", tendy: root },
      ),
      nameIn(b, lead),
    ]).toEqual([
      { kind: "done", done: { name: "keeper of shelves" } },
      "keeper of shelves",
      { kind: "done", done: { name: "lead" } },
      "lead",
    ] as never);
    await b.stop();
  });

  test("an ended Tendy is gone and one never seen is unknown", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await builderUnder(b, b.roster.root()!);
    await b.roster.end(tendy, PERSON, "done with it");
    const answers = [
      await b.roster.rename({ tendy, name: "keeper" }, PERSON),
      await b.roster.rename(
        { tendy: TendyId.spelled("t-nobody"), name: "keeper" },
        PERSON,
      ),
    ];
    expect(answers.map(kindOf)).toEqual(["gone", "unknown"]);
    await b.stop();
  });

  test("a rename is not told to the program and launches nothing", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    await b.roster.rename({ tendy, name: "keeper" }, PERSON);
    await settle();
    expect([
      b.program.launches().length,
      b.program.deliveries().length,
      await b.rows(tendy),
    ]).toEqual([1, 0, []]);
    await b.stop();
  });

  test("the name stands after a restart, and a minted name skips any name a record holds, live or ended", async () => {
    const fake = fakeWorld(FAKE_START);
    const first = await bench(fake);
    const one = await builderUnder(first, first.roster.root()!);
    await first.roster.rename({ tendy: one, name: "Shelf Keeper" }, PERSON);
    await first.stop();
    const again = await bench(fake);
    const live = await builderUnder(again, again.roster.root()!);
    const gone = await builderUnder(again, again.roster.root()!);
    const next = upcoming(fake);
    const own = nameOf(next, PLANT_NAMES, () => false);
    const after = nameOf(next, PLANT_NAMES, (name) => name === own);
    const renamed = [
      await again.roster.rename(
        { tendy: gone, name: own.toLowerCase() },
        PERSON,
      ),
      await again.roster.end(gone, PERSON, "done with it"),
      await again.roster.rename(
        { tendy: live, name: after.toUpperCase() },
        PERSON,
      ),
    ];
    const minted = await builderUnder(again, again.roster.root()!);
    expect([
      renamed.map(kindOf),
      nameIn(again, one),
      minted,
      nameIn(again, minted),
    ]).toEqual([
      ["done", "done", "done"],
      "Shelf Keeper",
      next,
      nameOf(next, PLANT_NAMES, (name) => name === own || name === after),
    ]);
    await again.stop();
  });
});

describe("the person starts a Tendy over", () => {
  test("a resting Tendy forgets its conversation in one write before the answer, keeps its id, name, role, parent, brief and routes, and its transcript ends with the note", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await builderUnder(b, b.roster.root()!);
    await rested(b, tendy);
    b.program.play([{ kind: "say", text: "on it" }]);
    await b.roster.say(
      {
        tendy,
        words: "build it",
        id: sayOf("build it"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await named(b, tendy);
    while (
      b.roster.state(tendy).kind !== "idle" ||
      !(await b.rows(tendy)).some(
        (row) => (row as { kind: string }).kind === "agent",
      )
    )
      await settle();
    while (recordOf(b, tendy).conversation === null) await settle();
    const before = recordOf(b, tendy);
    const revision = b.writer.doc().revision;
    const over = await b.roster.startOver(tendy, PERSON);
    const after = recordOf(b, tendy);
    const rows = await b.rows(tendy);
    expect([
      over,
      after.conversation,
      b.writer.doc().revision,
      b.ran.live(tendy),
      b.program.launches().length,
    ]).toEqual([
      { kind: "done", done: { startedOver: tendy, setAside: true } },
      null,
      revision + 1,
      null,
      1,
    ]);
    expect({ ...after, conversation: before.conversation } as Json).toEqual(
      before,
    );
    expect(rows).toEqual([
      {
        kind: "person",
        words: "build the shelf",
        id: null,
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
      {
        kind: "person",
        words: "build it",
        id: sayOf("build it"),
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
      { kind: "agent", words: "on it", ended: { kind: "whole" } },
      { kind: "startedOver" },
    ]);
    await b.stop();
  });

  test("its next words launch a fresh program given its brief, rows number on after the note, and the launch after that continues the new conversation", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await builderUnder(b, b.roster.root()!);
    const old = await named(b, tendy);
    await rested(b, tendy);
    await b.roster.startOver(tendy, PERSON);
    b.program.play([{ kind: "say", text: "fresh" }]);
    await b.roster.say(
      {
        tendy,
        words: "hello again",
        id: sayOf("hello again"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    const fresh = await named(b, tendy);
    while ((await b.rows(tendy)).length < 4) await settle();
    const page = (await b.talks.pages(tendy).page(null)).rows;
    b.program.play([{ kind: "exit", code: 0 }]);
    await b.roster.say(
      {
        tendy,
        words: "bye",
        id: sayOf("bye"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    while (b.ran.live(tendy) !== null) await settle();
    await b.roster.say(
      {
        tendy,
        words: "back",
        id: sayOf("back"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    const plans = b.program.launches();
    expect([
      plans.length,
      plans[1]!.resume,
      plans[1]!.guidance.items.at(-1),
      plans[1]!.cwd,
      plans[2]!.resume,
      fresh === old,
    ]).toEqual([
      3,
      null,
      "Your brief: build the shelf",
      plans[0]!.cwd,
      { kind: "continue", token: fresh },
      false,
    ]);
    expect(
      page
        .filter((row) => row.row.kind !== "turn")
        .map((row) => [row.n, row.row.kind]),
    ).toEqual([
      [1, "person"],
      [3, "startedOver"],
      [5, "person"],
      [6, "agent"],
    ]);
    await b.stop();
  });

  test("words that arrive while the state document is still writing the conversation its program named wait for it, then continue that conversation", async () => {
    const state = heldState();
    const b = await bench(fakeWorld(FAKE_START), state.setup);
    const tendy = await builderUnder(b, b.roster.root()!);
    await named(b, tendy);
    await rested(b, tendy);
    await b.roster.startOver(tendy, PERSON);
    const release = state.hold();
    b.program.play([{ kind: "say", text: "fresh" }]);
    await b.roster.say(
      {
        tendy,
        words: "hello again",
        id: sayOf("hello again"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    const fresh = await named(b, tendy);
    b.program.play([{ kind: "exit", code: 0 }]);
    await b.roster.say(
      {
        tendy,
        words: "bye",
        id: sayOf("bye"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    while (b.ran.live(tendy) !== null) await settle();
    const back = b.roster.say(
      {
        tendy,
        words: "back",
        id: sayOf("back"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    for (let waits = 0; waits < 20; waits += 1) await settle();
    const held = [recordOf(b, tendy).conversation, b.program.launches().length];
    release();
    await back;
    expect([held, b.program.launches().map((plan) => plan.resume)]).toEqual([
      [null, 2],
      [null, null, { kind: "continue", token: fresh }],
    ]);
    await b.stop();
  });

  test("a running turn is stopped first, with the Stopped note, then the Started over note", async () => {
    const b = await bench(fakeWorld(FAKE_START), { ...OPEN, can: NONE });
    b.fake.processes.script("/bun", { kind: "runs" });
    const tendy = await builderUnder(b, b.roster.root()!);
    b.program.play([
      { kind: "say", text: "on it" },
      { kind: "call", tool: "shelf_peek" },
    ]);
    await b.roster.say(
      {
        tendy,
        words: "first",
        id: sayOf("first"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await working(b.roster, tendy);
    const over = await b.roster.startOver(tendy, PERSON);
    b.fake.processes.scriptArgs("/bun", [], ENDS);
    const rows = await b.rows(tendy);
    expect([
      over.kind,
      b.roster.state(tendy).kind,
      b.ran.live(tendy),
      rows.slice(-2),
    ]).toEqual([
      "done",
      "idle",
      null,
      [
        { kind: "note", words: "Stopped.", detail: null },
        { kind: "startedOver" },
      ],
    ]);
    await b.stop();
  });

  test("words said while a start over is underway wait for it and launch fresh, and a second start over asked meanwhile is the same one, with one note", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await builderUnder(b, b.roster.root()!);
    await named(b, tendy);
    const over = b.roster.startOver(tendy, PERSON);
    const twice = b.roster.startOver(tendy, PERSON);
    b.program.play([{ kind: "say", text: "fresh" }]);
    const said = await b.roster.say(
      {
        tendy,
        words: "hello again",
        id: sayOf("hello again"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    expect([(await over).kind, (await twice).kind, said.kind]).toEqual([
      "done",
      "done",
      "done",
    ]);
    while (
      !(await b.rows(tendy)).some(
        (row) => (row as { kind: string }).kind === "agent",
      )
    )
      await settle();
    expect([
      b.program.launches().map((plan) => plan.resume),
      (await b.rows(tendy)).filter(
        (row) => (row as { kind: string }).kind === "startedOver",
      ).length,
    ]).toEqual([[null, null], 1]);
    await b.stop();
  });

  test("a Tendy started over the moment it launched does not get its old conversation back", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await builderUnder(b, b.roster.root()!);
    const over = await b.roster.startOver(tendy, PERSON);
    for (const _ of Array.from({ length: 50 })) await settle();
    b.program.play([{ kind: "say", text: "fresh" }]);
    await b.roster.say(
      {
        tendy,
        words: "hello again",
        id: sayOf("hello again"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    expect([
      over.kind,
      b.program.launches().map((plan) => plan.resume),
    ]).toEqual(["done", [null, null]]);
    await b.stop();
  });

  test("a start over while the conversation its program named is still being written sets that conversation aside, and the write never lands on the started-over Tendy", async () => {
    const state = heldState();
    const b = await bench(fakeWorld(FAKE_START), state.setup);
    const tendy = await builderUnder(b, b.roster.root()!);
    await named(b, tendy);
    await rested(b, tendy);
    await b.roster.startOver(tendy, PERSON);
    const release = state.hold();
    b.program.play([{ kind: "say", text: "fresh" }]);
    await b.roster.say(
      {
        tendy,
        words: "hello again",
        id: sayOf("hello again"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    const token = await named(b, tendy);
    const over = b.roster.startOver(tendy, PERSON);
    for (let waits = 0; waits < 5; waits += 1) await settle();
    const unwritten = recordOf(b, tendy).conversation;
    release();
    const answer = await over;
    for (let waits = 0; waits < 5; waits += 1) await settle();
    const after = recordOf(b, tendy).conversation;
    const back = await b.roster.bringBack(tendy, PERSON);
    expect([unwritten, answer, after, back.kind, keptToken(b, tendy)]).toEqual([
      null,
      { kind: "done", done: { startedOver: tendy, setAside: true } },
      null,
      "done",
      token,
    ]);
    await b.stop();
  });

  test("mail kept for one that has not started stays in its chat after its earlier conversation is brought back", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await builderUnder(b, b.roster.root()!);
    await named(b, tendy);
    await rested(b, tendy);
    await b.roster.startOver(tendy, PERSON);
    await parkedOn(b, tendy, "The shelf is up");
    const before = await queuedOn(b, tendy);
    const back = await b.roster.bringBack(tendy, PERSON);
    const after = await queuedOn(b, tendy);
    await b.stop();
    expect(before).toEqual([
      ["The shelf is up", { kind: "held", waitsFor: "this agent to start" }],
    ]);
    expect([kindOf(back), after]).toEqual(["done", before]);
  });

  const startedOver = async (setup: Setup) => {
    const b = await bench(fakeWorld(FAKE_START), setup);
    const tendy = await builderUnder(b, b.roster.root()!);
    const earlier = await named(b, tendy);
    await rested(b, tendy);
    await b.roster.startOver(tendy, PERSON);
    return { b, tendy, earlier };
  };

  const FAILS_AFTER_ONE: Setup = { ...OPEN, launches: "first" };

  const lastKinds = async (b: Bench, tendy: TendyId) =>
    (await b.rows(tendy))
      .slice(-2)
      .map((row) => (row as { kind: string }).kind);

  const MOMENTS = Array.from({ length: 45 }, (_, ticks) => ticks);

  const ticked = async (ticks: number): Promise<void> => {
    for (let tick = 0; tick < ticks; tick += 1) await Promise.resolve();
  };

  const quiet = async (): Promise<void> => {
    for (let waits = 0; waits < 5; waits += 1) await settle();
  };

  test("mail that could not start its program leaves the earlier conversation there to bring back, and stays in its chat", async () => {
    const { b, tendy, earlier } = await startedOver(FAILS_AFTER_ONE);
    const woken = await b.roster.wake(tendy);
    await parkedOn(b, tendy, "The shelf is up");
    const back = await b.roster.bringBack(tendy, PERSON);
    const seen = [
      woken.kind,
      kindOf(back),
      keptToken(b, tendy),
      await queuedOn(b, tendy),
    ];
    await b.stop();
    expect(seen).toEqual([
      "asleep",
      "done",
      earlier,
      [["The shelf is up", { kind: "held", waitsFor: "this agent to start" }]],
    ]);
  });

  test("a program that exits before naming its conversation leaves the earlier one to bring back", async () => {
    let exit = false;
    const { b, tendy, earlier } = await startedOver({
      ...OPEN,
      adapters: (program) =>
        fakeAdapters(() => ({
          ...program,
          launch: async (plan, signal) => {
            const launched = await program.launch(plan, signal);
            if (!exit || launched.kind !== "running") return launched;
            return {
              kind: "running",
              running: {
                ...launched.running,
                events: async function* () {
                  yield { kind: "exited", code: 1 } as const;
                },
              },
            };
          },
        })),
    });
    exit = true;
    await b.roster.wake(tendy);
    while (b.ran.live(tendy) !== null) await settle();
    await parkedOn(b, tendy, "The shelf is up");
    const back = await b.roster.bringBack(tendy, PERSON);
    const waiting = await queuedOn(b, tendy);
    await b.stop();
    expect([kindOf(back), keptToken(b, tendy), waiting]).toEqual([
      "done",
      earlier,
      [["The shelf is up", { kind: "held", waitsFor: "this agent to start" }]],
    ]);
  });

  test("mail the program took before exiting closes the way back even if the program never named a conversation", async () => {
    const setup = { ...OPEN };
    const { b, tendy } = await startedOver(setup);
    setup.names = false;
    await b.roster.wake(tendy);
    b.program.play([{ kind: "exit", code: 1 }]);
    const delivered = await b.talks
      .of(tendy)!
      .deliver(fromTend("The shelf is up", "mail"));
    while (b.ran.live(tendy) !== null) await settle();
    const back = await b.roster.bringBack(tendy, PERSON);
    const over = await b.roster.startOver(tendy, PERSON);
    await b.stop();
    expect([delivered.kind, kindOf(back), over]).toEqual([
      "started",
      "invalid",
      doneAll({ startedOver: tendy, setAside: false }),
    ]);
  });

  test("Tend's note about a failed start does not keep the earlier conversation from coming back", async () => {
    const { b, tendy, earlier } = await startedOver(FAILS_AFTER_ONE);
    await b.roster.goesOn(tendy);
    const before = await lastKinds(b, tendy);
    const back = await b.roster.bringBack(tendy, PERSON);
    await b.stop();
    expect([before, kindOf(back), keptToken(b, tendy)]).toEqual([
      ["startedOver", "note"],
      "done",
      earlier,
    ]);
  });

  test("bringing the earlier conversation back while its program starts waits to see whether it does: done where it does not, refused where it does", async () => {
    const whileWaking = async (setup: Setup) => {
      const { b, tendy, earlier } = await startedOver(setup);
      const woken = b.roster.wake(tendy);
      const back = kindOf(await b.roster.bringBack(tendy, PERSON));
      const continuesEarlier = keptToken(b, tendy) === earlier;
      const { kind } = await woken;
      await b.stop();
      return { woken: kind, back, continuesEarlier };
    };
    expect([
      await whileWaking(FAILS_AFTER_ONE),
      await whileWaking(OPEN),
    ]).toEqual([
      { woken: "asleep", back: "done", continuesEarlier: true },
      { woken: "awake", back: "invalid", continuesEarlier: false },
    ]);
  });

  test("a start over asked while the earlier conversation waits to be brought back comes after it, so the conversation it brought back is set aside again", async () => {
    const { b, tendy, earlier } = await startedOver(FAILS_AFTER_ONE);
    const woken = b.roster.wake(tendy);
    const back = b.roster.bringBack(tendy, PERSON);
    const over = b.roster.startOver(tendy, PERSON);
    expect([(await woken).kind, await back, await over]).toEqual([
      "asleep",
      doneAll({ broughtBack: tendy }),
      doneAll({ startedOver: tendy, setAside: true }),
    ]);
    expect([
      recordOf(b, tendy).conversation,
      await lastKinds(b, tendy),
    ]).toEqual([null, ["wentBack", "startedOver"]]);
    expect([
      kindOf(await b.roster.bringBack(tendy, PERSON)),
      keptToken(b, tendy),
    ]).toEqual(["done", earlier]);
    await b.stop();
  });

  test("the earlier conversation asked back while a start over waits for a program that does not start comes after that start over", async () => {
    const { b, tendy, earlier } = await startedOver(FAILS_AFTER_ONE);
    const woken = b.roster.wake(tendy);
    const over = b.roster.startOver(tendy, PERSON);
    const back = b.roster.bringBack(tendy, PERSON);
    expect([(await woken).kind, await over, await back]).toEqual([
      "asleep",
      doneAll({ startedOver: tendy, setAside: true }),
      doneAll({ broughtBack: tendy }),
    ]);
    expect([keptToken(b, tendy), await lastKinds(b, tendy)]).toEqual([
      earlier,
      ["person", "wentBack"],
    ]);
    await b.stop();
  });

  test("going back to an earlier message, asked while a start over is under way, comes after it: refused, and the new conversation stays", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await builderUnder(b, b.roster.root()!);
    await named(b, tendy);
    await rested(b, tendy);
    const { n } = (await b.talks.pages(tendy).page(null)).rows.find(
      (one) => one.row.kind === "person",
    )!;
    const over = b.roster.startOver(tendy, PERSON);
    const back = b.roster.goBack(tendy, n, PERSON);
    expect([kindOf(await over), kindOf(await back)]).toEqual([
      "done",
      "invalid",
    ]);
    expect([
      (await lastKinds(b, tendy)).at(-1),
      keptToken(b, tendy),
      b.program.launches().length,
    ]).toEqual(["startedOver", null, 1]);
    await b.stop();
  });

  test("a start over from a conversation its program never named has nothing to bring back, not the one before it", async () => {
    const setup = { ...OPEN };
    const { b, tendy } = await startedOver(setup);
    setup.names = false;
    await b.roster.wake(tendy);
    const over = await b.roster.startOver(tendy, PERSON);
    const back = await b.roster.bringBack(tendy, PERSON);
    await b.stop();
    expect([over, kindOf(back)]).toEqual([
      doneAll({ startedOver: tendy, setAside: false }),
      "invalid",
    ]);
  });

  test("a role change that comes while words wait for a start over starts its program only once", async () => {
    const launched = async (ticks: number) => {
      const b = await bench(fakeWorld(FAKE_START));
      const tendy = await builderUnder(b, b.roster.root()!);
      await named(b, tendy);
      await rested(b, tendy);
      const over = b.roster.startOver(tendy, PERSON);
      const said = b.roster.say(
        {
          tendy,
          words: "hello again",
          id: sayOf("hello again"),
          goes: "now",
          files: [],
          pointed: [],
        },
        [],
        "here",
      );
      await ticked(ticks);
      const taken = b.roster.takeRole({ tendy, role: FIXER }, PERSON, CALLER);
      await Promise.all([over, said, taken]);
      await quiet();
      await b.stop();
      return b.program.launches().length;
    };
    const counts = await Promise.all(MOMENTS.map(launched));
    expect(MOMENTS.filter((ticks) => counts[ticks] !== 2)).toEqual([]);
  });

  test("a launch that fails once its program is running leaves that program its conversation: the earlier one is not brought back over it", async () => {
    const { b, tendy, earlier } = await startedOver({
      ...OPEN,
      handOffs: "unwritable",
    });
    const woken = await b.roster.wake(tendy).then(
      () => "woken",
      () => "threw",
    );
    const back = await b.roster.bringBack(tendy, PERSON);
    expect([
      woken,
      b.ran.live(tendy) !== null,
      kindOf(back),
      keptToken(b, tendy) === earlier,
    ]).toEqual(["threw", true, "invalid", false]);
    await b.stop();
  });

  const backAsItsRoleChanges = async (setup: Setup, ticks: number) => {
    const { b, tendy, earlier } = await startedOver(setup);
    const taken = b.roster.takeRole({ tendy, role: FIXER }, PERSON, CALLER);
    const woken = b.roster.wake(tendy);
    await ticked(ticks);
    const back = kindOf(await b.roster.bringBack(tendy, PERSON));
    await Promise.all([taken, woken]);
    await quiet();
    await b.stop();
    return {
      ticks,
      back,
      earlier: keptToken(b, tendy) === earlier,
      resumed: b.program.launches().at(1)?.resume != null,
    };
  };

  test("a program that starts while the earlier conversation is being brought back never leaves the answer and the conversation apart, whenever it starts", async () => {
    const failing = await Promise.all(
      MOMENTS.map((ticks) => backAsItsRoleChanges(FAILS_AFTER_ONE, ticks)),
    );
    const starting = await Promise.all(
      MOMENTS.map((ticks) => backAsItsRoleChanges(OPEN, ticks)),
    );
    expect(
      failing.filter((one) => one.back !== "done" || !one.earlier),
    ).toEqual([]);
    expect(
      starting.filter(
        (one) =>
          one.earlier !== (one.back === "done") ||
          one.resumed !== (one.back === "done"),
      ),
    ).toEqual([]);
    expect(new Set(starting.map((one) => one.back)).size).toBe(2);
  });

  test("mail after a start over launches a fresh program too", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await builderUnder(b, b.roster.root()!);
    await named(b, tendy);
    await b.roster.startOver(tendy, PERSON);
    expect(await b.roster.wake(tendy)).toEqual({ kind: "awake" });
    expect(b.program.launches().map((plan) => plan.resume)).toEqual([
      null,
      null,
    ]);
    await b.stop();
  });

  test("only the person starts a Tendy over; an ended one is gone, one never seen unknown, one still starting refused in words; Home's Tendy and a helper start over like any other", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await builderUnder(b, b.roster.root()!);
    const gone = await builderUnder(b, b.roster.root()!);
    await b.roster.end(gone, PERSON, "done with it");
    const helper = startedTendy(
      await b.roster.start(
        {
          name: null,
          role: RoleId.spelled("reviewer"),
          parent: b.roster.root()!,
          brief: "",
          machine: "local",
          route: null,
          works: { kind: "garden" },
          once: null,
          reads: { kind: "tip" },
          tells: "nobody",
          reach: "all",
        },
        { kind: "tend" },
        SAFETY,
      ),
    );
    const starting = b.roster.start(
      {
        name: null,
        role: BUILDER,
        parent: b.roster.root()!,
        brief: "",
        machine: "local",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      },
      PERSON,
      null,
    );
    const fresh = b.roster.lines().at(-1)!.id;
    const freshName = nameIn(b, fresh);
    const stillStarting = await b.roster.startOver(fresh, PERSON);
    await starting;
    const answers = [
      await b.roster.startOver(tendy, { kind: "tendy", tendy }),
      await b.roster.startOver(tendy, { kind: "tend" }),
      await b.roster.startOver(gone, PERSON),
      await b.roster.startOver(TendyId.spelled("t-nobody"), PERSON),
    ];
    expect([...answers.map(kindOf), stillStarting]).toEqual([
      "denied",
      "denied",
      "gone",
      "unknown",
      {
        kind: "refused",
        refusal: {
          kind: { kind: "invalid" },
          why: `${freshName} is still starting: start it over once it has started`,
        },
      },
    ]);
    expect(answers[0]!.kind === "refused" && answers[0]!.refusal.why).toBe(
      `${nameIn(b, tendy)} is started over by the person alone`,
    );
    expect([
      kindOf(await b.roster.startOver(b.roster.root()!, PERSON)),
      kindOf(await b.roster.startOver(helper, PERSON)),
    ]).toEqual(["done", "done"]);
    await b.stop();
  });
});

describe("a Tendy keeps its own model through a restart", () => {
  test("the personal model remains independent from the route used for the last turn", async () => {
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake);
    const id = await unbriefedUnder(b, b.roster.root()!);
    const route = { ...SOLO.routes[0]!, model: ModelId.spelled("careful") };
    expect(
      (await b.roster.pin({ tendy: id, on: { kind: "route", route } }, PERSON))
        .kind,
    ).toBe("done");
    await b.stop();
    const again = await bench(fake);
    expect(again.choices.providerStart(id, BUILDER)).toMatchObject({
      kind: "route",
      route,
    });
    await again.stop();
  });
});

const FIXER = RoleId.spelled("fixer");
const REVIEWER = RoleId.spelled("reviewer");
const NOTICE =
  "The person changed your role from builder to fixer. Your tools and skills are now the fixer's.";
const refusalOf = (answer: Answer): readonly string[] =>
  answer.kind === "refused"
    ? [answer.refusal.kind.kind, answer.refusal.why]
    : [answer.kind];
const helpedBySafety = (registry: Registry): Registry =>
  helpingWith(registry, [REVIEWER]);
const helperOf = async (b: Bench, parent: TendyId): Promise<TendyId> =>
  startedTendy(
    await b.roster.start(
      {
        name: null,
        role: REVIEWER,
        parent,
        brief: "review it",
        machine: "local",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      },
      { kind: "tend" },
      SAFETY,
    ),
  );
const conversed = async (b: Bench, tendy: TendyId): Promise<ResumeToken> => {
  const token = await named(b, tendy);
  while (recordOf(b, tendy).conversation === null) await settle();
  return token;
};
const idle = async (
  b: Bench,
  tendy: TendyId,
  agentRows: number,
): Promise<void> => {
  while (
    b.roster.state(tendy).kind !== "idle" ||
    (await b.rows(tendy)).filter(
      (row) => (row as { kind: string }).kind === "agent",
    ).length < agentRows
  )
    await settle();
};

describe("the person changes any Tendy's role", () => {
  test("a resting Builder becomes a Fixer in one write before the answer, keeping its id, name, parent, brief, conversation and worktree; the roster, lines and data wear fixer; the Tendies it started still name it; its resting run is ended at once", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await builderUnder(b, b.roster.root()!);
    await conversed(b, tendy);
    const child = await builderUnder(b, tendy, { kind: "tendy", tendy });
    await conversed(b, child);
    const before = recordOf(b, tendy);
    const revision = b.writer.doc().revision;
    const taken = await b.roster.takeRole(
      { tendy, role: FIXER },
      PERSON,
      CALLER,
    );
    const after = recordOf(b, tendy);
    expect([
      taken,
      after.role,
      b.writer.doc().revision,
      b.ran.live(tendy),
      b.ran.live(child) !== null,
    ]).toEqual([
      { kind: "done", done: { role: FIXER } },
      FIXER,
      revision + 1,
      null,
      true,
    ]);
    expect({ ...after, role: before.role } as Json).toEqual(before);
    expect([
      lineView(b).find((one) => one[0] === tendy)?.[2],
      b.roster.data().tendies.find((one) => one.id === tendy)?.role,
      b.roster.roster().entries.find((one) => one.id === child)?.parent,
    ]).toEqual([FIXER, FIXER, tendy]);
    await b.stop();
  });

  test("its next words launch the Fixer's program wearing the Fixer's skills, continuing its conversation, and only its first turn is told of the change", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    const token = await conversed(b, tendy);
    await b.roster.takeRole({ tendy, role: FIXER }, PERSON, CALLER);
    b.program.play([{ kind: "say", text: "fixing" }]);
    await b.roster.say(
      {
        tendy,
        words: "fix it",
        id: sayOf("fix it"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await idle(b, tendy, 1);
    b.program.play([{ kind: "say", text: "still fixing" }]);
    await b.roster.say(
      {
        tendy,
        words: "and more",
        id: sayOf("and more"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await idle(b, tendy, 2);
    const plans = b.program.launches();
    const rows = await b.rows(tendy);
    await b.stop();
    expect([plans.length, plans[1]!.skills, plans[1]!.resume]).toEqual([
      2,
      REGISTRY.role(FIXER)!.skills,
      { kind: "continue", token },
    ]);
    expect(b.program.deliveries().map((one) => one.text)).toEqual([
      `${NOTICE}\n\nfix it`,
      "and more",
    ]);
    expect(
      rows.filter((row) => (row as { kind: string }).kind === "mail"),
    ).toEqual([
      {
        kind: "mail",
        from: { kind: "tend" },
        words: NOTICE,
        about: { kind: "nothing" },
      },
    ]);
  });

  test("words said once the roster wears the new role, before the change has answered, wait for it and reach the Fixer's program, the notice first", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    const token = await conversed(b, tendy);
    const taking = b.roster.takeRole({ tendy, role: FIXER }, PERSON, CALLER);
    while (lineView(b).find((one) => one[0] === tendy)?.[2] !== FIXER)
      await Promise.resolve();
    b.program.play([{ kind: "say", text: "fixing" }]);
    const said = await b.roster.say(
      {
        tendy,
        words: "go on",
        id: sayOf("go on"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await taking;
    await idle(b, tendy, 1);
    const plans = b.program.launches();
    await b.stop();
    expect([
      said.kind,
      plans.length,
      plans.at(-1)!.skills,
      plans.at(-1)!.resume,
    ]).toEqual([
      "done",
      2,
      REGISTRY.role(FIXER)!.skills,
      { kind: "continue", token },
    ]);
    expect(b.program.deliveries().map((one) => one.text)).toEqual([
      `${NOTICE}\n\ngo on`,
    ]);
  });

  test("a second change refused while the first is still on its way does not let words through to the Builder's program", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    await conversed(b, tendy);
    const taking = b.roster.takeRole({ tendy, role: FIXER }, PERSON, CALLER);
    while (lineView(b).find((one) => one[0] === tendy)?.[2] !== FIXER)
      await Promise.resolve();
    const refused = await b.roster.takeRole(
      { tendy, role: RoleId.spelled("fixr") },
      PERSON,
      CALLER,
    );
    b.program.play([{ kind: "say", text: "fixing" }]);
    await b.roster.say(
      {
        tendy,
        words: "go on",
        id: sayOf("go on"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await taking;
    await idle(b, tendy, 1);
    const plans = b.program.launches();
    await b.stop();
    expect([
      kindOf(refused),
      plans.length,
      plans.at(-1)!.skills,
      b.program.deliveries().map((one) => one.text),
    ]).toEqual([
      "unknown",
      2,
      REGISTRY.role(FIXER)!.skills,
      [`${NOTICE}\n\ngo on`],
    ]);
  });

  test("a running turn finishes on the Builder's program; words said meanwhile wait, then go to the Fixer's program once the turn ends, the notice first", async () => {
    const b = await bench(fakeWorld(FAKE_START), { ...OPEN, can: NONE });
    b.fake.processes.script("/bun", { kind: "runs" });
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    const token = await named(b, tendy);
    b.program.play([
      { kind: "say", text: "on it" },
      { kind: "call", tool: "shelf_peek" },
    ]);
    await b.roster.say(
      {
        tendy,
        words: "first",
        id: sayOf("first"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await working(b.roster, tendy);
    const taken = await b.roster.takeRole(
      { tendy, role: FIXER },
      PERSON,
      CALLER,
    );
    const during = [b.ran.live(tendy) !== null, b.program.launches().length];
    const said = await b.roster.say(
      {
        tendy,
        words: "and this",
        id: sayOf("and this"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    b.program.play([{ kind: "say", text: "fixing" }]);
    b.fake.processes.scriptArgs("/bun", [], ENDS);
    while (b.program.deliveries().length < 2) await settle();
    const plans = b.program.launches();
    await b.stop();
    expect([taken.kind, during, said.kind]).toEqual([
      "done",
      [true, 1],
      "queued",
    ]);
    expect([
      plans.length,
      plans[1]!.skills,
      plans[1]!.resume,
      b.program.deliveries().map((one) => one.text),
    ]).toEqual([
      2,
      REGISTRY.role(FIXER)!.skills,
      { kind: "continue", token },
      ["first", `${NOTICE}\n\nand this`],
    ]);
  });

  test("a Tendy changed to a role that holds none of its program's own tools is launched again with a plan that says so, its run ended for the new role", async () => {
    const b = await bench(fakeWorld(FAKE_START), {
      ...OPEN,
      can: { ...STEERS, holdsNone: true },
      registry: changed(REGISTRY, FIXER, (role) => ({
        ...role,
        programTools: "none",
        palette: "role-1",
        offeredFirst: false,
      })),
    });
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    await named(b, tendy);
    const taken = await b.roster.takeRole(
      { tendy, role: FIXER },
      PERSON,
      CALLER,
    );
    await b.roster.say(
      {
        tendy,
        words: "and now",
        id: sayOf("and now"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    while (b.program.launches().length < 2) await settle();
    const plans = b.program.launches().map((plan) => plan.programTools);
    await b.stop();
    expect([taken.kind, plans]).toEqual(["done", ["all", "none"]]);
  });

  test("a running turn is stopped now when its Tendy's role changes to one that holds none of its program's own tools, and its next words launch it with a plan that says so", async () => {
    const b = await bench(fakeWorld(FAKE_START), {
      ...OPEN,
      can: { ...NONE, holdsNone: true },
      registry: changed(REGISTRY, FIXER, (role) => ({
        ...role,
        programTools: "none",
        palette: "role-1",
        offeredFirst: false,
      })),
    });
    b.fake.processes.script("/bun", { kind: "runs" });
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    await named(b, tendy);
    b.program.play([
      { kind: "say", text: "on it" },
      { kind: "call", tool: "shelf_peek" },
    ]);
    await b.roster.say(
      {
        tendy,
        words: "first",
        id: sayOf("first"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await working(b.roster, tendy);
    const taken = await b.roster.takeRole(
      { tendy, role: FIXER },
      PERSON,
      CALLER,
    );
    const during = [b.ran.live(tendy), b.program.launches().length];
    b.fake.processes.scriptArgs("/bun", [], ENDS);
    await b.roster.say(
      {
        tendy,
        words: "and now",
        id: sayOf("and now"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    while (b.program.launches().length < 2) await settle();
    const plans = b.program.launches().map((plan) => plan.programTools);
    await b.stop();
    expect([taken.kind, during, plans]).toEqual([
      "done",
      [null, 1],
      ["all", "none"],
    ]);
  });

  test("a role change to one that holds none of its program's own tools, where no program the Tendy may run on can hold none, is refused in words naming the role and why, changing nothing", async () => {
    const b = await bench(fakeWorld(FAKE_START), {
      ...OPEN,
      registry: changed(REGISTRY, FIXER, (role) => ({
        ...role,
        programTools: "none",
        palette: "role-1",
        offeredFirst: false,
      })),
    });
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    const taken = await b.roster.takeRole(
      { tendy, role: FIXER },
      PERSON,
      CALLER,
    );
    const after = [
      b.roster.lines().find((one) => one.id === tendy)?.role,
      b.ran.live(tendy) !== null,
      b.program.launches().length,
    ];
    await b.stop();
    expect([taken.kind === "refused" && taken.refusal.why, after]).toEqual([
      `${STAND_IN} cannot run a Tendy whose role holds none of its program's own tools: not every one of its own tools waits on Tend's gate, and it has no launch that leaves them all out`,
      [BUILDER, true, 1],
    ]);
  });

  test("a reload that takes a Tendy's program tools away from its role stops its live run now, in the middle of its turn, and its next words launch it with a plan that says so", async () => {
    const code = swappable(REGISTRY);
    const b = await bench(fakeWorld(FAKE_START), {
      ...OPEN,
      can: { ...NONE, holdsNone: true },
      registry: code.registry,
    });
    b.fake.processes.script("/bun", { kind: "runs" });
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    await named(b, tendy);
    b.program.play([
      { kind: "say", text: "on it" },
      { kind: "call", tool: "shelf_peek" },
    ]);
    await b.roster.say(
      {
        tendy,
        words: "first",
        id: sayOf("first"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await working(b.roster, tendy);
    code.swap(
      changed(REGISTRY, BUILDER, (role) => ({
        ...role,
        programTools: "none",
        palette: "role-1",
        offeredFirst: false,
      })),
    );
    await b.roster.reloaded();
    const during = [b.ran.live(tendy), b.program.launches().length];
    b.fake.processes.scriptArgs("/bun", [], ENDS);
    await b.roster.say(
      {
        tendy,
        words: "and now",
        id: sayOf("and now"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    while (b.program.launches().length < 2) await settle();
    const plans = b.program.launches().map((plan) => plan.programTools);
    await b.stop();
    expect([during, plans]).toEqual([
      [null, 1],
      ["all", "none"],
    ]);
  });

  test("a reload that leaves a Tendy's role out of the code stops its live run now, in the middle of its turn", async () => {
    const code = swappable(REGISTRY);
    const b = await bench(fakeWorld(FAKE_START), {
      ...OPEN,
      can: { ...NONE, holdsNone: true },
      registry: code.registry,
    });
    b.fake.processes.script("/bun", { kind: "runs" });
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    await named(b, tendy);
    b.program.play([
      { kind: "say", text: "on it" },
      { kind: "call", tool: "shelf_peek" },
    ]);
    await b.roster.say(
      {
        tendy,
        words: "first",
        id: sayOf("first"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await working(b.roster, tendy);
    code.swap(changed(REGISTRY, BUILDER, () => null));
    await b.roster.reloaded();
    const during = [b.ran.live(tendy), b.program.launches().length];
    b.fake.processes.scriptArgs("/bun", [], ENDS);
    await b.stop();
    expect(during).toEqual([null, 1]);
  });

  test("a reload that gives a Tendy's role its program's tools back lets the running turn finish, then its next words launch it with a plan that says so", async () => {
    const holdsNone = changed(REGISTRY, BUILDER, (role) => ({
      ...role,
      programTools: "none",
      palette: "role-1",
      offeredFirst: false,
    }));
    const code = swappable(holdsNone);
    const b = await bench(fakeWorld(FAKE_START), {
      ...OPEN,
      can: { ...NONE, holdsNone: true },
      registry: code.registry,
    });
    b.fake.processes.script("/bun", { kind: "runs" });
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    await named(b, tendy);
    b.program.play([
      { kind: "say", text: "on it" },
      { kind: "call", tool: "shelf_peek" },
    ]);
    await b.roster.say(
      {
        tendy,
        words: "first",
        id: sayOf("first"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await working(b.roster, tendy);
    code.swap(REGISTRY);
    await b.roster.reloaded();
    const during = [b.ran.live(tendy) !== null, b.program.launches().length];
    const said = await b.roster.say(
      {
        tendy,
        words: "and this",
        id: sayOf("and this"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    b.program.play([{ kind: "say", text: "building" }]);
    b.fake.processes.scriptArgs("/bun", [], ENDS);
    while (b.program.launches().length < 2) await settle();
    const plans = b.program.launches().map((plan) => plan.programTools);
    await b.stop();
    expect([during, said.kind, plans]).toEqual([
      [true, 1],
      "queued",
      ["none", "all"],
    ]);
  });

  test("a role changed while its program is launched again waits for that launch and ends it, so its next words reach the Fixer's program", async () => {
    const fake = fakeWorld(FAKE_START);
    const first = await bench(fake);
    const tendy = await builderUnder(first, first.roster.root()!);
    await conversed(first, tendy);
    await first.stop();
    const again = await bench(fake);
    const waking = again.roster.wake(tendy);
    const taken = await again.roster.takeRole(
      { tendy, role: FIXER },
      PERSON,
      CALLER,
    );
    await waking;
    await again.roster.say(
      {
        tendy,
        words: "fix it",
        id: sayOf("fix it"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    while (again.program.deliveries().length === 0) await settle();
    const plans = again.program.launches();
    await again.stop();
    expect([
      taken.kind,
      plans.length,
      plans.at(-1)!.skills,
      again.program.deliveries()[0]!.text,
    ]).toEqual([
      "done",
      2,
      REGISTRY.role(FIXER)!.skills,
      `${NOTICE}\n\nfix it`,
    ]);
  });

  test("two changes during one turn end its run once and launch the last role's program once, with the words said meanwhile", async () => {
    const b = await bench(fakeWorld(FAKE_START), { ...OPEN, can: NONE });
    b.fake.processes.script("/bun", { kind: "runs" });
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    await named(b, tendy);
    b.program.play([
      { kind: "say", text: "on it" },
      { kind: "call", tool: "shelf_peek" },
    ]);
    await b.roster.say(
      {
        tendy,
        words: "first",
        id: sayOf("first"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await working(b.roster, tendy);
    await b.roster.takeRole({ tendy, role: FIXER }, PERSON, CALLER);
    await b.roster.takeRole({ tendy, role: REVIEWER }, PERSON, CALLER);
    await b.roster.say(
      {
        tendy,
        words: "and this",
        id: sayOf("and this"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    b.program.play([{ kind: "say", text: "reviewing" }]);
    b.fake.processes.scriptArgs("/bun", [], ENDS);
    while (b.program.deliveries().length < 2) await settle();
    await idle(b, tendy, 2);
    const plans = b.program.launches();
    await b.stop();
    expect([
      plans.length,
      plans[1]!.skills,
      b.program.deliveries()[1]!.text.endsWith("\n\nand this"),
    ]).toEqual([2, REGISTRY.role(REVIEWER)!.skills, true]);
  });

  test("a Tendy with no run takes the role on its record alone; after a restart its next words launch the Fixer's program told of the change, and the role stands", async () => {
    const fake = fakeWorld(FAKE_START);
    const first = await bench(fake);
    const tendy = await builderUnder(first, first.roster.root()!);
    const token = await conversed(first, tendy);
    await first.stop();
    const again = await bench(fake);
    const taken = await again.roster.takeRole(
      { tendy, role: FIXER },
      PERSON,
      CALLER,
    );
    const launched = again.program.launches().length;
    await again.roster.say(
      {
        tendy,
        words: "fix it",
        id: sayOf("fix it"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    while (again.program.deliveries().length === 0) await settle();
    const plan = again.program.launches()[0]!;
    const delivered = again.program.deliveries()[0]!.text;
    await again.stop();
    const third = await bench(fake);
    expect([taken.kind, launched, plan.skills, plan.resume, delivered]).toEqual(
      [
        "done",
        0,
        REGISTRY.role(FIXER)!.skills,
        { kind: "continue", token },
        `${NOTICE}\n\nfix it`,
      ],
    );
    expect(third.roster.lines().find((one) => one.id === tendy)?.role).toBe(
      FIXER,
    );
    await third.stop();
  });

  test("its routes are resolved again for the new role, as a start resolves them; a role that cannot be routed is refused in a start's words and nothing is written", async () => {
    const fixing = {
      program: STAND_IN,
      credential: { kind: "home", name: CredentialName.spelled("fixing") },
      model: null,
      effort: null,
    } as const;
    const routed: Setup = {
      ...OPEN,
      providerSets: [
        SOLO,
        {
          routes: [fixing],
          serves: [FIXER],
        },
      ],
      credentials: [
        {
          account: { program: STAND_IN, credential: fixing.credential },
          resets: [],
        },
      ],
    };
    const b = await bench(fakeWorld(FAKE_START), routed);
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    await b.roster.takeRole({ tendy, role: FIXER }, PERSON, CALLER);
    await b.roster.say(
      {
        tendy,
        words: "fix it",
        id: sayOf("fix it"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    expect([
      recordOf(b, tendy).routes,
      b.program.launches().at(-1)!.route,
    ]).toEqual([{ home: fixing, on: fixing }, fixing]);
    await b.stop();
    const fenced = await bench(fakeWorld(FAKE_START), {
      ...OPEN,
      fences: new Map([[FIXER, { ...ANYTHING, programs: [] }]]),
    });
    const other = await unbriefedUnder(fenced, fenced.roster.root()!);
    const revision = fenced.writer.doc().revision;
    const refused = await fenced.roster.takeRole(
      { tendy: other, role: FIXER },
      PERSON,
      CALLER,
    );
    expect([
      refusalOf(refused),
      fenced.writer.doc().revision,
      recordOf(fenced, other).role,
      fenced.ran.live(other) !== null,
    ]).toEqual([
      ["denied", "Not available to this role."],
      revision,
      BUILDER,
      true,
    ]);
    await fenced.stop();
  });

  test("a role change never drops a personal provider lock", async () => {
    const outside = ProgramName.spelled("outside");
    const far: ProviderFixture = {
      routes: [
        {
          program: outside,
          credential: { kind: "own" },
          model: null,
          effort: null,
        },
      ],
      serves: [],
    };
    const b = await bench(fakeWorld(FAKE_START), {
      ...OPEN,
      providerSets: [SOLO, far],
      fences: new Map([[FIXER, { ...ANYTHING, programs: [STAND_IN] }]]),
    });
    const dropped = await unbriefedUnder(b, b.roster.root()!);
    const kept = await unbriefedUnder(b, b.roster.root()!);
    await b.roster.pin(
      {
        tendy: dropped,
        on: { kind: "route", route: far.routes[0]! },
      },
      PERSON,
    );
    await b.roster.pin(
      {
        tendy: kept,
        on: { kind: "route", route: SOLO.routes[0]! },
      },
      PERSON,
    );
    for (const by of [PERSON, { kind: "tendy" as const, tendy: dropped }]) {
      expect(
        await b.roster.takeRole({ tendy: dropped, role: FIXER }, by, CALLER),
      ).toMatchObject({ kind: "refused" });
      expect(b.choices.pinned(dropped)?.on).toMatchObject({
        kind: "choice",
        lock: { account: { program: outside } },
      });
      expect(recordOf(b, dropped).role).toBe(BUILDER);
    }
    expect(
      await b.roster.takeRole({ tendy: kept, role: FIXER }, PERSON, CALLER),
    ).toMatchObject({ kind: "done" });
    expect(b.choices.pinned(kept)?.on).toMatchObject({
      kind: "choice",
      lock: { account: { program: STAND_IN } },
    });
    expect(await b.rows(dropped)).toEqual([]);
    await b.stop();
  });

  test("the role it wears is no change: done, nothing written, nothing ended", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    const revision = b.writer.doc().revision;
    const same = await b.roster.takeRole(
      { tendy, role: BUILDER },
      PERSON,
      CALLER,
    );
    expect([
      same,
      b.writer.doc().revision,
      b.ran.live(tendy) !== null,
      await b.rows(tendy),
    ]).toEqual([
      { kind: "done", done: { role: BUILDER } as never },
      revision,
      true,
      [],
    ]);
    await b.stop();
  });

  test("neither a Tendy beside nor Tend changes a role; Home's Tendy, a helper, an ended Tendy, one never seen and one still starting are refused; a role that cannot be taken is refused naming the roles that can; nothing is written", async () => {
    const b = await bench(fakeWorld(FAKE_START), {
      ...OPEN,
      registry: helpedBySafety(REGISTRY),
    });
    const tendy = await builderUnder(b, b.roster.root()!);
    const helper = await helperOf(b, b.roster.root()!);
    const gone = await builderUnder(b, b.roster.root()!);
    await b.roster.end(gone, PERSON, "done with it");
    const starting = b.roster.start(
      {
        name: null,
        role: BUILDER,
        parent: b.roster.root()!,
        brief: "",
        machine: "local",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      },
      PERSON,
      null,
    );
    const fresh = b.roster.lines().at(-1)!.id;
    const stillStarting = await b.roster.takeRole(
      { tendy: fresh, role: FIXER },
      PERSON,
      CALLER,
    );
    const [own, helperName, endedName, freshName] = [
      tendy,
      helper,
      gone,
      fresh,
    ].map((one) => nameIn(b, one));
    await starting;
    const revision = b.writer.doc().revision;
    const answers = [
      await b.roster.takeRole(
        { tendy, role: FIXER },
        { kind: "tendy", tendy: helper },
        CALLER,
      ),
      await b.roster.takeRole({ tendy, role: FIXER }, { kind: "tend" }, CALLER),
      await b.roster.takeRole(
        { tendy: b.roster.root()!, role: FIXER },
        PERSON,
        CALLER,
      ),
      await b.roster.takeRole({ tendy: helper, role: FIXER }, PERSON, CALLER),
      await b.roster.takeRole({ tendy: gone, role: FIXER }, PERSON, CALLER),
      await b.roster.takeRole(
        { tendy: TendyId.spelled("t-nobody"), role: FIXER },
        PERSON,
        CALLER,
      ),
      await b.roster.takeRole({ tendy, role: REVIEWER }, PERSON, CALLER),
      await b.roster.takeRole(
        { tendy, role: RoleId.spelled("fixr") },
        PERSON,
        CALLER,
      ),
    ];
    expect([refusalOf(stillStarting), ...answers.map(refusalOf)]).toEqual([
      [
        "invalid",
        `${freshName} is still starting: change its role once it has started`,
      ],
      [
        "denied",
        `${own}'s role is changed by the person, by ${own} itself or by the Tendy one level above it`,
      ],
      [
        "denied",
        `${own}'s role is changed by the person, by ${own} itself or by the Tendy one level above it`,
      ],
      ["denied", "Home's Tendy is the Gardener and stays it"],
      [
        "denied",
        `${helperName} is a helper of safety-review and keeps the role safety-review started it in`,
      ],
      ["gone", `${endedName} has ended`],
      ["unknown", "no Tendy t-nobody is on the roster"],
      [
        "denied",
        `reviewer is a helper safety-review starts: ${own} can take builder, fixer or gardener`,
      ],
      [
        "unknown",
        `no role is called fixr: ${own} can take builder, fixer or gardener`,
      ],
    ]);
    expect([b.writer.doc().revision, lineView(b).map((one) => one[2])]).toEqual(
      [revision, [GARDENER, BUILDER, REVIEWER, BUILDER]],
    );
    await b.stop();
  });
});

describe("a Tendy changes its own role", () => {
  const OWN =
    "You changed your role from builder to fixer. Your tools and skills are now the fixer's.";
  const asItself = (tendy: TendyId): Hand => ({ kind: "tendy", tendy });
  const byListener = (id: string): MadeBy => ({
    kind: "written",
    listener: ListenerId.spelled(id),
  });

  test("a resting Builder takes the Fixer's role in its own hand: one write before the answer, its run ended at once, the Tendies it started still name it, and its next words are told that it changed its own role", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    const token = await conversed(b, tendy);
    const child = await builderUnder(b, tendy, asItself(tendy));
    await conversed(b, child);
    const before = recordOf(b, tendy);
    const revision = b.writer.doc().revision;
    const taken = await b.roster.takeRole(
      { tendy, role: FIXER },
      asItself(tendy),
      CALLER,
    );
    const written = [
      b.writer.doc().revision,
      b.ran.live(tendy) === null,
      { ...recordOf(b, tendy), role: before.role } as Json,
    ];
    await b.roster.say(
      {
        tendy,
        words: "fix it",
        id: sayOf("fix it"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    while (b.program.deliveries().length === 0) await settle();
    const plan = b.program.launches().at(-1)!;
    await b.stop();
    expect([
      taken,
      written,
      b.roster.roster().entries.find((one) => one.id === child)?.parent,
    ]).toEqual([
      { kind: "done", done: { role: FIXER } as never },
      [revision + 1, true, before],
      tendy,
    ]);
    expect([
      plan.skills,
      plan.resume,
      b.program.deliveries().map((one) => one.text),
    ]).toEqual([
      REGISTRY.role(FIXER)!.skills,
      { kind: "continue", token },
      ["build the shelf", `${OWN}\n\nfix it`],
    ]);
  });

  test("changed by the Tendy one level above it, it is told that Tendy did, by name; one two levels above and one beside are refused and the role stays", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const lead = await unbriefedUnder(b, b.roster.root()!);
    const tendy = await unbriefedUnder(b, lead, asItself(lead));
    const deeper = await unbriefedUnder(b, tendy, asItself(tendy));
    const beside = await unbriefedUnder(b, b.roster.root()!);
    await conversed(b, tendy);
    const refusals = [
      await b.roster.takeRole(
        { tendy: deeper, role: FIXER },
        asItself(lead),
        CALLER,
      ),
      await b.roster.takeRole({ tendy, role: FIXER }, asItself(beside), CALLER),
    ].map(kindOf);
    const taken = await b.roster.takeRole(
      { tendy, role: FIXER },
      asItself(lead),
      CALLER,
    );
    await b.roster.say(
      {
        tendy,
        words: "fix it",
        id: sayOf("fix it"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    while (b.program.deliveries().length === 0) await settle();
    const roles = [deeper, tendy].map(
      (one) =>
        b.roster.roster().entries.find((entry) => entry.id === one)?.role,
    );
    await b.stop();
    expect([refusals, taken.kind, roles]).toEqual([
      ["denied", "denied"],
      "done",
      [BUILDER, FIXER],
    ]);
    expect(b.program.deliveries().map((one) => one.text)).toEqual([
      `${nameIn(b, lead)}, the Tendy above you, changed your role from builder to fixer. Your tools and skills are now the fixer's.\n\nfix it`,
    ]);
  });

  test("changed by Home's Tendy, it is told Home's Tendy did by the name it is kept under", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const home = b.roster.root()!;
    const tendy = await unbriefedUnder(b, home);
    await conversed(b, tendy);
    const taken = await b.roster.takeRole(
      { tendy, role: FIXER },
      asItself(home),
      CALLER,
    );
    await b.roster.say(
      {
        tendy,
        words: "fix it",
        id: sayOf("fix it"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    while (b.program.deliveries().length === 0) await settle();
    await b.stop();
    expect([taken.kind, b.program.deliveries().map((one) => one.text)]).toEqual(
      [
        "done",
        [
          `${nameIn(b, home)}, the Tendy above you, changed your role from builder to fixer. Your tools and skills are now the fixer's.\n\nfix it`,
        ],
      ],
    );
  });

  test("changed by one of its own listeners, it is told which listener did", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    await conversed(b, tendy);
    await b.roster.takeRole(
      { tendy, role: FIXER },
      asItself(tendy),
      byListener("review-approved"),
    );
    await b.roster.say(
      {
        tendy,
        words: "fix it",
        id: sayOf("fix it"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    while (b.program.deliveries().length === 0) await settle();
    await b.stop();
    expect(b.program.deliveries().map((one) => one.text)).toEqual([
      "Your listener review-approved changed your role from builder to fixer. Your tools and skills are now the fixer's.\n\nfix it",
    ]);
  });

  test("changed by its own call in the middle of a turn, the turn finishes on the Builder's program and the next turn starts on the Fixer's, told first", async () => {
    const b = await bench(fakeWorld(FAKE_START), { ...OPEN, can: NONE });
    b.fake.processes.script("/bun", { kind: "runs" });
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    const token = await named(b, tendy);
    b.program.play([
      { kind: "say", text: "on it" },
      { kind: "call", tool: "shelf_peek" },
    ]);
    await b.roster.say(
      {
        tendy,
        words: "first",
        id: sayOf("first"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await working(b.roster, tendy);
    const taken = await b.roster.takeRole(
      { tendy, role: FIXER },
      asItself(tendy),
      CALLER,
    );
    const during = [
      b.ran.live(tendy) !== null,
      b.program.launches().length,
      b.roster.state(tendy).kind,
    ];
    const said = await b.roster.say(
      {
        tendy,
        words: "and this",
        id: sayOf("and this"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    b.program.play([{ kind: "say", text: "fixing" }]);
    b.fake.processes.scriptArgs("/bun", [], ENDS);
    while (b.program.deliveries().length < 2) await settle();
    const plans = b.program.launches();
    await b.stop();
    expect([taken.kind, during, said.kind]).toEqual([
      "done",
      [true, 1, "working"],
      "queued",
    ]);
    expect([
      plans.length,
      plans[0]!.skills,
      plans[1]!.skills,
      plans[1]!.resume,
      b.program.deliveries().map((one) => one.text),
    ]).toEqual([
      2,
      REGISTRY.role(BUILDER)!.skills,
      REGISTRY.role(FIXER)!.skills,
      { kind: "continue", token },
      ["first", `${OWN}\n\nand this`],
    ]);
  });

  test("in its own hand the person's rules hold: Home's Tendy stays the Gardener, a helper keeps its role, one still starting waits, a role nobody may wear or no role names the ones it can take, and the role it wears is done with nothing written", async () => {
    const b = await bench(fakeWorld(FAKE_START), {
      ...OPEN,
      registry: helpedBySafety(REGISTRY),
    });
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    const helper = await helperOf(b, b.roster.root()!);
    const starting = b.roster.start(
      {
        name: null,
        role: BUILDER,
        parent: b.roster.root()!,
        brief: "",
        machine: "local",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      },
      PERSON,
      null,
    );
    const fresh = b.roster.lines().at(-1)!.id;
    const stillStarting = await b.roster.takeRole(
      { tendy: fresh, role: FIXER },
      asItself(fresh),
      CALLER,
    );
    const [own, helperName, freshName] = [tendy, helper, fresh].map((one) =>
      nameIn(b, one),
    );
    await starting;
    const revision = b.writer.doc().revision;
    const answers = [
      await b.roster.takeRole(
        { tendy: b.roster.root()!, role: FIXER },
        asItself(b.roster.root()!),
        CALLER,
      ),
      await b.roster.takeRole(
        { tendy: helper, role: FIXER },
        asItself(helper),
        CALLER,
      ),
      await b.roster.takeRole(
        { tendy, role: REVIEWER },
        asItself(tendy),
        CALLER,
      ),
      await b.roster.takeRole(
        { tendy, role: RoleId.spelled("fixr") },
        asItself(tendy),
        byListener("turn"),
      ),
      await b.roster.takeRole(
        { tendy, role: BUILDER },
        asItself(tendy),
        CALLER,
      ),
    ];
    expect([refusalOf(stillStarting), ...answers.map(refusalOf)]).toEqual([
      [
        "invalid",
        `${freshName} is still starting: change its role once it has started`,
      ],
      ["denied", "Home's Tendy is the Gardener and stays it"],
      [
        "denied",
        `${helperName} is a helper of safety-review and keeps the role safety-review started it in`,
      ],
      [
        "denied",
        `reviewer is a helper safety-review starts: ${own} can take builder, fixer or gardener`,
      ],
      [
        "unknown",
        `no role is called fixr: ${own} can take builder, fixer or gardener`,
      ],
      ["done"],
    ]);
    expect([
      b.writer.doc().revision,
      b.ran.live(tendy) !== null,
      await b.rows(tendy),
    ]).toEqual([revision, true, []]);
    await b.stop();
  });

  test("a Tendy beside cannot change another's role, and a listener's hand of the Tendy one level above changes it as that Tendy: the roster refuses any Tendy's hand but the Tendy's own and its parent's", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await builderUnder(b, b.roster.root()!);
    const starter = await builderUnder(b, b.roster.root()!);
    const child = await builderUnder(b, starter, asItself(starter));
    const revision = b.writer.doc().revision;
    const answers = [
      await b.roster.takeRole(
        { tendy, role: FIXER },
        asItself(starter),
        CALLER,
      ),
      await b.roster.takeRole(
        { tendy: child, role: FIXER },
        asItself(starter),
        byListener("turn"),
      ),
    ];
    expect([refusalOf(answers[0]!), answers[1]!.kind]).toEqual([
      [
        "denied",
        `${nameIn(b, tendy)}'s role is changed by the person, by ${nameIn(b, tendy)} itself or by the Tendy one level above it`,
      ],
      "done",
    ]);
    expect([
      b.writer.doc().revision > revision,
      recordOf(b, tendy).role,
      recordOf(b, child).role,
    ]).toEqual([true, BUILDER, FIXER]);
    await b.stop();
  });
});

describe("the person gives a Tendy a new parent", () => {
  test("a Builder under another Builder is given Home: only its parent and its place, last among Home's Tendies, are written, in one revision before the answer; the Tendies it started come with it; nothing is launched, told or ended", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const lead = await unbriefedUnder(b, b.roster.root()!);
    const tendy = await unbriefedUnder(b, lead);
    const child = await unbriefedUnder(b, tendy, { kind: "tendy", tendy });
    await named(b, tendy);
    await settle();
    const before = recordOf(b, tendy);
    const revision = b.writer.doc().revision;
    const moved = await b.roster.move({ tendy, parent: b.roster.root()! });
    const after = recordOf(b, tendy);
    expect([
      moved,
      after.parent,
      b.writer.doc().revision,
      b.ran.live(tendy) !== null,
      b.program.launches().length,
      b.program.deliveries().length,
      await b.rows(tendy),
    ]).toEqual([
      { kind: "done", done: { parent: b.roster.root()! } },
      b.roster.root()!,
      revision + 1,
      true,
      3,
      0,
      [],
    ]);
    expect({ ...after, parent: before.parent } as Json).toEqual(before);
    expect(lineView(b).map((one) => [one[0], one[3]])).toEqual([
      [b.roster.root()!, null],
      [lead, b.roster.root()!],
      [child, tendy],
      [tendy, b.roster.root()!],
    ]);
    await b.stop();
  });

  test("a new parent given while its program names its conversation keeps both", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const lead = await builderUnder(b, b.roster.root()!);
    const tendy = await builderUnder(b, lead);
    await b.roster.move({ tendy, parent: b.roster.root()! });
    await conversed(b, tendy);
    expect(recordOf(b, tendy).parent).toBe(b.roster.root()!);
    await b.stop();
  });

  test("two moves given at once that would make a circle land one: the second is checked against the first and refused", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const home = b.roster.root()!;
    const fern = await builderUnder(b, home);
    const moss = await builderUnder(b, home);
    const [first, second] = await Promise.all([
      b.roster.move({ tendy: fern, parent: moss }),
      b.roster.move({ tendy: moss, parent: fern }),
    ]);
    expect([
      first,
      second.kind,
      recordOf(b, fern).parent,
      recordOf(b, moss).parent,
    ]).toEqual([
      { kind: "done", done: { parent: moss } },
      "refused",
      moss,
      home,
    ]);
    await b.stop();
  });

  test("the parent it has is no change; the parent stands after a restart", async () => {
    const fake = fakeWorld(FAKE_START);
    const first = await bench(fake);
    const lead = await builderUnder(first, first.roster.root()!);
    const tendy = await builderUnder(first, lead);
    await rested(first, lead);
    await rested(first, tendy);
    const revision = first.writer.doc().revision;
    const same = await first.roster.move({ tendy, parent: lead });
    const unwritten = first.writer.doc().revision;
    await first.roster.move({ tendy, parent: first.roster.root()! });
    await first.stop();
    const again = await bench(fake);
    expect([
      same,
      unwritten,
      again.roster.lines().find((one) => one.id === tendy)?.parent,
    ]).toEqual([
      { kind: "done", done: { parent: lead } as never },
      revision,
      again.roster.root()!,
    ]);
    await again.stop();
  });

  test("Home's Tendy, a helper, an ended one, one never seen and one still starting are not moved; it goes under no Tendy inside its own garden, no helper, no ended or unknown Tendy and none on another machine; each says where it can go, and nothing is written", async () => {
    const devbox = "devbox" as MachineId;
    const far: RosterEntry = {
      id: TendyId.spelled("t-far"),
      name: "Sorrel",
      role: BUILDER,
      parent: TendyId.spelled("t-far-home"),
      machine: devbox,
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
    };
    const b = await bench(fakeWorld(FAKE_START), {
      ...OPEN,
      registry: helpedBySafety(REGISTRY),
      elsewhere: [far],
    });
    const home = b.roster.root()!;
    const tendy = await builderUnder(b, home);
    const child = await builderUnder(b, tendy, { kind: "tendy", tendy });
    const grandchild = await builderUnder(b, child, {
      kind: "tendy",
      tendy: child,
    });
    const helper = await helperOf(b, home);
    const gone = await builderUnder(b, home);
    await b.roster.end(gone, PERSON, "done with it");
    const starting = b.roster.start(
      {
        name: null,
        role: BUILDER,
        parent: home,
        brief: "",
        machine: "local",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      },
      PERSON,
      null,
    );
    const fresh = b.roster.lines().at(-1)!.id;
    const stillStarting = await b.roster.move({ tendy: fresh, parent: home });
    const [own, childName, grandchildName, helperName, endedName, freshName] = [
      tendy,
      child,
      grandchild,
      helper,
      gone,
      fresh,
    ].map((one) => nameIn(b, one));
    await starting;
    await named(b, fresh);
    const revision = b.writer.doc().revision;
    const answers = [
      await b.roster.move({ tendy: home, parent: tendy }),
      await b.roster.move({ tendy: helper, parent: tendy }),
      await b.roster.move({ tendy: gone, parent: home }),
      await b.roster.move({ tendy: TendyId.spelled("t-nobody"), parent: home }),
      await b.roster.move({ tendy, parent: tendy }),
      await b.roster.move({ tendy, parent: grandchild }),
      await b.roster.move({ tendy: child, parent: helper }),
      await b.roster.move({ tendy: child, parent: gone }),
      await b.roster.move({
        tendy: child,
        parent: TendyId.spelled("t-nobody"),
      }),
      await b.roster.move({ tendy: child, parent: far.id }),
    ];
    const where = `give ${childName} Home or a Tendy outside its own garden`;
    expect([refusalOf(stillStarting), ...answers.map(refusalOf)]).toEqual([
      [
        "invalid",
        `${freshName} is still starting: give it a new parent once it has started`,
      ],
      ["denied", "Home's Tendy grows in no garden: Home is the root garden"],
      [
        "denied",
        `${helperName} is a helper of safety-review and stands under the Tendy it helps judge: it is not moved`,
      ],
      ["gone", `${endedName} has ended`],
      ["unknown", "no Tendy t-nobody is on the roster"],
      [
        "invalid",
        `${own} cannot grow in itself: give ${own} Home or a Tendy outside its own garden`,
      ],
      [
        "invalid",
        `${grandchildName} grows inside ${own}'s garden: give ${own} Home or a Tendy outside its own garden`,
      ],
      [
        "invalid",
        `${helperName} is a helper of safety-review, and a helper has no Tendies under it: ${where}`,
      ],
      ["gone", `${endedName} has ended: ${where}`],
      [
        "unknown",
        `${childName} was given a parent local has never seen: ${where}`,
      ],
      [
        "invalid",
        `Sorrel is on devbox, and moving a Tendy to a garden on another machine is not built: give ${childName} a parent on local`,
      ],
    ]);
    expect([b.writer.doc().revision, lineView(b).map((one) => one[3])]).toEqual(
      [revision, [null, home, tendy, child, home, home]],
    );
    await b.stop();
  });
});

describe("any Tendy places a Tendy among those beside it", () => {
  test("the order stands after a restart, and the sidebar lists Home's garden in it", async () => {
    const fake = fakeWorld(FAKE_START);
    const first = await bench(fake);
    const home = first.roster.root()!;
    const [fern, moss, yarrow] = [
      await builderUnder(first, home),
      await builderUnder(first, home),
      await builderUnder(first, home),
    ];
    const placed = [
      await first.roster.order({ tendy: yarrow, after: "first" }),
      await first.roster.order({ tendy: fern, after: moss }),
    ];
    await first.stop();
    const again = await bench(fake);
    const sidebar = gardenTreeOf(
      again.roster.data(),
      fake.world.clock.now(),
    )?.gardens.map((row) => row.id);
    expect([
      placed,
      again.roster
        .lines()
        .filter((one) => one.parent === home)
        .map((one) => one.id),
      sidebar,
    ]).toEqual([
      [done("after", "first"), done("after", moss)],
      [yarrow, moss, fern],
      [yarrow, moss, fern],
    ]);
    await again.stop();
  });

  test("a Tendy on another machine is not placed here, nor is one placed after it, and nothing is written", async () => {
    const fake = fakeWorld(FAKE_START);
    const first = await bench(fake);
    const home = first.roster.root()!;
    const lead = await builderUnder(first, home);
    await first.stop();
    const far: RosterEntry = {
      id: TendyId.spelled("t-far"),
      name: "Sorrel",
      role: BUILDER,
      parent: home,
      machine: "devbox" as MachineId,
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
    };
    const b = await bench(fake, { ...OPEN, elsewhere: [far] });
    const revision = b.writer.doc().revision;
    const answers = [
      await b.roster.order({ tendy: far.id, after: "first" }),
      await b.roster.order({ tendy: lead, after: far.id }),
    ];
    expect([answers.map(refusalOf), b.writer.doc().revision]).toEqual([
      [
        ["invalid", "Sorrel runs on devbox: its own machine orders it"],
        ["invalid", "Sorrel runs on devbox: its own machine orders it"],
      ],
      revision,
    ]);
    await b.stop();
  });

  test("a Tendy placed while another starts beside it keeps its place, and both are listed after a restart", async () => {
    const state = heldState();
    const fake = fakeWorld(FAKE_START);
    const first = await bench(fake, state.setup);
    const home = first.roster.root()!;
    const [fern, moss] = [
      await builderUnder(first, home),
      await builderUnder(first, home),
    ];
    const release = state.hold();
    const starting = first.roster.start(
      {
        name: null,
        role: BUILDER,
        parent: home,
        brief: "",
        machine: "local",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      },
      PERSON,
      null,
    );
    const fresh = first.roster.lines().at(-1)!.id;
    while (first.ran.live(fresh) === null) await settle();
    for (let waits = 0; waits < 5; waits += 1) await settle();
    const placing = first.roster.order({ tendy: moss, after: "first" });
    release();
    const answers = [await placing, startedBy(await starting)];
    await first.stop();
    const again = await bench(fake, state.setup);
    expect([
      answers,
      again.roster
        .lines()
        .filter((one) => one.parent === home)
        .map((one) => one.id),
    ]).toEqual([
      [done("after", "first"), fresh],
      [moss, fern, fresh],
    ]);
    await again.stop();
  });

  test("a Tendy still starting is not placed, nor is one placed after it", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const home = b.roster.root()!;
    const lead = await builderUnder(b, home);
    const starting = b.roster.start(
      {
        name: null,
        role: BUILDER,
        parent: home,
        brief: "",
        machine: "local",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      },
      PERSON,
      null,
    );
    const fresh = b.roster.lines().at(-1)!.id;
    const answers = [
      await b.roster.order({ tendy: fresh, after: "first" }),
      await b.roster.order({ tendy: lead, after: fresh }),
    ];
    const why = `${nameIn(b, fresh)} is still starting: place it once it has started`;
    await starting;
    expect(answers.map(refusalOf)).toEqual([
      ["invalid", why],
      ["invalid", why],
    ]);
    await b.stop();
  });
});

describe("a new Tendy's name", () => {
  test("a new Home's Tendy is called by the plant word its id draws, the id the world mints, never Tendy", async () => {
    const drawn = async (
      prefix: string,
    ): Promise<readonly [string, string]> => {
      const fake = fakeWorld(FAKE_START);
      let minted = 0;
      const b = await bench({
        ...fake,
        world: {
          ...fake.world,
          ids: { mint: () => `${prefix}-${(minted += 1)}` },
        },
      });
      const home = b.roster.root()!;
      await b.stop();
      return [nameIn(b, home), nameOf(home, PLANT_NAMES, () => false)];
    };
    const named = await Promise.all(["oak", "elm", "ash"].map(drawn));
    expect([
      named.every(([name, from]) => name === from && isPlantName(name)),
      new Set(named.map(([name]) => name)).size > 1,
      named.some(([name]) => name === "Tendy"),
    ]).toEqual([true, true, false]);
  });

  test("a Tendy the person starts, one a Tendy starts, a supervisor's helper and one the person starts under a Tendy on another machine are each called by one plant word, and so is Home's Tendy", async () => {
    const b = await bench(fakeWorld(FAKE_START), {
      ...OPEN,
      registry: helpedBySafety(REGISTRY),
    });
    const byPerson = await builderUnder(b, b.roster.root()!);
    const byTendy = await builderUnder(b, byPerson, {
      kind: "tendy",
      tendy: byPerson,
    });
    const helper = await helperOf(b, b.roster.root()!);
    await b.stop();
    const devbox = "devbox" as MachineId;
    const onHome: RosterEntry = {
      id: TendyId.spelled("t-on-home"),
      name: "home",
      role: GARDENER,
      parent: null,
      machine: "local" as MachineId,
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
    };
    const far = await rootless(fakeWorld(FAKE_START), {
      ...OPEN,
      machine: devbox,
      elsewhere: [onHome],
    });
    const fromHome = startedTendy(
      await far.roster.start(
        {
          name: null,
          role: BUILDER,
          parent: onHome.id,
          brief: "",
          machine: devbox,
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
    );
    const names = [
      nameIn(b, b.roster.root()!),
      ...[byPerson, byTendy, helper].map((one) => nameIn(b, one)),
      nameIn(far, fromHome),
    ];
    await far.stop();
    expect(names.map(isPlantName)).toEqual([true, true, true, true, true]);
  });

  test("a Tendy started here is never called by the name a Tendy another machine lists goes by, Home's Tendy among them, and the person cannot give it that name", async () => {
    const fake = fakeWorld(FAKE_START);
    const devbox = "devbox" as MachineId;
    const told: RosterEntry[] = [];
    const far = await rootless(fake, {
      ...OPEN,
      machine: devbox,
      elsewhere: told,
    });
    const next = upcoming(fake);
    const drawn = nameOf(next, PLANT_NAMES, () => false);
    told.push({
      id: TendyId.spelled("t-on-home"),
      name: drawn,
      role: GARDENER,
      parent: null,
      machine: "local" as MachineId,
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
    const started = startedTendy(
      await far.roster.start(
        {
          name: null,
          role: BUILDER,
          parent: told[0]!.id,
          brief: "",
          machine: devbox,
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
    );
    const name = nameIn(far, started);
    const renamed = await far.roster.rename(
      { tendy: started, name: drawn.toLowerCase() },
      PERSON,
    );
    await far.stop();
    expect([started, name, kindOf(renamed)]).toEqual([
      next,
      nameOf(next, PLANT_NAMES, (one) => one === drawn),
      "invalid",
    ]);
  });

  test("many starts at once never share a name", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const started = await Promise.all(
      Array.from({ length: 120 }, () =>
        b.roster.start(
          {
            name: null,
            role: BUILDER,
            parent: b.roster.root()!,
            brief: "",
            machine: "local",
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
      ),
    );
    const names = started.map((answer) => nameIn(b, startedTendy(answer)));
    await b.stop();
    expect([
      names.every(isPlantName),
      new Set(names.map(nameKey)).size,
    ]).toEqual([true, 120]);
  });
});

describe("an ended Tendy is kept whole, with why it ended, and is listed", () => {
  const MINUTE = 60_000;
  const ender = (b: Bench, tendy: TendyId): Json =>
    recordOf(b, tendy).endedBy as Json;
  const whyIn = (b: Bench, tendy: TendyId): Json =>
    (recordOf(b, tendy).life as { readonly why?: Json }).why ?? null;

  test("an ended record holds what the live one held, with when it ended, who ended it and why, in one commit after the one that keeps the accepted end", async () => {
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake);
    const tendy = await builderUnder(b, b.roster.root()!);
    await conversed(b, tendy);
    const {
      kind: _kind,
      worktree: _worktree,
      turn: _turn,
      interrupted: _interrupted,
      ...held
    } = recordOf(b, tendy);
    fake.clock.advance(MINUTE);
    const before = b.writer.doc().revision;
    await b.roster.end(tendy, PERSON, "the shelf is built");
    const {
      id,
      name,
      role,
      parent,
      startedAt,
      turns,
      result,
      proposedName,
      standing,
      generation,
      reach,
      ...life
    } = held;
    expect([recordOf(b, tendy), b.writer.doc().revision - before]).toEqual([
      {
        kind: "ended",
        id,
        name,
        role,
        parent,
        startedAt,
        endedAt: new Date(FAKE_START + MINUTE).toISOString(),
        endedBy: PERSON,
        worktree: null,
        life: { kind: "kept", why: "the shelf is built", ...life },
        reach,
        turns,
        result,
        proposedName,
        standing,
        deletion: null,
        unchecked: false,
        generation,
      } as never,
      2,
    ]);
    expect([
      life.brief,
      life.conversation === null,
      life.routes === null,
    ]).toEqual(["build the shelf", false, false]);
    await b.stop();
  });

  test("tendies.archived lists the ended Tendies newest ended first, each with its dates, ender and why, and the same after a restart; a supervisor's helper is left out", async () => {
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake, {
      ...OPEN,
      registry: helpedBySafety(REGISTRY),
    });
    const lead = await builderUnder(b, b.roster.root()!);
    const helper = await helperOf(b, lead);
    const child = await builderUnder(b, lead, { kind: "tendy", tendy: lead });
    const live = await builderUnder(b, b.roster.root()!);
    fake.clock.advance(MINUTE);
    await b.roster.end(child, { kind: "tendy", tendy: lead }, "the fix landed");
    fake.clock.advance(MINUTE);
    await b.roster.end(lead, PERSON, "Archived from its row's menu.");
    const line = (
      tendy: TendyId,
      parent: TendyId,
      minutes: number,
      by: Hand,
      why: string,
    ) => ({
      id: tendy,
      name: nameIn(b, tendy),
      role: BUILDER,
      parent,
      startedAt: new Date(FAKE_START).toISOString(),
      endedAt: new Date(FAKE_START + minutes * MINUTE).toISOString(),
      endedBy: by,
      why,
      kept: true,
      machine: "local",
      deletion: null,
      leaves: { kind: "nothing" as const },
    });
    const listed = [
      line(lead, b.roster.root()!, 2, PERSON, "Archived from its row's menu."),
      {
        ...line(
          child,
          lead,
          1,
          { kind: "tendy", tendy: lead },
          "the fix landed",
        ),
        deletion: {
          by: lead,
          why: "the fix landed",
          at: new Date(FAKE_START + MINUTE).toISOString(),
        },
      },
    ];
    expect([
      b.roster.archived(),
      b.roster.ended(helper),
      b.roster.archived().some((one) => one.id === live),
    ]).toEqual([listed, true, false]);
    await b.stop();
    const again = await bench(fake, {
      ...OPEN,
      registry: helpedBySafety(REGISTRY),
    });
    expect(again.roster.archived()).toEqual(listed);
    await again.stop();
  });

  test("a record ended with its life not kept reads: it is listed with no why, its name is still taken and it is gone to every verb", async () => {
    const fake = fakeWorld(FAKE_START);
    const first = await bench(fake);
    const live = await builderUnder(first, first.roster.root()!);
    const old = TendyId.spelled("t-old");
    const slim = {
      kind: "ended",
      id: old,
      name: "sorrel",
      role: BUILDER,
      parent: first.roster.root()!,
      startedAt: "2026-11-14T09:00:00.000Z",
      endedAt: "2026-11-14T10:00:00.000Z",
      endedBy: PERSON,
      worktree: null,
      life: { kind: "lost" },
      turns: 0,
      result: null,
      proposedName: null,
      deletion: null,
    };
    await first.writer.commit(
      () =>
        new Map<never, Json>([
          [
            partKey(["roster", "index"]) as never,
            { ids: [first.roster.root()!, live, old] },
          ],
          [partKey(["roster", "tendies", old]) as never, slim],
        ]),
    );
    await first.stop();
    const again = await bench(fake);
    const renamed = await again.roster.rename(
      { tendy: live, name: "Sorrel" },
      PERSON,
    );
    expect(again.roster.archived()).toEqual([
      {
        id: old,
        name: "sorrel",
        role: BUILDER,
        parent: again.roster.root()!,
        startedAt: slim.startedAt,
        endedAt: slim.endedAt,
        endedBy: PERSON,
        why: null,
        kept: false,
        machine: "local",
        deletion: null,
        leaves: { kind: "nothing" },
      },
    ]);
    expect([
      refusalOf(renamed),
      again.roster.ended("sorrel"),
      kindOf(
        await again.roster.say(
          {
            tendy: old,
            words: "hi",
            id: sayOf("hi"),
            goes: "now",
            files: [],
            pointed: [],
          },
          [],
          "here",
        ),
      ),
      kindOf(await again.roster.end(old, PERSON, "again")),
    ]).toEqual([
      [
        "invalid",
        "Sorrel is taken by sorrel, which has ended: type a name no other Tendy here goes by.",
      ],
      true,
      "gone",
      "gone",
    ]);
    expect(recordOf(again, old)).toEqual(slim);
    await again.stop();
  });

  test("each kind of ender's words are kept: the person's, the starter's, and Tend's for a helper, naming the Tendy that ended", async () => {
    const b = await bench(fakeWorld(FAKE_START), {
      ...OPEN,
      registry: helpedBySafety(REGISTRY),
    });
    const lead = await builderUnder(b, b.roster.root()!);
    const child = await builderUnder(b, lead, { kind: "tendy", tendy: lead });
    const helper = await helperOf(b, lead);
    const alone = await helperOf(b, b.roster.root()!);
    await b.roster.end(child, { kind: "tendy", tendy: lead }, "planned");
    await b.roster.end(
      alone,
      { kind: "tend" },
      "safety ended it: it answered 20 checks",
    );
    await b.roster.end(lead, PERSON, "Archived from its row's menu.");
    expect(
      [lead, child, helper, alone].map((one) => [ender(b, one), whyIn(b, one)]),
    ).toEqual([
      [PERSON, "Archived from its row's menu."],
      [{ kind: "tendy", tendy: lead }, "planned"],
      [{ kind: "tend" }, `${nameIn(b, lead)}, which it helped in, ended`],
      [{ kind: "tend" }, "safety ended it: it answered 20 checks"],
    ]);
    await b.stop();
  });

  test("a Tendy whose run was handed a skill named role to open opens its role, and one whose role has none does not", async () => {
    const opening = {
      name: SkillName.spelled("role"),
      body: '---\nname: role\ndescription: "You are a Builder."\n---\n\nYou are a Builder.',
    };
    const opensOf = async (setup: Setup): Promise<boolean> => {
      const b = await bench(fakeWorld(FAKE_START), setup);
      const tendy = await builderUnder(b, b.roster.root()!);
      const opens = b.roster.opensRole(tendy);
      await b.stop();
      return opens;
    };
    expect([
      await opensOf({
        ...OPEN,
        registry: changed(REGISTRY, BUILDER, (held) => ({
          ...held,
          skills: [opening],
        })),
      }),
      await opensOf(OPEN),
    ]).toEqual([true, false]);
  });

  test("a Tendy whose new role carries a skill named role is told to open it again, and one whose new role has none is not", async () => {
    const opening = {
      name: SkillName.spelled("role"),
      body: '---\nname: role\ndescription: "You are a Fixer."\n---\n\nYou are a Fixer.',
    };
    const toldAs = async (setup: Setup): Promise<string> => {
      const b = await bench(fakeWorld(FAKE_START), setup);
      const tendy = await unbriefedUnder(b, b.roster.root()!);
      b.program.play([{ kind: "say", text: "on it" }]);
      await b.roster.say(
        {
          tendy,
          words: "build it",
          id: sayOf("build it"),
          goes: "now",
          files: [],
          pointed: [],
        },
        [],
        "here",
      );
      await idle(b, tendy, 1);
      await b.roster.takeRole({ tendy, role: FIXER }, PERSON, CALLER);
      b.program.play([{ kind: "say", text: "fixing" }]);
      await b.roster.say(
        {
          tendy,
          words: "fix it",
          id: sayOf("fix it"),
          goes: "now",
          files: [],
          pointed: [],
        },
        [],
        "here",
      );
      await idle(b, tendy, 2);
      await b.stop();
      return b.program.deliveries().at(-1)!.text;
    };
    const cue =
      "The person changed your role from builder to fixer. Your tools and skills are now the fixer's. Open your skill `role` again: it is now the fixer's.";
    const [carrying, without] = [
      await toldAs({
        ...OPEN,
        registry: changed(REGISTRY, FIXER, (held) => ({
          ...held,
          skills: [opening],
        })),
      }),
      await toldAs(OPEN),
    ];
    expect([
      carrying.includes(cue),
      without.includes("Open your skill `role` again"),
    ]).toEqual([true, false]);
  });

  test("a change of role whose route names another program launches that program fresh, a note says so, its first words hold the history, and the record then holds the new program's conversation", async () => {
    const elsewhere = {
      program: ProgramName.spelled("other-program"),
      credential: { kind: "own" },
      model: null,
      effort: null,
    } as const;
    const routed: Setup = {
      ...OPEN,
      listed: [elsewhere.program],
      providerSets: [
        SOLO,
        {
          routes: [elsewhere],
          serves: [FIXER],
        },
      ],
    };
    const b = await bench(fakeWorld(FAKE_START), routed);
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    const token = await conversed(b, tendy);
    b.program.play([{ kind: "say", text: "on it" }]);
    await b.roster.say(
      {
        tendy,
        words: "build it",
        id: sayOf("build it"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await idle(b, tendy, 1);
    await b.roster.takeRole({ tendy, role: FIXER }, PERSON, CALLER);
    expect(recordOf(b, tendy).conversation).toBeNull();
    b.program.play([{ kind: "say", text: "fixing" }]);
    const said = await b.roster.say(
      {
        tendy,
        words: "fix it",
        id: sayOf("fix it"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await idle(b, tendy, 2);
    const plan = b.program.launches().at(-1)!;
    const first = b.program.deliveries().at(-1)!.text;
    const heldNow = (): {
      readonly token: string;
      readonly program: string;
    } | null => recordOf(b, tendy).conversation as never;
    while (heldNow()?.program !== elsewhere.program) await settle();
    const held = heldNow()!;
    expect([
      kindOf(said),
      plan.route,
      plan.resume,
      held.token === token,
    ]).toEqual(["done", elsewhere, null, false]);
    expect(
      first.startsWith(
        `${OPENS}\n\nThe program other-program starts a fresh session with this conversation’s history.`,
      ),
    ).toBe(true);
    expect(
      first.endsWith(
        `${CLOSES}\n\n${roleChangedWords({ kind: "person" }, BUILDER, FIXER, false)}\n\nfix it`,
      ),
    ).toBe(true);
    expect(first.includes("The person: build it\n\nYou: on it")).toBe(true);
    expect(
      (await b.rows(tendy)).filter(
        (row) => (row as { kind: string }).kind === "note",
      ),
    ).toEqual([
      {
        kind: "note",
        words:
          "other-program starts a fresh session and gets this conversation's history with the next message.",
        detail: null,
      },
    ]);
    await b.stop();
  });

  test("moved to another program that has not named its new conversation yet, the record holds no token: a relaunch after a restart starts fresh again, never reopening the old program's, and carries the history once more", async () => {
    const elsewhere = {
      program: ProgramName.spelled("other-program"),
      credential: { kind: "own" },
      model: null,
      effort: null,
    } as const;
    const routed: Setup = {
      ...OPEN,
      listed: [elsewhere.program],
      silent: [elsewhere.program],
      providerSets: [
        SOLO,
        {
          routes: [elsewhere],
          serves: [FIXER],
        },
      ],
    };
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake, routed);
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    await conversed(b, tendy);
    await b.roster.takeRole({ tendy, role: FIXER }, PERSON, CALLER);
    b.program.play([{ kind: "say", text: "fixing" }]);
    await b.roster.say(
      {
        tendy,
        words: "fix it",
        id: sayOf("fix it"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await idle(b, tendy, 1);
    const held = recordOf(b, tendy).conversation;
    await b.stop();
    const again = await bench(fake, routed);
    again.program.play([{ kind: "say", text: "still fixing" }]);
    await again.roster.say(
      {
        tendy,
        words: "go on",
        id: sayOf("go on"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    const text = again.program.deliveries().at(-1)?.text ?? "";
    expect([
      held,
      again.program.launches().at(-1)?.resume,
      text.startsWith(OPENS),
      text.includes("The program other-program starts a fresh session"),
      text.includes("The person: fix it"),
      text.endsWith(`${CLOSES}\n\ngo on`),
    ]).toEqual([null, null, true, true, true, true]);
    await again.stop();
  });

  test("a relaunch on another model of the same program continues the program's own conversation and owes no hand-off", async () => {
    const sameProgram = {
      program: STAND_IN,
      credential: { kind: "own" },
      model: ModelId.spelled("other-model"),
      effort: null,
    } as const;
    const routed: Setup = {
      ...OPEN,
      providerSets: [
        SOLO,
        {
          routes: [sameProgram],
          serves: [FIXER],
        },
      ],
    };
    const b = await bench(fakeWorld(FAKE_START), routed);
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    const token = await conversed(b, tendy);
    await b.roster.takeRole({ tendy, role: FIXER }, PERSON, CALLER);
    b.program.play([{ kind: "say", text: "fixing" }]);
    await b.roster.say(
      {
        tendy,
        words: "fix it",
        id: sayOf("fix it"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    const plan = b.program.launches().at(-1)!;
    expect([
      plan.route,
      plan.resume,
      b.program.deliveries().at(-1)!.text.includes(OPENS),
      recordOf(b, tendy).conversation,
    ]).toEqual([
      sameProgram,
      { kind: "continue", token },
      false,
      { token, program: STAND_IN, server: plan.server },
    ]);
    await b.stop();
  });

  test("an end that says no why is refused, saying to give one, and the Tendy stays", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await builderUnder(b, b.roster.root()!);
    const name = nameIn(b, tendy);
    expect([
      refusalOf(await b.roster.end(tendy, PERSON, "  ")),
      b.roster.lines().some((one) => one.id === tendy),
    ]).toEqual([
      ["invalid", `say why ${name} ends: an end keeps its why`],
      true,
    ]);
    await b.stop();
  });
});

describe("the person restores an ended Tendy", () => {
  type Open = { -readonly [K in keyof Setup]: Setup[K] };
  const restored = (tendy: TendyId): Answer => ({
    kind: "done",
    done: { restored: tendy } as never,
  });
  const endedNow = async (b: Bench, tendy: TendyId): Promise<void> => {
    expect(
      kindOf(
        await b.roster.end(tendy, PERSON, "Archived from its row's menu."),
      ),
    ).toBe("done");
  };

  test("it is the same Tendy, under the parent it had, in one write before the answer: id, name, role, brief, conversation and who started it; it rests, leaves the archive and the pulse moves; the same after a restart", async () => {
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake);
    const lead = await builderUnder(b, b.roster.root()!);
    const tendy = await builderUnder(b, lead, { kind: "tendy", tendy: lead });
    const token = await conversed(b, tendy);
    const live = recordOf(b, tendy);
    await endedNow(b, tendy);
    const [launches, before, touched] = [
      b.program.launches().length,
      b.writer.doc().revision,
      b.touches(),
    ];
    const answer = await b.roster.restore(tendy, PERSON);
    expect([
      answer,
      b.writer.doc().revision - before,
      b.touches() > touched,
      b.program.launches().length - launches,
    ]).toEqual([restored(tendy), 1, true, 0]);
    expect([
      recordOf(b, tendy),
      (live.conversation as { readonly token: string } | null)?.token === token,
    ]).toEqual([live, true]);
    expect([
      lineView(b).find(([id]) => id === tendy),
      b.roster.archived().some((one) => one.id === tendy),
      b.roster.ended(tendy),
    ]).toEqual([
      [tendy, nameIn(b, tendy), BUILDER, lead, "idle"],
      false,
      false,
    ]);
    await b.stop();
    const again = await bench(fake);
    expect([
      recordOf(again, tendy),
      again.roster.lines().some((one) => one.id === tendy),
      again.roster.archived(),
    ]).toEqual([live, true, []]);
    await again.stop();
  });

  test("its next words launch its program continuing its conversation", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await builderUnder(b, b.roster.root()!);
    const token = await conversed(b, tendy);
    await endedNow(b, tendy);
    await b.roster.restore(tendy, PERSON);
    const said = await b.roster.say(
      {
        tendy,
        words: "still there?",
        id: sayOf("still there?"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    const plan = b.program.launches().at(-1)!;
    expect([
      kindOf(said),
      plan.resume,
      b.program.launches().length,
      b.program.deliveries().at(-1)?.text,
    ]).toEqual(["done", { kind: "continue", token }, 2, "still there?"]);
    await b.stop();
  });

  test("its routes are resolved again for its role, as a start resolves them; one that cannot be routed is refused in a start's words and nothing is written", async () => {
    const setup: Open = { ...OPEN, fences: new Map() };
    const b = await bench(fakeWorld(FAKE_START), setup);
    const tendy = await builderUnder(b, b.roster.root()!);
    await endedNow(b, tendy);
    (setup.fences as Map<RoleId, Fence>).set(BUILDER, {
      ...ANYTHING,
      programs: [],
    });
    const before = b.writer.doc().revision;
    const refused = await b.roster.restore(tendy, PERSON);
    expect([
      refusalOf(refused),
      b.writer.doc().revision,
      b.roster.ended(tendy),
    ]).toEqual([["denied", "Not available to this role."], before, true]);
    await b.stop();
  });

  test("only the person restores, and only an ended Tendy whose life was kept: each other case is refused in words and nothing is written", async () => {
    const fake = fakeWorld(FAKE_START);
    const first = await bench(fake, {
      ...OPEN,
      registry: helpedBySafety(REGISTRY),
    });
    const lead = await builderUnder(first, first.roster.root()!);
    const helper = await helperOf(first, lead);
    const live = await builderUnder(first, first.roster.root()!);
    await endedNow(first, lead);
    const old = TendyId.spelled("t-old");
    const slim = {
      kind: "ended",
      id: old,
      name: "sorrel",
      role: BUILDER,
      parent: first.roster.root()!,
      startedAt: "2026-11-14T09:00:00.000Z",
      endedAt: "2026-11-14T10:00:00.000Z",
      endedBy: PERSON,
      worktree: null,
      life: { kind: "lost" },
      turns: 0,
      result: null,
      proposedName: null,
      deletion: null,
    };
    const ids = (
      first.writer.doc().part(partKey(["roster", "index"])) as {
        readonly ids: readonly string[];
      }
    ).ids;
    await first.writer.commit(
      () =>
        new Map<never, Json>([
          [partKey(["roster", "index"]) as never, { ids: [...ids, old] }],
          [partKey(["roster", "tendies", old]) as never, slim],
        ]),
    );
    await first.stop();
    const b = await bench(fake, {
      ...OPEN,
      registry: helpedBySafety(REGISTRY),
    });
    const before = b.writer.doc().revision;
    const answers = [
      await b.roster.restore(lead, { kind: "tendy", tendy: live }),
      await b.roster.restore(lead, { kind: "tend" }),
      await b.roster.restore(live, PERSON),
      await b.roster.restore(old, PERSON),
      await b.roster.restore(helper, PERSON),
      await b.roster.restore(TendyId.spelled("t-nobody"), PERSON),
    ];
    const [leadName, liveName, helperName] = [
      nameIn(b, lead),
      nameIn(b, live),
      nameIn(b, helper),
    ];
    expect(answers.map(refusalOf)).toEqual([
      ["denied", `${leadName} is restored by the person alone`],
      ["denied", `${leadName} is restored by the person alone`],
      ["invalid", `${liveName} has not ended, so there is nothing to restore`],
      [
        "invalid",
        "sorrel ended before Tend kept what a Tendy was, so it cannot be restored",
      ],
      [
        "denied",
        `${helperName} was a helper of safety-review, and safety-review starts its own helpers: it is not restored`,
      ],
      ["unknown", "no Tendy t-nobody is kept here"],
    ]);
    expect([b.writer.doc().revision, b.roster.ended(lead)]).toEqual([
      before,
      true,
    ]);
    await b.stop();
  });

  test("a role no longer in the code folder, or one a started Tendy cannot wear, is refused naming the role", async () => {
    const setup: Open = { ...OPEN };
    const b = await bench(fakeWorld(FAKE_START), setup);
    const tendy = await builderUnder(b, b.roster.root()!);
    await endedNow(b, tendy);
    const name = nameIn(b, tendy);
    setup.registry = changed(REGISTRY, BUILDER, () => null);
    const missing = await b.roster.restore(tendy, PERSON);
    setup.registry = helpingWith(REGISTRY, [BUILDER]);
    const unworn = await b.roster.restore(tendy, PERSON);
    expect([missing, unworn].map(refusalOf)).toEqual([
      [
        "invalid",
        `${name} wore the role builder, which is no longer in the code folder: it cannot be restored until a Tendy can wear builder`,
      ],
      [
        "invalid",
        `${name} wore the role builder, which is a helper safety-review starts: it cannot be restored until a Tendy can wear builder`,
      ],
    ]);
    await b.stop();
  });

  test("a Tendy whose parent has ended is refused naming the parent to restore first; once the parent is restored it comes back under it; one whose parent was forgotten comes back under Home", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const lead = await builderUnder(b, b.roster.root()!);
    const child = await builderUnder(b, lead, { kind: "tendy", tendy: lead });
    const other = await builderUnder(b, b.roster.root()!);
    const orphan = await builderUnder(b, other, {
      kind: "tendy",
      tendy: other,
    });
    for (const one of [child, lead, orphan, other]) await endedNow(b, one);
    const early = await b.roster.restore(child, PERSON);
    await b.roster.restore(lead, PERSON);
    const late = await b.roster.restore(child, PERSON);
    await b.roster.forget(other, PERSON);
    const homed = await b.roster.restore(orphan, PERSON);
    expect([refusalOf(early), late, homed]).toEqual([
      [
        "invalid",
        `${nameIn(b, child)} grew in ${nameIn(b, lead)}, which has ended: restore ${nameIn(b, lead)} first`,
      ],
      restored(child),
      restored(orphan),
    ]);
    expect(
      lineView(b)
        .filter(([id]) => id === child || id === orphan)
        .map(([id, , , parent]) => [id, parent]),
    ).toEqual([
      [child, lead],
      [orphan, b.roster.root()!],
    ]);
    await b.stop();
  });

  test("two restores asked at once restore it once: the second finds it has not ended", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    await endedNow(b, tendy);
    const before = b.writer.doc().revision;
    const answers = await Promise.all([
      b.roster.restore(tendy, PERSON),
      b.roster.restore(tendy, PERSON),
    ]);
    expect([answers.map(kindOf), b.writer.doc().revision - before]).toEqual([
      ["done", "invalid"],
      1,
    ]);
    await b.stop();
  });

  test("a restore whose record cannot be kept is refused, and the worktree it checked out is given back", async () => {
    const setup = worktreeSetup();
    const b = await bench(fakeWorld(FAKE_START), setup);
    choose(setup, b.roster.root()!, REMOTE);
    const tendy = await builderUnder(b, b.roster.root()!);
    await endedNow(b, tendy);
    await b.writer.close();
    const refused = await b.roster.restore(tendy, PERSON);
    expect([
      kindOf(refused),
      await heldOwners(b),
      b.roster.ended(tendy),
    ]).toEqual(["unreachable", [], true]);
    await b.stop();
  });
});

describe("an accepted end is carried through by Tend", () => {
  const standingOf = (b: Bench, tendy: TendyId): Json =>
    b.roster.data().tendies.find((one) => one.id === tendy)?.standing ?? null;
  const until = async (holds: () => boolean): Promise<void> => {
    for (let tries = 0; tries < 500 && !holds(); tries += 1) await settle();
  };
  const heldRemoval = (plain: Setup & { readonly repo: FakeRepo }) => {
    const gate = Promise.withResolvers<void>();
    const reached = Promise.withResolvers<void>();
    const setup: Setup = {
      ...plain,
      repo: {
        ...plain.repo,
        removeWorktree: async (...asked) => {
          reached.resolve();
          await gate.promise;
          return plain.repo.removeWorktree(...asked);
        },
      },
    };
    return { setup, reached: reached.promise, free: () => gate.resolve() };
  };

  test("Tend stops while the worktree is being removed: it is ended after the next start, by who asked and for the why they gave", async () => {
    const plain = worktreeSetup();
    const { setup, reached } = heldRemoval(plain);
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake, setup);
    const home = b.roster.root()!;
    choose(setup, home, REMOTE);
    const tendy = await builderUnder(b, home);
    const by: Hand = { kind: "tendy", tendy: home };
    void b.roster.end(tendy, by, "its pull request merged");
    await reached;
    await b.stop();

    const again = await bench(fake, plain);
    await until(() => again.roster.archived().length > 0);
    expect([
      again.roster.archived().map((one) => [one.id, one.endedBy, one.why]),
      await heldOwners(again),
    ]).toEqual([[[tendy, by, "its pull request merged"]], []]);
    await again.stop();
  });

  test("a call that cannot wait is told it is still ending, a second one waits for the same end, and the end completes with its commits kept", async () => {
    const plain = worktreeSetup();
    const { setup, reached, free } = heldRemoval(plain);
    const b = await bench(fakeWorld(FAKE_START), setup);
    choose(setup, b.roster.root()!, REMOTE);
    const tendy = await builderUnder(b, b.roster.root()!);
    const name = nameIn(b, tendy);
    const made = plain.repo.commit(`${TREES}/${tendy}`);
    if (made.kind !== "committed") throw new Error("no commit");
    const heard: string[] = [];
    const hears = async (ended: Answer): Promise<Answer> => {
      heard.push(kindOf(ended));
      return ended;
    };
    const asked = b.roster.endWithin(tendy, PERSON, "done with it", hears);
    await reached;
    b.fake.clock.advance(ENDS_WITHIN_MS);
    const answer = await asked;
    const during = [standingOf(b, tendy), [...heard]];
    const joined = b.roster.endWithin(tendy, PERSON, "asked twice", hears);
    free();
    expect([answer, during, kindOf(await joined), heard]).toEqual([
      doneAll({ ending: tendy, work: stillEndingWords(name) }),
      [
        { kind: "set", line: "Ending", at: new Date(FAKE_START).toISOString() },
        [],
      ],
      "done",
      ["done", "done"],
    ]);
    expect([
      b.roster.archived().map((one) => [one.id, one.why]),
      recordOf(b, tendy).worktree,
      b.mailed,
    ]).toEqual([
      [[tendy, "done with it"]],
      {
        kind: "archived",
        ref: commitsAt(tendy, made.commit),
        changes: null,
      },
      [],
    ]);
    await b.stop();
  });

  test("a step that fails after the caller was told it is still ending: the Tendy says why, who asked is told, and ending it again names what was kept", async () => {
    const plain = worktreeSetup();
    const gate = Promise.withResolvers<void>();
    const reached = Promise.withResolvers<void>();
    let forgetting = (): Promise<void> => {
      reached.resolve();
      return gate.promise;
    };
    const reported: string[] = [];
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake, {
      ...plain,
      reported,
      forgetting: () => forgetting(),
    });
    const home = b.roster.root()!;
    choose(plain, home, REMOTE);
    const tendy = await builderUnder(b, home);
    const name = nameIn(b, tendy);
    const by: Hand = { kind: "tendy", tendy: home };
    const made = plain.repo.commit(`${TREES}/${tendy}`);
    if (made.kind !== "committed") throw new Error("no commit");
    const asked = b.roster.endWithin(
      tendy,
      by,
      "done with it",
      async (ended) => ended,
    );
    await reached.promise;
    fake.clock.advance(ENDS_WITHIN_MS);
    await asked;
    gate.reject(new Error("the disk is full"));
    await until(() => b.mailed.length > 0);
    const why = `${name} was not ended: its run is stopped, but its record could not be kept (the disk is full)`;
    expect([b.mailed, reported, recordOf(b, tendy).kind]).toEqual([
      [[home, `${why}. End it again.`, expect.any(String)]],
      [`ending ${name}: ${why}`],
      "live",
    ] as never);
    expect(standingOf(b, tendy)).toMatchObject({
      line: `${why.slice(0, 79)}…`,
    });

    forgetting = async () => {};
    expect([
      kindOf(await b.roster.end(tendy, by, "again")),
      recordOf(b, tendy).worktree,
    ]).toEqual([
      "done",
      {
        kind: "archived",
        ref: commitsAt(tendy, made.commit),
        changes: null,
      },
    ]);
    await b.stop();
  });

  test("how a Tendy finished, kept while it was ending, is saved once that end fails", async () => {
    const plain = worktreeSetup();
    const gate = Promise.withResolvers<void>();
    const reached = Promise.withResolvers<void>();
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake, {
      ...plain,
      forgetting: () => {
        reached.resolve();
        return gate.promise;
      },
    });
    const home = b.roster.root()!;
    choose(plain, home, REMOTE);
    const tendy = await builderUnder(b, home);
    const round = (state: "open" | "closed"): Finishing => ({
      starter: home,
      starterRound: null,
      round: { n: 1, state, cause: null, miss: null },
      told: { kind: "none" },
      sending: [],
      obligations: [],
      settledRounds: [],
      peers: [],
      promised: [],
    });
    await b.roster.keepFinishing(tendy, round("open"));
    const ended = b.roster.end(tendy, PERSON, "done with it");
    await reached.promise;
    await b.roster.keepFinishing(tendy, round("closed"));
    const whileEnding = b.roster.finishing(tendy);
    gate.reject(new Error("the disk is full"));
    const answer = await ended;
    await until(() => {
      const now = b.roster.finishing(tendy);
      return now !== "none" && now.round.state === "closed";
    });
    const saved = b.roster.finishing(tendy);
    await b.stop();
    expect([
      kindOf(answer),
      whileEnding === "none" ? "none" : whileEnding.round.state,
      saved === "none" ? "none" : saved.round.state,
    ]).toEqual(["unreachable", "open", "closed"]);
  });

  test("an end that failed is not taken up again by the next start", async () => {
    const plain = worktreeSetup();
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake, {
      ...plain,
      forgetting: () => Promise.reject(new Error("the disk is full")),
    });
    choose(plain, b.roster.root()!, REMOTE);
    const tendy = await builderUnder(b, b.roster.root()!);
    const answer = await b.roster.end(tendy, PERSON, "done with it");
    await b.stop();
    const again = await bench(fake, plain);
    for (let turns = 0; turns < 50; turns += 1) await settle();
    expect([kindOf(answer), recordOf(again, tendy).kind]).toEqual([
      "unreachable",
      "live",
    ]);
    await again.stop();
  });

  test("an end whose failure could not be kept either is marked failed once the record can be written, so the next start leaves the Tendy alone; the log says once that it could not", async () => {
    const plain = { ...worktreeSetup(), reported: [] as string[] };
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake, plain);
    choose(plain, b.roster.root()!, REMOTE);
    const tendy = await builderUnder(b, b.roster.root()!);
    b.unkept(
      (part) => part.kind === "ended" || typeof part.failed === "string",
    );
    const answer = await b.roster.end(tendy, PERSON, "done with it");
    const said = standingOf(b, tendy);
    for (let tries = 0; tries < 3; tries += 1) {
      fake.clock.advance(MARKED_AGAIN_MS);
      for (let turns = 0; turns < 50; turns += 1) await settle();
    }
    const logged = plain.reported.length;
    b.unkept(() => false);
    fake.clock.advance(MARKED_AGAIN_MS);
    for (let turns = 0; turns < 50; turns += 1) await settle();
    await b.stop();
    const again = await bench(fake, plain);
    for (let turns = 0; turns < 50; turns += 1) await settle();
    expect([
      kindOf(answer),
      said,
      logged,
      recordOf(again, tendy).kind,
      standingOf(again, tendy),
    ]).toEqual([
      "unreachable",
      expect.objectContaining({
        line: expect.stringContaining("was not ended"),
      }),
      1,
      "live",
      said,
    ] as never);
    await again.stop();
  });

  test("Tend stops once the worktree is gone and before the end is written: after the next start its record names the commits and the changes that were kept", async () => {
    const plain = worktreeSetup();
    const reached = Promise.withResolvers<void>();
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake, {
      ...plain,
      forgetting: () => {
        reached.resolve();
        return new Promise<void>(() => {});
      },
    });
    choose(plain, b.roster.root()!, REMOTE);
    const tendy = await builderUnder(b, b.roster.root()!);
    const made = plain.repo.commit(`${TREES}/${tendy}`);
    if (made.kind !== "committed") throw new Error("no commit");
    plain.repo.touch(`${TREES}/${tendy}`);
    void b.roster.end(tendy, PERSON, "done with it");
    await reached.promise;
    await b.stop();

    const again = await bench(fake, plain);
    await until(() => again.roster.archived().length > 0);
    expect(recordOf(again, tendy).worktree).toEqual({
      kind: "archived",
      ref: commitsAt(tendy, made.commit),
      changes: parseRefName(`refs/tend/changes/${tendy}/${tendy}/1`),
    });
    await again.stop();
  });
});

describe("a restore brings its worktree back by what its end left", () => {
  const ended = async (b: Bench, tendy: TendyId): Promise<void> => {
    expect(kindOf(await b.roster.end(tendy, PERSON, "done with it"))).toBe(
      "done",
    );
  };

  test("removed, with nothing to keep: it is checked out again as a start checks one out, and launched there", async () => {
    const setup = worktreeSetup();
    const b = await bench(fakeWorld(FAKE_START), setup);
    choose(setup, b.roster.root()!, REMOTE);
    const tendy = await builderUnder(b, b.roster.root()!);
    await ended(b, tendy);
    const was = recordOf(b, tendy).worktree;
    const answer = await b.roster.restore(tendy, PERSON);
    await b.roster.say(
      {
        tendy,
        words: "back?",
        id: sayOf("back?"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    expect([
      was,
      kindOf(answer),
      recordOf(b, tendy).worktree,
      await heldOwners(b),
      b.program.launches().at(-1)!.cwd,
    ]).toEqual([
      { kind: "removed", changes: null },
      "done",
      `${TREES}/${tendy}`,
      [tendy],
      `${TREES}/${tendy}`,
    ]);
    await b.stop();
  });

  test("with its commits kept in the clone: it is checked out again on its branch, and the kept commit is its head again", async () => {
    const setup = worktreeSetup();
    const b = await bench(fakeWorld(FAKE_START), setup);
    choose(setup, b.roster.root()!, REMOTE);
    const tendy = await builderUnder(b, b.roster.root()!);
    const at = `${TREES}/${tendy}`;
    const made = setup.repo.commit(at);
    if (made.kind !== "committed") throw new Error("no commit");
    await ended(b, tendy);
    const was = recordOf(b, tendy).worktree;
    const answer = await b.roster.restore(tendy, PERSON);
    const checkout = await setup.repo.checkout(at);
    const unpushed = await setup.repo.unpushed(at, null);
    expect([
      was,
      kindOf(answer),
      recordOf(b, tendy).worktree,
      checkout.kind === "checkout" ? checkout.checkout.ahead : checkout,
      unpushed,
    ]).toEqual([
      {
        kind: "archived",
        ref: commitsAt(tendy, made.commit),
        changes: null,
      },
      "done",
      at,
      1,
      { kind: "unpushed", commits: [made.commit] },
    ]);
    await b.stop();
  });

  test("ended on another branch: the commits it made there come back on its own branch", async () => {
    const setup = worktreeSetup();
    const b = await bench(fakeWorld(FAKE_START), setup);
    choose(setup, b.roster.root()!, REMOTE);
    const tendy = await builderUnder(b, b.roster.root()!);
    const at = `${TREES}/${tendy}`;
    const moved = await setup.repo.move(
      at,
      parseBranch("shelf") as Branch,
      "make",
      "open",
      null,
    );
    const made = setup.repo.commit(at);
    if (made.kind !== "committed") throw new Error("no commit");
    await ended(b, tendy);
    const answer = await b.roster.restore(tendy, PERSON);
    expect([moved.kind, answer, await setup.repo.unpushed(at, null)]).toEqual([
      "moved",
      done("restored", tendy),
      { kind: "unpushed", commits: [made.commit] },
    ]);
    await b.stop();
  });

  const endedEarlier = async (reported: string[], dirty = false) => {
    const setup = { ...worktreeSetup(), reported };
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake, setup);
    choose(setup, b.roster.root()!, REMOTE);
    const tendy = await builderUnder(b, b.roster.root()!);
    const other = await builderUnder(b, b.roster.root()!);
    const made = setup.repo.commit(`${TREES}/${other}`);
    if (made.kind !== "committed") throw new Error("no commit");
    const ref = parseRefName(`refs/tend/archive/${tendy}/${tendy}`) as RefName;
    await setup.repo.push(`${TREES}/${other}`, { to: ref, lease: null }, null);
    if (dirty) setup.repo.touch(`${TREES}/${tendy}`);
    await ended(b, tendy);
    const changes = dirty
      ? (parseRefName(`refs/tend/changes/${tendy}/${tendy}/1`) as RefName)
      : null;
    await b.writer.commit(
      () =>
        new Map([
          [
            partKey(["roster", "tendies", tendy]),
            {
              ...(recordOf(b, tendy) as unknown as Record<string, Json>),
              worktree: { kind: "archived", ref, changes },
            },
          ],
        ]),
    );
    await b.stop();
    return {
      b: await bench(fake, setup),
      repo: setup.repo,
      tendy,
      ref,
      commit: made.commit,
    };
  };

  test("ended by an earlier version, which pushed its commits: they come back from the remote's ref, which stays", async () => {
    const { b, repo, tendy, ref, commit } = await endedEarlier([]);
    const answer = await b.roster.restore(tendy, PERSON);
    const checkout = await repo.checkout(`${TREES}/${tendy}`);
    expect([
      answer,
      checkout.kind === "checkout" ? checkout.checkout.ahead : checkout,
      repo.tip(REMOTE, ref),
    ]).toEqual([done("restored", tendy), 1, commit]);
    await b.stop();
  });

  test("ended by an earlier version whose ref was since deleted from the remote: its changes are still laid back on its branch", async () => {
    const { b, repo, tendy, ref } = await endedEarlier([], true);
    repo.unref(REMOTE, ref);
    const answer = await b.roster.restore(tendy, PERSON);
    const checkout = await repo.checkout(`${TREES}/${tendy}`);
    expect([
      answer,
      checkout.kind === "checkout" ? checkout.checkout.changed : checkout,
    ]).toEqual([done("restored", tendy), true]);
    await b.stop();
  });

  test("ended by an earlier version whose ref was since deleted from the remote, with no changes: it is restored, and the answer says its commits could not be checked", async () => {
    const { b, repo, tendy, ref } = await endedEarlier([]);
    repo.unref(REMOTE, ref);
    expect(await b.roster.restore(tendy, PERSON)).toEqual(
      doneAll({
        restored: tendy,
        work: `${nameIn(b, tendy)}'s branch is as Tend found it: what was kept for it was not laid back.`,
        ref,
        why: commitsGoneWords(branchOf(tendy), ref),
      }),
    );
    await b.stop();
  });

  test("ended by an earlier version and deleted for good: the remote's ref stays, and that is reported", async () => {
    const reported: string[] = [];
    const { b, repo, tendy, ref, commit } = await endedEarlier(reported);
    const name = nameIn(b, tendy);
    const answer = await b.roster.forget(tendy, PERSON);
    expect([kindOf(answer), repo.tip(REMOTE, ref), reported]).toEqual([
      "done",
      commit,
      [
        `forgetting ${name}: its archived commits stay at ${ref} on the remote: Tend has no way to remove a ref from a remote yet`,
      ],
    ]);
    await b.stop();
  });

  test("commits that cannot be laid back still restore it, and the answer says so, why, and at which refs its work is", async () => {
    const plain = worktreeSetup();
    const setup: Setup = {
      ...plain,
      repo: {
        ...plain.repo,
        layBackCommits: async () => ({
          kind: "refused",
          why: "the branch moved on",
        }),
        layBack: async () => ({ kind: "refused", why: "so did its changes" }),
      },
    };
    const b = await bench(fakeWorld(FAKE_START), setup);
    choose(setup, b.roster.root()!, REMOTE);
    const tendy = await builderUnder(b, b.roster.root()!);
    const made = plain.repo.commit(`${TREES}/${tendy}`);
    if (made.kind !== "committed") throw new Error("no commit");
    plain.repo.touch(`${TREES}/${tendy}`);
    await ended(b, tendy);
    expect(await b.roster.restore(tendy, PERSON)).toEqual(
      doneAll({
        restored: tendy,
        work: `${nameIn(b, tendy)}'s branch is as Tend found it: what was kept for it was not laid back.`,
        ref: commitsAt(tendy, made.commit),
        changes: `refs/tend/changes/${tendy}/${tendy}/1`,
        why: "the branch moved on",
      }),
    );
    await b.stop();
  });

  test("removed with its changes kept in the clone: it is checked out again with the changes laid back in it, and the clone keeps them no longer", async () => {
    const setup = worktreeSetup();
    const b = await bench(fakeWorld(FAKE_START), setup);
    choose(setup, b.roster.root()!, REMOTE);
    const tendy = await builderUnder(b, b.roster.root()!);
    const at = `${TREES}/${tendy}`;
    setup.repo.touch(at);
    await ended(b, tendy);
    const was = recordOf(b, tendy).worktree;
    const gone = await heldOwners(b);
    const answer = await b.roster.restore(tendy, PERSON);
    const checkout = await setup.repo.checkout(at);
    const changes = parseRefName(
      `refs/tend/changes/${tendy}/${tendy}/1`,
    ) as RefName;
    const clones = await setup.repo.clones();
    const dir = clones.kind === "clones" ? clones.clones[0]!.dir : null;
    expect([
      was,
      gone,
      answer,
      recordOf(b, tendy).worktree,
      checkout.kind === "checkout" ? checkout.checkout.changed : checkout,
      dir === null ? dir : setup.repo.kept(dir, changes),
    ]).toEqual([
      { kind: "removed", changes },
      [],
      done("restored", tendy),
      at,
      true,
      null,
    ]);
    await b.stop();
  });

  test("changes that cannot be laid back still restore it, and the answer says they stay in the clone and why", async () => {
    const plain = worktreeSetup();
    const setup: Setup = {
      ...plain,
      repo: {
        ...plain.repo,
        layBack: async () => ({ kind: "refused", why: "the branch moved on" }),
      },
    };
    const b = await bench(fakeWorld(FAKE_START), setup);
    choose(setup, b.roster.root()!, REMOTE);
    const tendy = await builderUnder(b, b.roster.root()!);
    plain.repo.touch(`${TREES}/${tendy}`);
    await ended(b, tendy);
    const answer = await b.roster.restore(tendy, PERSON);
    expect([answer, await heldOwners(b)]).toEqual([
      doneAll({
        restored: tendy,
        work: `${nameIn(b, tendy)}'s changes that were not committed were not laid back in its worktree, and stay in this machine's clone.`,
        changes: `refs/tend/changes/${tendy}/${tendy}/1`,
        why: "the branch moved on",
      }),
      [tendy],
    ]);
    await b.stop();
  });

  test("a second end after a refused lay-back saves anew beside the first, and the next restore lays back the newest, the one its record names", async () => {
    const plain = worktreeSetup();
    let refusing = true;
    const setup: Setup = {
      ...plain,
      repo: {
        ...plain.repo,
        layBack: async (at, changes) =>
          refusing
            ? { kind: "refused", why: "the branch moved on" }
            : plain.repo.layBack(at, changes),
      },
    };
    const b = await bench(fakeWorld(FAKE_START), setup);
    choose(setup, b.roster.root()!, REMOTE);
    const tendy = await builderUnder(b, b.roster.root()!);
    const at = `${TREES}/${tendy}`;
    const saveOf = (n: number): RefName =>
      parseRefName(`refs/tend/changes/${tendy}/${tendy}/${n}`) as RefName;
    plain.repo.touch(at);
    await ended(b, tendy);
    await b.roster.restore(tendy, PERSON);
    refusing = false;
    plain.repo.create(at);
    await ended(b, tendy);
    const was = recordOf(b, tendy).worktree;
    const answer = await b.roster.restore(tendy, PERSON);
    const clones = await plain.repo.clones();
    const dir = clones.kind === "clones" ? clones.clones[0]!.dir : null;
    expect([
      was,
      answer,
      dir === null ? dir : plain.repo.kept(dir, saveOf(1)),
      dir === null ? dir : plain.repo.kept(dir, saveOf(2)),
    ]).toEqual([
      { kind: "removed", changes: saveOf(2) },
      done("restored", tendy),
      ["README"],
      null,
    ]);
    await b.stop();
  });

  test("kept for a repository of its own, then given up by the person, its changes saved: a restore checks it out again and lays the newest save of its branch back in it", async () => {
    const setup = worktreeSetup();
    const b = await bench(fakeWorld(FAKE_START), setup);
    choose(setup, b.roster.root()!, REMOTE);
    const tendy = await builderUnder(b, b.roster.root()!);
    const at = `${TREES}/${tendy}`;
    setup.repo.touch(at);
    setup.repo.nest(at, "vendor/lib", "worktree");
    await ended(b, tendy);
    const was = recordOf(b, tendy).worktree as { readonly kind: string };
    const gave = await b.trees.giveUp(
      { at, branch: parseBranch(tendy) as Branch },
      { delete: [{ path: "vendor/lib", place: "worktree" }], whole: true },
      null,
      () => true,
    );
    const answer = await b.roster.restore(tendy, PERSON);
    const checkout = await setup.repo.checkout(at);
    const save = parseRefName(
      `refs/tend/changes/${tendy}/${tendy}/1`,
    ) as RefName;
    const clones = await setup.repo.clones();
    const dir = clones.kind === "clones" ? clones.clones[0]!.dir : null;
    expect([
      was?.kind,
      gave,
      answer,
      checkout.kind === "checkout" ? checkout.checkout.changed : checkout,
      dir === null ? dir : setup.repo.kept(dir, save),
    ]).toEqual([
      "kept",
      { kind: "removed", changes: save },
      done("restored", tendy),
      true,
      null,
    ]);
    await b.stop();
  });

  test("kept on disk: it is taken back as it is, with its changes that were not committed", async () => {
    const setup = worktreeSetup();
    const b = await bench(fakeWorld(FAKE_START), setup);
    choose(setup, b.roster.root()!, REMOTE);
    const tendy = await builderUnder(b, b.roster.root()!);
    const at = `${TREES}/${tendy}`;
    setup.repo.touch(at);
    setup.repo.cut(REMOTE);
    await ended(b, tendy);
    setup.repo.mend(REMOTE);
    const was = recordOf(b, tendy).worktree;
    const answer = await b.roster.restore(tendy, PERSON);
    const checkout = await setup.repo.checkout(at);
    expect([
      was,
      kindOf(answer),
      recordOf(b, tendy).worktree,
      checkout.kind === "checkout" ? checkout.checkout.changed : checkout,
    ]).toEqual([
      { kind: "kept", at, why: `${REMOTE} cannot be reached` },
      "done",
      at,
      true,
    ]);
    await b.stop();
  });

  test("a worktree that cannot be brought back refuses the restore in words that say where its work is, and nothing is written", async () => {
    const setup = worktreeSetup();
    const b = await bench(fakeWorld(FAKE_START), setup);
    choose(setup, b.roster.root()!, REMOTE);
    const archived = await builderUnder(b, b.roster.root()!);
    const made = setup.repo.commit(`${TREES}/${archived}`);
    if (made.kind !== "committed") throw new Error("no commit");
    const removed = await builderUnder(b, b.roster.root()!);
    await ended(b, archived);
    await ended(b, removed);
    setup.repo.cut(REMOTE);
    const before = b.writer.doc().revision;
    const answers = [
      await b.roster.restore(archived, PERSON),
      await b.roster.restore(removed, PERSON),
    ];
    expect(answers.map(refusalOf)).toEqual([
      [
        "unreachable",
        `${nameIn(b, archived)} was not restored, as its worktree of ${REMOTE} could not be checked out again (its commits are kept at ${commitsAt(archived, made.commit)} in this machine's clone): ${REMOTE} cannot be reached`,
      ],
      [
        "unreachable",
        `${nameIn(b, removed)} was not restored, as its worktree of ${REMOTE} could not be checked out: ${REMOTE} cannot be reached`,
      ],
    ]);
    expect([
      b.writer.doc().revision,
      b.roster.ended(archived),
      b.roster.ended(removed),
    ]).toEqual([before, true, true]);
    await b.stop();
  });
});

describe("an end answers what became of the ended Tendy's work, in words an agent can repeat", () => {
  const endedOver = async (
    setup: Setup,
    prepare: (setup: Setup, at: string) => unknown,
  ) => {
    const b = await bench(fakeWorld(FAKE_START), setup);
    choose(setup, b.roster.root()!, REMOTE);
    const tendy = await builderUnder(b, b.roster.root()!);
    const at = `${TREES}/${tendy}`;
    await prepare(setup, at);
    const answer = await b.roster.end(tendy, PERSON, "done with it");
    const name = nameIn(b, tendy);
    await b.stop();
    return { answer, tendy, name, at };
  };
  const endedIn = (prepare: (setup: Setup, at: string) => unknown) =>
    endedOver(worktreeSetup(), prepare);
  const keptWords = (answer: Answer): string => {
    const work = answer.kind === "done" ? answer.done.work : null;
    return typeof work === "string" ? work : "";
  };
  const lastIn = (setup: Setup, at: string): CommitId => {
    const made = setup.repo.commit(at);
    if (made.kind !== "committed") throw new Error("no commit");
    return made.commit;
  };

  test("a folder that held nothing off a pushed branch is gone, and the answer says so", async () => {
    const { answer, tendy, name } = await endedIn(() => undefined);
    expect(answer).toEqual(
      doneAll({
        ended: tendy,
        work: `${name}'s folder is gone, and it held nothing that was not on a pushed branch.`,
      }),
    );
  });

  test("commits on no pushed branch are kept in this machine's clone: the words say so and that they come back on a restore, and the ref is a field of its own", async () => {
    const made: CommitId[] = [];
    const { answer, tendy, name } = await endedIn((setup, at) => {
      made.push(lastIn(setup, at));
    });
    expect(answer).toEqual(
      doneAll({
        ended: tendy,
        work: `${name}'s folder is gone, and its commits that were on no pushed branch are kept in this machine's clone: restoring ${name} brings them back, unless its own branch there has other commits that were never pushed.`,
        ref: commitsAt(tendy, made[0]!),
      }),
    );
  });

  test("changes that are not committed are kept in this machine's clone: the words say they come back on a restore, and the ref is a field of its own", async () => {
    const { answer, tendy, name } = await endedIn((setup, folder) => {
      setup.repo.touch(folder);
    });
    expect(answer).toEqual(
      doneAll({
        ended: tendy,
        work: `${name}'s folder is gone, and its changes that were not committed are kept in this machine's clone: they come back when the person restores ${name}.`,
        changes: `refs/tend/changes/${tendy}/${tendy}/1`,
      }),
    );
  });

  test("commits and changes are both kept: the words name the clone, and each ref is a field of its own", async () => {
    const made: CommitId[] = [];
    const { answer, tendy, name } = await endedIn((setup, folder) => {
      made.push(lastIn(setup, folder));
      setup.repo.touch(folder);
    });
    expect(answer).toEqual(
      doneAll({
        ended: tendy,
        work: `${name}'s folder is gone, its commits that were on no pushed branch and its changes that were not committed are kept in this machine's clone: restoring ${name} brings them back, unless its own branch there has other commits that were never pushed.`,
        ref: commitsAt(tendy, made[0]!),
        changes: `refs/tend/changes/${tendy}/${tendy}/1`,
      }),
    );
  });

  test("a folder already gone says Tend could not check it, and never that it held nothing unpushed", async () => {
    const { answer, tendy, name } = await endedIn((setup, at) =>
      setup.repo.removeWorktree(
        at,
        parseRefName("refs/tend/changes/gone") as RefName,
        { bytes: 100_000_000, entries: 1_000_000 },
        "refuse",
        null,
        () => true,
      ),
    );
    expect(answer).toEqual(
      doneAll({
        ended: tendy,
        work: `${name}'s folder was already gone, so Tend could not check it for commits that were not pushed.`,
      }),
    );
  });

  test("a Tendy whose role reads the code answers that its reading copy is gone", async () => {
    const repo = fakeRepo();
    repo.serve(REMOTE);
    const reading: Setup = {
      ...OPEN,
      registry: changed(REGISTRY, BUILDER, (role) => ({
        ...role,
        worksIn: { kind: "reading" },
        programTools: "all",
        palette: "role-1",
        offeredFirst: false,
      })),
      repo,
      chosen: new Map(),
    };
    const { answer, tendy, name } = await endedOver(reading, () => undefined);
    expect(answer).toEqual(
      doneAll({
        ended: tendy,
        work: `${name}'s reading copy of the repository is gone.`,
      }),
    );
  });

  test("commits the clone cannot keep leave the folder, and the clone's words go in why, never in the sentence", async () => {
    const setup = worktreeSetup();
    const refusing: Setup = {
      ...setup,
      repo: {
        ...setup.repo,
        keepCommit: async () => ({
          kind: "refused",
          why: "the clone is read-only",
        }),
      },
    };
    const { answer, tendy, name, at } = await endedOver(
      refusing,
      (_setup, folder) => setup.repo.commit(folder),
    );
    expect(answer).toEqual(
      doneAll({
        ended: tendy,
        work: `${name}'s folder is kept, since Tend could not remove it.`,
        folder: at,
        why: "its commits could not be kept: the clone is read-only",
      }),
    );
  });

  test("any other fault keeps the folder, saying only that Tend could not remove it", async () => {
    const setup = worktreeSetup();
    const busy: Setup = {
      ...setup,
      repo: {
        ...setup.repo,
        removeWorktree: async () => ({
          kind: "refused",
          why: "/under/worktrees is busy",
        }),
      },
    };
    const { answer, tendy, name, at } = await endedOver(busy, () => undefined);
    expect(answer).toEqual(
      doneAll({
        ended: tendy,
        work: `${name}'s folder is kept, since Tend could not remove it.`,
        folder: at,
        why: "/under/worktrees is busy",
      }),
    );
  });

  test("no kept sentence names a path or a ref", async () => {
    const dirty = await endedIn((setup, at) => {
      setup.repo.touch(at);
      setup.repo.cut(REMOTE);
    });
    const setup = worktreeSetup();
    const refused = await endedOver(
      {
        ...setup,
        repo: {
          ...setup.repo,
          keepCommit: async () => ({
            kind: "refused",
            why: "refs/tend/commits/x in /srv/git is read-only",
          }),
        },
      },
      (_setup, at) => setup.repo.commit(at),
    );
    const other = worktreeSetup();
    const thrown = await endedOver(
      {
        ...other,
        repo: {
          ...other.repo,
          unpushed: async () => {
            throw new Error("git died in /usr/bin/git on refs/tend/x");
          },
        },
      },
      () => undefined,
    );
    const said = [dirty, refused, thrown].map((one) => keptWords(one.answer));
    expect([
      said.every((words) => words.includes("is kept")),
      said.some((words) => words.includes("/") || words.includes("refs/")),
    ]).toEqual([true, false]);
  });

  test("a Tendy that had no folder answers that it ended, and nothing more", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await builderUnder(b, b.roster.root()!);
    const answer = await b.roster.end(tendy, PERSON, "done with it");
    await b.stop();
    expect(answer).toEqual(doneAll({ ended: tendy }));
  });
});

describe("a restore and a forget of a Tendy that grew under a Tendy on the other machine", () => {
  const ON_HOME = TendyId.spelled("t-on-home");
  const devbox = "devbox" as MachineId;
  const onHome: RosterEntry = {
    id: ON_HOME,
    name: "Sorrel",
    role: BUILDER,
    parent: TendyId.spelled("t-home"),
    machine: "local" as MachineId,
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
  };

  const underHome = async (b: Bench): Promise<TendyId> =>
    startedTendy(
      await b.roster.start(
        {
          name: null,
          role: BUILDER,
          parent: ON_HOME,
          brief: "",
          machine: devbox,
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
    );

  const endedUnderHome = async (b: Bench): Promise<TendyId> => {
    const tendy = await underHome(b);
    expect(kindOf(await b.roster.end(tendy, PERSON, "done with it"))).toBe(
      "done",
    );
    return tendy;
  };

  test("restored while the other machine lists its parent live, it keeps that parent and reads its place up that parent's gardens", async () => {
    const setup = { ...worktreeSetup(), machine: devbox, elsewhere: [onHome] };
    const b = await bench(fakeWorld(FAKE_START), setup);
    choose(setup, ON_HOME, REMOTE);
    const tendy = await endedUnderHome(b);
    const answer = await b.roster.restore(tendy, PERSON);
    const at = `${TREES}/${tendy}`;
    expect([
      answer,
      recordOf(b, tendy).parent,
      recordOf(b, tendy).worktree,
      b.asked.map(([garden]) => garden),
      b.roster.archived(),
    ]).toEqual([
      { kind: "done", done: { restored: tendy } },
      ON_HOME,
      at,
      [ON_HOME, ON_HOME],
      [],
    ]);
    await b.stop();
  });

  test("restored when the other machine lists its parent as ended, it is refused naming the parent to restore first, and nothing is written", async () => {
    const elsewhere: RosterEntry[] = [onHome];
    const b = await bench(fakeWorld(FAKE_START), {
      ...OPEN,
      machine: devbox,
      elsewhere,
      endedElsewhere: new Map([[ON_HOME, "Sorrel"]]),
    });
    const tendy = await endedUnderHome(b);
    elsewhere.splice(0);
    const before = b.writer.doc().revision;
    const answer = await b.roster.restore(tendy, PERSON);
    expect([
      refusalOf(answer),
      b.writer.doc().revision,
      b.roster.ended(nameIn(b, tendy)),
    ]).toEqual([
      [
        "invalid",
        `${nameIn(b, tendy)} grew in Sorrel, which has ended: restore Sorrel first`,
      ],
      before,
      true,
    ]);
    await b.stop();
  });

  test("only the person restores, and a Tendy that has not ended is refused, in the words a restore here gives", async () => {
    const b = await bench(fakeWorld(FAKE_START), {
      ...OPEN,
      machine: devbox,
      elsewhere: [onHome],
    });
    const tendy = await endedUnderHome(b);
    const live = await underHome(b);
    const answers = [
      await b.roster.restore(tendy, { kind: "tend" }),
      await b.roster.restore(live, PERSON),
    ];
    expect(answers.map(refusalOf)).toEqual([
      ["denied", `${nameIn(b, tendy)} is restored by the person alone`],
      [
        "invalid",
        `${nameIn(b, live)} has not ended, so there is nothing to restore`,
      ],
    ]);
    await b.stop();
  });

  test("forgotten, it is dropped as a forget of any Tendy here", async () => {
    const b = await bench(fakeWorld(FAKE_START), {
      ...OPEN,
      machine: devbox,
      elsewhere: [onHome],
    });
    const tendy = await endedUnderHome(b);
    const answer = await b.roster.forget(tendy, PERSON);
    expect([answer, b.roster.known(tendy), b.roster.archived()]).toEqual([
      { kind: "done", done: { forgotten: tendy } as never },
      false,
      [],
    ]);
    await b.stop();
  });

  test("fate is live on the roster, ended once a record says so, and unknown when no record names it, a forgotten one included", async () => {
    const b = await bench(fakeWorld(FAKE_START), {
      ...OPEN,
      machine: devbox,
      elsewhere: [onHome],
    });
    const live = await underHome(b);
    const ended = await endedUnderHome(b);
    const forgotten = await endedUnderHome(b);
    await b.roster.forget(forgotten, PERSON);
    const fates = [live, ended, forgotten, TendyId.spelled("t-fern")].map(
      (tendy) => b.roster.fate(tendy),
    );
    expect(fates).toEqual(["live", "ended", "unknown", "unknown"]);
    await b.stop();
  });

  test("a forget drops every part whose key names the Tendy, wherever it is kept, and the parts naming another Tendy stay", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await builderUnder(b, b.roster.root()!);
    const other = await builderUnder(b, b.roster.root()!);
    await b.roster.end(tendy, PERSON, "done with it");
    const its = [
      ["descriptions", tendy],
      ["starts", tendy, "shelf"],
      ["starts", "supervisor", tendy, "safety-review", "shelf"],
      ["handed", tendy],
      ["missed", tendy, "turn-1"],
      ["boards", tendy],
      ["pressed", tendy],
      ["listeners", "store", tendy, "seen"],
      ["tools", "shelf", tendy],
    ].map(partKey);
    const others = [
      ["descriptions", other],
      ["starts", other, "shelf"],
    ].map(partKey);
    await b.writer.commit(
      () => new Map([...its, ...others].map((part) => [part, FAKE_START])),
    );
    expect(kindOf(await b.roster.forget(tendy, PERSON))).toBe("done");
    expect([
      its.map((part) => b.writer.doc().part(part)),
      others.map((part) => b.writer.doc().part(part)),
    ]).toEqual([its.map(() => null), others.map(() => FAKE_START)]);
    await b.stop();
  });
});

describe("the person forgets an ended Tendy", () => {
  const endedNow = async (b: Bench, tendy: TendyId): Promise<void> => {
    expect(kindOf(await b.roster.end(tendy, PERSON, "done with it"))).toBe(
      "done",
    );
  };

  test("its record and its id in the index go in one write before the answer, then its transcript and held words; it leaves the archive, is unknown, its name is free, and a Tendy that grew in it keeps its record; the same after a restart", async () => {
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake);
    const tendy = await builderUnder(b, b.roster.root()!);
    const child = await builderUnder(b, tendy, { kind: "tendy", tendy });
    const other = await builderUnder(b, b.roster.root()!);
    await conversed(b, tendy);
    const name = nameIn(b, tendy);
    await endedNow(b, child);
    await endedNow(b, tendy);
    await b.talks.notify(tendy, "a notice held for its next turn");
    const held = (
      await fake.world.files.kind(`/under/conversations/${tendy}/held.json`)
    ).kind;
    const [before, touched] = [b.writer.doc().revision, b.touches()];
    const answer = await b.roster.forget(tendy, PERSON);
    const index = b.writer.doc().part(partKey(["roster", "index"])) as {
      readonly ids: readonly string[];
    };
    expect([
      held,
      answer,
      b.writer.doc().revision - before,
      b.touches() > touched,
    ]).toEqual([
      "file",
      { kind: "done", done: { forgotten: tendy } as never },
      1,
      true,
    ]);
    expect([
      b.writer.doc().part(partKey(["roster", "tendies", tendy])),
      index.ids.includes(tendy),
      (await fake.world.files.kind(`/under/conversations/${tendy}`)).kind,
      await b.rows(tendy),
    ]).toEqual([null, false, "missing", []]);
    expect([
      b.roster.archived().map((one) => one.id),
      b.roster.known(tendy),
      b.roster.ended(name),
      recordOf(b, child).parent,
    ]).toEqual([[child], false, false, tendy]);
    expect(await b.roster.rename({ tendy: other, name }, PERSON)).toEqual({
      kind: "done",
      done: { name } as never,
    });
    await b.stop();
    const again = await bench(fake);
    expect([
      again.roster.known(tendy),
      again.roster.archived().map((one) => one.id),
      again.roster.lines().find((one) => one.id === other)?.name,
    ]).toEqual([false, [child], name]);
    await again.stop();
  });

  test("the last looks of its role's and its tools' listeners left under an ended Tendy go in the forget's one write, and another Tendy's stay", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await builderUnder(b, b.roster.root()!);
    const other = await unbriefedUnder(b, b.roster.root()!);
    await endedNow(b, tendy);
    const left = partKey(["listeners", "roles", tendy, "builder", "watch"]);
    const leftTool = partKey(["listeners", "tools", tendy, "shelf", "watch"]);
    const kept = partKey(["listeners", "roles", other, "builder", "watch"]);
    await b.writer.commit(
      () =>
        new Map([
          [left, FAKE_START],
          [leftTool, FAKE_START],
          [kept, FAKE_START],
        ]),
    );
    const before = b.writer.doc().revision;
    expect(kindOf(await b.roster.forget(tendy, PERSON))).toBe("done");
    expect([
      b.writer.doc().revision - before,
      b.writer.doc().part(left),
      b.writer.doc().part(leftTool),
      b.writer.doc().part(kept),
    ]).toEqual([1, null, null, FAKE_START]);
    await b.stop();
  });

  test("only the person forgets, and only an ended Tendy: a live one is told to be ended first, one never seen is unknown, and nothing is written", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await builderUnder(b, b.roster.root()!);
    const live = await unbriefedUnder(b, b.roster.root()!);
    await named(b, live);
    await endedNow(b, tendy);
    const before = b.writer.doc().revision;
    const answers = [
      await b.roster.forget(tendy, { kind: "tendy", tendy: live }),
      await b.roster.forget(tendy, { kind: "tend" }),
      await b.roster.forget(live, PERSON),
      await b.roster.forget(TendyId.spelled("t-nobody"), PERSON),
    ];
    expect(answers.map(refusalOf)).toEqual([
      ["denied", `${nameIn(b, tendy)} is forgotten by the person alone`],
      ["denied", `${nameIn(b, tendy)} is forgotten by the person alone`],
      [
        "invalid",
        `${nameIn(b, live)} has not ended: end it first, then forget it`,
      ],
      ["unknown", "no Tendy t-nobody is kept here"],
    ]);
    expect([b.writer.doc().revision, b.roster.known(tendy)]).toEqual([
      before,
      true,
    ]);
    await b.stop();
  });

  test("a forget asked while it is restored waits for the restore and finds it has not ended", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await builderUnder(b, b.roster.root()!);
    await endedNow(b, tendy);
    const answers = await Promise.all([
      b.roster.restore(tendy, PERSON),
      b.roster.forget(tendy, PERSON),
    ]);
    expect([
      answers.map(kindOf),
      b.roster.lines().some((one) => one.id === tendy),
    ]).toEqual([["done", "invalid"], true]);
    await b.stop();
  });

  test("starts and a forget at once all stand after a restart", async () => {
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake);
    const tendy = await builderUnder(b, b.roster.root()!);
    await endedNow(b, tendy);
    const answers = await Promise.all([
      b.roster.forget(tendy, PERSON),
      ...Array.from({ length: 4 }, () =>
        b.roster.start(
          {
            name: null,
            role: BUILDER,
            parent: b.roster.root()!,
            brief: "",
            machine: "local",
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
      ),
    ]);
    const ids = answers.slice(1).map(startedTendy);
    await b.stop();
    const again = await bench(fake);
    expect([
      again.roster.known(tendy),
      ids.every((id) => again.roster.lines().some((one) => one.id === id)),
    ]).toEqual([false, true]);
    await again.stop();
  });

  test("a worktree kept on disk is given up by the forget, its uncommitted changes kept on a ref in the clone, so none stays as a stray; commits kept in the clone stay there and nothing is reported; the forget is done each time", async () => {
    const reported: string[] = [];
    const setup = { ...worktreeSetup(), reported };
    const b = await bench(fakeWorld(FAKE_START), setup);
    choose(setup, b.roster.root()!, REMOTE);
    const clean = await builderUnder(b, b.roster.root()!);
    const dirty = await builderUnder(b, b.roster.root()!);
    const archived = await builderUnder(b, b.roster.root()!);
    setup.repo.commit(`${TREES}/${archived}`);
    await endedNow(b, archived);
    setup.repo.cut(REMOTE);
    for (const one of [clean, dirty]) await endedNow(b, one);
    setup.repo.mend(REMOTE);
    const stayed = await heldOwners(b);
    setup.repo.touch(`${TREES}/${dirty}`);
    const answers = [
      await b.roster.forget(clean, PERSON),
      await b.roster.forget(dirty, PERSON),
      await b.roster.forget(archived, PERSON),
    ];
    const clones = await setup.repo.clones();
    const dir = clones.kind === "clones" ? clones.clones[0]!.dir : null;
    expect([stayed, answers.map(kindOf), await heldOwners(b)]).toEqual([
      [clean, dirty],
      ["done", "done", "done"],
      [],
    ]);
    expect(
      dir === null
        ? null
        : setup.repo.kept(
            dir,
            parseRefName(`refs/tend/changes/${dirty}/${dirty}/1`) as RefName,
          ),
    ).toEqual(["README"]);
    expect(reported).toEqual([]);
    await b.stop();
  });
});

describe("a sweep at start", () => {
  const partsOf = (tendy: TendyId): readonly PartKey[] =>
    [
      ["descriptions", tendy],
      ["starts", tendy, "shelf"],
      ["handed", tendy],
      ["missed", tendy, "turn-1"],
      ["listeners", "store", tendy, "seen"],
    ].map(partKey);
  const kept = (
    b: Bench,
    parts: readonly PartKey[],
  ): readonly (Json | null)[] => parts.map((part) => b.writer.doc().part(part));

  test("drops the parts naming a Tendy no roster here or elsewhere holds, and keeps those naming a live one, an archived one however long ago it ended, a far one or a far Backyard, and those whose names only look alike", async () => {
    const gone = TendyId.spelled("t-0b5c9f6e-2d1a-4c3b-9e8f-7a6b5c4d3e2f");
    const far = TendyId.spelled("t-1c6d0a7f-3e2b-4d4c-8f9a-8b7c6d5e4f30");
    const farEnded = TendyId.spelled("t-2d7e1b80-4f3c-4e5d-9a0b-9c8d7e6f5a41");
    const farBackyard = TendyId.spelled(
      "t-3e8f2c91-5a4d-4f6e-8b1c-0d9e8f7a6b52",
    );
    const farEntry: RosterEntry = {
      id: far,
      name: "Sorrel",
      role: BUILDER,
      parent: TendyId.spelled("t-home"),
      machine: "devbox" as MachineId,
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
    };
    const fake = fakeWorld(FAKE_START);
    let minted = 0;
    const uuids = {
      ...fake,
      world: {
        ...fake.world,
        ids: {
          mint: () =>
            `00000000-0000-4000-8000-${String((minted += 1)).padStart(12, "0")}`,
        },
      },
    };
    const b = await bench(uuids, {
      ...OPEN,
      elsewhere: [farEntry],
      endedElsewhere: new Map([[farEnded, "Fern"]]),
      backyardsElsewhere: [farBackyard],
    });
    const live = await builderUnder(b, b.roster.root()!);
    const ended = await builderUnder(b, b.roster.root()!);
    expect(kindOf(await b.roster.end(ended, PERSON, "done with it"))).toBe(
      "done",
    );
    const orphans = [
      ...partsOf(gone),
      partKey(["starts", "supervisor", gone, "safety-review", "shelf"]),
      partKey(["tools", "shelf", gone]),
    ];
    const stay = [
      ...partsOf(live),
      ...partsOf(ended),
      ...partsOf(far),
      ...partsOf(farEnded),
      ...partsOf(farBackyard),
      partKey(["tools", "shelf", "t-rex"]),
      partKey(["descriptions", b.roster.root()!]),
    ];
    await b.writer.commit(
      () => new Map([...orphans, ...stay].map((part) => [part, FAKE_START])),
    );
    fake.clock.advance(365 * 24 * 60 * 60 * 1000);
    await b.roster.sweep();
    expect([
      kept(b, orphans),
      kept(b, stay),
      b.roster.archived().map((one) => one.id),
    ]).toEqual([orphans.map(() => null), stay.map(() => FAKE_START), [ended]]);
    await b.stop();
  });
});

describe("a start sends the brief as the Tendy's first words", () => {
  const BRIEF = "build the shelf";
  const texts = (b: Bench): readonly string[] =>
    b.program.deliveries().map((one) => one.text);
  const talked = (rows: readonly Json[]): readonly Json[] =>
    rows.filter((row) => (row as { kind: string }).kind !== "note");

  test("the person's start: its first turn runs on the brief with nobody typing, the brief shows as the person's words, and the start answers while that turn still runs", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    b.fake.processes.script("/bun", { kind: "runs" });
    b.program.play([
      { kind: "say", text: "on the shelf now" },
      { kind: "call", tool: "shelf_peek" },
    ]);
    const answer = await b.roster.start(
      {
        name: null,
        role: BUILDER,
        parent: b.roster.root()!,
        brief: BRIEF,
        machine: "local",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      },
      PERSON,
      null,
    );
    const tendy = startedTendy(answer);
    await working(b.roster, tendy);
    const during = b.roster.state(tendy).kind;
    b.fake.processes.scriptArgs("/bun", [], ENDS);
    await idle(b, tendy, 1);
    const rows = await b.rows(tendy);
    await b.stop();
    expect([
      kindOf(answer),
      during,
      b.program.deliveries().map((one) => [one.mode, one.text]),
    ]).toEqual(["done", "working", [["prompt", BRIEF]]]);
    expect(
      rows.filter(
        (row) =>
          (row as { kind: string }).kind === "person" ||
          (row as { kind: string }).kind === "agent",
      ),
    ).toEqual([
      {
        kind: "person",
        words: BRIEF,
        id: null,
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
      { kind: "agent", words: "on the shelf now", ended: { kind: "whole" } },
    ]);
  });

  test("a Tendy's start: the brief shows as words from that Tendy, in the mail row, unframed, and nothing goes through mail", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const lead = await unbriefedUnder(b, b.roster.root()!);
    b.program.play([{ kind: "say", text: "starting on the shelf" }]);
    const tendy = await builderUnder(b, lead, { kind: "tendy", tendy: lead });
    await idle(b, tendy, 1);
    const rows = await b.rows(tendy);
    await b.stop();
    expect([texts(b), rows]).toEqual([
      [BRIEF],
      [
        {
          kind: "mail",
          from: { kind: "tendy", tendy: lead },
          words: BRIEF,
          about: { kind: "nothing" },
        },
        {
          kind: "agent",
          words: "starting on the shelf",
          ended: { kind: "whole" },
        },
      ],
    ]);
  });

  test("a start's first words are the same for every Tendy and name none of them nor the garden it stands in", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const root = b.roster.root()!;
    const lead = await builderUnder(b, root);
    const under = await builderUnder(b, lead);
    await b.stop();
    const firsts = b.program
      .launches()
      .map((plan) => plan.guidance.items.join("\n"));
    expect([
      firsts[0] === firsts[1],
      [lead, under].filter((tendy) =>
        firsts.some((first) => first!.includes(nameIn(b, tendy))),
      ),
    ]).toEqual([true, []]);
  });

  test("a start whose role carries a skill named role is pointed at it in its first words, and a role with none is not", async () => {
    const firstWordsAs = async (role: Role): Promise<string> => {
      const b = await bench(fakeWorld(FAKE_START), {
        ...OPEN,
        registry: changed(REGISTRY, BUILDER, (held) => ({
          ...held,
          skills: role.skills,
        })),
      });
      await builderUnder(b, b.roster.root()!);
      await b.stop();
      return b.program.launches()[0]!.guidance.items.join("\n");
    };
    const gardener = await firstWordsAs(realGardener);
    const builder = await firstWordsAs(realBuilder);
    const safety = await firstWordsAs(realSafetyReviewer);
    const pointed = (words: string): boolean =>
      words.includes("Read the `role` skill before your first action.");
    expect([gardener, builder, safety].map(pointed)).toEqual([
      true,
      true,
      false,
    ]);
  });

  test("a start under a parent on the other machine names neither that parent nor its id in its first words", async () => {
    const lead: RosterEntry = {
      id: TendyId.spelled("t-on-home"),
      name: "Sorrel",
      role: BUILDER,
      parent: TendyId.spelled("t-home"),
      machine: "local" as MachineId,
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
    };
    const setup = {
      ...worktreeSetup(),
      machine: "devbox" as MachineId,
      elsewhere: [lead],
    };
    const b = await bench(fakeWorld(FAKE_START), setup);
    choose(setup, lead.id, REMOTE);
    startedTendy(
      await b.roster.start(
        {
          name: null,
          role: BUILDER,
          parent: lead.id,
          brief: "",
          machine: "devbox",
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
    );
    await b.stop();
    expect(
      b.program
        .launches()
        .map((plan) =>
          plan.guidance.items.filter(
            (item) => item.includes("Sorrel") || item.includes("t-on-home"),
          ),
        ),
    ).toEqual([[]]);
  });

  test("a file tool brings its own guidance without an extra launch instruction", async () => {
    const registry = changed(REGISTRY, REVIEWER, (role) => ({
      ...role,
      tools: role.tools.filter((tool) => tool !== "files.give"),
    }));
    const b = await bench(fakeWorld(FAKE_START), { ...OPEN, registry });
    const root = b.roster.root()!;
    await builderUnder(b, root);
    startedTendy(
      await b.roster.start(
        {
          name: null,
          role: REVIEWER,
          parent: root,
          brief: "read the shelf",
          machine: "local",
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
    );
    await b.stop();
    expect(
      b.program
        .launches()
        .map((plan) => [
          plan.guidance.items.some((item) => item.includes("files.give")),
          plan.guidance.items.some((item) => item.includes("board.note")),
        ]),
    ).toEqual([
      [false, false],
      [false, false],
    ]);
  });

  test("a start in a role no one is called is refused with every role the starter can start, one a line, with what its skill role says it is for or its name alone", async () => {
    const opening = {
      name: SkillName.spelled("role"),
      body: '---\nname: role\ndescription: "You are a Fixer: one fix round."\n---\n\nYou are a Fixer.',
    };
    const registry = changed(REGISTRY, RoleId.spelled("fixer"), (role) => ({
      ...role,
      skills: [opening],
    }));
    const b = await bench(fakeWorld(FAKE_START), { ...OPEN, registry });
    const answer = await b.roster.start(
      {
        name: null,
        role: RoleId.spelled("fixr"),
        parent: b.roster.root()!,
        brief: "fix it",
        machine: "local",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      },
      PERSON,
      null,
    );
    await b.stop();
    expect(refusalOf(answer)).toEqual([
      "unknown",
      "no role is called fixr: you can start these roles:\n- builder\n- fixer: You are a Fixer: one fix round.\n- gardener\n- reviewer",
    ]);
  });

  test("the brief also stays in the guidance it is launched with", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    await builderUnder(b, b.roster.root()!);
    await b.stop();
    expect(b.program.launches()[0]!.guidance.items.at(-1)).toBe(
      `Your brief: ${BRIEF}`,
    );
  });

  test("an empty brief, or one of white space alone, sends nothing: the Tendy rests with an empty transcript; Home's Tendy rests from first boot", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const empty = await unbriefedUnder(b, b.roster.root()!);
    const blank = startedTendy(
      await b.roster.start(
        {
          name: null,
          role: BUILDER,
          parent: b.roster.root()!,
          brief: "  \n ",
          machine: "local",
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
    );
    await settle();
    const rows = [
      await b.rows(empty),
      await b.rows(blank),
      await b.rows(b.roster.root()!),
    ];
    await b.stop();
    expect([b.program.launches().length, texts(b), rows]).toEqual([
      2,
      [],
      [[], [], []],
    ]);
  });

  test("a supervisor's helper is started with its standing brief and sends nothing: its first turn is the check it is mailed", async () => {
    const REVIEWING = RoleId.spelled("reviewer");
    const b = await bench(fakeWorld(FAKE_START), {
      ...OPEN,
      registry: helpingWith(REGISTRY, [REVIEWING]),
      chosen: new Map(),
    });
    const helper = startedTendy(
      await b.roster.start(
        {
          name: null,
          role: REVIEWING,
          parent: b.roster.root()!,
          brief: "You are the reviewer of one Tendy's calls.",
          machine: "local",
          route: null,
          works: { kind: "garden" },
          once: null,
          reads: { kind: "tip" },
          tells: "nobody",
          reach: "all",
        },
        { kind: "tend" },
        SAFETY,
      ),
    );
    await settle();
    const before = [texts(b), await b.rows(helper)];
    b.program.play([{ kind: "say", text: "allow" }]);
    await b.talks.of(helper)!.deliver({
      by: { kind: "tend" },
      words: "the check",
      kind: "mail",
      id: null,
      goes: "now",
      files: [],
      pointed: [],
      letter: null,
      pressed: null,
      from: "here",
      seen: null,
    });
    await idle(b, helper, 1);
    await b.stop();
    expect([
      before,
      texts(b),
      b.program.launches()[0]!.guidance.items.at(-1),
    ]).toEqual([
      [[], []],
      ["the check"],
      "Your brief: You are the reviewer of one Tendy's calls.",
    ]);
  });

  test("the person's start under a Tendy on the other machine sends the brief here, in the person's hand", async () => {
    const devbox = "devbox" as MachineId;
    const onHome: RosterEntry = {
      id: TendyId.spelled("t-on-home"),
      name: "Sorrel",
      role: BUILDER,
      parent: TendyId.spelled("t-home"),
      machine: "local" as MachineId,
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
    };
    const b = await bench(fakeWorld(FAKE_START), {
      ...OPEN,
      machine: devbox,
      elsewhere: [onHome],
    });
    const tendy = startedTendy(
      await b.roster.start(
        {
          name: null,
          role: BUILDER,
          parent: onHome.id,
          brief: BRIEF,
          machine: devbox,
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
    );
    await rested(b, tendy);
    const rows = await b.rows(tendy);
    await b.stop();
    expect([texts(b), rows]).toEqual([
      [BRIEF],
      [
        {
          kind: "person",
          words: BRIEF,
          id: null,
          files: [],
          pointed: [],
          how: { kind: "typed", from: "here" },
        },
      ],
    ]);
  });

  test("a brief the program does not take leaves the start done, the Tendy resting, and a note in its transcript saying it was not sent and why; nothing is sent again", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    b.program.refuseDelivery("the program is full");
    const answer = await b.roster.start(
      {
        name: null,
        role: BUILDER,
        parent: b.roster.root()!,
        brief: BRIEF,
        machine: "local",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      },
      PERSON,
      null,
    );
    const tendy = startedTendy(answer);
    const name = nameIn(b, tendy);
    await settle();
    const rows = await b.rows(tendy);
    const state = b.roster.state(tendy).kind;
    b.program.play([{ kind: "say", text: "hello" }]);
    await b.roster.say(
      {
        tendy,
        words: "are you there?",
        id: sayOf("are you there?"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await idle(b, tendy, 1);
    await b.stop();
    expect([kindOf(answer), state, rows]).toEqual([
      "done",
      "idle",
      [
        {
          kind: "note",
          words: `Tend did not send ${name} its brief, so it rests until it is told something: the program refused the words: the program is full`,
          detail: null,
        },
      ],
    ]);
    expect(texts(b)).toEqual(["are you there?"]);
  });

  test("a start over, a change of role, a restore and a resume send nothing: only the words said after them reach the program", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await builderUnder(b, b.roster.root()!);
    await conversed(b, tendy);
    await rested(b, tendy);
    await b.roster.startOver(tendy, PERSON);
    await b.roster.say(
      {
        tendy,
        words: "after the start over",
        id: sayOf("after the start over"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await rested(b, tendy);
    await b.roster.takeRole({ tendy, role: FIXER }, PERSON, CALLER);
    await b.roster.say(
      {
        tendy,
        words: "after the role",
        id: sayOf("after the role"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await rested(b, tendy);
    await b.roster.stop(tendy, PERSON);
    await b.roster.resume(tendy, PERSON);
    await settle();
    const resumed = texts(b).length;
    expect(kindOf(await b.roster.end(tendy, PERSON, "done with it"))).toBe(
      "done",
    );
    await b.roster.restore(tendy, PERSON);
    await b.roster.say(
      {
        tendy,
        words: "after the restore",
        id: sayOf("after the restore"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await rested(b, tendy);
    await b.stop();
    expect([resumed, texts(b)]).toEqual([
      3,
      [
        BRIEF,
        "after the start over",
        `${NOTICE}\n\nafter the role`,
        "after the restore",
      ],
    ]);
    expect(
      talked(await b.rows(tendy)).filter(
        (row) => (row as { kind: string }).kind === "person",
      ),
    ).toEqual(
      [
        BRIEF,
        "after the start over",
        "after the role",
        "after the restore",
      ].map((words) => ({
        kind: "person",
        words,
        id: words === BRIEF ? null : sayOf(words),
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      })),
    );
  });

  test("a restart does not send the brief again: the Tendy rests until words reach it, and its program hears only those", async () => {
    const fake = fakeWorld(FAKE_START);
    const first = await bench(fake);
    const tendy = await builderUnder(first, first.roster.root()!);
    await conversed(first, tendy);
    await rested(first, tendy);
    await first.stop();
    const again = await bench(fake);
    await settle();
    const launched = again.program.launches().length;
    await again.roster.say(
      {
        tendy,
        words: "back again",
        id: sayOf("back again"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await rested(again, tendy);
    await again.stop();
    expect([texts(first), launched, texts(again)]).toEqual([
      [BRIEF],
      0,
      ["back again"],
    ]);
  });
});

describe("a turn cut off by a restart", () => {
  const CONTINUED = "Continue the interrupted work.";
  const edgeOf = (b: Bench, tendy: TendyId): string | null =>
    b.talks.edge(tendy)?.edge ?? null;
  const texts = (b: Bench): readonly string[] =>
    b.program.deliveries().map((one) => one.text);
  const until = async (holds: () => boolean): Promise<void> => {
    for (let tries = 0; tries < 500 && !holds(); tries += 1) await settle();
  };

  const HELPER_HELD: readonly Step[] = [
    { kind: "say", text: "on it" },
    { kind: "agent", name: "helper" },
  ];
  const STILL_RUNNING: readonly Step[] = [
    { kind: "say", text: "on it" },
    { kind: "pause" },
  ];

  const midTurnOf = async (
    fake: FakeWorld,
    setup: Setup,
    steps: readonly Step[],
  ): Promise<{ readonly b: Bench; readonly tendy: TendyId }> => {
    const b = await bench(fake, setup);
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    b.program.play(steps);
    await b.roster.say(
      {
        tendy,
        words: "build the shelf",
        id: sayOf("build the shelf"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await working(b.roster, tendy);
    await until(() => edgeOf(b, tendy) === "opened");
    return { b, tendy };
  };

  const midTurn = (
    fake: FakeWorld,
    setup: Setup = OPEN,
  ): Promise<{ readonly b: Bench; readonly tendy: TendyId }> =>
    midTurnOf(fake, setup, HELPER_HELD);

  test("a Tendy's conversation has no edge before its first turn, opened from when the turn started, and ended once it ends", async () => {
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake);
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    const before = b.talks.edge(tendy);
    fake.clock.advance(5_000);
    b.program.play([
      { kind: "say", text: "on it" },
      { kind: "agent", name: "helper" },
    ]);
    await b.roster.say(
      {
        tendy,
        words: "build the shelf",
        id: sayOf("build the shelf"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await until(() => edgeOf(b, tendy) === "opened");
    const during = b.talks.edge(tendy);
    b.program.report("helper");
    await rested(b, tendy);
    await until(() => edgeOf(b, tendy) === "ended");
    const after = b.talks.edge(tendy);
    await b.stop();
    expect([before, during, after]).toEqual([
      null,
      { edge: "opened", at: new Date(FAKE_START + 5_000).toISOString() },
      { edge: "ended", at: new Date(FAKE_START + 5_000).toISOString() },
    ]);
  });

  test("a stop by a hand clears it at once, while its program still winds the stopped run down under a head that reads idle, so a restart then does not carry it on", async () => {
    const fake = fakeWorld(FAKE_START);
    const { b, tendy } = await midTurnOf(fake, OPEN, STILL_RUNNING);
    b.program.refuseStop("the program is mid-call");
    await b.roster.stop(tendy, PERSON);
    await until(() => edgeOf(b, tendy) === "stopped");
    const seen = [edgeOf(b, tendy), b.roster.state(tendy).kind];
    await b.stop();
    const again = await bench(fake);
    const later = [again.roster.cut(), await again.roster.revive(tendy)];
    await again.stop();
    expect(seen).toEqual(["stopped", "idle"]);
    expect(later).toEqual([[], { kind: "untouched" }]);
  });

  for (const order of [
    "revival starts after Stop answers",
    "revival starts while Stop is pending",
    "Stop interrupts a pending launch",
  ] as const)
    test(`Stop before revival leaves only fresh words to deliver when ${order}`, async () => {
      const fake = fakeWorld(FAKE_START);
      const { b, tendy } = await midTurn(fake);
      await b.stop();
      const reached = Promise.withResolvers<void>();
      const go = Promise.withResolvers<void>();
      const again = await bench(fake, {
        ...OPEN,
        launches: { reached: reached.resolve, go: go.promise },
      });
      try {
        expect(edgeOf(again, tendy)).toBe("opened");
        const launching =
          order === "Stop interrupts a pending launch"
            ? again.roster.revive(tendy)
            : null;
        if (launching) await reached.promise;
        expect(again.talks.of(tendy)).toBeNull();
        const stop = again.roster.stop(tendy, PERSON);
        const pending =
          order === "revival starts while Stop is pending"
            ? again.roster.revive(tendy)
            : launching;
        expect(await stop).toEqual({
          kind: "stopped",
          withdrawn: [],
        });
        go.resolve();
        await (pending ?? again.roster.revive(tendy));
        await again.talks.drain();
        expect(texts(again)).toEqual([]);
        expect(edgeOf(again, tendy)).toBe("stopped");
        expect(again.roster.cut()).toEqual([]);
        expect(await again.roster.revive(tendy)).toEqual({ kind: "untouched" });
        expect((await again.roster.resume(tendy, PERSON)).kind).toBe("done");
        await again.talks.drain();
        expect(texts(again)).toEqual([]);
        const words = "fresh after Stop";
        again.program.play([{ kind: "say", text: "fresh reply" }]);
        await again.roster.say(
          {
            tendy,
            words,
            id: sayOf(words),
            goes: "now",
            files: [],
            pointed: [],
          },
          [],
          "here",
        );
        await until(() => edgeOf(again, tendy) === "ended");
        expect(texts(again)).toEqual([words]);
        expect(edgeOf(again, tendy)).toBe("ended");
      } finally {
        go.resolve();
        await again.stop();
      }
    });

  for (const request of ["Continue", "now", "after", "dismissing"] as const)
    test(`a person stops a pending request before it reaches the owner, ${request}`, async () => {
      const fake = fakeWorld(FAKE_START);
      const { b, tendy } = await midTurn(fake);
      await b.stop();
      const reached = Promise.withResolvers<void>();
      const go = Promise.withResolvers<void>();
      const again = await bench(fake, {
        ...OPEN,
        ...(request === "dismissing"
          ? {
              dismissing: async () => {
                reached.resolve();
                await go.promise;
              },
            }
          : { launches: { reached: reached.resolve, go: go.promise } }),
      });
      const words = "send these words";
      const message = {
        tendy,
        words,
        id: sayOf(words),
        goes: request === "after" ? "after" : "now",
        files: [],
        pointed: [],
      } as const;
      const submit = () =>
        request === "Continue"
          ? again.roster.carryOn(tendy, PERSON)
          : again.roster.say(message, [], "here");
      try {
        const pending = submit();
        await reached.promise;
        expect(again.talks.of(tendy) === null).toBe(request !== "dismissing");
        expect(await again.roster.stop(tendy, PERSON)).toEqual({
          kind: "stopped",
          withdrawn: [],
        });
        go.resolve();
        const reply = await pending;
        await again.talks.drain();
        expect([reply.kind, texts(again), edgeOf(again, tendy)]).toEqual([
          "refused",
          [],
          "stopped",
        ]);
        expect(again.talks.programAdmission(tendy)()).toBeFalse();

        again.program.play([{ kind: "say", text: "received" }]);
        expect((await submit()).kind).toBe("done");
        await until(() => edgeOf(again, tendy) === "ended");
        expect(edgeOf(again, tendy)).toBe("ended");
        expect(texts(again)).toEqual([
          request === "Continue" ? CONTINUED : words,
        ]);
        expect(again.talks.programAdmission(tendy)()).toBeTrue();
      } finally {
        go.resolve();
        await again.stop();
      }
    });

  test("Stop before revival hands Continue to the program cancels the wake across Resume and restart", async () => {
    const fake = fakeWorld(FAKE_START);
    const { b, tendy } = await midTurn(fake);
    await b.stop();
    const again = await bench(fake);
    const reached = Promise.withResolvers<void>();
    const go = Promise.withResolvers<void>();
    const ready = again.roster.ready;
    again.roster.ready = async (id) => {
      if (id === tendy) {
        reached.resolve();
        await go.promise;
      }
      return ready(id);
    };
    try {
      const revival = again.roster.revive(tendy);
      await reached.promise;
      expect(texts(again)).toEqual([]);
      const stopped = again.roster.stop(tendy, PERSON);
      go.resolve();
      await revival;
      expect(await stopped).toEqual({ kind: "stopped", withdrawn: [] });
      await again.roster.resume(tendy, PERSON);
      await again.talks.drain();
      expect(texts(again)).toEqual([]);
      expect(edgeOf(again, tendy)).toBe("stopped");
    } finally {
      go.resolve();
      await again.stop();
    }
    const later = await bench(fake);
    try {
      expect(later.roster.cut()).toEqual([]);
      expect(await later.roster.revive(tendy)).toEqual({ kind: "untouched" });
      expect(texts(later)).toEqual([]);
    } finally {
      await later.stop();
    }
  });

  test("a cut Tendy woken by words and up before the revive reaches it is told nothing", async () => {
    const fake = fakeWorld(FAKE_START);
    const { b: first, tendy } = await midTurn(fake);
    await first.stop();
    const again = await bench(fake);
    again.program.play([
      { kind: "say", text: "on the newer words" },
      { kind: "agent", name: "helper" },
    ]);
    await again.roster.say(
      {
        tendy,
        words: "the honey first",
        id: sayOf("the honey first"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await working(again.roster, tendy);
    const revived = await again.roster.revive(tendy);
    const seen = [revived, again.program.launches().length, texts(again)];
    await again.stop();
    expect(seen).toEqual([{ kind: "untouched" }, 1, ["the honey first"]]);
  });

  test("the daemon's own stop leaves it running; after the restart the Tendy shows stoppedByDaemon and is listed as cut, a resting one is idle and not", async () => {
    const fake = fakeWorld(FAKE_START);
    const { b: first, tendy } = await midTurn(fake);
    const resting = await unbriefedUnder(first, first.roster.root()!);
    const name = nameIn(first, tendy);
    await first.stop();
    const again = await bench(fake);
    const seen = [
      edgeOf(again, tendy),
      again.roster.state(tendy),
      again.roster.lines().find((one) => one.id === tendy)!.state,
      again.roster.state(resting),
      again.roster.cut().map((one) => [one.tendy, one.name]),
    ];
    await again.stop();
    expect(seen).toEqual([
      "opened",
      { kind: "stoppedByDaemon", revival: { kind: "untried" } },
      { kind: "stoppedByDaemon", revival: { kind: "untried" } },
      { kind: "idle" },
      [[tendy, name]],
    ]);
  });

  test("a starter whose started Tendy owes its result reads waits on it while it works and while a restart leaves it cut, and idle once its revival is refused, as the judge reads it", async () => {
    const fake = fakeWorld(FAKE_START);
    const first = await bench(fake, OPEN);
    const lead = await unbriefedUnder(first, first.roster.root()!);
    const child = startedTendy(
      await first.roster.start(
        {
          name: null,
          role: BUILDER,
          parent: lead,
          brief: "",
          machine: "local",
          route: null,
          works: { kind: "garden" },
          once: null,
          reads: { kind: "tip" },
          tells: "starter",
          reach: "all",
        },
        { kind: "tendy", tendy: lead },
        null,
      ),
    );
    const name = nameIn(first, child);
    first.program.play(HELPER_HELD);
    await first.roster.say(
      {
        tendy: child,
        words: "build the shelf",
        id: sayOf("build the shelf"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await working(first.roster, child);
    await until(() => edgeOf(first, child) === "opened");
    const atWork = first.roster.state(lead);
    await first.stop();
    const again = await bench(fake, {
      ...OPEN,
      registry: changed(REGISTRY, BUILDER, () => null),
    });
    const cut = [again.roster.state(child).kind, again.roster.state(lead)];
    await again.roster.revive(child);
    const refused = [again.roster.state(child).kind, again.roster.state(lead)];
    await again.stop();
    expect([atWork, ...cut, ...refused]).toEqual([
      { kind: "waits", forStep: name },
      "stoppedByDaemon",
      { kind: "waits", forStep: name },
      "stoppedByDaemon",
      { kind: "idle" },
    ]);
  });

  test("a record an older build left mid-turn, over a conversation with no edges, is cut once and its conversation then reads opened", async () => {
    const fake = fakeWorld(FAKE_START);
    const { b: first, tendy } = await midTurn(fake);
    const record = recordOf(first, tendy);
    await first.stop();
    const rows = `/under/conversations/${tendy}/rows.ndjson`;
    const older = new TextDecoder()
      .decode(await fake.world.files.read(rows))
      .split("\n")
      .filter((line) => !line.includes('"kind":"turn"'))
      .join("\n");
    await fake.world.files.writePrivate(rows, new TextEncoder().encode(older));
    const writer = await stateWriter(fake.world);
    await writer.commit(
      () =>
        new Map<never, Json>([
          [
            partKey(["roster", "tendies", tendy]) as never,
            {
              ...record,
              turn: {
                kind: "running",
                since: new Date(FAKE_START).toISOString(),
              },
              interrupted: false,
            },
          ],
        ]),
    );
    await writer.close();
    const again = await bench(fake);
    const seen = [
      again.roster.state(tendy).kind,
      again.roster.cut().map((one) => one.tendy),
      edgeOf(again, tendy),
    ];
    await again.stop();
    expect(seen).toEqual(["stoppedByDaemon", [tendy], "opened"]);
  });

  test("a revive launches the cut Tendy on its own conversation and tells it once, in Tend's hand, to continue; once that turn ends nothing is cut", async () => {
    const fake = fakeWorld(FAKE_START);
    const { b: first, tendy } = await midTurn(fake);
    const token = first.ran.live(tendy)!.token;
    await first.stop();
    const again = await bench(fake);
    again.program.play([{ kind: "say", text: "carrying on" }]);
    const revived = await again.roster.revive(tendy);
    await rested(again, tendy);
    await until(() => edgeOf(again, tendy) === "ended");
    const rows = await again.rows(tendy);
    const seen = [
      revived,
      again.program.launches().map((plan) => plan.resume),
      texts(again),
      rows.slice(-2),
      again.roster.cut(),
    ];
    await again.stop();
    const third = await bench(fake);
    const later = [
      third.roster.cut(),
      third.roster.state(tendy),
      await third.roster.revive(tendy),
      third.program.launches().length,
    ];
    await third.stop();
    expect(seen).toEqual([
      { kind: "revived" },
      [{ kind: "continue", token }],
      [CONTINUED],
      [
        {
          kind: "mail",
          from: { kind: "tend" },
          words: CONTINUED,
          about: { kind: "nothing" },
        },
        { kind: "agent", words: "carrying on", ended: { kind: "whole" } },
      ],
      [],
    ]);
    expect(later).toEqual([[], { kind: "idle" }, { kind: "untouched" }, 0]);
  });

  test("a continued turn cut off again by the next restart is cut again, and told again", async () => {
    const fake = fakeWorld(FAKE_START);
    const { b: first, tendy } = await midTurn(fake);
    await first.stop();
    const again = await bench(fake);
    again.program.play([
      { kind: "say", text: "carrying on" },
      { kind: "agent", name: "helper" },
    ]);
    await again.roster.revive(tendy);
    await working(again.roster, tendy);
    await again.stop();
    const third = await bench(fake);
    const revived = await third.roster.revive(tendy);
    const told = texts(third);
    await third.stop();
    expect([revived, told]).toEqual([{ kind: "revived" }, [CONTINUED]]);
  });

  test("a resting Tendy is not launched and is told nothing", async () => {
    const fake = fakeWorld(FAKE_START);
    const first = await bench(fake);
    const tendy = await unbriefedUnder(first, first.roster.root()!);
    await named(first, tendy);
    await first.stop();
    const again = await bench(fake);
    const revived = await again.roster.revive(tendy);
    const seen = [revived, again.program.launches().length, again.roster.cut()];
    await again.stop();
    expect(seen).toEqual([{ kind: "untouched" }, 0, []]);
  });

  test("words that reach a cut Tendy before the revive wake it as today, and the revive then tells it nothing", async () => {
    const fake = fakeWorld(FAKE_START);
    const { b: first, tendy } = await midTurn(fake);
    await first.stop();
    const again = await bench(fake);
    again.program.play([
      { kind: "say", text: "on the newer words" },
      { kind: "agent", name: "helper" },
    ]);
    const said = again.roster.say(
      {
        tendy,
        words: "the honey first",
        id: sayOf("the honey first"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    const revived = await again.roster.revive(tendy);
    await said;
    await working(again.roster, tendy);
    const seen = [revived, again.program.launches().length, texts(again)];
    await again.stop();
    expect(seen).toEqual([{ kind: "untouched" }, 1, ["the honey first"]]);
  });

  test("a Tendy whose role is gone is not revived: it stays cut and stoppedByDaemon, says why by name, and is told to continue when it next wakes and launches", async () => {
    const fake = fakeWorld(FAKE_START);
    const { b: first, tendy } = await midTurn(fake);
    const name = nameIn(first, tendy);
    await first.stop();
    let registry = changed(REGISTRY, BUILDER, () => null);
    const again = await bench(fake, {
      ...OPEN,
      get registry() {
        return registry;
      },
    });
    const revived = await again.roster.revive(tendy);
    const meanwhile = [
      again.roster.state(tendy),
      edgeOf(again, tendy),
      again.program.launches().length,
    ];
    registry = REGISTRY;
    again.program.play([{ kind: "say", text: "carrying on" }]);
    const woken = await again.roster.wake(tendy);
    await rested(again, tendy);
    const told = texts(again);
    await again.stop();
    expect(revived).toEqual({
      kind: "refused",
      why: `${name} wears the role builder, which is no longer in the code folder`,
    });
    expect([meanwhile, woken, told]).toEqual([
      [
        {
          kind: "stoppedByDaemon",
          revival: {
            kind: "refused",
            why: `${name} wears the role builder, which is no longer in the code folder`,
          },
        },
        "opened",
        0,
      ],
      { kind: "awake" },
      [CONTINUED],
    ]);
  });

  test("a Tendy whose launch is refused is not revived, says why by name, and stays cut", async () => {
    const fake = fakeWorld(FAKE_START);
    const { b: first, tendy } = await midTurn(fake);
    const name = nameIn(first, tendy);
    await first.stop();
    const other = await bench(fake, {
      ...OPEN,
      name: ProgramName.spelled("pi"),
    });
    const revived = await other.roster.revive(tendy);
    const seen = [
      revived,
      other.roster.state(tendy),
      other.roster.cut().length,
    ];
    await other.stop();
    const why = `${name} could not be launched again: the program stand-in is not listed: list it under Programs in the garden's settings`;
    expect(seen).toEqual([
      { kind: "refused", why },
      { kind: "stoppedByDaemon", revival: { kind: "refused", why } },
      1,
    ]);
  });

  test("an ended Tendy and a forgotten one are never revived", async () => {
    const fake = fakeWorld(FAKE_START);
    const { b: first, tendy } = await midTurn(fake);
    await first.stop();
    const again = await bench(fake);
    await again.roster.end(tendy, PERSON, "done with it");
    const ended = [again.roster.cut(), await again.roster.revive(tendy)];
    await again.roster.forget(tendy, PERSON);
    const forgotten = [
      again.roster.cut(),
      await again.roster.revive(tendy),
      again.program.launches().length,
    ];
    await again.stop();
    expect([ended, forgotten]).toEqual([
      [[], { kind: "untouched" }],
      [[], { kind: "untouched" }, 0],
    ]);
  });

  test("a Tendy kept as started on another machine is left to the daemon that runs its program", async () => {
    const fake = fakeWorld(FAKE_START);
    const devbox = "devbox" as MachineId;
    const first = await bench(fake, { ...OPEN, machine: devbox });
    const tendy = startedTendy(
      await first.roster.start(
        {
          name: null,
          role: BUILDER,
          parent: first.roster.root()!,
          brief: "",
          machine: devbox,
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
    );
    first.program.play([
      { kind: "say", text: "on it" },
      { kind: "agent", name: "helper" },
    ]);
    await first.roster.say(
      {
        tendy,
        words: "build the shelf",
        id: sayOf("build the shelf"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await until(() => edgeOf(first, tendy) === "opened");
    await first.stop();
    const here = await bench(fake);
    const seen = [
      here.roster.cut(),
      await here.roster.revive(tendy),
      here.program.launches().length,
    ];
    await here.stop();
    const there = await bench(fake, { ...OPEN, machine: devbox });
    const cutThere = there.roster.cut().map((one) => one.tendy);
    await there.stop();
    expect([seen, cutThere]).toEqual([[[], { kind: "untouched" }, 0], [tendy]]);
  });

  test("a turn cut by the daemon's death is counted once, when the turn the revive starts ends, and not again after the next restart", async () => {
    const fake = fakeWorld(FAKE_START);
    const { b: first, tendy } = await midTurn(fake);
    const whileCut = turnsIn(first, tendy);
    await first.stop();
    const again = await bench(fake);
    const beforeRevive = turnsIn(again, tendy);
    again.program.play([{ kind: "say", text: "carrying on" }]);
    await again.roster.revive(tendy);
    await rested(again, tendy);
    await until(
      () => turnsIn(again, tendy) === 1 && edgeOf(again, tendy) === "ended",
    );
    const revived = turnsIn(again, tendy);
    await again.stop();
    const third = await bench(fake);
    const later = [turnsIn(third, tendy), await third.roster.revive(tendy)];
    await third.stop();
    expect([whileCut, beforeRevive, revived, later]).toEqual([
      0,
      0,
      1,
      [1, { kind: "untouched" }],
    ]);
  });

  const OLDER = new Date(FAKE_START - 9 * 60_000).toISOString();

  const putBackResting = async (
    fake: FakeWorld,
    record: { readonly [field: string]: Json },
    tendy: TendyId,
  ): Promise<void> => {
    const writer = await stateWriter(fake.world);
    await writer.commit(
      () =>
        new Map<never, Json>([
          [
            partKey(["roster", "tendies", tendy]) as never,
            { ...record, turn: { kind: "resting", since: OLDER } },
          ],
        ]),
    );
    await writer.close();
  };

  test("a record put back from before a turn opened in its conversation is cut at the start, and the revive tells it once to continue", async () => {
    const fake = fakeWorld(FAKE_START);
    const { b: first, tendy } = await midTurn(fake);
    await named(first, tendy);
    const record = recordOf(first, tendy);
    await first.stop();
    await putBackResting(fake, record, tendy);
    const again = await bench(fake);
    const before = [again.roster.state(tendy).kind, again.roster.cut().length];
    const cut = again.roster.cut().map((one) => [one.tendy, one.since]);
    const state = again.roster.state(tendy).kind;
    again.program.play([{ kind: "say", text: "carrying on" }]);
    const revived = await again.roster.revive(tendy);
    await rested(again, tendy);
    const told = texts(again);
    await again.stop();
    expect([before, cut, state, revived, told, again.roster.cut()]).toEqual([
      ["stoppedByDaemon", 1],
      [[tendy, new Date(FAKE_START).toISOString()]],
      "stoppedByDaemon",
      { kind: "revived" },
      [CONTINUED],
      [],
    ]);
  });

  test("a turn the program began by itself, with no words or letter opening it, is cut when the record is put back from before it", async () => {
    const fake = fakeWorld(FAKE_START);
    const first = await bench(fake);
    const tendy = await unbriefedUnder(first, first.roster.root()!);
    first.program.play([
      { kind: "say", text: "on it" },
      { kind: "tell", event: { kind: "turn-ended" } },
      { kind: "pause" },
      { kind: "tell", event: { kind: "turn-started" } },
      { kind: "say", text: "and one more of my own" },
      { kind: "agent", name: "helper" },
    ]);
    await first.roster.say(
      {
        tendy,
        words: "build the shelf",
        id: sayOf("build the shelf"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await until(() => first.roster.state(tendy).kind === "idle");
    const record = recordOf(first, tendy);
    fake.clock.advance(60_000);
    first.program.carryOn();
    await until(() => first.roster.state(tendy).kind === "working");
    await first.stop();
    const writer = await stateWriter(fake.world);
    await writer.commit(
      () =>
        new Map<never, Json>([
          [partKey(["roster", "tendies", tendy]) as never, record],
        ]),
    );
    await writer.close();
    const again = await bench(fake);
    const seen = [
      again.roster.state(tendy).kind,
      again.roster.cut().map((one) => one.tendy),
    ];
    await again.stop();
    expect(seen).toEqual(["stoppedByDaemon", [tendy]]);
  });

  test("a record put back from before a turn the person stopped is left alone and hears nothing", async () => {
    const fake = fakeWorld(FAKE_START);
    const { b: first, tendy } = await midTurnOf(fake, OPEN, STILL_RUNNING);
    first.program.refuseStop("the program is mid-call");
    await first.roster.stop(tendy, PERSON);
    await until(() => edgeOf(first, tendy) === "stopped");
    await rested(first, tendy);
    const record = recordOf(first, tendy);
    await first.stop();
    await putBackResting(fake, record, tendy);
    const again = await bench(fake);
    const seen = [
      again.roster.cut(),
      again.roster.state(tendy).kind,
      again.program.launches().length,
      texts(again),
    ];
    await again.stop();
    expect(seen).toEqual([[], "idle", 0, []]);
  });

  test("a Tendy left cut and not revived is offered Continue, and the press launches it and tells it once to continue", async () => {
    const fake = fakeWorld(FAKE_START);
    const { b: first, tendy } = await midTurn(fake);
    await named(first, tendy);
    const record = recordOf(first, tendy);
    await first.stop();
    await putBackResting(fake, record, tendy);
    const again = await bench(fake);
    const state = again.roster.state(tendy).kind;
    again.program.play([{ kind: "say", text: "carrying on" }]);
    const carried = await again.roster.carryOn(tendy, PERSON);
    await rested(again, tendy);
    const seen = [
      state,
      kindOf(carried),
      again.program.launches().length,
      texts(again),
    ];
    await again.stop();
    expect(seen).toEqual(["stoppedByDaemon", "done", 1, [CONTINUED]]);
  });

  test("a turn that ended is not cut", async () => {
    const fake = fakeWorld(FAKE_START);
    const first = await bench(fake);
    const tendy = await unbriefedUnder(first, first.roster.root()!);
    first.program.play([{ kind: "say", text: "on it" }]);
    await first.roster.say(
      {
        tendy,
        words: "build the shelf",
        id: sayOf("build the shelf"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await rested(first, tendy);
    await until(() => edgeOf(first, tendy) === "ended");
    await first.stop();
    const again = await bench(fake);
    const seen = [again.roster.cut(), again.roster.state(tendy).kind];
    await again.stop();
    expect(seen).toEqual([[], "idle"]);
  });

  const sweptMidTurn = async (
    fake: FakeWorld,
    setup: Setup,
  ): Promise<{
    readonly tendy: TendyId;
    readonly name: string;
    readonly at: string;
  }> => {
    const first = await bench(fake, setup);
    choose(setup, first.roster.root()!, REMOTE);
    const tendy = await unbriefedUnder(first, first.roster.root()!);
    const at = String(recordOf(first, tendy).worktree);
    choose(setup, tendy, REMOTE);
    first.program.play(HELPER_HELD);
    await first.roster.say(
      {
        tendy,
        words: "build the shelf",
        id: sayOf("build the shelf"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await working(first.roster, tendy);
    await until(() => edgeOf(first, tendy) === "opened");
    const name = nameIn(first, tendy);
    await first.stop();
    await first.trees.sweep(() => "ended", null);
    return { tendy, name, at };
  };

  test("a cut Tendy whose worktree was swept away is checked out again where it was, launched and told once to continue", async () => {
    const fake = fakeWorld(FAKE_START);
    const setup: Setup = { ...worktreeSetup(), launches: "where-held" };
    const { tendy, at } = await sweptMidTurn(fake, setup);
    const again = await bench(fake, setup);
    const gone = await heldOwners(again);
    again.program.play([{ kind: "say", text: "carrying on" }]);
    const revived = await again.roster.revive(tendy);
    await until(() => again.roster.state(tendy).kind === "idle");
    const seen = [
      gone,
      revived,
      await heldOwners(again),
      recordOf(again, tendy).worktree,
      again.program.launches().map((plan) => plan.cwd),
      texts(again),
    ];
    await again.stop();
    expect(seen).toEqual([
      [],
      { kind: "revived" },
      [tendy],
      at,
      [at],
      [CONTINUED],
    ]);
  });

  test("a cut Tendy whose worktree folder was removed by hand while still listed is checked out again where it was, launched and told once to continue", async () => {
    const fake = fakeWorld(FAKE_START);
    const setup: Setup = { ...worktreeSetup(), launches: "where-held" };
    const first = await bench(fake, setup);
    choose(setup, first.roster.root()!, REMOTE);
    const tendy = await unbriefedUnder(first, first.roster.root()!);
    const at = String(recordOf(first, tendy).worktree);
    choose(setup, tendy, REMOTE);
    first.program.play(HELPER_HELD);
    await first.roster.say(
      {
        tendy,
        words: "build the shelf",
        id: sayOf("build the shelf"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await until(() => edgeOf(first, tendy) === "opened");
    await first.stop();
    await fake.world.files.remove(at);
    const again = await bench(fake, setup);
    again.program.play([{ kind: "say", text: "carrying on" }]);
    const revived = await again.roster.revive(tendy);
    await until(() => again.roster.state(tendy).kind === "idle");
    const seen = [
      revived,
      await heldOwners(again),
      (await fake.world.files.kind(at)).kind,
      again.program.launches().map((plan) => plan.cwd),
      texts(again),
    ];
    await again.stop();
    expect(seen).toEqual([
      { kind: "revived" },
      [tendy],
      "folder",
      [at],
      [CONTINUED],
    ]);
  });

  test("a cut Tendy whose worktree was swept away and cannot be checked out again is refused, stays cut and launches nothing", async () => {
    const fake = fakeWorld(FAKE_START);
    const setup: Setup = { ...worktreeSetup(), launches: "where-held" };
    const { tendy } = await sweptMidTurn(fake, setup);
    const again = await bench(fake, { ...setup, repo: fakeRepo() });
    const revived = await again.roster.revive(tendy);
    const seen = [
      revived.kind,
      again.roster.state(tendy).kind,
      again.program.launches().length,
    ];
    await again.stop();
    expect(seen).toEqual(["refused", "stoppedByDaemon", 0]);
  });

  const branchGone = async (
    served: (repo: FakeRepo, tendy: TendyId) => void,
  ): Promise<readonly unknown[]> => {
    const fake = fakeWorld(FAKE_START);
    const setup: Setup = { ...worktreeSetup(), launches: "where-held" };
    const { tendy } = await sweptMidTurn(fake, setup);
    const fresh = fakeRepo();
    fresh.serve(REMOTE);
    served(fresh, tendy);
    const again = await bench(fake, { ...setup, repo: fresh });
    const revived = await again.roster.revive(tendy);
    const seen = [
      revived.kind === "refused" &&
        revived.why.includes(
          faultWords({ kind: "no-branch", branch: branchOf(tendy) }),
        ),
      await heldOwners(again),
      again.program.launches().length,
      again.roster.state(tendy).kind,
    ];
    await again.stop();
    return seen;
  };

  test("a cut Tendy whose worktree folder and branch are both gone is not given a fresh branch of that name: nothing is checked out and the refusal says the branch is gone from this machine's clone", async () => {
    expect(await branchGone(() => {})).toEqual([
      true,
      [],
      0,
      "stoppedByDaemon",
    ]);
  });

  test("a cut Tendy whose worktree folder is gone and whose branch only the remote still has is not checked out from the remote's copy", async () => {
    expect(
      await branchGone((repo, tendy) => repo.advance(REMOTE, branchOf(tendy))),
    ).toEqual([true, [], 0, "stoppedByDaemon"]);
  });

  test("a cut Tendy whose launch is refused while its worktree is still held is not checked out again", async () => {
    const fake = fakeWorld(FAKE_START);
    const setup = worktreeSetup();
    const first = await bench(fake, setup);
    choose(setup, first.roster.root()!, REMOTE);
    const tendy = await unbriefedUnder(first, first.roster.root()!);
    first.program.play(HELPER_HELD);
    await first.roster.say(
      {
        tendy,
        words: "build the shelf",
        id: sayOf("build the shelf"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await until(() => edgeOf(first, tendy) === "opened");
    await first.stop();
    let ensures = 0;
    const counted: FakeRepo = {
      ...setup.repo,
      ensure: (remote, need, signal) => {
        ensures += 1;
        return setup.repo.ensure(remote, need, signal);
      },
    };
    const again = await bench(fake, {
      ...setup,
      repo: counted,
      launches: "none",
    });
    const held = await heldOwners(again);
    const revived = await again.roster.revive(tendy);
    await again.stop();
    expect([held, revived.kind, ensures]).toEqual([[tendy], "refused", 0]);
  });

  const readingSetup = (): Setup => ({
    ...worktreeSetup(),
    registry: changed(REGISTRY, BUILDER, (role) => ({
      ...role,
      worksIn: { kind: "reading" },
      programTools: "all",
      palette: "role-1",
      offeredFirst: false,
    })),
    launches: "where-held",
  });

  test("a cut Tendy whose reading folder was swept away has it made again the way its first launch made it, is launched there and told once to continue", async () => {
    const fake = fakeWorld(FAKE_START);
    const setup = readingSetup();
    const { tendy, at } = await sweptMidTurn(fake, setup);
    const gone = [
      setup.repo.reading(at),
      (await fake.world.files.kind(at)).kind,
    ];
    const again = await bench(fake, setup);
    again.program.play([{ kind: "say", text: "carrying on" }]);
    const revived = await again.roster.revive(tendy);
    await until(() => again.roster.state(tendy).kind === "idle");
    const seen = [
      gone,
      revived,
      setup.repo.reading(at)?.changed,
      recordOf(again, tendy).worktree,
      again.program.launches().map((plan) => plan.cwd),
      texts(again),
    ];
    await again.stop();
    expect(seen).toEqual([
      [null, "missing"],
      { kind: "revived" },
      false,
      at,
      [at],
      [CONTINUED],
    ]);
  });

  test("a cut Tendy whose reading folder was swept away and cannot be made again is refused, stays cut and launches nothing", async () => {
    const fake = fakeWorld(FAKE_START);
    const setup = readingSetup();
    const { tendy } = await sweptMidTurn(fake, setup);
    const again = await bench(fake, {
      ...setup,
      repo: fakeRepo(),
      folders: "refused",
    });
    const revived = await again.roster.revive(tendy);
    const seen = [
      revived.kind,
      again.roster.state(tendy).kind,
      again.program.launches().length,
    ];
    await again.stop();
    expect(seen).toEqual(["refused", "stoppedByDaemon", 0]);
  });

  test("a Tendy of another machine cut mid-turn is cut only on its own machine", async () => {
    const fake = fakeWorld(FAKE_START);
    const loft = "the loft" as MachineId;
    const first = await bench(fake, { ...OPEN, machine: loft });
    const tendy = startedTendy(
      await first.roster.start(
        {
          name: null,
          role: BUILDER,
          parent: first.roster.root()!,
          brief: "",
          machine: loft,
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
    );
    first.program.play(HELPER_HELD);
    await first.roster.say(
      {
        tendy,
        words: "build the shelf",
        id: sayOf("build the shelf"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await until(() => edgeOf(first, tendy) === "opened");
    await first.stop();
    const here = await bench(fake);
    const seen = here.roster.cut().map((one) => one.tendy);
    await here.stop();
    const there = await bench(fake, { ...OPEN, machine: loft });
    const cut = there.roster.cut().map((one) => one.tendy);
    await there.stop();
    expect([seen, cut]).toEqual([[], [tendy]]);
  });
});

describe("a start with fifty resting Tendies", () => {
  const until = async (holds: () => boolean): Promise<void> => {
    for (let tries = 0; tries < 500 && !holds(); tries += 1) await settle();
  };

  const fiftyResting = async (fake: FakeWorld): Promise<readonly TendyId[]> => {
    const first = await bench(fake);
    const tendies: TendyId[] = [];
    for (let n = 0; n < 50; n += 1) {
      const tendy = await unbriefedUnder(first, first.roster.root()!);
      fake.clock.advance(1_000);
      first.program.play([{ kind: "say", text: "done" }]);
      await first.roster.say(
        {
          tendy,
          words: `build shelf ${n}`,
          id: sayOf(`build shelf ${n}`),
          goes: "now",
          files: [],
          pointed: [],
        },
        [],
        "here",
      );
      await rested(first, tendy);
      await until(() => first.talks.edge(tendy)?.edge === "ended");
      tendies.push(tendy);
    }
    await first.stop();
    return tendies;
  };

  const rowsAt = (tendy: TendyId): string =>
    `/under/conversations/${tendy}/rows.ndjson`;

  const countedStart = async (
    fake: FakeWorld,
    tendies: readonly TendyId[],
  ): Promise<
    readonly [readonly unknown[], readonly TendyId[], number, readonly string[]]
  > => {
    const reads: string[] = [];
    const appends: string[] = [];
    const files = fake.world.files;
    const counted: FakeWorld = {
      ...fake,
      world: {
        ...fake.world,
        files: {
          ...files,
          readRange: (path, offset, length) => {
            reads.push(path);
            return files.readRange(path, offset, length);
          },
          appendPrivate: (path, bytes) => {
            appends.push(path);
            return files.appendPrivate(path, bytes);
          },
        },
      },
    };
    const again = await bench(counted);
    const seen = [
      again.roster.cut(),
      tendies.filter((tendy) => again.talks.edge(tendy)?.edge !== "ended"),
      reads.filter((path) => path.endsWith("rows.ndjson")).length,
      appends.filter((path) => path.endsWith("rows.ndjson")),
    ] as const;
    await again.stop();
    return seen;
  };

  const olderBuilt = async (fake: FakeWorld, tendy: TendyId): Promise<void> => {
    const kept = new TextDecoder()
      .decode(await fake.world.files.read(rowsAt(tendy)))
      .split("\n")
      .filter((line) => !line.includes('"kind":"turn"'));
    const long = rowLine(new Date(FAKE_START).toISOString(), {
      kind: "agent",
      words: "shelf ".repeat(TAIL_BYTES),
      ended: { kind: "whole" },
    });
    await fake.world.files.writePrivate(
      rowsAt(tendy),
      new TextEncoder().encode(long + kept.join("\n")),
    );
  };

  test("cuts none, writes no conversation and reads each conversation once from its end", async () => {
    const fake = fakeWorld(FAKE_START);
    const tendies = await fiftyResting(fake);
    expect(await countedStart(fake, tendies)).toEqual([[], [], 50, []]);
  });

  test("marks each conversation an older build left without edges as ended once, so the next start reads each once from its end", async () => {
    const fake = fakeWorld(FAKE_START);
    const tendies = await fiftyResting(fake);
    const older = tendies.slice(0, 25);
    for (const tendy of older) await olderBuilt(fake, tendy);
    const [cutFirst, unendedFirst, , marked] = await countedStart(
      fake,
      tendies,
    );
    const next = await countedStart(fake, tendies);
    expect([cutFirst, unendedFirst, [...marked].sort(), next]).toEqual([
      [],
      [],
      older.map(rowsAt).sort(),
      [[], [], 50, []],
    ]);
  });
});

describe("an interrupted turn, offered and carried on", () => {
  const CONTINUED = "Continue the interrupted work.";
  const until = async (holds: () => boolean): Promise<void> => {
    for (let tries = 0; tries < 500 && !holds(); tries += 1) await settle();
  };
  const interruptedIn = (b: Bench, tendy: TendyId): boolean | null => {
    const hosted = b.roster.hosting(tendy);
    return hosted.kind === "hosting" ? hosted.hosting.continues : null;
  };
  const texts = (b: Bench): readonly string[] =>
    b.program.deliveries().map((one) => one.text);
  const words = (b: Bench, tendy: TendyId, said: string): Promise<Answer> =>
    b.roster.say(
      {
        tendy,
        words: said,
        id: sayOf(said),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );

  const stoppedMidTurn = async (
    fake: FakeWorld,
  ): Promise<{ readonly b: Bench; readonly tendy: TendyId }> => {
    const b = await bench(fake);
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    await rested(b, tendy);
    const turns = turnsIn(b, tendy);
    b.program.play([{ kind: "say", text: "on it" }, { kind: "pause" }]);
    await words(b, tendy, "build the shelf");
    await working(b.roster, tendy);
    await b.roster.stop(tendy, PERSON);
    await until(
      () =>
        interruptedIn(b, tendy) === true &&
        b.roster.state(tendy).kind === "idle" &&
        turnsIn(b, tendy) === turns + 1,
    );
    return { b, tendy };
  };

  test("is offered once a person's Stop of a running turn has settled, and still after a restart of the daemon", async () => {
    const fake = fakeWorld(FAKE_START);
    const { b, tendy } = await stoppedMidTurn(fake);
    const offered = interruptedIn(b, tendy);
    await b.stop();
    const again = await bench(fake);
    const afterRestart = interruptedIn(again, tendy);
    await again.stop();
    expect([offered, afterRestart]).toEqual([true, true]);
  });

  test("is offered when the program ends while its turn runs", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    await rested(b, tendy);
    b.program.play([
      { kind: "say", text: "on it" },
      { kind: "exit", code: 1 },
    ]);
    await words(b, tendy, "build the shelf");
    await until(() => interruptedIn(b, tendy) === true);
    const offered = interruptedIn(b, tendy);
    await b.stop();
    expect(offered).toBe(true);
  });

  test("is not offered after a Stop with no turn running, nor once a turn has begun", async () => {
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake);
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    await rested(b, tendy);
    await b.roster.stop(tendy, PERSON);
    await settle();
    const noTurn = interruptedIn(b, tendy);
    await b.stop();
    const { b: other, tendy: stopped } = await stoppedMidTurn(
      fakeWorld(FAKE_START),
    );
    other.program.play([
      { kind: "say", text: "on the newer words" },
      { kind: "pause" },
    ]);
    await words(other, stopped, "the honey first");
    await working(other.roster, stopped);
    await until(() => interruptedIn(other, stopped) === false);
    const begun = interruptedIn(other, stopped);
    await other.stop();
    expect([noTurn, begun]).toEqual([false, false]);
  });

  test("tendies.continue hands the program Tend's words, then lets go of what the Stop held, in that order; the turn it starts counts once", async () => {
    const { b, tendy } = await stoppedMidTurn(fakeWorld(FAKE_START));
    const before = turnsIn(b, tendy);
    const held = await b.talks.of(tendy)!.deliver({
      by: { kind: "tendy", tendy: b.roster.root()! },
      words: "the jars are in",
      kind: "mail",
      id: null,
      goes: "now",
      files: [],
      pointed: [],
      letter: null,
      pressed: null,
      from: "here",
      seen: null,
    });
    b.program.play([{ kind: "say", text: "carrying on" }]);
    const carried = await b.roster.carryOn(tendy, PERSON);
    b.program.play([{ kind: "say", text: "read it" }]);
    await until(
      () =>
        texts(b).length === 3 &&
        b.roster.state(tendy).kind === "idle" &&
        turnsIn(b, tendy) === before + 2,
    );
    const rows = await b.rows(tendy);
    const seen = [
      held.kind,
      carried,
      texts(b),
      interruptedIn(b, tendy),
      turnsIn(b, tendy) - before,
    ];
    await b.stop();
    expect(seen).toEqual([
      "held",
      { kind: "done", done: { continued: tendy } as never },
      ["build the shelf", CONTINUED, "the jars are in"],
      false,
      2,
    ]);
    expect(
      rows
        .filter((row) => (row as { kind: string }).kind === "mail")
        .map((row) => (row as { words: string }).words),
    ).toEqual([CONTINUED, "the jars are in"]);
  });

  test("tendies.continue wakes a Tendy whose program ended mid-turn, on its own conversation, and hands it the words", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    await rested(b, tendy);
    b.program.play([
      { kind: "say", text: "on it" },
      { kind: "exit", code: 1 },
    ]);
    await words(b, tendy, "build the shelf");
    await until(
      () => interruptedIn(b, tendy) === true && b.ran.live(tendy) === null,
    );
    b.program.play([{ kind: "say", text: "carrying on" }]);
    const carried = await b.roster.carryOn(tendy, PERSON);
    await until(
      () => texts(b).length === 2 && b.roster.state(tendy).kind === "idle",
    );
    const seen = [
      carried.kind,
      b.program.launches().length,
      b.program.launches().at(-1)?.resume?.kind ?? null,
      texts(b),
    ];
    await b.stop();
    expect(seen).toEqual([
      "done",
      2,
      "continue",
      ["build the shelf", CONTINUED],
    ]);
  });

  test("is refused from a Tendy's hand, when nothing was interrupted, while an ask is open and while a turn runs, and nothing is sent", async () => {
    const { b, tendy } = await stoppedMidTurn(fakeWorld(FAKE_START));
    const fresh = await unbriefedUnder(b, b.roster.root()!);
    await rested(b, fresh);
    const byTendy = await b.roster.carryOn(tendy, {
      kind: "tendy",
      tendy: b.roster.root()!,
    });
    const nothing = await b.roster.carryOn(fresh, PERSON);
    b.waits.set(tendy, {
      ask: CallId.spelled("ask-1"),
      since: new Date(FAKE_START).toISOString(),
      program: false,
    });
    const asked = await b.roster.carryOn(tendy, PERSON);
    b.waits.delete(tendy);
    b.program.play([{ kind: "say", text: "on it" }, { kind: "pause" }]);
    await b.talks.of(tendy)!.carryOn(CONTINUED);
    await working(b.roster, tendy);
    const running = await b.roster.carryOn(tendy, PERSON);
    const sent = texts(b);
    await b.stop();
    expect(
      [byTendy, nothing, asked, running].map((one) =>
        one.kind === "refused" ? [one.refusal.kind.kind, one.refusal.why] : one,
      ),
    ).toEqual([
      ["denied", "Only the person carries a Tendy's interrupted turn on."],
      [
        "invalid",
        `No turn of ${nameIn(b, fresh)} was interrupted, so there is nothing to continue.`,
      ],
      [
        "invalid",
        "Answer what is asked of you before carrying the interrupted turn on.",
      ],
      [
        "invalid",
        "Wait for the conversation to settle before carrying its interrupted turn on.",
      ],
    ]);
    expect(sent).toEqual(["build the shelf", CONTINUED]);
  });

  test("a start over clears it", async () => {
    const { b, tendy } = await stoppedMidTurn(fakeWorld(FAKE_START));
    await b.roster.startOver(tendy, PERSON);
    const over = interruptedIn(b, tendy);
    await b.stop();
    expect(over).toBe(false);
  });
});

describe("the person's words to a Tendy the daemon stopped mid-turn", () => {
  const CONTINUED = "Continue the interrupted work.";
  const until = async (holds: () => boolean): Promise<void> => {
    for (let tries = 0; tries < 500 && !holds(); tries += 1) await settle();
  };
  const texts = (b: Bench): readonly string[] =>
    b.program.deliveries().map((one) => one.text);

  const cutOff = async (fake: FakeWorld): Promise<TendyId> => {
    const first = await bench(fake);
    const tendy = await unbriefedUnder(first, first.roster.root()!);
    first.program.play([
      { kind: "say", text: "on it" },
      { kind: "agent", name: "helper" },
    ]);
    await first.roster.say(
      {
        tendy,
        words: "build the shelf",
        id: sayOf("build the shelf"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await working(first.roster, tendy);
    await until(
      () =>
        (recordOf(first, tendy).turn as { kind: string } | null)?.kind ===
        "running",
    );
    await first.stop();
    return tendy;
  };

  test("words that reach it while the revive is still launching are heard first, and the continue words are never sent after them", async () => {
    const fake = fakeWorld(FAKE_START);
    const tendy = await cutOff(fake);
    const again = await bench(fake);
    const state = again.roster.state(tendy).kind;
    again.program.play([{ kind: "say", text: "on the newer words" }]);
    const reviving = again.roster.revive(tendy);
    const said = again.roster.say(
      {
        tendy,
        words: "the honey first",
        id: sayOf("the honey first"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await Promise.all([reviving, said]);
    await until(
      () =>
        texts(again).length > 0 && again.roster.state(tendy).kind === "idle",
    );
    for (let tries = 0; tries < 20; tries += 1) await settle();
    const seen = [state, texts(again)];
    await again.stop();
    expect(seen).toEqual(["stoppedByDaemon", ["the honey first"]]);
  });

  test("words that wake it after a revive was refused are heard alone, and the continue words are not sent after them", async () => {
    const fake = fakeWorld(FAKE_START);
    const tendy = await cutOff(fake);
    let registry = changed(REGISTRY, BUILDER, () => null);
    const again = await bench(fake, {
      ...OPEN,
      get registry() {
        return registry;
      },
    });
    const revived = await again.roster.revive(tendy);
    registry = REGISTRY;
    again.program.play([{ kind: "say", text: "on the newer words" }]);
    await again.roster.say(
      {
        tendy,
        words: "the honey first",
        id: sayOf("the honey first"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await until(
      () =>
        texts(again).length > 0 && again.roster.state(tendy).kind === "idle",
    );
    for (let tries = 0; tries < 20; tries += 1) await settle();
    const seen = [revived.kind, texts(again)];
    await again.stop();
    expect(seen).toEqual(["refused", ["the honey first"]]);
    expect(texts(again)).not.toContain(CONTINUED);
  });
});

describe("a Tendy's widgets, served with its hosting", () => {
  test("hosting serves the widgets its program printed, in the order they came, and none for a Tendy that printed none", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    await rested(b, tendy);
    b.program.play([
      {
        kind: "tell",
        event: {
          kind: "widget",
          key: "plan",
          placement: "above",
          lines: ["Plan (2 steps)", "✓ done read"],
        },
      },
      {
        kind: "tell",
        event: {
          kind: "widget",
          key: "clock",
          placement: "below",
          lines: ["09:12 tick"],
        },
      },
      { kind: "say", text: "on it" },
    ]);
    await b.roster.say(
      {
        tendy,
        words: "go",
        id: sayOf("go"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await rested(b, tendy);
    const hosted = b.roster.hosting(tendy);
    const home = b.roster.hosting(b.roster.root()!);
    await b.stop();
    expect(hosted.kind === "hosting" && hosted.hosting.widgets).toEqual([
      {
        key: "plan",
        placement: "above",
        lines: ["Plan (2 steps)", "✓ done read"],
      },
      { key: "clock", placement: "below", lines: ["09:12 tick"] },
    ]);
    expect(home.kind === "hosting" && home.hosting.widgets).toEqual([]);
  });
});

describe("the turns a Tendy has ended", () => {
  const COMPACTS: Setup = { ...OPEN, can: { ...STEERS, compact: true } };
  const until = async (holds: () => boolean): Promise<void> => {
    for (let tries = 0; tries < 500 && !holds(); tries += 1) await settle();
  };
  const counted = async (
    b: Bench,
    tendy: TendyId,
    turns: number,
  ): Promise<number> => {
    await until(
      () => turnsIn(b, tendy) >= turns && b.roster.state(tendy).kind === "idle",
    );
    for (let tries = 0; tries < 5; tries += 1) await settle();
    return turnsIn(b, tendy);
  };
  const words = (b: Bench, tendy: TendyId, said: string): Promise<Answer> =>
    b.roster.say(
      {
        tendy,
        words: said,
        id: sayOf(said),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );

  test("none at its start; a turn the person's words start, one a letter starts, one Tend's wake starts and one the program begins by itself each count once, on the roster entry and the line", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    await rested(b, tendy);
    const atStart = turnsIn(b, tendy);
    b.program.play([{ kind: "say", text: "on it" }]);
    await words(b, tendy, "build the shelf");
    const byWords = await counted(b, tendy, 1);
    await b.talks.of(tendy)!.deliver({
      by: { kind: "tendy", tendy: b.roster.root()! },
      words: "a letter",
      kind: "mail",
      id: null,
      goes: "now",
      files: [],
      pointed: [],
      letter: null,
      pressed: null,
      from: "here",
      seen: null,
    });
    const byMail = await counted(b, tendy, 2);
    await b.talks.of(tendy)!.deliver({
      by: { kind: "tend" },
      words: "look again",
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
    const byWake = await counted(b, tendy, 3);
    b.program.play([
      { kind: "say", text: "done" },
      { kind: "tell", event: { kind: "turn-ended" } },
      { kind: "tell", event: { kind: "turn-started" } },
      { kind: "say", text: "and one more of my own" },
    ]);
    await words(b, tendy, "and the jars");
    const byItself = await counted(b, tendy, 5);
    const line = b.roster.lines().find((one) => one.id === tendy)?.turns;
    await b.stop();
    expect([atStart, byWords, byMail, byWake, byItself, line]).toEqual([
      0, 1, 2, 3, 5, 5,
    ]);
  });

  test("a Stop of a running turn counts it once, and a Stop with no turn running counts none", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    await rested(b, tendy);
    b.program.play([{ kind: "say", text: "on it" }, { kind: "pause" }]);
    await words(b, tendy, "build the shelf");
    await working(b.roster, tendy);
    await b.roster.stop(tendy, PERSON);
    const stopped = await counted(b, tendy, 1);
    await b.roster.stop(tendy, PERSON);
    const again = await counted(b, tendy, 1);
    await b.stop();
    expect([stopped, again]).toEqual([1, 1]);
  });

  test("a program that dies mid-turn ends the turn, counted once", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    await rested(b, tendy);
    b.program.play([
      { kind: "say", text: "on it" },
      { kind: "exit", code: 1 },
    ]);
    await words(b, tendy, "build the shelf");
    const died = await counted(b, tendy, 1);
    await b.stop();
    expect(died).toBe(1);
  });

  test("a compaction the person asks for counts none", async () => {
    const b = await bench(fakeWorld(FAKE_START), COMPACTS);
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    await rested(b, tendy);
    expect(kindOf(await b.roster.compact(tendy, PERSON))).toBe("done");
    await settle();
    b.program.carryOn();
    await rested(b, tendy);
    const compacted = await counted(b, tendy, 0);
    await b.stop();
    expect([b.program.compactions(), compacted]).toEqual([1, 0]);
  });

  test("a compaction the program runs inside a turn of its own counts none, and the next turn of work counts", async () => {
    const b = await bench(fakeWorld(FAKE_START), {
      ...COMPACTS,
      compactsInATurn: true,
    });
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    await rested(b, tendy);
    expect(kindOf(await b.roster.compact(tendy, PERSON))).toBe("done");
    await rested(b, tendy);
    const compacted = await counted(b, tendy, 0);
    b.program.play([{ kind: "say", text: "on it" }]);
    await words(b, tendy, "build the shelf");
    const worked = await counted(b, tendy, 1);
    await b.stop();
    expect([compacted, worked]).toEqual([0, 1]);
  });

  test("the count is kept through a start over, a change of role, an end and restore and a restart of the daemon, and the next turn adds to it", async () => {
    const fake = fakeWorld(FAKE_START);
    const first = await bench(fake);
    const tendy = await unbriefedUnder(first, first.roster.root()!);
    await rested(first, tendy);
    first.program.play([{ kind: "say", text: "on it" }]);
    await words(first, tendy, "build the shelf");
    const once = await counted(first, tendy, 1);
    await conversed(first, tendy);
    expect(kindOf(await first.roster.startOver(tendy, PERSON))).toBe("done");
    const overAgain = turnsIn(first, tendy);
    expect(
      kindOf(
        await first.roster.takeRole({ tendy, role: FIXER }, PERSON, CALLER),
      ),
    ).toBe("done");
    const newRole = turnsIn(first, tendy);
    expect(kindOf(await first.roster.end(tendy, PERSON, "done with it"))).toBe(
      "done",
    );
    const ended = recordOf(first, tendy).turns;
    expect(kindOf(await first.roster.restore(tendy, PERSON))).toBe("done");
    const restored = turnsIn(first, tendy);
    await first.stop();
    const b = await bench(fake);
    const restarted = turnsIn(b, tendy);
    b.program.play([{ kind: "say", text: "on it" }]);
    await words(b, tendy, "and the jars");
    const next = await counted(b, tendy, 2);
    await b.stop();
    expect([
      once,
      overAgain,
      newRole,
      ended,
      restored,
      restarted,
      next,
    ]).toEqual([1, 1, 1, 1, 1, 1, 2]);
  });
});

describe("a Tendy under one on another machine", () => {
  const DEVBOX = "devbox" as MachineId;
  const SORREL: RosterEntry = {
    id: TendyId.spelled("t-far"),
    name: "Sorrel",
    role: BUILDER,
    parent: TendyId.spelled("t-far-home"),
    machine: DEVBOX,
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
  };
  const FAR_BRIEF = "stock the devbox shelf";
  const ON_HOME: RosterEntry = {
    id: TendyId.spelled("t-on-home"),
    name: "home",
    role: GARDENER,
    parent: null,
    machine: "local" as MachineId,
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
  };
  const onDevbox = (setup: Setup): Setup => ({
    ...setup,
    machine: DEVBOX,
    elsewhere: [ON_HOME],
  });
  const startHere = (b: Bench, parent: TendyId, by: Hand) =>
    b.roster.start(
      {
        name: null,
        role: BUILDER,
        parent,
        brief: FAR_BRIEF,
        machine: DEVBOX,
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      },
      by,
      null,
    );

  test("finding Home and its machine follows the listing without building a far roster", async () => {
    const elsewhere = [SORREL, ON_HOME];
    const b = await rootless(fakeWorld(FAKE_START), {
      ...OPEN,
      machine: DEVBOX,
      elsewhere,
    });
    const reads = b.farRosters();
    const home = () => [b.roster.root(), b.roster.homeOn()];
    expect(home()).toEqual([ON_HOME.id, ON_HOME.machine]);
    elsewhere.pop();
    expect(home()).toEqual([null, null]);
    elsewhere.push({ ...ON_HOME, machine: "loft" as MachineId });
    expect(home()).toEqual([ON_HOME.id, "loft"]);
    expect(b.farRosters()).toBe(reads);
    await b.stop();
  });

  test("a supervisor's helper is started here under a Tendy on another machine, standing in its garden and helping its supervisor", async () => {
    const b = await bench(fakeWorld(FAKE_START), {
      ...OPEN,
      registry: helpedBySafety(REGISTRY),
      elsewhere: [SORREL],
    });
    const helper = await helperOf(b, SORREL.id);
    const entry = b.roster.roster().entries.find((one) => one.id === helper)!;
    await b.stop();
    expect([
      entry.parent,
      entry.machine,
      entry.helping,
      b.ran.all().map((run) => run.tendy),
    ]).toEqual([SORREL.id, "local" as MachineId, SAFETY, [helper]]);
  });

  test("under a Tendy on another machine, the person starts one here, and a Tendy that does not stand under it is refused in words naming it and its machine, launching nothing", async () => {
    const b = await bench(fakeWorld(FAKE_START), {
      ...OPEN,
      elsewhere: [SORREL],
    });
    const lead = await builderUnder(b, b.roster.root()!);
    const byPerson = startedTendy(
      await b.roster.start(
        {
          name: null,
          role: BUILDER,
          parent: SORREL.id,
          brief: "",
          machine: "local",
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
    );
    const byTendy = await b.roster.start(
      {
        name: null,
        role: BUILDER,
        parent: SORREL.id,
        brief: "",
        machine: "local",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      },
      { kind: "tendy", tendy: lead },
      null,
    );
    const words =
      "Sorrel runs on devbox, so a Tendy under it starts on devbox: on local only a Tendy that stands under it starts one beside itself, or a supervisor's helper starts";
    expect([
      refusalOf(byTendy),
      b.ran.all().map((run) => run.tendy),
      b.roster.lines().map((one) => [one.id, one.parent]),
    ]).toEqual([
      ["denied", words],
      [lead, byPerson],
      [
        [b.roster.root()!, null],
        [lead, b.roster.root()!],
        [byPerson, SORREL.id],
      ],
    ]);
    await b.stop();
  });

  test("under a Tendy this daemon does not list but one of its own stands under, that one starts another beside itself and a supervisor's helper starts beside it; the person is refused as under a Tendy no machine lists, and a Tendy that stands elsewhere in words naming the machine", async () => {
    const setup = onDevbox({ ...OPEN, registry: helpedBySafety(REGISTRY) });
    const b = await bench(fakeWorld(FAKE_START), setup);
    const farRoot = TendyId.spelled("t-on-home");
    const lead = startedTendy(await startHere(b, farRoot, PERSON));
    (setup.elsewhere as RosterEntry[]).splice(0);
    const inside = startedTendy(
      await b.roster.start(
        {
          name: null,
          role: BUILDER,
          parent: lead,
          brief: "",
          machine: DEVBOX,
          route: null,
          works: { kind: "garden" },
          once: null,
          reads: { kind: "tip" },
          tells: "nobody",
          reach: "all",
        },
        { kind: "tendy", tendy: lead },
        null,
      ),
    );
    const helper = startedTendy(
      await b.roster.start(
        {
          name: null,
          role: REVIEWER,
          parent: farRoot,
          brief: "review it",
          machine: DEVBOX,
          route: null,
          works: { kind: "garden" },
          once: null,
          reads: { kind: "tip" },
          tells: "nobody",
          reach: "all",
        },
        { kind: "tend" },
        SAFETY,
      ),
    );
    const beside = startedTendy(
      await b.roster.start(
        {
          name: null,
          role: BUILDER,
          parent: farRoot,
          brief: "",
          machine: DEVBOX,
          route: null,
          works: { kind: "garden" },
          once: null,
          reads: { kind: "tip" },
          tells: "nobody",
          reach: "all",
        },
        { kind: "tendy", tendy: lead },
        null,
      ),
    );
    const refused = [
      await b.roster.start(
        {
          name: null,
          role: BUILDER,
          parent: farRoot,
          brief: "",
          machine: DEVBOX,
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
      await b.roster.start(
        {
          name: null,
          role: BUILDER,
          parent: farRoot,
          brief: "",
          machine: DEVBOX,
          route: null,
          works: { kind: "garden" },
          once: null,
          reads: { kind: "tip" },
          tells: "nobody",
          reach: "all",
        },
        { kind: "tendy", tendy: inside },
        null,
      ),
    ];
    const elsewhere = await b.roster.start(
      {
        name: null,
        role: REVIEWER,
        parent: TendyId.spelled("t-nowhere"),
        brief: "review it",
        machine: DEVBOX,
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      },
      { kind: "tend" },
      SAFETY,
    );
    const entries = b.roster.roster().entries;
    await b.stop();
    const words =
      "t-on-home is hosted on another machine, so a Tendy under it starts there: on devbox only a Tendy that stands under it starts one beside itself, or a supervisor's helper starts";
    expect([
      entries.find((one) => one.id === helper)!.parent,
      entries.find((one) => one.id === helper)!.helping,
      entries.find((one) => one.id === beside)!.parent,
      entries.find((one) => one.id === beside)!.machine,
    ]).toEqual([farRoot, SAFETY, farRoot, DEVBOX]);
    expect([refused.map(refusalOf), kindOf(elsewhere)]).toEqual([
      [
        ["unknown", "no Tendy t-on-home is on the roster"],
        ["denied", words],
      ],
      "unknown",
    ]);
  });

  test("a Tendy that stands under a Tendy the peer lists starts one beside itself here, under that Tendy", async () => {
    const b = await bench(fakeWorld(FAKE_START), {
      ...OPEN,
      elsewhere: [SORREL],
    });
    const lead = startedTendy(
      await b.roster.start(
        {
          name: null,
          role: BUILDER,
          parent: SORREL.id,
          brief: FAR_BRIEF,
          machine: "local",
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
    );
    const beside = startedTendy(
      await b.roster.start(
        {
          name: null,
          role: BUILDER,
          parent: SORREL.id,
          brief: "",
          machine: "local",
          route: null,
          works: { kind: "garden" },
          once: null,
          reads: { kind: "tip" },
          tells: "nobody",
          reach: "all",
        },
        { kind: "tendy", tendy: lead },
        null,
      ),
    );
    const entry = b.roster.roster().entries.find((one) => one.id === beside)!;
    await b.stop();
    expect([entry.parent, entry.machine, entry.helping]).toEqual([
      SORREL.id,
      "local" as MachineId,
      null,
    ]);
  });

  test("the person's start under one of this daemon's own Tendies is checked here: under a live one it starts, under one that ended or a helper it is refused in today's words", async () => {
    const b = await bench(
      fakeWorld(FAKE_START),
      onDevbox({ ...OPEN, registry: helpedBySafety(REGISTRY) }),
    );
    const lead = startedTendy(
      await startHere(b, TendyId.spelled("t-on-home"), PERSON),
    );
    const gone = startedTendy(
      await startHere(b, TendyId.spelled("t-on-home"), PERSON),
    );
    const goneName = nameIn(b, gone);
    await b.roster.end(gone, PERSON, "done with it");
    const helper = startedTendy(
      await b.roster.start(
        {
          name: null,
          role: REVIEWER,
          parent: lead,
          brief: "review it",
          machine: DEVBOX,
          route: null,
          works: { kind: "garden" },
          once: null,
          reads: { kind: "tip" },
          tells: "nobody",
          reach: "all",
        },
        { kind: "tend" },
        SAFETY,
      ),
    );
    const helperName = nameIn(b, helper);
    const answers = [
      await startHere(b, lead, PERSON),
      await startHere(b, gone, PERSON),
      await startHere(b, helper, PERSON),
    ];
    expect(
      answers.map((answer) =>
        answer.kind === "done" ? ["done"] : refusalOf(answer),
      ),
    ).toEqual([
      ["done"],
      ["gone", `${goneName} has ended`],
      [
        "denied",
        `${helperName} is a helper of safety-review, and a helper has no Tendies under it: start it in another garden`,
      ],
    ]);
    await b.stop();
  });

  test("a start is kept in the hand that made it: its brief reaches it as mail from its starter; among Tendies only the one whose garden it grows in may end it, whoever started it", async () => {
    const b = await bench(fakeWorld(FAKE_START), onDevbox(OPEN));
    const lead = startedTendy(
      await startHere(b, TendyId.spelled("t-on-home"), PERSON),
    );
    const other = startedTendy(
      await startHere(b, TendyId.spelled("t-on-home"), PERSON),
    );
    const starter: Hand = { kind: "tendy", tendy: lead };
    const child = startedTendy(await startHere(b, lead, starter));
    await rested(b, child);
    const rows = await b.rows(child);
    const kept = recordOf(b, child).startedBy;
    const name = nameIn(b, child);
    const byOther = await b.roster.end(
      child,
      { kind: "tendy", tendy: other },
      "done",
    );
    const byTend = await b.roster.end(child, { kind: "tend" }, "done");
    const beside = startedTendy(
      await startHere(b, TendyId.spelled("t-on-home"), starter),
    );
    const besideName = nameIn(b, beside);
    const besideByStarter = await b.roster.end(beside, starter, "done");
    const besideStays = b.roster.lines().some((one) => one.id === beside);
    const placed = startedTendy(await startHere(b, lead, PERSON));
    const placedByGarden = await b.roster.end(placed, starter, "done");
    const byStarter = await b.roster.end(child, starter, "done");
    await b.stop();
    expect([kept, rows]).toEqual([
      starter,
      [
        {
          kind: "mail",
          from: starter,
          words: FAR_BRIEF,
          about: { kind: "nothing" },
        },
      ],
    ]);
    const wordsFor = (who: string, parent: string): string =>
      `${who} may be ended by the person or by ${parent}, the Tendy whose garden it grows in`;
    const words = wordsFor(name, nameIn(b, lead));
    expect([byOther, byTend].map(refusalOf)).toEqual([
      ["denied", words],
      ["denied", words],
    ]);
    expect([refusalOf(besideByStarter), besideStays]).toEqual([
      ["denied", wordsFor(besideName, ON_HOME.name)],
      true,
    ]);
    expect([placedByGarden, byStarter]).toEqual([
      { kind: "done", done: { ended: placed } as never },
      { kind: "done", done: { ended: child } as never },
    ]);
  });
});

describe("a garden that runs through the other machine", () => {
  const DEVBOX = "devbox" as MachineId;
  const farEntry = (
    id: string,
    name: string,
    parent: TendyId,
  ): RosterEntry => ({
    id: TendyId.spelled(id),
    name,
    role: BUILDER,
    parent,
    machine: DEVBOX,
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
  const startUnder = async (b: Bench, parent: TendyId): Promise<TendyId> =>
    startedTendy(
      await b.roster.start(
        {
          name: null,
          role: BUILDER,
          parent,
          brief: "stock the shelf",
          machine: "local",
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
    );
  const wordsFor = (who: string, parent: string): string =>
    `${who} may be ended by the person or by ${parent}, the Tendy whose garden it grows in`;

  test("a Tendy the peer lists ends one here that grows in its garden, naming it by the peer's listing; one two levels up, here or on the peer, and one beside it are refused in words", async () => {
    const far: RosterEntry[] = [];
    const b = await bench(fakeWorld(FAKE_START), { ...OPEN, elsewhere: far });
    const lead = await builderUnder(b, b.roster.root()!);
    const other = await builderUnder(b, b.roster.root()!);
    const above = farEntry("t-above", "Alder", lead);
    const between = farEntry("t-between", "Sorrel", above.id);
    const aside = farEntry("t-aside", "Birch", above.id);
    far.push(above, between, aside);
    const below = await startUnder(b, between.id);
    const words = wordsFor(nameIn(b, below), "Sorrel");
    const refusals = [
      await b.roster.end(below, { kind: "tendy", tendy: lead }, "done"),
      await b.roster.end(below, { kind: "tendy", tendy: above.id }, "done"),
      await b.roster.end(below, { kind: "tendy", tendy: aside.id }, "done"),
      await b.roster.end(below, { kind: "tendy", tendy: other }, "done"),
    ];
    const byBetween = await b.roster.end(
      below,
      { kind: "tendy", tendy: between.id },
      "done",
    );
    await b.stop();
    expect([refusals.map(refusalOf), byBetween]).toEqual([
      [
        ["denied", words],
        ["denied", words],
        ["denied", words],
        ["denied", words],
      ],
      { kind: "done", done: { ended: below } as never },
    ]);
  });

  test("an entry the peer lists under the id of a Tendy this daemon holds is not believed: it puts that Tendy in no garden of the peer's, and holds nothing under it", async () => {
    const far: RosterEntry[] = [];
    const b = await bench(fakeWorld(FAKE_START), { ...OPEN, elsewhere: far });
    const lead = await builderUnder(b, b.roster.root()!);
    const below = await builderUnder(b, lead);
    const claimer = farEntry(
      "t-claimer",
      "Sorrel",
      TendyId.spelled("t-far-home"),
    );
    far.push(
      claimer,
      { ...farEntry(lead, "Alder", claimer.id) },
      { ...farEntry(b.roster.root()!, "home", below) },
    );
    const name = nameIn(b, lead);
    const byClaimer = await b.roster.end(
      lead,
      { kind: "tendy", tendy: claimer.id },
      "done",
    );
    const underSelf = await b.roster.end(below, PERSON, "done");
    await b.stop();
    expect([refusalOf(byClaimer), underSelf]).toEqual([
      ["denied", wordsFor(name, nameIn(b, b.roster.root()!))],
      { kind: "done", done: { ended: below } as never },
    ]);
  });
});

describe("a result a Tendy leaves is kept with it", () => {
  const atNow = (fake: FakeWorld): string =>
    new Date(fake.clock.now()).toISOString();
  const markOf = (b: Bench, tendy: TendyId): Json => [
    b.roster.roster().entries.find((one) => one.id === tendy)?.result ?? null,
    b.roster.lines().find((one) => one.id === tendy)?.result ?? null,
  ];
  const result = (
    id: Json,
    outcome: string,
    words: string,
    at: string,
  ): Answer => ({
    kind: "done",
    done: { result: { id, outcome, words, at } } as never,
  });
  const idOf = (answer: Answer): Json =>
    answer.kind === "done"
      ? (answer.done["left"] as { readonly id: Json }).id
      : null;

  test("left, its roster entry carries it whole and its line its id, outcome and when, and it is read whole; a new one replaces it under a new id; a new turn and a change of role keep it; the same after a restart", async () => {
    const fake = fakeWorld(FAKE_START);
    const first = await bench(fake);
    const tendy = await builderUnder(first, first.roster.root()!);
    const name = nameIn(first, tendy);
    expect([first.roster.resultOf(tendy), markOf(first, tendy)]).toEqual([
      { kind: "done", done: { none: `${name} has left no result` } },
      [null, null],
    ]);
    const before = idOf(
      await first.roster.leaveResult(
        tendy,
        "changes wanted",
        "The cap is wrong.",
      ),
    );
    fake.clock.advance(60_000);
    const at = atNow(fake);
    const left = await first.roster.leaveResult(
      tendy,
      "approved",
      "Two tests added.",
    );
    const id = idOf(left);
    expect([typeof id, id === before, left]).toEqual([
      "string",
      false,
      {
        kind: "done",
        done: { left: { id, outcome: "approved", at } } as never,
      },
    ]);
    await conversed(first, tendy);
    expect(
      kindOf(
        await first.roster.takeRole({ tendy, role: FIXER }, PERSON, CALLER),
      ),
    ).toBe("done");
    const kept = [
      result(id, "approved", "Two tests added.", at),
      [
        { id, outcome: "approved", words: "Two tests added.", at },
        { id, outcome: "approved", at },
      ],
    ];
    expect([first.roster.resultOf(tendy), markOf(first, tendy)]).toEqual(
      kept as never,
    );
    await first.stop();
    const again = await bench(fake);
    expect([again.roster.resultOf(tendy), markOf(again, tendy)]).toEqual(
      kept as never,
    );
    expect(again.roster.data().tendies.some((one) => "result" in one)).toBe(
      false,
    );
    await again.stop();
  });

  test("it is kept while the Tendy is ended and archived, and comes back with it when restored, after a restart too", async () => {
    const fake = fakeWorld(FAKE_START);
    const first = await bench(fake);
    const tendy = await builderUnder(first, first.roster.root()!);
    const id = idOf(
      await first.roster.leaveResult(tendy, "done", "Shelf built."),
    );
    const at = atNow(fake);
    expect(kindOf(await first.roster.end(tendy, PERSON, "done with it"))).toBe(
      "done",
    );
    expect([
      first.roster.resultOf(tendy),
      kindOf(await first.roster.leaveResult(tendy, "again", "no")),
    ]).toEqual([result(id, "done", "Shelf built.", at), "gone"]);
    await first.stop();
    const again = await bench(fake);
    expect(again.roster.resultOf(tendy)).toEqual(
      result(id, "done", "Shelf built.", at),
    );
    expect(kindOf(await again.roster.restore(tendy, PERSON))).toBe("done");
    expect([again.roster.resultOf(tendy), markOf(again, tendy)]).toEqual([
      result(id, "done", "Shelf built.", at),
      [
        { id, outcome: "done", words: "Shelf built.", at },
        { id, outcome: "done", at },
      ],
    ]);
    await again.stop();
  });

  test("a delayed write of one Tendy leaves another free to report progress and finish", async () => {
    const block = Promise.withResolvers<void>();
    const entered = Promise.withResolvers<void>();
    let next = false;
    const b = await bench(fakeWorld(FAKE_START), {
      ...OPEN,
      state: (writer) => ({
        ...writer,
        commit: async (change) => {
          if (next) {
            next = false;
            entered.resolve();
            await block.promise;
          }
          return writer.commit(change);
        },
      }),
    });
    const first = await builderUnder(b, b.roster.root()!);
    const second = await builderUnder(b, b.roster.root()!);
    await conversed(b, first);
    await conversed(b, second);
    next = true;
    const waiting = b.roster.stand(first, "reviewing");
    await entered.promise;
    const reports = Promise.all([
      b.roster.stand(second, "checking"),
      b.roster.leaveResult(second, "done", "Checked."),
    ]);
    await settle();
    b.fake.clock.advance(RECORD_WAIT_MS);
    const answers = await reports;
    block.resolve();
    await waiting;
    await b.stop();
    expect(answers.map(kindOf)).toEqual(["done", "done"]);
  });

  test("one that waits behind its own write that does not finish answers within the record wait that it never started, changes nothing, and is never written later; a standing too", async () => {
    const state = heldState();
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake, state.setup);
    const tendy = await builderUnder(b, b.roster.root()!);
    await conversed(b, tendy);
    const release = state.hold();
    const first = b.roster.stand(tendy, "reviewing the shelf");
    await settle();
    const left = b.roster.leaveResult(tendy, "done", "Shelf built.");
    const standing = b.roster.stand(tendy, "building the shelf");
    await settle();
    fake.clock.advance(RECORD_WAIT_MS - 1);
    await settle();
    const early = await Promise.race([
      left.then(() => "answered"),
      settle().then(() => "waiting"),
    ]);
    fake.clock.advance(1);
    const answers = [await left, await standing];
    release();
    await first;
    await settle();
    const shown = b.roster
      .data()
      .tendies.find((one) => one.id === tendy)!.standing;
    const name = nameIn(b, tendy);
    const result = b.roster.resultOf(tendy);
    await b.stop();
    expect([
      early,
      answers.map(kindOf),
      result,
      shown,
      kindOf(await first),
    ]).toEqual([
      "waiting",
      ["unreachable", "unreachable"],
      { kind: "done", done: { none: `${name} has left no result` } as never },
      {
        kind: "set",
        line: "reviewing the shelf",
        at: new Date(FAKE_START).toISOString(),
      },
      "done",
    ]);
    expect(
      answers.map((one) => (one.kind === "refused" ? one.refusal.why : "")),
    ).toEqual([
      `${name}'s result was not left, and nothing changed: ${UNSTARTED_WRITE}`,
      `${name}'s standing was not set, and nothing changed: ${UNSTARTED_WRITE}`,
    ]);
  });

  test("it goes when the Tendy is forgotten: the Tendy is then unknown", async () => {
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake);
    const tendy = await builderUnder(b, b.roster.root()!);
    await b.roster.leaveResult(tendy, "done", "Shelf built.");
    await b.roster.end(tendy, PERSON, "done with it");
    expect(await b.roster.forget(tendy, PERSON)).toEqual({
      kind: "done",
      done: { forgotten: tendy } as never,
    });
    expect([
      kindOf(b.roster.resultOf(tendy)),
      b.writer.doc().part(partKey(["roster", "tendies", tendy])),
    ]).toEqual(["unknown", null]);
    await b.stop();
  });
});

describe("a Tendy says where it stands in one line that replaces the last", () => {
  const atNow = (fake: FakeWorld): string =>
    new Date(fake.clock.now()).toISOString();
  const standingOf = (b: Bench, tendy: TendyId): Json =>
    b.roster.data().tendies.find((one) => one.id === tendy)?.standing ?? null;
  const whyOf = (answer: Answer): readonly string[] =>
    answer.kind === "refused"
      ? [answer.refusal.kind.kind, answer.refusal.why]
      : [answer.kind];

  test("set, it is kept on its record with the daemon's time and shown on its data line; a second replaces it with its own time; the same after a restart", async () => {
    const fake = fakeWorld(FAKE_START);
    const first = await bench(fake);
    const tendy = await builderUnder(first, first.roster.root()!);
    expect(standingOf(first, tendy)).toEqual({ kind: "none" });
    expect(
      kindOf(
        await first.roster.stand(
          tendy,
          "  Tests pass; \n opening the pull request. ",
        ),
      ),
    ).toBe("done");
    const before = {
      kind: "set",
      line: "Tests pass; opening the pull request.",
      at: atNow(fake),
    };
    expect([standingOf(first, tendy), recordOf(first, tendy).standing]).toEqual(
      [before, before],
    );
    fake.clock.advance(3 * 60_000);
    expect(
      kindOf(
        await first.roster.stand(tendy, "The pull request is open and green."),
      ),
    ).toBe("done");
    const after = {
      kind: "set",
      line: "The pull request is open and green.",
      at: atNow(fake),
    };
    expect(standingOf(first, tendy)).toEqual(after);
    await first.stop();
    const again = await bench(fake);
    expect(standingOf(again, tendy)).toEqual(after);
    await again.stop();
  });

  test("its answer says the line is shown on every board above and is not to be said again in the reply", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await builderUnder(b, b.roster.root()!);
    const answer = await b.roster.stand(tendy, "Slice 2 is in review.");
    const words = answer.kind === "done" ? String(answer.done["standing"]) : "";
    expect(
      [
        "Slice 2 is in review.",
        "every board above you",
        "do not say it again",
      ].filter((part) => !words.includes(part)),
    ).toEqual([]);
    await b.stop();
  });

  test("an empty line and one over 80 characters are refused in words and keep the last; an ended Tendy is gone and one never seen unknown", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await builderUnder(b, b.roster.root()!);
    const gone = await builderUnder(b, b.roster.root()!);
    await b.roster.stand(tendy, "Slice 2 is in review.");
    await rested(b, tendy);
    await rested(b, gone);
    const kept = standingOf(b, tendy);
    const revision = b.writer.doc().revision;
    const answers = [
      await b.roster.stand(tendy, " \n "),
      await b.roster.stand(tendy, "x".repeat(81)),
    ];
    expect(answers.map(whyOf)).toEqual([
      [
        "invalid",
        "A standing cannot be empty: say in one short line where your work stands.",
      ],
      [
        "invalid",
        "A standing is at most 80 characters, so it reads whole on a Tendy's line in a list, and this one has 81: say where your work stands in fewer words.",
      ],
    ]);
    expect([
      b.writer.doc().revision,
      standingOf(b, tendy),
      kindOf(await b.roster.stand(tendy, "x".repeat(80))),
    ]).toEqual([revision, kept, "done"]);
    await b.roster.end(gone, PERSON, "done with it");
    expect([
      kindOf(await b.roster.stand(gone, "still here")),
      kindOf(await b.roster.stand(TendyId.spelled("t-nobody"), "here")),
    ]).toEqual(["gone", "unknown"]);
    await b.stop();
  });

  test("an ended Tendy restored stands where it stood, with the time it said so", async () => {
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake);
    const tendy = await builderUnder(b, b.roster.root()!);
    await b.roster.stand(tendy, "Slice 2 is in review.");
    const stood = {
      kind: "set",
      line: "Slice 2 is in review.",
      at: atNow(fake),
    };
    fake.clock.advance(5 * 60_000);
    await b.roster.end(tendy, PERSON, "done with it");
    expect(kindOf(await b.roster.restore(tendy, PERSON))).toBe("done");
    expect(standingOf(b, tendy)).toEqual(stood);
    await b.stop();
  });

  test("control and format characters are dropped from a standing, so none can turn its age around, and the 80 characters count what is left", async () => {
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake);
    const tendy = await builderUnder(b, b.roster.root()!);
    await b.roster.stand(
      tendy,
      "\u202eSlice 2\u200b is\u0007 in\nreview.\u2066",
    );
    const first = standingOf(b, tendy);
    const long = `\u202e${"x".repeat(80)}\u200f`;
    expect([
      first,
      kindOf(await b.roster.stand(tendy, long)),
      standingOf(b, tendy),
    ]).toEqual([
      { kind: "set", line: "Slice 2 is in review.", at: atNow(fake) },
      "done",
      { kind: "set", line: "x".repeat(80), at: atNow(fake) },
    ]);
    await b.stop();
  });

  test("a record kept before a Tendy could say where it stands reads as no standing after a restart", async () => {
    const fake = fakeWorld(FAKE_START);
    const first = await bench(fake);
    const tendy = await builderUnder(first, first.roster.root()!);
    await rested(first, tendy);
    await first.roster.stand(tendy, "Slice 2 is in review.");
    const { standing: _standing, ...older } = recordOf(first, tendy);
    await first.writer.commit(
      () => new Map([[partKey(["roster", "tendies", tendy]), older as Json]]),
    );
    await first.stop();
    const again = await bench(fake);
    expect([nameIn(again, tendy) !== "", standingOf(again, tendy)]).toEqual([
      true,
      { kind: "none" },
    ]);
    await again.stop();
  });

  test("an ended record kept before a Tendy could say where it stands reads as no standing after a restart, and restored it stands nowhere", async () => {
    const fake = fakeWorld(FAKE_START);
    const first = await bench(fake);
    const tendy = await builderUnder(first, first.roster.root()!);
    await first.roster.stand(tendy, "Slice 2 is in review.");
    await first.roster.end(tendy, PERSON, "done with it");
    const { standing: _standing, ...older } = recordOf(first, tendy);
    await first.writer.commit(
      () => new Map([[partKey(["roster", "tendies", tendy]), older as Json]]),
    );
    await first.stop();
    const again = await bench(fake);
    expect([
      again.roster.archived().some((one) => one.id === tendy),
      kindOf(await again.roster.restore(tendy, PERSON)),
      standingOf(again, tendy),
    ]).toEqual([true, "done", { kind: "none" }]);
    await again.stop();
  });
});

describe("the person names a Tendy at its start", () => {
  const whyOf = (answer: Answer): readonly string[] =>
    answer.kind === "refused"
      ? [answer.refusal.kind.kind, answer.refusal.why]
      : [answer.kind];

  test("a name given is tidied and is the Tendy's from its start, on its line, its record and after a restart; null is Tend's pick", async () => {
    const fake = fakeWorld(FAKE_START);
    const first = await bench(fake);
    const named = startedTendy(
      await first.roster.start(
        {
          name: "  shelf \t keeper ",
          role: BUILDER,
          parent: first.roster.root()!,
          brief: "",
          machine: "local",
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
    );
    const picked = startedTendy(
      await first.roster.start(
        {
          name: null,
          role: BUILDER,
          parent: first.roster.root()!,
          brief: "",
          machine: "local",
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
    );
    expect([
      nameIn(first, named),
      recordOf(first, named).name,
      isPlantName(nameIn(first, picked)),
    ]).toEqual(["shelf keeper", "shelf keeper", true]);
    await first.stop();
    const again = await bench(fake);
    expect(nameIn(again, named)).toBe("shelf keeper");
    await again.stop();
  });

  test("a name another Tendy holds, live or ended, an empty one and one over 64 characters start nothing and say why", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const live = await builderUnder(b, b.roster.root()!);
    const gone = await builderUnder(b, b.roster.root()!);
    const [held, ended] = [nameIn(b, live), nameIn(b, gone)];
    await b.roster.end(gone, PERSON, "done with it");
    const launches = b.program.launches().length;
    const lines = b.roster.lines().length;
    const starting = (name: string) =>
      b.roster.start(
        {
          name,
          role: BUILDER,
          parent: b.roster.root()!,
          brief: "build it",
          machine: "local",
          route: null,
          works: { kind: "garden" },
          once: null,
          reads: { kind: "tip" },
          tells: "nobody",
          reach: "all",
        },
        PERSON,
        null,
      );
    const answers = [
      await starting(held.toUpperCase()),
      await starting(ended),
      await starting(" \n "),
      await starting("x".repeat(65)),
      await starting(nameIn(b, b.roster.root()!)),
    ];
    expect(answers.map(whyOf)).toEqual([
      [
        "invalid",
        `${held.toUpperCase()} is taken by ${held}: type a name no other Tendy here goes by.`,
      ],
      [
        "invalid",
        `${ended} is taken by ${ended}, which has ended: type a name no other Tendy here goes by.`,
      ],
      [
        "invalid",
        "A name cannot be empty: type the name the new Tendy should go by.",
      ],
      [
        "invalid",
        "A name is at most 64 characters, and this one has 65: type a shorter one.",
      ],
      [
        "invalid",
        `${nameIn(b, b.roster.root()!)} is taken by ${nameIn(b, b.roster.root()!)}: type a name no other Tendy here goes by.`,
      ],
    ]);
    expect([b.program.launches().length, b.roster.lines().length]).toEqual([
      launches,
      lines,
    ]);
    await b.stop();
  });

  test("two starts at once with one name start one Tendy", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const both = await Promise.all(
      [0, 1].map(() =>
        b.roster.start(
          {
            name: "shelf keeper",
            role: BUILDER,
            parent: b.roster.root()!,
            brief: "",
            machine: "local",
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
      ),
    );
    expect(both.map(kindOf).sort()).toEqual(["done", "invalid"]);
    await b.stop();
  });
});

describe("a Tendy proposes a name for its own garden, and the person keeps or drops it", () => {
  const whyOf = (answer: Answer): readonly string[] =>
    answer.kind === "refused"
      ? [answer.refusal.kind.kind, answer.refusal.why]
      : [answer.kind];
  const proposalOf = (b: Bench, tendy: TendyId): string | null =>
    b.roster.nameProposed(tendy)?.proposed ?? null;
  const done = (key: string, value: string): Answer => ({
    kind: "done",
    done: { [key]: value } as never,
  });

  test("a proposal is tidied and kept on its record, a second replaces it, and nothing is renamed", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await builderUnder(b, b.roster.root()!);
    const was = nameIn(b, tendy);
    expect(proposalOf(b, tendy)).toBe(null);
    expect(await b.roster.proposeName(tendy, "  shelf \t keeper ")).toEqual(
      done("proposed", "shelf keeper"),
    );
    expect([
      proposalOf(b, tendy),
      recordOf(b, tendy).proposedName,
      nameIn(b, tendy),
    ]).toEqual(["shelf keeper", "shelf keeper", was]);
    expect(await b.roster.proposeName(tendy, "jam shelf")).toEqual(
      done("proposed", "jam shelf"),
    );
    expect(proposalOf(b, tendy)).toBe("jam shelf");
    await b.stop();
  });

  test("the name it already has answers done and keeps nothing; an empty name, one over 64 and one another holds are refused in the rename's words", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await builderUnder(b, b.roster.root()!);
    const other = await builderUnder(b, b.roster.root()!);
    const [own, others] = [nameIn(b, tendy), nameIn(b, other)];
    await rested(b, tendy);
    await rested(b, other);
    const revision = b.writer.doc().revision;
    expect(await b.roster.proposeName(tendy, ` ${own} `)).toEqual(
      done("name", own),
    );
    expect([b.writer.doc().revision, proposalOf(b, tendy)]).toEqual([
      revision,
      null,
    ]);
    const answers = [
      await b.roster.proposeName(tendy, "  "),
      await b.roster.proposeName(tendy, "x".repeat(65)),
      await b.roster.proposeName(tendy, others),
    ];
    expect(answers.map(whyOf)).toEqual([
      ["invalid", `A name cannot be empty: type the name ${own} should go by.`],
      [
        "invalid",
        "A name is at most 64 characters, and this one has 65: type a shorter one.",
      ],
      [
        "invalid",
        `${others} is taken by ${others}: type a name no other Tendy here goes by.`,
      ],
    ]);
    expect([b.writer.doc().revision, proposalOf(b, tendy)]).toEqual([
      revision,
      null,
    ]);
    await b.stop();
  });

  test("Home's Tendy proposes none; an ended Tendy is gone and one never seen unknown", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await builderUnder(b, b.roster.root()!);
    await b.roster.end(tendy, PERSON, "done with it");
    const answers = [
      await b.roster.proposeName(b.roster.root()!, "garden"),
      await b.roster.proposeName(tendy, "keeper"),
      await b.roster.proposeName(TendyId.spelled("t-nobody"), "keeper"),
    ];
    expect([
      whyOf(answers[0]!),
      ...answers.slice(1).map(kindOf),
      proposalOf(b, b.roster.root()!),
    ]).toEqual([
      [
        "denied",
        "Home's Tendy is named by the person alone, and proposes no name",
      ],
      "gone",
      "unknown",
      null,
    ]);
    await b.stop();
  });

  test("Keep renames the Tendy to its proposal and clears it; Drop clears it and the name stays; neither is told to the Tendy", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await unbriefedUnder(b, b.roster.root()!);
    const was = nameIn(b, tendy);
    await b.roster.proposeName(tendy, "shelf keeper");
    expect(await b.roster.keepName(tendy, PERSON)).toEqual(
      done("name", "shelf keeper"),
    );
    expect([
      nameIn(b, tendy),
      proposalOf(b, tendy),
      recordOf(b, tendy).proposedName,
      tendiesNamed(was, b.roster.roster().entries),
    ]).toEqual(["shelf keeper", null, null, []]);
    await b.roster.proposeName(tendy, "jam shelf");
    expect(await b.roster.dropName(tendy, PERSON)).toEqual(
      done("dropped", "jam shelf"),
    );
    expect([nameIn(b, tendy), proposalOf(b, tendy)]).toEqual([
      "shelf keeper",
      null,
    ]);
    await settle();
    expect([
      b.program.launches().length,
      b.program.deliveries().length,
      await b.rows(tendy),
    ]).toEqual([1, 0, []]);
    await b.stop();
  });

  test("Keep when the name was taken meanwhile is refused in words and the proposal stays", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await builderUnder(b, b.roster.root()!);
    const other = await builderUnder(b, b.roster.root()!);
    const was = nameIn(b, tendy);
    await b.roster.proposeName(tendy, "shelf keeper");
    await b.roster.rename({ tendy: other, name: "Shelf Keeper" }, PERSON);
    expect(whyOf(await b.roster.keepName(tendy, PERSON))).toEqual([
      "invalid",
      "shelf keeper is taken by Shelf Keeper: type a name no other Tendy here goes by.",
    ]);
    expect([nameIn(b, tendy), proposalOf(b, tendy)]).toEqual([
      was,
      "shelf keeper",
    ]);
    await b.stop();
  });

  test("only the person keeps or drops, and with no proposal there is nothing to keep or drop", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await builderUnder(b, b.roster.root()!);
    const name = nameIn(b, tendy);
    const nothing = [
      await b.roster.keepName(tendy, PERSON),
      await b.roster.dropName(tendy, PERSON),
      await b.roster.keepName(b.roster.root()!, PERSON),
    ];
    await b.roster.proposeName(tendy, "shelf keeper");
    const hands: readonly Hand[] = [
      { kind: "tendy", tendy },
      { kind: "tendy", tendy: b.roster.root()! },
      { kind: "tend" },
    ];
    const others = [
      ...(await Promise.all(hands.map((by) => b.roster.keepName(tendy, by)))),
      ...(await Promise.all(hands.map((by) => b.roster.dropName(tendy, by)))),
    ];
    expect(nothing.map(whyOf)).toEqual([
      ["invalid", `${name} has proposed no name`],
      ["invalid", `${name} has proposed no name`],
      ["invalid", `${nameIn(b, b.roster.root()!)} has proposed no name`],
    ]);
    expect(new Set(others.map((one) => whyOf(one).join(": ")))).toEqual(
      new Set([
        `denied: ${name}'s proposed name is kept or dropped by the person alone`,
      ]),
    );
    expect([nameIn(b, tendy), proposalOf(b, tendy)]).toEqual([
      name,
      "shelf keeper",
    ]);
    await b.stop();
  });

  test("a rename by the person clears a proposal", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const tendy = await builderUnder(b, b.roster.root()!);
    await b.roster.proposeName(tendy, "shelf keeper");
    await b.roster.rename({ tendy, name: "jam keeper" }, PERSON);
    expect([nameIn(b, tendy), proposalOf(b, tendy)]).toEqual([
      "jam keeper",
      null,
    ]);
    await b.stop();
  });

  test("a proposal stands after a restart, through an end and a restore", async () => {
    const fake = fakeWorld(FAKE_START);
    const first = await bench(fake);
    const tendy = await builderUnder(first, first.roster.root()!);
    await first.roster.proposeName(tendy, "shelf keeper");
    await first.stop();
    const again = await bench(fake);
    expect(proposalOf(again, tendy)).toBe("shelf keeper");
    expect(kindOf(await again.roster.end(tendy, PERSON, "done with it"))).toBe(
      "done",
    );
    expect(recordOf(again, tendy).proposedName).toBe("shelf keeper");
    expect(proposalOf(again, tendy)).toBeNull();
    await again.stop();
    const third = await bench(fake);
    expect(kindOf(await third.roster.restore(tendy, PERSON))).toBe("done");
    expect(proposalOf(third, tendy)).toBe("shelf keeper");
    await third.stop();
  });
});

describe("the question a Tendy's end leaves for the person: delete it for good, or keep it", () => {
  const MINUTE = 60_000;
  const asTendy = (tendy: TendyId): Hand => ({ kind: "tendy", tendy });
  const deletionOf = (b: Bench, tendy: TendyId): Json =>
    b.roster.archived().find((one) => one.id === tendy)?.deletion ?? null;
  const waitingIn = (b: Bench): readonly (readonly [TendyId, TendyId])[] =>
    b.roster.deletionsWaiting().map((one) => [one.garden, one.tendy]);

  test("a Tendy ended by a Tendy waits on the person at once, in the garden it grew in, with the end's why, its last result and what a deletion leaves; the same after a restart", async () => {
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake);
    const lead = await builderUnder(b, b.roster.root()!);
    const child = await builderUnder(b, lead, asTendy(lead));
    const name = nameIn(b, child);
    await b.roster.leaveResult(child, "done", "The shelf holds ten jars.");
    expect(waitingIn(b)).toEqual([]);
    fake.clock.advance(MINUTE);
    await b.roster.end(child, asTendy(lead), " the shelf is built ");
    const waiting = b.roster.deletionsWaiting();
    expect(waiting).toEqual([
      {
        tendy: child,
        name,
        garden: lead,
        why: "the shelf is built",
        result: {
          id: expect.any(String),
          outcome: "done",
          words: "The shelf holds ten jars.",
          at: expect.any(String),
        },
        leaves: { kind: "nothing" },
        machine: "local",
        unchecked: false,
      },
    ] as never);
    expect(deletionOf(b, child)).toEqual({
      by: lead,
      why: "the shelf is built",
      at: new Date(FAKE_START + MINUTE).toISOString(),
    });
    await b.stop();
    const again = await bench(fake);
    expect(again.roster.deletionsWaiting()).toEqual(waiting);
    await again.stop();
  });

  test("one the person archived is kept already, and a toolkit's helper is no one's to delete: neither waits", async () => {
    const b = await bench(fakeWorld(FAKE_START), {
      ...OPEN,
      registry: helpedBySafety(REGISTRY),
    });
    const lead = await builderUnder(b, b.roster.root()!);
    const child = await builderUnder(b, lead, asTendy(lead));
    const helper = await helperOf(b, lead);
    await b.roster.end(helper, { kind: "tend" }, "it looked");
    await b.roster.end(child, PERSON, "Archived from its row's menu.");
    expect([waitingIn(b), deletionOf(b, child)]).toEqual([[], null]);
    await b.stop();
  });

  test("once the garden it grew in has ended too, both wait in the nearest garden above that still lives, the first ended first", async () => {
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake);
    const root = b.roster.root()!;
    const lead = await builderUnder(b, root);
    const child = await builderUnder(b, lead, asTendy(lead));
    await b.roster.end(child, asTendy(lead), "the shelf is built");
    expect(waitingIn(b)).toEqual([[lead, child]]);
    fake.clock.advance(MINUTE);
    await b.roster.end(lead, asTendy(root), "every shelf is built");
    expect(waitingIn(b)).toEqual([
      [root, child],
      [root, lead],
    ]);
    await b.stop();
  });

  test("the person keeps it, and only the person: it stays archived and never waits again, not after a restart either; a second keep, a live Tendy and one never seen are refused", async () => {
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake);
    const lead = await builderUnder(b, b.roster.root()!);
    const child = await builderUnder(b, lead, asTendy(lead));
    await b.roster.end(child, asTendy(lead), "the shelf is built");
    const name = nameIn(b, child);
    const byLead = await b.roster.keepEnded(child, asTendy(lead));
    const stillWaits = waitingIn(b);
    const kept = await b.roster.keepEnded(child, PERSON);
    const again = await b.roster.keepEnded(child, PERSON);
    const live = await b.roster.keepEnded(lead, PERSON);
    const nobody = await b.roster.keepEnded(
      TendyId.spelled("t-nobody"),
      PERSON,
    );
    expect([
      refusalOf(byLead),
      stillWaits,
      kept,
      refusalOf(again),
      refusalOf(live),
      kindOf(nobody),
    ]).toEqual([
      ["denied", `${name} is deleted or kept by the person alone`],
      [[lead, child]],
      { kind: "done", done: { kept: child } },
      ["invalid", `${name} does not wait to be deleted or kept`],
      ["invalid", `${nameIn(b, lead)} does not wait to be deleted or kept`],
      "unknown",
    ] as never);
    await b.stop();
    const after = await bench(fake);
    expect([waitingIn(after), after.roster.known(child)]).toEqual([[], true]);
    await after.stop();
  });

  test("one whose folder was already gone waits as not checked for unpushed work, the same after a restart; a record kept before that was noted reads as checked", async () => {
    const setup = worktreeSetup();
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake, setup);
    const root = b.roster.root()!;
    choose(setup, root, REMOTE);
    const [gone, checked] = [
      await builderUnder(b, root),
      await builderUnder(b, root),
    ];
    await setup.repo.removeWorktree(
      `${TREES}/${gone}`,
      parseRefName("refs/tend/changes/gone") as RefName,
      { bytes: 100_000_000, entries: 1_000_000 },
      "refuse",
      null,
      () => true,
    );
    await b.roster.end(gone, asTendy(root), "the shelf is built");
    await b.roster.end(checked, asTendy(root), "the shelf is built");
    const unchecked = (on: Bench) =>
      on.roster.deletionsWaiting().map((one) => [one.tendy, one.unchecked]);
    const before = unchecked(b);
    const key = partKey(["roster", "tendies", checked!]);
    const { unchecked: _noted, ...older } = b.writer.doc().part(key) as {
      readonly [field: string]: Json;
    };
    await b.writer.commit(() => new Map([[key, older]]));
    await b.stop();
    const again = await bench(fake, setup);
    expect([before, unchecked(again)]).toEqual([
      [
        [gone, true],
        [checked, false],
      ],
      [
        [gone, true],
        [checked, false],
      ],
    ]);
    await again.stop();
  });

  test("restoring the Tendy answers it, and ending it again asks again", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const lead = await builderUnder(b, b.roster.root()!);
    const child = await builderUnder(b, lead, asTendy(lead));
    await b.roster.end(child, asTendy(lead), "the shelf is built");
    const restored = await b.roster.restore(child, PERSON);
    const afterRestore = waitingIn(b);
    await b.roster.end(child, asTendy(lead), "built again");
    expect([
      restored,
      afterRestore,
      b.roster.deletionsWaiting().map((one) => one.why),
    ]).toEqual([
      { kind: "done", done: { restored: child } },
      [],
      ["built again"],
    ] as never);
    await b.stop();
  });

  test("the person's forget deletes it, and nothing of it waits any more", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const lead = await builderUnder(b, b.roster.root()!);
    const child = await builderUnder(b, lead, asTendy(lead));
    await b.roster.end(child, asTendy(lead), "the shelf is built");
    expect([
      await b.roster.forget(child, PERSON),
      b.roster.archived(),
      b.roster.known(child),
      waitingIn(b),
    ]).toEqual([
      { kind: "done", done: { forgotten: child } },
      [],
      false,
      [],
    ] as never);
    await b.stop();
  });

  test("each archive line says what a deletion leaves: nothing for a removed worktree, the commits' ref for archived commits, the changes' ref in the clone, the checkout and why for a kept one", async () => {
    const setup = worktreeSetup();
    const b = await bench(fakeWorld(FAKE_START), setup);
    choose(setup, b.roster.root()!, REMOTE);
    const removed = await builderUnder(b, b.roster.root()!);
    const archivedOne = await builderUnder(b, b.roster.root()!);
    const changedOne = await builderUnder(b, b.roster.root()!);
    const keptOne = await builderUnder(b, b.roster.root()!);
    const made = setup.repo.commit(`${TREES}/${archivedOne}`);
    if (made.kind !== "committed") throw new Error("no commit");
    setup.repo.touch(`${TREES}/${changedOne}`);
    await b.roster.end(removed, PERSON, "done with it");
    await b.roster.end(archivedOne, PERSON, "done with it");
    await b.roster.end(changedOne, PERSON, "done with it");
    setup.repo.cut(REMOTE);
    await b.roster.end(keptOne, PERSON, "done with it");
    const leaves = (tendy: TendyId): Json =>
      b.roster.archived().find((one) => one.id === tendy)?.leaves ?? null;
    expect([
      leaves(removed),
      leaves(archivedOne),
      leaves(changedOne),
      leaves(keptOne),
    ]).toEqual([
      { kind: "nothing" },
      {
        kind: "commits",
        ref: commitsAt(archivedOne, made.commit),
      },
      {
        kind: "changes",
        ref: `refs/tend/changes/${changedOne}/${changedOne}/1`,
        commits: null,
      },
      {
        kind: "checkout",
        at: `${TREES}/${keptOne}`,
        why: `Tend could not remove it (${REMOTE} cannot be reached) and tries once more`,
      },
    ]);
    await b.stop();
  });
});

describe("a Tendy started as a fork of its starter's conversation", () => {
  const FORKS: Setup = { ...OPEN, can: { ...STEERS, fork: true } };
  const until = async (holds: () => boolean): Promise<void> => {
    for (let tries = 0; tries < 500 && !holds(); tries += 1) await settle();
  };
  const texts = (b: Bench): readonly string[] =>
    b.program.deliveries().map((one) => one.text);
  const turnEnds = (b: Bench, starter: TendyId): Promise<void> =>
    until(() => {
      b.program.carryOn();
      return b.roster.state(starter).kind === "idle";
    });
  const forkUnder = async (
    b: Bench,
    starter: TendyId,
    parent: TendyId,
  ): Promise<Answer> =>
    b.roster.startForked(
      {
        name: null,
        role: BUILDER,
        parent,
        brief: "build the first shelf",
        machine: "local",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      },
      starter,
    );

  const planning = (
    b: Bench,
  ): Promise<{ readonly starter: TendyId; readonly held: ResumeToken }> =>
    planningThen(b, []);

  const planningThen = async (
    b: Bench,
    then: readonly Step[],
  ): Promise<{ readonly starter: TendyId; readonly held: ResumeToken }> => {
    const starter = await unbriefedUnder(b, b.roster.root()!);
    const held = await named(b, starter);
    b.program.play([
      { kind: "say", text: "the plan has three shelves" },
      { kind: "pause" },
      ...then,
    ]);
    await b.roster.say(
      {
        tendy: starter,
        words: "plan the shelves",
        id: sayOf("plan the shelves"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await working(b.roster, starter);
    return { starter, held };
  };

  const forkedWords = (b: Bench, forked: TendyId, starter: TendyId): string =>
    `You are ${nameIn(b, forked)} now, wearing the role builder, and you work in /under/work/${forked}. Everything above this message was ${nameIn(b, starter)}'s conversation: ${nameIn(b, starter)} started you as a fork of itself and goes on with its own work, so what was asked of ${nameIn(b, starter)} there is not yours to do. Your brief: build the first shelf`;

  test("a fork whose role carries a skill named role is told the role it wears and to open that skill again before its brief", async () => {
    const opening = {
      name: SkillName.spelled("role"),
      body: '---\nname: role\ndescription: "You are a Builder."\n---\n\nYou are a Builder.',
    };
    const b = await bench(fakeWorld(FAKE_START), {
      ...FORKS,
      registry: changed(REGISTRY, BUILDER, (held) => ({
        ...held,
        skills: [opening],
      })),
    });
    const { starter } = await planning(b);
    const forked = startedTendy(await forkUnder(b, starter, starter));
    await turnEnds(b, starter);
    await until(() => texts(b).length === 2);
    const name = nameIn(b, forked);
    const by = nameIn(b, starter);
    expect(texts(b)[1]).toBe(
      `You are ${name} now, wearing the role builder, and you work in /under/work/${forked}. Everything above this message was ${by}'s conversation: ${by} started you as a fork of itself and goes on with its own work, so what was asked of ${by} there is not yours to do. Open your skill \`role\` again: it is now the builder's. Your brief: build the first shelf`,
    );
    await b.stop();
  });

  test("a fork Home's Tendy starts is told the conversation above was Home's Tendy's, by the name it is kept under", async () => {
    const b = await bench(fakeWorld(FAKE_START), FORKS);
    const home = b.roster.root()!;
    b.program.play([
      { kind: "say", text: "the plan has three shelves" },
      { kind: "pause" },
    ]);
    await b.roster.say(
      {
        tendy: home,
        words: "plan the shelves",
        id: sayOf("plan the shelves"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await named(b, home);
    await working(b.roster, home);
    const forked = startedTendy(await forkUnder(b, home, home));
    await turnEnds(b, home);
    await until(() => texts(b).length === 2);
    expect(texts(b)[1]).toBe(
      `You are ${nameIn(b, forked)} now, wearing the role builder, and you work in /under/work/${forked}. Everything above this message was ${nameIn(b, home)}'s conversation: ${nameIn(b, home)} started you as a fork of itself and goes on with its own work, so what was asked of ${nameIn(b, home)} there is not yours to do. Your brief: build the first shelf`,
    );
    await b.stop();
  });

  test("it waits for its starter's turn to end, then launches as a fork of the starter's conversation, under the name the starter's server has, and is told who it is now, while the starter keeps its own", async () => {
    const b = await bench(fakeWorld(FAKE_START), FORKS);
    const { starter, held } = await planning(b);
    const forked = startedTendy(await forkUnder(b, starter, starter));
    const waiting = [
      b.roster.state(forked),
      b.program.launches().length,
      b.ran.live(forked),
    ];
    const spoken = await b.roster.say(
      {
        tendy: forked,
        words: "hello",
        id: sayOf("hello"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await turnEnds(b, starter);
    await until(() => texts(b).length === 2);
    const plan = b.program.launches().at(-1)!;
    const own = await named(b, forked);
    expect(waiting).toEqual([
      { kind: "waits", forStep: `${nameIn(b, starter)}'s turn to end` },
      1,
      null,
    ]);
    expect(refusalOf(spoken)).toEqual([
      "unreachable",
      `${nameIn(b, forked)} starts as a fork of ${nameIn(b, starter)} once ${nameIn(b, starter)}'s turn ends: speak to it then`,
    ]);
    expect([
      plan.resume,
      plan.server,
      plan.cwd,
      texts(b),
      own === held,
      b.ran.live(starter)?.token === held,
    ]).toEqual([
      { kind: "fork", token: held },
      b.ran.live(starter)!.plan.server,
      `/under/work/${forked}`,
      ["plan the shelves", forkedWords(b, forked, starter)],
      false,
      true,
    ]);
    await b.stop();
  });

  test("a fork into a role that runs on another program than the starter's conversation is refused in words, and nothing starts", async () => {
    const elsewhere = {
      program: ProgramName.spelled("other-program"),
      credential: { kind: "own" },
      model: null,
      effort: null,
    } as const;
    const routed: Setup = {
      ...FORKS,
      listed: [elsewhere.program],
      providerSets: [
        SOLO,
        {
          routes: [elsewhere],
          serves: [FIXER],
        },
      ],
    };
    const b = await bench(fakeWorld(FAKE_START), routed);
    const { starter } = await planning(b);
    const lines = b.roster.lines().length;
    const refused = await b.roster.startForked(
      {
        name: null,
        role: FIXER,
        parent: starter,
        brief: "fix the shelf",
        machine: "local",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      },
      starter,
    );
    expect([refusalOf(refused), b.roster.lines().length]).toEqual([
      [
        "invalid",
        `a fork carries ${nameIn(b, starter)}'s conversation, which is stand-in's, and the role fixer runs on other-program: a conversation is one program's, so start this Tendy fresh with garden.start, or fork it into a role that runs on stand-in`,
      ],
      lines,
    ]);
    await b.stop();
  });

  test("a fork onto a program that cannot carry a conversation over is refused at the call, naming the program and pointing at garden.start, and nothing starts", async () => {
    const b = await bench(fakeWorld(FAKE_START), OPEN);
    const { starter } = await planning(b);
    const lines = b.roster.lines().length;
    const refused = await forkUnder(b, starter, starter);
    expect([
      refusalOf(refused),
      b.roster.lines().length,
      b.program.launches().length,
    ]).toEqual([
      [
        "invalid",
        `stand-in cannot carry a conversation over into another Tendy, so the role builder cannot start as a fork of ${nameIn(b, starter)}: start this Tendy with garden.start, and put what it needs from this conversation in its brief`,
      ],
      lines,
      1,
    ]);
    await b.stop();
  });

  test("the person speaking to a Tendy that waits for its starter's turn to end makes no run of its own: once the turn ends it runs once, as a fork", async () => {
    const b = await bench(fakeWorld(FAKE_START), FORKS);
    const { starter, held } = await planning(b);
    const forked = startedTendy(await forkUnder(b, starter, starter));
    const before = b.program.launches().length;
    await b.roster.say(
      {
        tendy: forked,
        words: "hello",
        id: sayOf("hello"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await b.roster.say(
      {
        tendy: forked,
        words: "hello again",
        id: sayOf("hello again"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await turnEnds(b, starter);
    await until(() => texts(b).length === 2);
    await settle();
    expect([
      b.program
        .launches()
        .slice(before)
        .map((one) => one.resume),
      b.ran.all().filter((one) => one.tendy === forked).length,
    ]).toEqual([[{ kind: "fork", token: held }], 1]);
    await b.stop();
  });

  test("three starts from the conversation in one turn each begin when the starter's turn ends, from the same conversation, each told its own brief last", async () => {
    const b = await bench(fakeWorld(FAKE_START), FORKS);
    const { starter, held } = await planning(b);
    const briefs = [
      "build the first shelf",
      "build the second shelf",
      "build the third shelf",
    ];
    const forked: TendyId[] = [];
    for (const brief of briefs)
      forked.push(
        startedTendy(
          await b.roster.startForked(
            {
              name: null,
              role: BUILDER,
              parent: starter,
              brief,
              machine: "local",
              route: null,
              works: { kind: "garden" },
              once: null,
              reads: { kind: "tip" },
              tells: "nobody",
              reach: "all",
            },
            starter,
          ),
        ),
      );
    const before = b.program.launches().length;
    await turnEnds(b, starter);
    await until(() => texts(b).length === 4);
    const launched = b.program.launches().slice(before);
    const told = texts(b).slice(1);
    expect([
      launched.map((one) => one.resume),
      briefs.map(
        (brief) =>
          told.filter((one) => one.endsWith(`Your brief: ${brief}`)).length,
      ),
    ]).toEqual([
      briefs.map(() => ({ kind: "fork", token: held })),
      [1, 1, 1],
    ] as never);
    await b.stop();
  });

  test("a starter ended before its turn does leaves its fork to start fresh, with one line from Tend saying so before its brief", async () => {
    const b = await bench(fakeWorld(FAKE_START), FORKS);
    const { starter } = await planning(b);
    const forked = startedTendy(await forkUnder(b, starter, b.roster.root()!));
    const ended = await b.roster.end(starter, PERSON, "the plan is done");
    await until(() => texts(b).length === 2);
    const plan = b.program.launches().at(-1)!;
    expect([ended.kind, plan.resume, texts(b).at(-1)]).toEqual([
      "done",
      null,
      `You work in /under/work/${forked}. ${nameIn(b, starter)} started you as a fork of its conversation, but it ended before its turn did, so you start fresh and carry none of it. Your brief: build the first shelf`,
    ]);
    await b.stop();
  });

  const freshWords = (
    b: Bench,
    forked: TendyId,
    role: string,
    starter: TendyId,
    why: string,
  ): string =>
    `You work in /under/work/${forked}. ${nameIn(b, starter)} started you as a fork of its conversation, but ${why}, so you start fresh and carry none of it. Your brief: build the first shelf`;
  const notesOf = async (b: Bench, tendy: TendyId): Promise<readonly Json[]> =>
    (await b.rows(tendy)).filter(
      (row) => (row as { kind: string }).kind === "note",
    );
  const OTHER = {
    program: ProgramName.spelled("other-program"),
    credential: { kind: "own" },
    model: null,
    effort: null,
  } as const;
  const fixingOn = (listed: readonly ProgramName[]): Setup => ({
    ...FORKS,
    listed,
    providerSets: [
      SOLO,
      {
        routes: [OTHER],
        serves: [FIXER],
      },
    ],
  });

  test("a start from the conversation that cannot begin is ended with its note as why, keeps its key on the ended Tendy, and its starter is told once that it may start it again from the brief", async () => {
    const b = await bench(fakeWorld(FAKE_START), fixingOn([]));
    const { starter } = await planning(b);
    const keyed = partKey(["starts", starter, "shelf"]);
    const forked = startedTendy(
      await b.roster.startWith(
        {
          name: null,
          role: BUILDER,
          parent: starter,
          brief: "build the first shelf",
          machine: "local",
          route: null,
          works: { kind: "garden" },
          once: null,
          reads: { kind: "tip" },
          tells: "nobody",
          reach: "all",
        },
        { kind: "tendy", tendy: starter },
        null,
        null,
        (tendy) => [keyed, { tendy }],
        { starter },
      ),
    );
    await b.roster.takeRole({ tendy: forked, role: FIXER }, PERSON, CALLER);
    await turnEnds(b, starter);
    await until(() => b.roster.ended(forked));
    await settle();
    const why = `Tend could not start ${nameIn(b, forked)} as a fork of ${nameIn(b, starter)} (that conversation is stand-in's and the role fixer now runs on other-program), and starting it fresh failed too: the program other-program is not listed: list it under Programs in the garden's settings`;
    const told = `${nameIn(b, forked)}, the fixer you started from your conversation, could not begin: the program other-program is not listed: list it under Programs in the garden's settings. Tend ended it, so it holds nothing: start it again from the brief, under a new key if you gave it one.`;
    expect([
      b.roster.archived().find((one) => one.id === forked)?.why,
      b.writer.doc().part(keyed),
      texts(b).filter((one) => one === told).length,
    ]).toEqual([why, { tendy: forked }, 1]);
    await b.stop();
  });

  test("a start from the conversation whose launch is refused while a run of it is live is not ended", async () => {
    const b = await bench(fakeWorld(FAKE_START), FORKS);
    const { starter } = await planning(b);
    const forked = startedTendy(await forkUnder(b, starter, starter));
    const live = await b.ran.launch({
      ...b.ran.live(starter)!.built,
      tendy: forked,
      resume: null,
      history: "new",
    });
    await turnEnds(b, starter);
    await until(() => b.program.launches().length === 3);
    await settle();
    expect([
      live.kind,
      b.ran.live(forked) !== null,
      b.roster.ended(forked),
    ]).toEqual(["launched", true, false]);
    await b.stop();
  });

  test("a starter whose program never named its conversation leaves its fork to start fresh, saying so in the roster's own words", async () => {
    const b = await bench(fakeWorld(FAKE_START), { ...FORKS, names: false });
    const starter = await unbriefedUnder(b, b.roster.root()!);
    b.program.play([
      { kind: "say", text: "the plan has three shelves" },
      { kind: "pause" },
    ]);
    await b.roster.say(
      {
        tendy: starter,
        words: "plan the shelves",
        id: sayOf("plan the shelves"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await working(b.roster, starter);
    const forked = startedTendy(await forkUnder(b, starter, starter));
    await turnEnds(b, starter);
    await until(() => texts(b).length === 2);
    expect([b.program.launches().at(-1)!.resume, texts(b).at(-1)]).toEqual([
      null,
      freshWords(
        b,
        forked,
        "builder",
        starter,
        "its program never named that conversation",
      ),
    ]);
    await b.stop();
  });

  test("a fork whose role moves to another program while it waits starts fresh on it, naming both programs and no id", async () => {
    const b = await bench(fakeWorld(FAKE_START), fixingOn([OTHER.program]));
    const { starter } = await planning(b);
    const forked = startedTendy(await forkUnder(b, starter, starter));
    const taken = await b.roster.takeRole(
      { tendy: forked, role: FIXER },
      PERSON,
      CALLER,
    );
    await turnEnds(b, starter);
    await until(() => texts(b).length === 2);
    expect([
      taken.kind,
      b.program.launches().at(-1)!.resume,
      texts(b).at(-1),
    ]).toEqual([
      "done",
      null,
      "The person changed your role from builder to fixer. Your tools and skills are now the fixer's.\n\n" +
        freshWords(
          b,
          forked,
          "fixer",
          starter,
          "that conversation is stand-in's and the role fixer now runs on other-program",
        ),
    ]);
    await b.stop();
  });

  test("when the fresh start a fork falls back to fails too, the note keeps why the fork was not taken", async () => {
    const b = await bench(fakeWorld(FAKE_START), fixingOn([]));
    const { starter } = await planning(b);
    const forked = startedTendy(await forkUnder(b, starter, starter));
    await b.roster.takeRole({ tendy: forked, role: FIXER }, PERSON, CALLER);
    await turnEnds(b, starter);
    await until(() => b.roster.ended(forked));
    await settle();
    expect([
      b.program.launches().length,
      (await notesOf(b, forked))
        .map((one) => (one as { words: string }).words)
        .find((words) => words.startsWith("Tend could not start")),
    ]).toEqual([
      1,
      `Tend could not start ${nameIn(b, forked)} as a fork of ${nameIn(b, starter)} (that conversation is stand-in's and the role fixer now runs on other-program), and starting it fresh failed too: the program other-program is not listed: list it under Programs in the garden's settings`,
    ]);
    await b.stop();
  });

  test("a fork asked before a restart of the daemon is taken after it, from the starter's conversation as it stands", async () => {
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake, FORKS);
    const { starter, held } = await planning(b);
    const forked = startedTendy(await forkUnder(b, starter, starter));
    await b.stop();
    const again = await bench(fake, FORKS);
    await until(() => again.program.deliveries().length === 1);
    expect([again.program.launches()[0]?.resume, texts(again)]).toEqual([
      { kind: "fork", token: held },
      [forkedWords(again, forked, starter)],
    ]);
    await again.stop();
  });

  test("the starter's next turn, queued behind the one that asked for the fork, waits until the fork is launched and told who it is", async () => {
    const b = await bench(fakeWorld(FAKE_START), FORKS);
    const { starter } = await planning(b);
    const forked = startedTendy(await forkUnder(b, starter, starter));
    await b.roster.say(
      {
        tendy: starter,
        words: "and the next shelf",
        id: sayOf("and the next shelf"),
        goes: "after",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await turnEnds(b, starter);
    await until(() => texts(b).length === 3);
    expect(texts(b)).toEqual([
      "plan the shelves",
      forkedWords(b, forked, starter),
      "and the next shelf",
    ]);
    await b.stop();
  });

  test("after a restart, the starter's carried-on turn waits until the fork it asked for is launched and told who it is", async () => {
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake, FORKS);
    const { starter } = await planning(b);
    const forked = startedTendy(await forkUnder(b, starter, starter));
    await b.stop();
    const again = await bench(fake, FORKS);
    const revived = await again.roster.revive(starter);
    await until(() => texts(again).length === 2);
    expect([
      revived.kind,
      texts(again).map((text) => text.split("\n\n").at(-1)),
    ]).toEqual([
      "revived",
      [forkedWords(again, forked, starter), CONTINUE_WORDS],
    ]);
    await again.stop();
  });

  test("a fork asked in a turn the person then stops is taken from the starter's conversation as it stands", async () => {
    const b = await bench(fakeWorld(FAKE_START), FORKS);
    const { starter, held } = await planning(b);
    const forked = startedTendy(await forkUnder(b, starter, starter));
    const stopping = await b.roster.stop(starter, PERSON);
    await until(() => texts(b).length === 2);
    expect([
      stopping.kind,
      b.program.launches().at(-1)!.resume,
      texts(b).at(-1),
    ]).toEqual([
      "stopped",
      { kind: "fork", token: held },
      forkedWords(b, forked, starter),
    ]);
    await b.stop();
  });

  test("a fork asked in a turn that ends in an error, its program gone, is taken from the starter's conversation as it stands", async () => {
    const b = await bench(fakeWorld(FAKE_START), FORKS);
    const { starter, held } = await planningThen(b, [
      { kind: "exit", code: 1 },
    ]);
    const forked = startedTendy(await forkUnder(b, starter, starter));
    await until(() => {
      b.program.carryOn();
      return texts(b).length === 2;
    });
    expect([
      b.ran.live(starter),
      b.program.launches().at(-1)!.resume,
      texts(b).at(-1),
    ]).toEqual([
      null,
      { kind: "fork", token: held },
      forkedWords(b, forked, starter),
    ]);
    await b.stop();
  });

  const READS_LATE: Setup = {
    ...OPEN,
    can: { ...NONE, fork: true },
    forksRead: "when-released",
  };
  const sayNow = (b: Bench, starter: TendyId, words: string): Promise<Answer> =>
    b.roster.say(
      {
        tendy: starter,
        words,
        id: sayOf(words),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
  const modes = (b: Bench): readonly (readonly [string, string])[] =>
    b.program.deliveries().map((one) => [one.mode, one.text] as const);
  const told = (b: Bench, forked: TendyId, starter: TendyId): Promise<void> =>
    until(() => texts(b).includes(forkedWords(b, forked, starter)));

  test("on a program that takes a message mid-turn, one sent after the fork call is held and starts the starter's next turn only once the fork is launched and told", async () => {
    const b = await bench(fakeWorld(FAKE_START), FORKS);
    const { starter } = await planning(b);
    const forked = startedTendy(await forkUnder(b, starter, starter));
    const said = await sayNow(b, starter, "say the plan again");
    await turnEnds(b, starter);
    await until(() => texts(b).length === 3);
    expect([said.kind, modes(b)]).toEqual([
      "queued",
      [
        ["prompt", "plan the shelves"],
        ["prompt", forkedWords(b, forked, starter)],
        ["prompt", "say the plan again"],
      ],
    ]);
    await b.stop();
  });

  test("on a program that reads the conversation it forks only after it is told, a message sent mid-turn after the fork call waits until the fork has read it", async () => {
    const b = await bench(fakeWorld(FAKE_START), READS_LATE);
    const { starter } = await planning(b);
    const forked = startedTendy(await forkUnder(b, starter, starter));
    const said = await sayNow(b, starter, "say the plan again");
    await turnEnds(b, starter);
    await told(b, forked, starter);
    await until(() => texts(b).length === 3);
    const beforeRead = texts(b).length;
    b.forkRead();
    await until(() => texts(b).length === 3);
    expect([said.kind, beforeRead, texts(b)]).toEqual([
      "queued",
      2,
      [
        "plan the shelves",
        forkedWords(b, forked, starter),
        "say the plan again",
      ],
    ]);
    await b.stop();
  });

  test("a message sent after the starter's turn ended, while its fork has not yet read the conversation, is queued until it has", async () => {
    const b = await bench(fakeWorld(FAKE_START), READS_LATE);
    const { starter } = await planning(b);
    const forked = startedTendy(await forkUnder(b, starter, starter));
    await turnEnds(b, starter);
    await told(b, forked, starter);
    const said = await sayNow(b, starter, "say the plan again");
    await until(() => texts(b).length === 3);
    const beforeRead = texts(b).length;
    b.forkRead();
    await until(() => texts(b).length === 3);
    expect([said.kind, beforeRead, texts(b).at(-1)]).toEqual([
      "queued",
      2,
      "say the plan again",
    ]);
    await b.stop();
  });

  test("a held message goes on once 30 seconds have passed on the clock, though the fork never read the conversation", async () => {
    const b = await bench(fakeWorld(FAKE_START), READS_LATE);
    const { starter } = await planning(b);
    const forked = startedTendy(await forkUnder(b, starter, starter));
    await sayNow(b, starter, "say the plan again");
    await turnEnds(b, starter);
    await told(b, forked, starter);
    b.fake.clock.advance(29_999);
    await until(() => texts(b).length === 3);
    const atTheBound = texts(b).length;
    b.fake.clock.advance(1);
    await until(() => texts(b).length === 3);
    expect([atTheBound, texts(b).at(-1)]).toEqual([2, "say the plan again"]);
    await b.stop();
  });

  test("two messages held behind a fork reach the starter in the order they were sent, after the fork's first words", async () => {
    const b = await bench(fakeWorld(FAKE_START), FORKS);
    const { starter } = await planning(b);
    const forked = startedTendy(await forkUnder(b, starter, starter));
    await sayNow(b, starter, "first, the top shelf");
    await sayNow(b, starter, "then, the bottom shelf");
    await turnEnds(b, starter);
    await until(() => texts(b).length === 4);
    expect(texts(b)).toEqual([
      "plan the shelves",
      forkedWords(b, forked, starter),
      "first, the top shelf",
      "then, the bottom shelf",
    ]);
    await b.stop();
  });

  const forkSteerWords = (
    b: Bench,
    forked: TendyId,
    starter: TendyId,
  ): string =>
    `${nameIn(b, starter)} started ${nameIn(b, forked)} as a fork of its conversation, and ${nameIn(b, forked)} has not begun yet: this message waits so that ${nameIn(b, forked)} does not carry it, and goes to ${nameIn(b, starter)} once ${nameIn(b, forked)} has begun or Tend stops waiting for ${nameIn(b, forked)}.`;

  test("a held message is not steered into the turn while the fork waits, and the person is told why", async () => {
    const b = await bench(fakeWorld(FAKE_START), FORKS);
    const { starter } = await planning(b);
    const forked = startedTendy(await forkUnder(b, starter, starter));
    await sayNow(b, starter, "say the plan again");
    const steered = await b.roster.steer({
      tendy: starter,
      id: sayOf("say the plan again"),
    });
    expect([refusalOf(steered), modes(b)]).toEqual([
      ["invalid", forkSteerWords(b, forked, starter)],
      [["prompt", "plan the shelves"]],
    ]);
    await b.stop();
  });

  test("a Tendy with no fork waiting on it still takes a message mid-turn at once", async () => {
    const b = await bench(fakeWorld(FAKE_START), FORKS);
    const { starter } = await planning(b);
    const said = await sayNow(b, starter, "say the plan again");
    expect([said.kind, modes(b)]).toEqual([
      "done",
      [
        ["prompt", "plan the shelves"],
        ["steer", "say the plan again"],
      ],
    ]);
    await b.stop();
  });

  test("a fork ended while it waits is never launched", async () => {
    const b = await bench(fakeWorld(FAKE_START), FORKS);
    const { starter } = await planning(b);
    const forked = startedTendy(await forkUnder(b, starter, starter));
    const ended = await b.roster.end(
      forked,
      { kind: "tendy", tendy: starter },
      "not needed after all",
    );
    await turnEnds(b, starter);
    await settle();
    expect([ended.kind, b.program.launches().length]).toEqual(["done", 1]);
    await b.stop();
  });

  const forksInWorktrees = async (): Promise<{
    readonly b: Bench;
    readonly setup: Setup;
    readonly starter: TendyId;
  }> => {
    const setup: Setup = { ...worktreeSetup(), can: { ...STEERS, fork: true } };
    const b = await bench(fakeWorld(FAKE_START), setup);
    choose(setup, b.roster.root()!, REMOTE);
    const { starter } = await planning(b);
    choose(setup, starter, REMOTE);
    return { b, setup, starter };
  };

  test("a message sent during the fork call, before the fork is kept, is held and not steered into the turn the fork is taken from", async () => {
    const { b, setup, starter } = await forksInWorktrees();
    setup.repo.stall(REMOTE);
    const calling = forkUnder(b, starter, starter);
    await settle();
    const said = await sayNow(b, starter, "say the plan again");
    setup.repo.mend(REMOTE);
    const forked = startedTendy(await calling);
    await turnEnds(b, starter);
    await until(() => texts(b).length === 3);
    expect([
      said.kind,
      modes(b).map(([mode]) => mode),
      texts(b)[0],
      texts(b)[1]?.startsWith(`You are ${nameIn(b, forked)} now`),
      texts(b)[2],
    ]).toEqual([
      "queued",
      ["prompt", "prompt", "prompt"],
      "plan the shelves",
      true,
      "say the plan again",
    ]);
    await b.stop();
  });

  test("a fork call refused after it was accepted lifts the hold, so a message mid-turn is steered in at once", async () => {
    const { b, setup, starter } = await forksInWorktrees();
    setup.repo.cut(REMOTE);
    const refused = await forkUnder(b, starter, starter);
    const said = await sayNow(b, starter, "say the plan again");
    expect([refused.kind, said.kind, modes(b)]).toEqual([
      "refused",
      "done",
      [
        ["prompt", "plan the shelves"],
        ["steer", "say the plan again"],
      ],
    ]);
    await b.stop();
  });

  test("a fork still being checked out when the person stops its starter, with an ask open, is taken once it is kept", async () => {
    const { b, setup, starter } = await forksInWorktrees();
    setup.repo.stall(REMOTE);
    const calling = forkUnder(b, starter, starter);
    await settle();
    b.waits.set(starter, {
      ask: CallId.spelled("ask-1"),
      since: new Date(FAKE_START).toISOString(),
      program: false,
    });
    await b.roster.stop(starter, PERSON);
    await until(() => b.roster.state(starter).kind === "waitingOnYou");
    setup.repo.mend(REMOTE);
    const forked = startedTendy(await calling);
    await until(() => texts(b).length === 2);
    expect([
      b.roster.state(starter).kind,
      b.program.launches().at(-1)?.resume?.kind,
      texts(b)[1]?.startsWith(`You are ${nameIn(b, forked)} now`),
    ]).toEqual(["waitingOnYou", "fork", true]);
    await b.stop();
  });

  test("a fork whose launch failed does not hold its starter: it is ended, its starter is told, and a message sent after reaches it", async () => {
    const b = await bench(fakeWorld(FAKE_START), fixingOn([]));
    const { starter } = await planning(b);
    const forked = startedTendy(await forkUnder(b, starter, starter));
    await b.roster.takeRole({ tendy: forked, role: FIXER }, PERSON, CALLER);
    await turnEnds(b, starter);
    await until(() => b.roster.ended(forked));
    const said = await sayNow(b, starter, "say the plan again");
    await until(() => texts(b).includes("say the plan again"));
    expect([said.kind, texts(b)]).toEqual([
      "done",
      [
        "plan the shelves",
        `${nameIn(b, forked)}, the fixer you started from your conversation, could not begin: the program other-program is not listed: list it under Programs in the garden's settings. Tend ended it, so it holds nothing: start it again from the brief, under a new key if you gave it one.`,
        "say the plan again",
      ],
    ]);
    await b.stop();
  });

  test("after a restart, a message held behind a kept fork is held again, then goes once, after the fork's first words", async () => {
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake, READS_LATE);
    const { starter } = await planning(b);
    const forked = startedTendy(await forkUnder(b, starter, starter));
    await sayNow(b, starter, "say the plan again");
    await b.stop();
    const again = await bench(fake, READS_LATE);
    await again.roster.revive(starter);
    await told(again, forked, starter);
    await settle();
    const beforeRead = texts(again).filter((text) =>
      text.includes("say the plan again"),
    ).length;
    again.forkRead();
    await until(() =>
      texts(again).some((text) => text.includes("say the plan again")),
    );
    await settle();
    const said = texts(again).filter((text) =>
      text.includes("say the plan again"),
    );
    expect([
      beforeRead,
      texts(again)[0],
      said.length,
      texts(again).findIndex((text) => text.includes("say the plan again")) > 0,
    ]).toEqual([0, forkedWords(again, forked, starter), 1, true]);
    await again.stop();
  });

  test("a held message pressed to steer after the starter's turn ended, while its fork has not read the conversation, is refused in the same words", async () => {
    const b = await bench(fakeWorld(FAKE_START), {
      ...READS_LATE,
      can: { ...STEERS, fork: true },
    });
    const { starter } = await planning(b);
    const forked = startedTendy(await forkUnder(b, starter, starter));
    await turnEnds(b, starter);
    await told(b, forked, starter);
    await sayNow(b, starter, "say the plan again");
    const steered = await b.roster.steer({
      tendy: starter,
      id: sayOf("say the plan again"),
    });
    expect([refusalOf(steered), texts(b)]).toEqual([
      ["invalid", forkSteerWords(b, forked, starter)],
      ["plan the shelves", forkedWords(b, forked, starter)],
    ]);
    await b.stop();
  });

  test("the person can still stop a starter while its message is held for the fork, and the message comes back to them", async () => {
    const b = await bench(fakeWorld(FAKE_START), FORKS);
    const { starter } = await planning(b);
    startedTendy(await forkUnder(b, starter, starter));
    await sayNow(b, starter, "say the plan again");
    const stopped = await b.roster.stop(starter, PERSON);
    expect([stopped, modes(b)]).toEqual([
      {
        kind: "stopped",
        withdrawn: [{ words: "say the plan again", files: [] }],
      },
      [["prompt", "plan the shelves"]],
    ]);
    await b.stop();
  });

  const heldForFork = (
    b: Bench,
    forked: TendyId,
    starter: TendyId,
  ): Answer => ({
    kind: "queued",
    condition: {
      waitsFor: `${nameIn(b, forked)} to start as a fork of ${nameIn(b, starter)}'s conversation`,
      on: { kind: "delivery" },
    },
  });

  test("a message sent mid-turn after the fork call is answered as waiting for the fork, by its name", async () => {
    const b = await bench(fakeWorld(FAKE_START), FORKS);
    const { starter } = await planning(b);
    const forked = startedTendy(await forkUnder(b, starter, starter));
    const said = await sayNow(b, starter, "say the plan again");
    expect(said).toEqual(heldForFork(b, forked, starter));
    await b.stop();
  });

  test("a message sent after the starter's turn ended, while its fork has not read the conversation, is answered as waiting for the fork, by its name", async () => {
    const b = await bench(fakeWorld(FAKE_START), READS_LATE);
    const { starter } = await planning(b);
    const forked = startedTendy(await forkUnder(b, starter, starter));
    await turnEnds(b, starter);
    await told(b, forked, starter);
    const said = await sayNow(b, starter, "say the plan again");
    expect(said).toEqual(heldForFork(b, forked, starter));
    await b.stop();
  });

  test("while its starter's turn is held open, the fork's own view and its row in the sidebar say it waits for that turn to end", async () => {
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake, FORKS);
    const { starter } = await planning(b);
    const forked = startedTendy(await forkUnder(b, starter, starter));
    const data = b.roster.data();
    const rows = (all: readonly TendyRowView[]): readonly TendyRowView[] =>
      all.flatMap((row) => [row, ...rows(row.started)]);
    const row = rows(
      gardenTreeOf(data, fake.world.clock.now())?.gardens ?? [],
    ).find((each) => each.id === forked);
    const facts = gardenFactsOf(
      { kind: "tendy", tendy: forked },
      data,
      fake.world.clock.now(),
    );
    const waits = `waits for ${nameIn(b, starter)}'s turn to end`;
    expect([
      b.roster.state(starter).kind,
      row?.line,
      facts.header.facts[0],
      facts.details.state[0],
    ]).toEqual(["working", waits, waits, `W${waits.slice(1)}`]);
    await turnEnds(b, starter);
    await b.stop();
  });

  test("words kept for a Tendy that could not start say on the live line that they wait for you, not that a turn is on its way", async () => {
    const setup = { ...OPEN, hasToSay: true, launches: "none" as const };
    const b = await bench(fakeWorld(FAKE_START), setup);
    const tendy = await builderUnder(b, b.roster.root()!);
    await b.roster.say(
      {
        tendy,
        words: "and sand it",
        id: sayOf("sand"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    const before = await queuedOn(b, tendy);
    setup.hasToSay = false;
    await b.roster.goesOn(tendy);
    expect(before).toEqual([["and sand it", { kind: "queued" }]]);
    expect(await queuedOn(b, tendy)).toEqual([
      ["and sand it", { kind: "held", waitsFor: "you to send it something" }],
    ]);
    await b.stop();
  });

  const couldNotStart = async () => {
    const setup = { ...OPEN, hasToSay: true, launches: "none" as const };
    const fake = fakeWorld(FAKE_START);
    const b = { ...(await bench(fake, setup)), fake };
    const tendy = await builderUnder(b, b.roster.root()!);
    await b.roster.say(
      {
        tendy,
        words: "and sand it",
        id: sayOf("sand"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await b.talks.keepWords(tendy, fromTend("Fern is done", "mail"));
    setup.hasToSay = false;
    await b.roster.goesOn(tendy);
    return { b, tendy, note: fromTend("It is morning", "fyi") };
  };

  test("a note that comes after words were kept for a Tendy that could not start leaves them waiting for you", async () => {
    const { b, tendy, note } = await couldNotStart();
    await b.talks.fyi(tendy, note);
    const waits = { kind: "held", waitsFor: "you to send it something" };
    expect(await queuedOn(b, tendy)).toEqual([
      ["and sand it", waits],
      ["Fern is done", waits],
      ["It is morning", { kind: "fyi" }],
    ] as never);
    await b.stop();
  });

  test("after a restart, mail kept for a Tendy you stopped is still shown, and still waits for you to resume it", async () => {
    const { b, tendy } = await couldNotStart();
    await b.talks.stopPending(tendy);
    const name = nameIn(b, tendy);
    await b.stop();
    const again = await bench(b.fake);
    const shown = await queuedOn(again, tendy);
    await again.stop();
    expect(shown).toEqual([
      [
        "Fern is done",
        { kind: "held", waitsFor: `you to resume ${name}, which you stopped` },
      ],
    ]);
  });

  test("after a restart that could not start it, mail that comes for a Tendy leaves the words kept before waiting for it to start, not for a turn", async () => {
    const { b, tendy } = await couldNotStart();
    await b.stop();
    const again = await bench(b.fake);
    await parkedOn(again, tendy, "The shelf is up");
    const shown = await queuedOn(again, tendy);
    await again.stop();
    const waits = { kind: "held", waitsFor: "this agent to start" } as const;
    expect(shown).toEqual([
      ["and sand it", waits],
      ["Fern is done", waits],
      ["The shelf is up", waits],
    ]);
  });

  test("a stop of a Tendy at rest takes your words back, and what stays says it waits for you to resume it, not that a turn is on its way", async () => {
    const { b, tendy } = await couldNotStart();
    await b.talks.stopPending(tendy);
    expect([
      await b.talks.wordsWaiting(tendy),
      await b.talks.keepsWords(tendy),
    ]).toEqual([false, true]);
    expect(await queuedOn(b, tendy)).toEqual([
      [
        "Fern is done",
        {
          kind: "held",
          waitsFor: `you to resume ${nameIn(b, tendy)}, which you stopped`,
        },
      ],
    ]);
    await b.stop();
  });

  test("two messages sent while the fork is held say on the live line that they wait for the fork, and once it has begun and the first starts a turn, the second is only queued behind it", async () => {
    const b = await bench(fakeWorld(FAKE_START), {
      ...OPEN,
      can: { ...NONE, fork: true },
    });
    const { starter } = await planning(b);
    const forked = startedTendy(await forkUnder(b, starter, starter));
    b.program.play([{ kind: "say", text: "I am the fork" }]);
    b.program.play([
      { kind: "say", text: "the plan again" },
      { kind: "pause" },
    ]);
    await sayNow(b, starter, "say the plan again");
    await sayNow(b, starter, "and the shelves");
    const held: SayWaits = {
      kind: "held",
      waitsFor: `${nameIn(b, forked)} to start as a fork of ${nameIn(b, starter)}'s conversation`,
    };
    const whileHeld = await queuedOn(b, starter);
    await until(() => {
      if (!texts(b).includes(forkedWords(b, forked, starter)))
        b.program.carryOn();
      return texts(b).includes("say the plan again");
    });
    expect([whileHeld, await queuedOn(b, starter)]).toEqual([
      [
        ["say the plan again", held],
        ["and the shelves", held],
      ],
      [["and the shelves", { kind: "queued" }]],
    ]);
    await b.stop();
  });
});

describe("a forked Tendy's conversation reads, above its own, the conversation it was forked from", () => {
  const FORKS: Setup = { ...OPEN, can: { ...STEERS, fork: true } };
  const until = async (holds: () => boolean): Promise<void> => {
    for (let tries = 0; tries < 500 && !holds(); tries += 1) await settle();
  };
  const texts = (b: Bench): readonly string[] =>
    b.program.deliveries().map((one) => one.text);
  const turnEnds = (b: Bench, starter: TendyId): Promise<void> =>
    until(() => {
      b.program.carryOn();
      return b.roster.state(starter).kind === "idle";
    });
  const told = (b: Bench, count: number): Promise<void> =>
    until(() => texts(b).length === count);
  const forkOf = async (b: Bench, starter: TendyId): Promise<TendyId> =>
    startedTendy(
      await b.roster.startForked(
        {
          name: null,
          role: BUILDER,
          parent: b.roster.root()!,
          brief: "build the first shelf",
          machine: "local",
          route: null,
          works: { kind: "garden" },
          once: null,
          reads: { kind: "tip" },
          tells: "nobody",
          reach: "all",
        },
        starter,
      ),
    );
  const turn = async (
    b: Bench,
    tendy: TendyId,
    words: string,
    answer: string,
  ): Promise<void> => {
    b.program.play([{ kind: "say", text: answer }]);
    await b.roster.say(
      { tendy, words, id: sayOf(words), goes: "now", files: [], pointed: [] },
      [],
      "here",
    );
    await rested(b, tendy);
  };
  const forkingTurn = async (
    b: Bench,
    tendy: TendyId,
    words: string,
  ): Promise<TendyId> => {
    b.program.play([
      { kind: "say", text: `${words}, and a fork takes it on` },
      { kind: "pause" },
    ]);
    await b.roster.say(
      { tendy, words, id: sayOf(words), goes: "now", files: [], pointed: [] },
      [],
      "here",
    );
    await working(b.roster, tendy);
    const fork = await forkOf(b, tendy);
    await turnEnds(b, tendy);
    return fork;
  };

  type Part =
    | { readonly name: string; readonly rows: readonly Json[] }
    | { readonly unreadable: string };

  const partsAbove = async (
    b: Bench,
    tendy: TendyId,
    at: AboveAt | null,
    parts: readonly Part[],
  ): Promise<readonly Part[]> => {
    const read: Above = await b.roster.above(tendy, at);
    if (read.kind === "none") return parts;
    if (read.kind === "unreadable") return [{ unreadable: read.why }, ...parts];
    const rows = read.rows
      .map((one) => one.row as Json)
      .filter((row) => (row as { kind: string }).kind !== "turn");
    const last = parts[0];
    const joined: readonly Part[] =
      last !== undefined && "name" in last && last.name === read.name
        ? [
            { name: read.name, rows: [...rows, ...last.rows] },
            ...parts.slice(1),
          ]
        : [{ name: read.name, rows }, ...parts];
    return read.older === null
      ? joined
      : partsAbove(b, tendy, read.older, joined);
  };

  const fernTalks = async (
    b: Bench,
  ): Promise<{
    readonly fern: TendyId;
    readonly moss: TendyId;
    readonly atFork: readonly Json[];
  }> => {
    const fern = await unbriefedUnder(b, b.roster.root()!);
    await named(b, fern);
    await turn(b, fern, "plan the first shelf", "the first shelf holds jam");
    await turn(
      b,
      fern,
      "plan the second shelf",
      "the second shelf holds honey",
    );
    const moss = await forkingTurn(b, fern, "plan the third shelf");
    await told(b, 4);
    const atFork = await b.rows(fern);
    return { fern, moss, atFork };
  };

  test("Fern talks three turns and forks Moss: Moss reads Fern's three turns as Fern's, then its own first words from Tend, and none of what Fern says after", async () => {
    const b = await bench(fakeWorld(FAKE_START), FORKS);
    const { fern, moss, atFork } = await fernTalks(b);
    await turn(
      b,
      fern,
      "plan the fourth shelf",
      "the fourth shelf stays empty",
    );
    const parts = await partsAbove(b, moss, null, []);
    const own = await b.rows(moss);
    const person = atFork
      .filter((one) => (one as { kind: string }).kind === "person")
      .map((one) => (one as { words: string }).words);
    expect([
      parts,
      person,
      JSON.stringify(own[0]).includes(
        `Everything above this message was ${nameIn(b, fern)}'s conversation`,
      ),
      JSON.stringify(parts).includes("fourth"),
    ]).toEqual([
      [{ name: nameIn(b, fern), rows: atFork }],
      ["plan the first shelf", "plan the second shelf", "plan the third shelf"],
      true,
      false,
    ]);
    await b.stop();
  });

  test("Moss forks Poppy: Poppy reads Fern's part up to Moss's fork, then Moss's part up to its own, then its own", async () => {
    const b = await bench(fakeWorld(FAKE_START), FORKS);
    const { fern, moss, atFork } = await fernTalks(b);
    await turn(b, moss, "build the jam shelf", "the jam shelf is built");
    const poppy = await forkingTurn(b, moss, "split the honey shelf");
    await told(b, 7);
    const mossAtFork = await b.rows(moss);
    expect(await partsAbove(b, poppy, null, [])).toEqual([
      { name: nameIn(b, fern), rows: atFork },
      { name: nameIn(b, moss), rows: mossAtFork },
    ]);
    await b.stop();
  });

  test("Fern ends and is archived: Moss still reads Fern's part, under Fern's name", async () => {
    const b = await bench(fakeWorld(FAKE_START), FORKS);
    const { fern, moss, atFork } = await fernTalks(b);
    const ended = await b.roster.end(fern, PERSON, "the plan is done");
    expect([
      ended.kind,
      b.roster.archived().some((one) => one.id === fern),
      await partsAbove(b, moss, null, []),
    ]).toEqual(["done", true, [{ name: nameIn(b, fern), rows: atFork }]]);
    await b.stop();
  });

  test("when Fern's record cannot be read, one line says so in words with Fern's name and no id, and Moss's own turns still read", async () => {
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake, FORKS);
    const { fern, moss } = await fernTalks(b);
    const name = nameIn(b, fern);
    const own = await b.rows(moss);
    await b.stop();
    const broken = `/under/conversations/${fern}/rows.ndjson`;
    const files: Files = {
      ...fake.files,
      read: async (path) =>
        path === broken
          ? Promise.reject(new FileError("other", path, "the disk refused it"))
          : fake.files.read(path),
    };
    const again = await bench(
      { ...fake, world: { ...fake.world, files } },
      { ...FORKS, reported: [] },
    );
    const parts = await partsAbove(again, moss, null, []);
    expect([
      parts,
      JSON.stringify(parts).includes(String(fern)),
      await again.rows(moss),
    ]).toEqual([
      [
        {
          unreadable: `${name}'s conversation could not be read, so what ${nameIn(again, moss)} was forked from is not shown.`,
        },
      ],
      false,
      own,
    ]);
    await again.stop();
  });

  test("when Fern is deleted for good, one line says the conversation Moss was forked from is gone", async () => {
    const b = await bench(fakeWorld(FAKE_START), FORKS);
    const { fern, moss } = await fernTalks(b);
    await b.roster.end(fern, PERSON, "the plan is done");
    const forgotten = await b.roster.forget(fern, PERSON);
    expect([forgotten.kind, await partsAbove(b, moss, null, [])]).toEqual([
      "done",
      [
        {
          unreadable: `The Tendy ${nameIn(b, moss)} was forked from was deleted, so its conversation is gone.`,
        },
      ],
    ]);
    await b.stop();
  });

  test("a Tendy started fresh reads nothing above, and so does a fork whose starter ended before its turn did", async () => {
    const b = await bench(fakeWorld(FAKE_START), FORKS);
    const fresh = await builderUnder(b, b.roster.root()!);
    const fern = await unbriefedUnder(b, b.roster.root()!);
    await named(b, fern);
    b.program.play([
      { kind: "say", text: "the plan has three shelves" },
      { kind: "pause" },
    ]);
    await b.roster.say(
      {
        tendy: fern,
        words: "plan the shelves",
        id: sayOf("plan the shelves"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await working(b.roster, fern);
    const unforked = await forkOf(b, fern);
    await b.roster.end(fern, PERSON, "the plan is done");
    await until(() =>
      texts(b).some((one) => one.includes("so you start fresh")),
    );
    expect([
      await b.roster.above(fresh, null),
      await b.roster.above(unforked, null),
    ]).toEqual([{ kind: "none" }, { kind: "none" }]);
    await b.stop();
  });

  test("words are found in a fork's own messages and in what it was forked from up to the fork, oldest conversation first, and in nothing its starter said after", async () => {
    const b = await bench(fakeWorld(FAKE_START), FORKS);
    const fern = await unbriefedUnder(b, b.roster.root()!);
    await named(b, fern);
    const moss = await forkingTurn(b, fern, "count the plum shelves");
    await told(b, 2);
    await turn(b, fern, "and the plum jars", "the plum jars are counted");
    await turn(b, moss, "build the plum shelf", "it stands");
    const { found, near } = await b.roster.lookUp(moss, "plum");
    const saidAt = async (tendy: TendyId, words: string) =>
      (await b.talks.pages(tendy).page(null)).rows
        .filter(
          (one) =>
            (one.row.kind === "person" || one.row.kind === "agent") &&
            one.row.words.includes(words),
        )
        .map((one) => one.n);
    expect(found).toEqual([
      { tendy: fern, rows: await saidAt(fern, "plum shelves") },
      { tendy: moss, rows: await saidAt(moss, "plum shelf") },
    ]);
    expect(near).toEqual([]);
    expect(found.every((one) => one.rows.length > 0)).toBe(true);
    expect(await b.roster.lookUp(moss, "shelves pulm")).toEqual({
      found: [
        { tendy: fern, rows: found[0]!.rows },
        { tendy: moss, rows: [] },
      ],
      near: ["plum", "shelves"],
    });
    await b.stop();
  });

  test("a restart of the daemon between the fork call and the fork's first words keeps whom it was forked from and where", async () => {
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake, FORKS);
    const fern = await unbriefedUnder(b, b.roster.root()!);
    await named(b, fern);
    b.program.play([
      { kind: "say", text: "the plan has three shelves" },
      { kind: "pause" },
    ]);
    await b.roster.say(
      {
        tendy: fern,
        words: "plan the shelves",
        id: sayOf("plan the shelves"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    await working(b.roster, fern);
    const moss = await forkOf(b, fern);
    await b.stop();
    const again = await bench(fake, FORKS);
    await until(() => again.program.deliveries().length === 1);
    await settle();
    const parts = await partsAbove(again, moss, null, []);
    expect(parts).toEqual([
      { name: nameIn(again, fern), rows: await again.rows(fern) },
    ]);
    await again.stop();
  });

  test("opening a fork of a long conversation reads none of its starter's, and its starter's part comes a page at a time", async () => {
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake, FORKS);
    const fern = await unbriefedUnder(b, b.roster.root()!);
    await named(b, fern);
    for (const shelf of Array.from({ length: 120 }, (_, n) => n))
      await b.talks.note(fern, `shelf ${shelf} is counted`);
    const moss = await forkingTurn(b, fern, "plan the shelves");
    await told(b, 2);
    const whole = await b.talks.pages(fern).mark();
    await b.stop();
    const fernsRows = `/under/conversations/${fern}/rows.ndjson`;
    const reads: string[] = [];
    const files: Files = {
      ...fake.files,
      read: async (path) => {
        reads.push(path);
        return fake.files.read(path);
      },
    };
    const again = await bench(
      { ...fake, world: { ...fake.world, files } },
      FORKS,
    );
    await again.talks.pages(moss).page(null);
    const opened = reads.filter((path) => path === fernsRows).length;
    const first = await again.roster.above(moss, null);
    const second =
      first.kind === "read" && first.older !== null
        ? await again.roster.above(moss, first.older)
        : first;
    expect([
      opened,
      first.kind === "read" ? first.rows.length : 0,
      second.kind === "read" ? second.rows.length : 0,
      first.kind === "read" && first.older !== null,
      whole > 100,
    ]).toEqual([0, 50, 50, true, true]);
    await again.stop();
  });
});

describe("a garden snoozed in this machine's Backyard", () => {
  const UNTIL = new Date(FAKE_START + 60 * 60_000).toISOString() as At;
  const NOTHING_TOLD = () => ({ why: "asked" as const, alone: 0, waiting: 0 });

  test("a helper is never snoozed alone: it stands under the Tendy it helps", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const lead = await builderUnder(b, b.roster.root()!);
    const helper = await helperOf(b, lead);
    const snoozed = await b.roster.snoozeInto({
      garden: helper,
      until: UNTIL,
      by: PERSON,
      why: "",
      above: [],
      role: GARDENER,
    });
    expect([
      snoozed.kind,
      recordOf(b, helper).parent,
      b.roster.backyard(),
    ]).toEqual(["refused", lead, null]);
    await b.stop();
  });

  test("while G sleeps, M, the Tendy whose garden it grew in, renames it, changes its role, and ends it, so its deletion waits in M, and the Backyard's Tendy is refused each", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const m = await builderUnder(b, b.roster.root()!);
    const g = await builderUnder(b, m);
    await b.roster.snoozeInto({
      garden: g,
      until: UNTIL,
      by: PERSON,
      why: "",
      above: [],
      role: GARDENER,
    });
    const yard: Hand = { kind: "tendy", tendy: b.roster.backyard()! };
    const byM: Hand = { kind: "tendy", tendy: m };
    const yardTries = [
      await b.roster.rename({ tendy: g, name: "Fen" }, yard),
      await b.roster.takeRole({ tendy: g, role: FIXER }, yard, CALLER),
      await b.roster.end(g, yard, "not needed"),
    ].map(kindOf);
    const mDoes = [
      await b.roster.rename({ tendy: g, name: "Fen" }, byM),
      await b.roster.takeRole({ tendy: g, role: FIXER }, byM, CALLER),
      await b.roster.end(g, byM, "not needed"),
    ].map(kindOf);
    expect([
      yardTries,
      mDoes,
      b.roster.deletionsWaiting().map((one) => [one.garden, one.tendy]),
    ]).toEqual([
      ["denied", "denied", "denied"],
      ["done", "done", "done"],
      [[m, g]],
    ]);
    await b.stop();
  });

  test("while G sleeps, its own Tendy starts a new Tendy beside itself in M, the garden it grew in, and never in the Backyard: a start there is refused naming the garden the asker stands in, by name and id", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const home = b.roster.root()!;
    const m = await builderUnder(b, home);
    const g = await builderUnder(b, m);
    await b.roster.snoozeInto({
      garden: g,
      until: UNTIL,
      by: PERSON,
      why: "",
      above: [],
      role: GARDENER,
    });
    const besideG = await builderUnder(b, m, { kind: "tendy", tendy: g });
    const yard = b.roster.backyard()!;
    const inYard = (by: Hand): Promise<Answer> =>
      b.roster.start(
        {
          name: null,
          role: BUILDER,
          parent: yard,
          brief: "build the shelf",
          machine: "local",
          route: null,
          works: { kind: "garden" },
          once: null,
          reads: { kind: "tip" },
          tells: "nobody",
          reach: "all",
        },
        by,
        null,
      );
    const nameOf = (id: TendyId): string =>
      b.roster.roster().entries.find((one) => one.id === id)!.name;
    const holds = intoBackyardWords(BACKYARD_NAME);
    expect([
      recordOf(b, besideG).parent,
      refusalOf(await inYard({ kind: "tendy", tendy: g })),
      refusalOf(await inYard({ kind: "tendy", tendy: yard })),
      refusalOf(await inYard({ kind: "tendy", tendy: home })),
      refusalOf(await inYard(PERSON)),
    ]).toEqual([
      m,
      [
        "invalid",
        `${holds}: start it beside you in the garden you stand in, ${nameOf(m)} (${m})`,
      ],
      [
        "invalid",
        `${holds}: start it beside you in the garden you stand in, ${nameOf(home)} (${home})`,
      ],
      [
        "invalid",
        `${holds}: start it inside your own garden, under your own id ${home}`,
      ],
      ["invalid", `${holds}: start it in a garden`],
    ]);
    await b.stop();
  });

  test("when the garden G grew in ends while G sleeps, the living garden G would wake into is above it: its Tendy renames G, and the ended Tendy is above no one", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const home = b.roster.root()!;
    const m = await builderUnder(b, home);
    const g = await builderUnder(b, m);
    await b.roster.snoozeInto({
      garden: g,
      until: UNTIL,
      by: PERSON,
      why: "",
      above: [home],
      role: GARDENER,
    });
    expect((await b.roster.end(m, PERSON, "its work is done")).kind).toBe(
      "done",
    );
    const entry = b.roster.roster().entries.find((one) => one.id === g)!;
    const renamed = await b.roster.rename(
      { tendy: g, name: "Fen" },
      { kind: "tendy", tendy: home },
    );
    expect([
      entry.snooze.kind === "snoozed" ? entry.snooze.grewIn : null,
      b.roster.grewIn(g),
      kindOf(renamed),
    ]).toEqual([home, home, "done"]);
    await b.stop();
  });

  test("when the garden G grew in has ended, the living garden G would wake into ends G, keeps it among its own ended, and its deletion waits there", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const home = b.roster.root()!;
    const m = await builderUnder(b, home);
    const g = await builderUnder(b, m);
    await b.roster.snoozeInto({
      garden: g,
      until: UNTIL,
      by: PERSON,
      why: "",
      above: [home],
      role: GARDENER,
    });
    expect((await b.roster.end(m, PERSON, "its work is done")).kind).toBe(
      "done",
    );
    const byHome: Hand = { kind: "tendy", tendy: home };
    const ended = kindOf(await b.roster.end(g, byHome, "not needed"));
    expect([
      ended,
      b.roster.archived().find((one) => one.id === g)?.parent,
      b.roster.deletionsWaiting().map((one) => [one.garden, one.tendy]),
    ]).toEqual(["done", home, [[home, g]]]);
    await b.stop();
  });

  test("F sleeping inside a sleeping T, with T ended, has T's own garden above it, never the Backyard", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const home = b.roster.root()!;
    const m = await builderUnder(b, home);
    const t = await builderUnder(b, m);
    const f = await builderUnder(b, t);
    await b.roster.snoozeInto({
      garden: t,
      until: UNTIL,
      by: PERSON,
      why: "",
      above: [home],
      role: GARDENER,
    });
    await b.roster.snoozeInto({
      garden: f,
      until: UNTIL,
      by: PERSON,
      why: "",
      above: [m, home],
      role: GARDENER,
    });
    expect((await b.roster.end(t, PERSON, "its work is done")).kind).toBe(
      "done",
    );
    const entry = b.roster.roster().entries.find((one) => one.id === f)!;
    expect([
      entry.snooze.kind === "snoozed" ? entry.snooze.grewIn : null,
      b.roster.grewIn(f),
    ]).toEqual([m, m]);
    await b.stop();
  });

  describe("that grew in a garden of another machine", () => {
    const SORREL: RosterEntry = {
      id: TendyId.spelled("t-sorrel"),
      name: "Sorrel",
      role: BUILDER,
      parent: null,
      machine: "devbox" as MachineId,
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
    };

    const snoozedIn = async () => {
      const elsewhere: RosterEntry[] = [];
      const endedElsewhere = new Map<TendyId, string>();
      const b = await bench(fakeWorld(FAKE_START), {
        ...OPEN,
        elsewhere,
        endedElsewhere,
      });
      const home = b.roster.root()!;
      elsewhere.push({ ...SORREL, parent: home });
      const g = await builderUnder(b, SORREL.id);
      const snooze = () =>
        b.roster.snoozeInto({
          garden: g,
          until: UNTIL,
          by: PERSON,
          why: "",
          above: [home],
          role: GARDENER,
        });
      await snooze();
      return { b, home, g, elsewhere, endedElsewhere, snooze };
    };

    test("stands in that garden while its machine does not list it, stays snoozed at its time, and wakes there once it is listed again", async () => {
      const { b, home, g, elsewhere } = await snoozedIn();
      const listed = elsewhere.splice(0);
      const grewIn = b.roster.grewIn(g);
      const early = await b.roster.wakeOut(g, NOTHING_TOLD, "anyoneElse");
      const asleep = b.roster.snoozes().has(g);
      elsewhere.push(...listed);
      const woke = await b.roster.wakeOut(g, NOTHING_TOLD, "anyoneElse");
      await b.stop();
      expect([
        grewIn,
        early,
        asleep,
        woke.kind === "woken" ? woke.woken.parent : woke.kind,
      ]).toEqual([SORREL.id, { kind: "unheard", into: home }, true, SORREL.id]);
    });

    test("goes into the next garden up where the person at this computer wakes it while its machine does not list that garden", async () => {
      const { b, home, g, elsewhere } = await snoozedIn();
      elsewhere.splice(0);
      const woke = await b.roster.wakeOut(g, NOTHING_TOLD, "personHere");
      const parent = recordOf(b, g).parent;
      await b.stop();
      expect([
        woke.kind === "woken"
          ? [woke.woken.grewIn, woke.woken.parent]
          : woke.kind,
        parent,
      ]).toEqual([[SORREL.id, home], home]);
    });

    test("stands in that garden once its machine says that it has ended, until the person at this computer wakes it", async () => {
      const { b, home, g, elsewhere, endedElsewhere } = await snoozedIn();
      elsewhere.splice(0);
      endedElsewhere.set(SORREL.id, SORREL.name);
      const grewIn = b.roster.grewIn(g);
      const early = await b.roster.wakeOut(g, NOTHING_TOLD, "anyoneElse");
      const woke = await b.roster.wakeOut(g, NOTHING_TOLD, "personHere");
      await b.stop();
      expect([
        grewIn,
        early,
        woke.kind === "woken" ? woke.woken.parent : woke.kind,
      ]).toEqual([SORREL.id, { kind: "unheard", into: home }, home]);
    });

    test("ended while its machine does not list that garden, is kept as ended in it", async () => {
      const { b, g, elsewhere } = await snoozedIn();
      elsewhere.splice(0);
      const ended = await b.roster.end(g, PERSON, "not needed");
      const kept = b.roster.archived().find((one) => one.id === g);
      await b.stop();
      expect([ended.kind, kept?.parent]).toEqual(["done", SORREL.id]);
    });
  });

  test("when the garden G grew in ended here and was deleted for good, G wakes at its time in the next garden up", async () => {
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake);
    const home = b.roster.root()!;
    const m = await builderUnder(b, home);
    const g = await builderUnder(b, m);
    const beside = await builderUnder(b, home);
    await b.roster.snoozeInto({
      garden: g,
      until: UNTIL,
      by: PERSON,
      why: "",
      above: [home],
      role: GARDENER,
    });
    await b.roster.end(m, PERSON, "its work is done");
    const deleted = await b.roster.forget(m, PERSON);
    const before = b.roster.grewIn(g);
    await b.stop();
    const again = await bench(fake);
    const grewIn = again.roster.grewIn(g);
    const woke = await again.roster.wakeOut(g, NOTHING_TOLD, "anyoneElse");
    await again.stop();
    expect([
      deleted.kind,
      before,
      grewIn,
      woke.kind === "woken" ? [woke.woken.parent, woke.woken.after] : woke.kind,
    ]).toEqual(["done", home, home, [home, beside]]);
  });

  test("a garden woken twice before its first notice is raised owes both notices, and telling one leaves the other owed", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const m = await builderUnder(b, b.roster.root()!);
    const g = await builderUnder(b, m);
    const snoozeAndWake = async (): Promise<string> => {
      await b.roster.snoozeInto({
        garden: g,
        until: UNTIL,
        by: PERSON,
        why: "",
        above: [],
        role: GARDENER,
      });
      const woke = await b.roster.wakeOut(g, NOTHING_TOLD, "anyoneElse");
      return woke.kind === "woken" ? woke.woken.id : woke.kind;
    };
    const first = await snoozeAndWake();
    const second = await snoozeAndWake();
    const both = b.roster.woken().map((one) => [one.grown, one.id]);
    await b.roster.wokenTold(first);
    const left = b.roster.woken().map((one) => one.id);
    await b.stop();
    expect([first === second, both, left]).toEqual([
      false,
      [
        [g, first],
        [g, second],
      ],
      [second],
    ]);
  });

  test("every touch of the roster sees a snoozed garden under the Backyard and only a snoozed one there, through the snooze, the wake and an end while asleep", async () => {
    const b = await bench(fakeWorld(FAKE_START));
    const m = await builderUnder(b, b.roster.root()!);
    const g = await builderUnder(b, m);
    const f = await builderUnder(b, m);
    const from = b.sightings().length;
    await b.roster.snoozeInto({
      garden: g,
      until: UNTIL,
      by: PERSON,
      why: "",
      above: [],
      role: GARDENER,
    });
    await b.roster.snoozeInto({
      garden: f,
      until: UNTIL,
      by: PERSON,
      why: "",
      above: [],
      role: GARDENER,
    });
    await b.roster.wakeOut(g, NOTHING_TOLD, "anyoneElse");
    await b.roster.end(f, PERSON, "not needed");
    const torn = b
      .sightings()
      .slice(from)
      .flatMap((seen) =>
        seen.gardens
          .filter(
            ([, parent, asleep]) =>
              asleep !== (seen.backyard !== null && parent === seen.backyard),
          )
          .map(([id]) => id),
      );
    expect([b.sightings().length > from, torn]).toEqual([true, []]);
    await b.stop();
  });

  test("a garden woken while its end is under way is kept ended where it woke to, and comes back there when restored", async () => {
    const reached = Promise.withResolvers<void>();
    const gate = Promise.withResolvers<void>();
    const b = await bench(fakeWorld(FAKE_START), {
      ...OPEN,
      forgetting: async () => {
        reached.resolve();
        await gate.promise;
      },
    });
    const m = await builderUnder(b, b.roster.root()!);
    const g = await builderUnder(b, m);
    await b.roster.snoozeInto({
      garden: g,
      until: UNTIL,
      by: PERSON,
      why: "",
      above: [],
      role: GARDENER,
    });
    const ending = b.roster.end(g, PERSON, "not now");
    await reached.promise;
    const woke = await b.roster.wakeOut(g, NOTHING_TOLD, "anyoneElse");
    gate.resolve();
    const ended = await ending;
    const archived = b.roster.archived().find((one) => one.id === g);
    expect([
      woke.kind === "woken" ? woke.woken.parent : woke.kind,
      ended.kind,
      archived?.parent,
      b.roster.snoozes().has(g),
    ]).toEqual([m, "done", m, false]);
    expect((await b.roster.restore(g, PERSON)).kind).toBe("done");
    expect(recordOf(b, g).parent).toBe(m);
    await b.stop();
  });
});

const isSafety = (one: TendyLine): boolean =>
  one.kept.kind === "job" && one.kept.job === tendJobId("safety");

const keepingSettings = (registry: Registry): Registry => {
  const keeper = { ...registry.role(BUILDER)!, id: SETTINGS_ROLE };
  return {
    ...registry,
    role: (asked) => (asked === SETTINGS_ROLE ? keeper : registry.role(asked)),
  };
};

const startUnder = (
  b: Bench,
  parent: TendyId,
  role: RoleId,
  by: Hand,
  helping: ToolkitId | null,
): Promise<Answer> =>
  b.roster.start(
    {
      name: null,
      role,
      parent,
      brief: "",
      machine: "local",
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    },
    by,
    helping,
  );

describe("starts under the gardens Tend keeps for Settings", () => {
  test("a supervisor's helper starts under one, as Safety starts each Tendy's reviewer under the Tendy, and an ordinary start there is refused", async () => {
    const b = await bench(fakeWorld(FAKE_START), {
      ...OPEN,
      registry: keepingSettings(helpedBySafety(REGISTRY)),
    });
    const safety = b.roster.lines().find(isSafety)!;
    const helper = await startUnder(
      b,
      safety.id,
      REVIEWER,
      { kind: "tend" },
      SAFETY,
    );
    const ordinary = await startUnder(b, safety.id, BUILDER, PERSON, null);
    await b.stop();
    expect([
      helper.kind,
      ordinary.kind === "refused" ? ordinary.refusal.why : ordinary.kind,
    ]).toEqual([
      "done",
      `${intoKeptWords(safety.name, { kind: "job", job: tendJobId("safety") })}: start it in a garden`,
    ]);
  });
});

describe("the gardens Tend keeps for Settings take back what strayed", () => {
  const KEEPING: Setup = {
    ...OPEN,
    registry: keepingSettings(REGISTRY),
  };
  const recordKey = (tendy: TendyId) => partKey(["roster", "tendies", tendy]);
  const keptShape = (b: Bench) => {
    const lines = b.roster.lines();
    const named = new Map(lines.map((one) => [one.id, one]));
    return lines
      .filter((one) => one.role === SETTINGS_ROLE)
      .map((one) => [
        one.id,
        one.name,
        one.parent === b.roster.root()
          ? "Home"
          : (named.get(one.parent!)?.name ?? one.parent),
        one.kept,
      ]);
  };

  test("a Safety garden moved out of Settings is put back under it, with its id", async () => {
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake, KEEPING);
    const before = keptShape(b);
    const safety = b.roster.lines().find(isSafety)!;
    const record = b.writer.doc().part(recordKey(safety.id)) as Record<
      string,
      Json
    >;
    await b.writer.commit(
      () =>
        new Map([
          [recordKey(safety.id), { ...record, parent: b.roster.root()! }],
        ]),
    );
    await b.stop();
    const again = await bench(fake, KEEPING);
    const after = keptShape(again);
    await again.stop();
    expect(after).toEqual(before);
  });

  test("a part that names them and no longer reads is written again around the same two gardens, and none is planted twice", async () => {
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake, KEEPING);
    const before = keptShape(b);
    await b.writer.commit(() => new Map([[SETTINGS_GARDENS, { settings: 7 }]]));
    await b.stop();
    const again = await bench(fake, KEEPING);
    const after = keptShape(again);
    await again.stop();
    expect(after).toEqual(before);
  });

  test("a garden kept under the name an older Tend gave its job takes the topic's name at start, with its id", async () => {
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake, KEEPING);
    const before = keptShape(b);
    const look = b.roster
      .lines()
      .find(
        (one) => one.kept.kind === "job" && one.kept.job === tendJobId("look"),
      )!;
    const key = recordKey(look.id);
    const record = b.writer.doc().part(key) as Record<string, Json>;
    await b.writer.commit(
      () => new Map([[key, { ...record, name: "Look and keys" }]]),
    );
    await b.stop();
    const again = await bench(fake, KEEPING);
    const after = keptShape(again);
    await again.stop();
    expect(after).toEqual(before);
  });

  test.each(["Machines", "machines"])(
    "a topic rename leaves a person's %s garden alone and keeps the keeper's old name and id",
    async (name) => {
      const fake = fakeWorld(FAKE_START);
      const b = await bench(fake, KEEPING);
      const machines = b.roster
        .lines()
        .find(
          (one) =>
            one.kept.kind === "job" && one.kept.job === tendJobId("machines"),
        )!;
      const key = recordKey(machines.id);
      const record = b.writer.doc().part(key) as Record<string, Json>;
      await b.writer.commit(
        () => new Map([[key, { ...record, name: "Machines and phone" }]]),
      );
      await b.stop();
      const old = await bench(fake, OPEN);
      const mine = await builderUnder(old, old.roster.root()!);
      await conversed(old, mine);
      expect(
        (await old.roster.rename({ tendy: mine, name }, PERSON)).kind,
      ).toBe("done");
      const before = old.writer.doc().part(recordKey(mine));
      const ids = old.roster.lines().map((one) => one.id);
      await old.stop();
      const again = await bench(fake, KEEPING);
      const shape = keptShape(again);
      try {
        expect(again.roster.lines().map((one) => one.id)).toEqual(ids);
        expect(again.writer.doc().part(recordKey(mine))).toEqual(before);
        expect(
          again.roster.lines().find((one) => one.id === machines.id),
        ).toMatchObject({
          name: "Machines and phone",
          kept: { kind: "job", job: tendJobId("machines") },
        });
        await again.roster.plantKept();
        expect(keptShape(again)).toEqual(shape);
      } finally {
        await again.stop();
      }
      const restarted = await bench(fake, KEEPING);
      try {
        expect(keptShape(restarted)).toEqual(shape);
        expect(restarted.writer.doc().part(recordKey(mine))).toEqual(before);
      } finally {
        await restarted.stop();
      }
    },
  );

  test("an unread mapping during a topic rename leaves all saved gardens intact until the mapping can be read", async () => {
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake, KEEPING);
    const before = keptShape(b);
    const mapping = b.writer.doc().part(SETTINGS_GARDENS);
    const look = b.roster
      .lines()
      .find(
        (one) => one.kept.kind === "job" && one.kept.job === tendJobId("look"),
      )!;
    const key = recordKey(look.id);
    const record = b.writer.doc().part(key) as Record<string, Json>;
    const unread = { settings: 7 };
    await b.writer.commit(
      () =>
        new Map<PartKey, Json>([
          [key, { ...record, name: "Look and keys" }],
          [SETTINGS_GARDENS, unread],
        ]),
    );
    const ids = b.roster.lines().map((one) => one.id);
    const saved = ids.map(
      (id) => [recordKey(id), b.writer.doc().part(recordKey(id))] as const,
    );
    await b.stop();
    const again = await bench(fake, KEEPING);
    try {
      await again.roster.plantKept();
      expect(again.roster.lines().map(({ id }) => id)).toEqual(ids);
      for (const [part, value] of saved)
        expect(again.writer.doc().part(part)).toEqual(value);
      expect(again.writer.doc().part(SETTINGS_GARDENS)).toEqual(unread);
      await again.writer.commit(() => new Map([[SETTINGS_GARDENS, mapping]]));
    } finally {
      await again.stop();
    }
    const restored = await bench(fake, KEEPING);
    try {
      expect(keptShape(restored)).toEqual(before);
    } finally {
      await restored.stop();
    }
  });

  test("an install whose part names only Safety's garden keeps Settings and Safety with their ids, and is given every other job's garden at start", async () => {
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake, KEEPING);
    const lines = b.roster.lines();
    const settings = lines.find((one) => one.kept.kind === "settings")!;
    const safety = lines.find(
      (one) => one.kept.kind === "job" && one.kept.job === tendJobId("safety"),
    )!;
    const others = lines.filter(
      (one) => one.kept.kind === "job" && one.id !== safety.id,
    );
    const index = b.writer.doc().part(partKey(["roster", "index"])) as {
      readonly ids: readonly TendyId[];
    };
    await b.writer.commit(
      () =>
        new Map<PartKey, Json | null>([
          ...others.map((one): [PartKey, null] => [recordKey(one.id), null]),
          [
            partKey(["roster", "index"]),
            {
              ids: index.ids.filter(
                (id) => !others.some((one) => one.id === id),
              ),
            },
          ],
          [
            SETTINGS_GARDENS,
            {
              settings: settings.id,
              jobs: [{ job: "safety", garden: safety.id }],
            },
          ],
        ]),
    );
    await b.stop();
    const again = await bench(fake, KEEPING);
    const after = keptShape(again);
    await again.stop();
    expect([
      after.map((one) => one.slice(1)),
      after.find((one) => one[0] === settings.id)?.[1],
      after.find((one) => one[0] === safety.id)?.[1],
      after.some((one) => others.some((other) => other.id === one[0])),
    ]).toEqual([
      [
        ["Settings", "Home", { kind: "settings" }],
        [
          "Safety and permissions",
          "Settings",
          { kind: "job", job: tendJobId("safety") },
        ],
        ...TEND_JOB_IDS.filter((job) => job !== "safety").map((job) => [
          SETTINGS_TOPICS[job],
          "Settings",
          { kind: "job" as const, job: tendJobId(job) },
        ]),
      ],
      "Settings",
      "Safety and permissions",
      false,
    ]);
  });

  test("a Safety garden whose Settings garden is gone grows under the Settings garden planted in its place, with its id", async () => {
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake, KEEPING);
    const settings = b.roster
      .lines()
      .find((one) => one.kept.kind === "settings")!;
    const safety = b.roster.lines().find(isSafety)!;
    const index = b.writer.doc().part(partKey(["roster", "index"])) as {
      readonly ids: readonly TendyId[];
    };
    await b.writer.commit(
      () =>
        new Map<PartKey, Json | null>([
          [recordKey(settings.id), null],
          [
            partKey(["roster", "index"]),
            { ids: index.ids.filter((id) => id !== settings.id) },
          ],
        ]),
    );
    await b.stop();
    const again = await bench(fake, KEEPING);
    const after = keptShape(again);
    await again.stop();
    expect([after.length, after.find((one) => one[0] === safety.id)]).toEqual([
      1 + TEND_JOB_IDS.length,
      [
        safety.id,
        "Safety and permissions",
        "Settings",
        { kind: "job", job: tendJobId("safety") },
      ],
    ]);
  });
});

describe("a garden of the person's already called Settings", () => {
  test("stays the person's, listed and wearing its role, beside the Settings garden Tend plants", async () => {
    const fake = fakeWorld(FAKE_START);
    const b = await bench(fake, OPEN);
    const mine = await builderUnder(b, b.roster.root()!);
    await conversed(b, mine);
    const key = partKey(["roster", "tendies", mine]);
    const record = b.writer.doc().part(key) as Record<string, Json>;
    await b.writer.commit(
      () => new Map([[key, { ...record, name: "Settings" }]]),
    );
    await b.stop();
    const again = await bench(fake, {
      ...OPEN,
      registry: keepingSettings(REGISTRY),
    });
    const named = again.roster
      .lines()
      .filter((one) => one.name === "Settings")
      .map((one) => [one.id === mine, one.role, one.kept]);
    await again.stop();
    expect(named).toEqual([
      [true, BUILDER, { kind: "none" }],
      [false, SETTINGS_ROLE, { kind: "settings" }],
    ]);
  });
});

describe("what the role of the gardens Tend keeps for Settings refuses", () => {
  const KEEPING: Setup = { ...OPEN, registry: keepingSettings(REGISTRY) };

  test("the person giving a Tendy that role is refused, in words that say Tend alone gives it", async () => {
    const b = await bench(fakeWorld(FAKE_START), KEEPING);
    const tendy = await builderUnder(b, b.roster.root()!);
    const taken = await b.roster.takeRole(
      { tendy, role: SETTINGS_ROLE },
      PERSON,
      CALLER,
    );
    await b.stop();
    expect(
      taken.kind === "refused"
        ? taken.refusal.why.startsWith(`${SETTINGS_ROLE} ${TEND_GIVES_WORDS}: `)
        : taken,
    ).toBe(true);
  });

  test("the Tendy of a garden Tend keeps proposing a name of its own is refused, in words that say what the garden is", async () => {
    const b = await bench(fakeWorld(FAKE_START), KEEPING);
    const safety = b.roster.lines().find(isSafety)!;
    const proposed = await b.roster.proposeName(safety.id, "Fern");
    await b.stop();
    expect(proposed).toEqual({
      kind: "refused",
      refusal: {
        kind: { kind: "denied" },
        why: keptStaysWords(
          safety.name,
          { kind: "job", job: tendJobId("safety") },
          "renamed",
        ),
      },
    });
  });

  test("a start under a garden on another machine that wears it is refused, even when this machine's listing of it does not yet say Tend keeps it", async () => {
    const far: RosterEntry = {
      id: TendyId.spelled("t-far-settings"),
      name: "Settings",
      role: SETTINGS_ROLE,
      parent: TendyId.spelled("t-home"),
      machine: "devbox" as MachineId,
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
    };
    const b = await bench(fakeWorld(FAKE_START), { ...OPEN, elsewhere: [far] });
    const started = await startUnder(b, far.id, BUILDER, PERSON, null);
    await b.stop();
    expect(started).toEqual({
      kind: "refused",
      refusal: {
        kind: { kind: "invalid" },
        why: `${keeperHoldsWords(far.name)}: start it in a garden`,
      },
    });
  });

  test("a garden another machine lists as kept for Safety is kept here only by this machine's own record, so it reaches nothing by that listing, and acts on it are still refused", async () => {
    const far: RosterEntry = {
      id: TendyId.spelled("t-far-safety"),
      name: "Safety",
      role: SETTINGS_ROLE,
      parent: TendyId.spelled("t-far-settings"),
      machine: "devbox" as MachineId,
      worktree: null,
      state: { kind: "idle" },
      helping: null,
      reach: "all",
      kept: { kind: "job", job: tendJobId("safety") },
      turns: 0,
      result: null,
      runsOn: null,
      snooze: { kind: "awake" },
      owing: "nothing",
      generation: 0,
      stall: null,
    };
    const b = await bench(fakeWorld(FAKE_START), { ...OPEN, elsewhere: [far] });
    const here = b.roster.keptHere(far.id);
    const ended = b.roster.keptRefusal(far.id, { kind: "ended" });
    await b.stop();
    expect([here, ended?.why]).toEqual([
      { kind: "none" },
      keptStaysWords(
        far.name,
        { kind: "job", job: tendJobId("safety") },
        "ended",
      ),
    ]);
  });
});

describe("the garden of a job no loaded toolkit declares", () => {
  const kitNamed = (id: string, job: string) =>
    defineToolkit({
      id,
      name: "Pots",
      needs: "Needs nothing beside it.",
      jobs: [
        {
          id,
          name: job,
          skill: {
            name: "watering",
            description: "Keeps the watering settings.",
            body: "Read the watering settings and propose changes.",
          },
        },
      ],
      settings: [],
      secrets: [],
      tools: {
        look: {
          says: "Looks at the pots.",
          input: {},
          onlyReads: true,
          calledBy: "anyone",
          call: async (): Promise<Answer> => done("looked", true),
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

  const potsNamed = (job: string) => kitNamed("pots", job);

  const declaring = () => {
    const kept = keepingSettings(REGISTRY);
    let on = true;
    let pots = potsNamed("Watering");
    let beside: readonly ReturnType<typeof kitNamed>[] = [];
    return {
      registry: {
        ...kept,
        toolkits: () =>
          on ? [...kept.toolkits(), ...beside, pots] : kept.toolkits(),
      } satisfies Registry,
      declared: (now: boolean) => {
        on = now;
      },
      named: (job: string) => {
        pots = potsNamed(job);
      },
      besides: (kits: readonly ReturnType<typeof kitNamed>[]) => {
        beside = kits;
      },
    };
  };

  const isPots = (one: TendyLine): boolean =>
    one.kept.kind === "job" && one.kept.job === "pots";

  const potsOf = (b: Bench): TendyId => b.roster.lines().find(isPots)!.id;

  const settled = async (): Promise<void> => {
    for (let turns = 0; turns < 20; turns += 1) await settle();
  };

  test("Tend's own hand is refused ending the Backyard, Settings, Safety and the garden of a job that is declared", async () => {
    const jobs = declaring();
    const b = await bench(fakeWorld(FAKE_START), {
      ...OPEN,
      registry: jobs.registry,
    });
    const g = await builderUnder(b, b.roster.root()!);
    await b.roster.snoozeInto({
      garden: g,
      until: "2027-01-01T00:00:00.000Z" as At,
      by: PERSON,
      why: "",
      above: [],
      role: GARDENER,
    });
    const settings = b.roster
      .lines()
      .find((one) => one.kept.kind === "settings")!.id;
    const safety = b.roster.lines().find(isSafety)!.id;
    const ends = [];
    for (const id of [b.roster.backyard()!, settings, safety, potsOf(b)])
      ends.push(kindOf(await b.roster.end(id, TEND_HAND, "tidying up")));
    await b.stop();
    expect(ends).toEqual(["denied", "denied", "denied", "denied"]);
  });

  test("an unread mapping does not replace an archived job when its toolkit returns", async () => {
    const fake = fakeWorld(FAKE_START);
    const jobs = declaring();
    const setup = { ...OPEN, registry: jobs.registry };
    const before = await bench(fake, setup);
    const pots = potsOf(before);
    jobs.declared(false);
    await before.roster.reloaded();
    await settled();
    const mapping = before.writer.doc().part(SETTINGS_GARDENS);
    const unread = { settings: 7 };
    await before.writer.commit(() => new Map([[SETTINGS_GARDENS, unread]]));
    await before.stop();
    jobs.declared(true);
    const again = await bench(fake, setup);
    try {
      await again.roster.plantKept();
      expect(
        again.roster.lines().filter((one) => one.name === "Watering"),
      ).toEqual([]);
      expect(again.roster.archived().some((one) => one.id === pots)).toBeTrue();
      expect(again.writer.doc().part(SETTINGS_GARDENS)).toEqual(unread);
      await again.writer.commit(() => new Map([[SETTINGS_GARDENS, mapping]]));
    } finally {
      await again.stop();
    }
    const recovered = await bench(fake, setup);
    try {
      expect(
        recovered.roster
          .lines()
          .filter(isPots)
          .map((one) => one.id),
      ).toEqual([pots]);
    } finally {
      await recovered.stop();
    }
  });

  test("a job declared again while its archive waits on a write keeps its garden, under the same id", async () => {
    const held = heldState();
    const jobs = declaring();
    const b = await bench(fakeWorld(FAKE_START), {
      ...held.setup,
      registry: jobs.registry,
    });
    const pots = potsOf(b);
    jobs.declared(false);
    const release = held.hold();
    const gone = b.roster.reloaded();
    await settled();
    jobs.declared(true);
    const back = b.roster.reloaded();
    await settled();
    release();
    await Promise.all([gone, back]);
    await settled();
    const kept = b.roster.lines().find(isPots);
    await b.stop();
    expect([kept?.id, recordOf(b, pots).kind]).toEqual([pots, "live"]);
  });

  test("a Home move pressed while a job's garden is archived sends that garden as archived, never as live", async () => {
    const held = heldState();
    const jobs = declaring();
    const b = await bench(fakeWorld(FAKE_START), {
      ...held.setup,
      registry: jobs.registry,
    });
    const pots = potsOf(b);
    jobs.declared(false);
    const release = held.hold();
    const gone = b.roster.reloaded();
    await settled();
    const pressed = b.roster.homeStep(
      { kind: "press", to: "devbox" },
      null,
      () => [],
    );
    await settled();
    release();
    await Promise.all([gone, pressed]);
    await settled();
    const sent = (b.roster.homeMoving()?.gardens ?? [])
      .filter((one) => one.id === pots)
      .map((one) => (one.record as { readonly kind: string }).kind);
    await b.stop();
    expect([sent, recordOf(b, pots).kind]).toEqual([["ended"], "ended"]);
  });

  test("a keeper still starting is not archived and its asks are left open; once started, the next pass archives it and closes them in words", async () => {
    const jobs = declaring();
    const b = await bench(fakeWorld(FAKE_START), {
      ...OPEN,
      registry: jobs.registry,
    });
    const pots = potsOf(b);
    const saying = b.roster.say(
      {
        tendy: pots,
        words: "water the fern",
        id: sayOf("water the fern"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    jobs.declared(false);
    await b.roster.plantKept();
    const starting = [recordOf(b, pots).kind, [...b.left]];
    await saying;
    await b.roster.plantKept();
    await settled();
    const after = [recordOf(b, pots).kind, b.left.map(([tendy]) => tendy)];
    await b.stop();
    expect([starting, after]).toEqual([
      ["live", []],
      ["ended", [pots]],
    ]);
  });

  test("a job its toolkit renames gives its garden the new name, under the same id, and its archive words say it", async () => {
    const jobs = declaring();
    const b = await bench(fakeWorld(FAKE_START), {
      ...OPEN,
      registry: jobs.registry,
    });
    const pots = potsOf(b);
    jobs.named("Plant care");
    await b.roster.reloaded();
    const renamed = b.roster.lines().find(isPots);
    jobs.declared(false);
    await b.roster.reloaded();
    await settled();
    const archived = b.roster.archived().find((one) => one.id === pots);
    await b.stop();
    expect([renamed?.id, renamed?.name, archived?.name, archived?.why]).toEqual(
      [pots, "Plant care", "Plant care", jobGoneWords("Plant care")],
    );
  });

  test("a garden revived while its archive cleanup waits keeps its new run and what it holds", async () => {
    const jobs = declaring();
    const later: (() => Promise<void>)[] = [];
    const b = await bench(fakeWorld(FAKE_START), {
      ...OPEN,
      registry: jobs.registry,
      background: (work) => {
        later.push(work);
      },
    });
    const pots = potsOf(b);
    jobs.declared(false);
    await b.roster.reloaded();
    const archived = recordOf(b, pots).kind;
    jobs.declared(true);
    await b.roster.reloaded();
    await b.roster.say(
      {
        tendy: pots,
        words: "water the fern",
        id: sayOf("water the fern"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    for (const work of later) await work();
    await settled();
    const after = [
      archived,
      recordOf(b, pots).kind,
      b.ran.live(pots) !== null,
      b.forgotten.includes(pots),
    ];
    await b.stop();
    expect(after).toEqual(["ended", "live", true, false]);
  });

  test("a job newly declared under the name of another job's garden gets a garden of its own, and the other job keeps its garden", async () => {
    const jobs = declaring();
    const b = await bench(fakeWorld(FAKE_START), {
      ...OPEN,
      registry: jobs.registry,
    });
    const pots = potsOf(b);
    jobs.besides([kitNamed("hose", "Watering")]);
    await b.roster.reloaded();
    const lines = b.roster.lines();
    const gardenOf = (job: string) =>
      lines.find((one) => one.kept.kind === "job" && one.kept.job === job)?.id;
    const hose = gardenOf("hose");
    await b.stop();
    expect([gardenOf("pots"), hose === undefined, hose === pots]).toEqual([
      pots,
      false,
      false,
    ]);
  });

  test("a garden revived while its archive cleanup waits still holds the folder its run works in", async () => {
    const jobs = declaring();
    const later: (() => Promise<void>)[] = [];
    const reader = {
      ...jobs.registry.role(SETTINGS_ROLE)!,
      worksIn: { kind: "reading" as const },
    };
    const b = await bench(fakeWorld(FAKE_START), {
      ...OPEN,
      registry: {
        ...jobs.registry,
        role: (asked) =>
          asked === SETTINGS_ROLE ? reader : jobs.registry.role(asked),
      },
      background: (work) => {
        later.push(work);
      },
    });
    const pots = potsOf(b);
    await b.roster.say(
      {
        tendy: pots,
        words: "water the fern",
        id: sayOf("water the fern"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    const held = recordOf(b, pots).worktree;
    jobs.declared(false);
    await b.roster.reloaded();
    jobs.declared(true);
    await b.roster.reloaded();
    for (const work of later) await work();
    await settled();
    const after = [
      typeof held,
      recordOf(b, pots).worktree,
      b.ran.live(pots) !== null,
    ];
    await b.stop();
    expect(after).toEqual(["string", held, true]);
  });

  test("a garden whose helper is ending when its job goes is archived once that end finishes, with no other pass", async () => {
    const jobs = declaring();
    let forgetting = Promise.resolve();
    const b = await bench(fakeWorld(FAKE_START), {
      ...OPEN,
      registry: helpedBySafety(jobs.registry),
      forgetting: () => forgetting,
    });
    const pots = potsOf(b);
    const helper = await helperOf(b, pots);
    const gate = Promise.withResolvers<void>();
    forgetting = gate.promise;
    const release = (): void => gate.resolve();
    const ending = b.roster.end(helper, TEND_HAND, "the review is done");
    await settled();
    jobs.declared(false);
    await b.roster.plantKept();
    const during = recordOf(b, pots).kind;
    release();
    await ending;
    await settled();
    const after = recordOf(b, pots).kind;
    await b.stop();
    expect([during, after]).toEqual(["live", "ended"]);
  });

  test("a garden whose helper is launching when its job goes is archived once that launch finishes, with no other pass", async () => {
    const jobs = declaring();
    const b = await bench(fakeWorld(FAKE_START), {
      ...OPEN,
      registry: helpedBySafety(jobs.registry),
    });
    const pots = potsOf(b);
    const launching = helperOf(b, pots);
    jobs.declared(false);
    await b.roster.plantKept();
    const during = recordOf(b, pots).kind;
    await launching;
    await settled();
    const after = recordOf(b, pots).kind;
    await b.stop();
    expect([during, after]).toEqual(["live", "ended"]);
  });

  test("a keeper still starting when its job goes is archived once it has started, with no other pass", async () => {
    const jobs = declaring();
    const b = await bench(fakeWorld(FAKE_START), {
      ...OPEN,
      registry: jobs.registry,
    });
    const pots = potsOf(b);
    const saying = b.roster.say(
      {
        tendy: pots,
        words: "water the fern",
        id: sayOf("water the fern"),
        goes: "now",
        files: [],
        pointed: [],
      },
      [],
      "here",
    );
    jobs.declared(false);
    await b.roster.plantKept();
    const starting = recordOf(b, pots).kind;
    await saying;
    await settled();
    const after = recordOf(b, pots).kind;
    await b.stop();
    expect([starting, after]).toEqual(["live", "ended"]);
  });
});
