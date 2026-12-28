import { fileURLToPath } from "node:url";
import type {
  AnswerOf,
  Hand,
  InputOf,
  ProcedureName,
} from "../../packages/protocol/src/index";
import { ProgramName } from "../../packages/protocol/src/index";
import { fakePipe, type FakePipe } from "../../packages/pipe/src/fake";
import type { LinkFault } from "../../packages/pipe/src/index";
import {
  fakeProgram,
  type FakeProgram,
} from "../../packages/programs/src/fake";
import type { Capabilities } from "../../packages/programs/src/index";
import { fakeRepo, type FakeRepo } from "../../packages/repo/src/fake";
import type { Data } from "../../packages/view/src/index";
import {
  FAKE_START,
  fakeWorld,
  manualClock,
  type FakeWorld,
  type ManualClock,
} from "../../packages/world/src/fake";
import {
  folderOf,
  parseMachineId,
  type Files,
  type Ids,
  type MachineId,
  type World,
} from "../../packages/world/src/index";
import { installUnder, type Install } from "../../packages/world/src/install";
import { realWorld } from "../../packages/world/src/real";

export type Fakes = {
  readonly machine: MachineId;
  readonly program: FakeProgram;
  readonly pipe: FakePipe;
  readonly repo: FakeRepo;
  readonly reaches: readonly MachineId[];
  readonly clock: ManualClock;
  readonly own: readonly string[];
};

export type Code = { readonly folder: string };

export type Daemon = {
  call<N extends ProcedureName>(
    name: N,
    input: InputOf<N>,
    as: Hand,
  ): Promise<AnswerOf<N>>;
  data(): Promise<Data>;
  parts(): Promise<readonly string[]>;
  stop(): Promise<void>;
};

export type Harness = {
  compose(
    world: World,
    install: Install,
    fakes: Fakes,
    code: Code,
  ): Promise<Daemon>;
};

export const MACHINES = ["local", "devbox", "box2"] as const;

export const PROGRAM = ProgramName.spelled("claude-code");

export const CAN: Capabilities = {
  steer: true,
  queue: true,
  followUp: false,
  fork: false,
  ownApprovalAsks: false,
  blockingHook: true,
  toolsListChanged: true,
  compact: false,
  holdsNone: true,
  tellsServer: false,
  tellsLost: false,
};

export const CODE_FOLDER = "/code";

export const CODE_FILES = [
  "toolkits/board.ts",
  "toolkits/crew.ts",
  "toolkits/shelf.ts",
  "toolkits/pantry.ts",
  "toolkits/safety-review.ts",
  "toolkits/files.ts",
  "roles/gardener.ts",
  "roles/builder.ts",
  "roles/reviewer.ts",
  "roles/fixer.ts",
  "roles/safety-reviewer.ts",
] as const;

export const CODE: Code = { folder: CODE_FOLDER };

export const OWN_FOLDER = "/own";

export const OWN_TOOLKIT_FILES = [
  "toolkits/greeting/index.ts",
  "toolkits/greeting/words.ts",
] as const;

export const OWN_ROLE_FILES = ["roles/greeter.ts"] as const;

type Own = "none" | "tests/own";

const machineNamed = (name: string): MachineId => {
  const parsed = parseMachineId(name);
  if (typeof parsed !== "string")
    throw new Error(`not a machine name: ${parsed.text}`);
  return parsed;
};

const source = fileURLToPath(new URL("./code/", import.meta.url));

const ownToolkits = fileURLToPath(new URL("../own/", import.meta.url));

const ownRoles = fileURLToPath(new URL("./own/", import.meta.url));

export const textsIn = async (
  folder: string,
  paths: readonly string[],
): Promise<readonly (readonly [string, Uint8Array])[]> => {
  const files = realWorld().files;
  return Promise.all(
    paths.map(
      async (path) => [path, await files.read(`${folder}${path}`)] as const,
    ),
  );
};

export const written = async (
  files: Files,
  texts: readonly (readonly [string, Uint8Array])[],
  into: string,
): Promise<void> => {
  for (const [path, text] of texts) {
    const at = `${into}/${path}`;
    await files.createDirAll(folderOf(at));
    await files.writeAtomic(at, text);
  }
};

type Machine = {
  readonly id: MachineId;
  readonly world: FakeWorld;
  readonly install: Install;
  readonly program: Counted;
  readonly repo: FakeRepo;
  readonly daemon: Daemon;
};

type Counted = { readonly program: FakeProgram; readonly played: () => number };

const counted = (program: FakeProgram): Counted => {
  let played = 0;
  return {
    program: {
      ...program,
      play: (turn) => {
        played += 1;
        program.play(turn);
      },
    },
    played: () => played,
  };
};

const unplayedOn = (machine: Machine): readonly string[] => {
  const prompted = machine.program.program
    .deliveries()
    .filter((delivery) => delivery.mode === "prompt").length;
  const played = machine.program.played();
  if (played > prompted)
    return [
      `${machine.id}'s program was given ${played - prompted} turn(s) to play that no prompt ever took`,
    ];
  if (prompted > played)
    return [
      `${machine.id}'s program took ${prompted - played} prompt(s) the scenario gave it no turn for`,
    ];
  return [];
};

export type Daemons = {
  daemon(at: number): Daemon;
  program(at: number): FakeProgram;
  world(at: number): FakeWorld;
  machine(at: number): MachineId;
  pipe(): FakePipe;
  repo(at: number): FakeRepo;
  clock(): ManualClock;
  cut(at: number): void;
  restore(at: number): void;
  unplayed(): readonly string[];
  stop(): Promise<void>;
};

const UNREACHABLE: LinkFault = { kind: "unreachable" };

const idsOn = (machine: MachineId): Ids => {
  let next = 0;
  return {
    mint: () => {
      next += 1;
      return `${machine}-${next}`;
    },
  };
};

const onClock = (clock: ManualClock, machine: MachineId): FakeWorld => {
  const own = fakeWorld(FAKE_START);
  return { ...own, world: { ...own.world, clock, ids: idsOn(machine) }, clock };
};

const composed = async (
  harness: Harness,
  names: readonly string[],
  yours: Own,
): Promise<Daemons> => {
  const clock = manualClock(FAKE_START);
  const pipe = fakePipe();
  const texts = await textsIn(source, CODE_FILES);
  const ownTexts = [
    ...(await textsIn(ownToolkits, OWN_TOOLKIT_FILES)),
    ...(await textsIn(ownRoles, OWN_ROLE_FILES)),
  ];
  const ids = names.map(machineNamed);
  const machines: Machine[] = [];
  for (const at of [...ids.keys()].reverse()) {
    const id = ids[at]!;
    const world = onClock(clock, id);
    await written(world.files, texts, CODE_FOLDER);
    const named = at === 0 && yours === "tests/own" ? [OWN_FOLDER] : [];
    if (named.length > 0) await written(world.files, ownTexts, OWN_FOLDER);
    const install = installUnder(`/machines/${id}`);
    const program = counted(
      fakeProgram("claude-code", PROGRAM, CAN, world.world),
    );
    const reaches = at === 0 ? ids.slice(1) : [];
    const repo = fakeRepo();
    const daemon = await harness.compose(
      world.world,
      install,
      {
        machine: id,
        program: program.program,
        pipe,
        repo,
        reaches,
        clock,
        own: named,
      },
      CODE,
    );
    machines.unshift({ id, world, install, program, repo, daemon });
  }
  const machine = (at: number): Machine => {
    const found = machines[at];
    if (found === undefined)
      throw new Error(
        `this scenario has ${machines.length} daemon(s), not ${at + 1}`,
      );
    return found;
  };
  return {
    daemon: (at) => machine(at).daemon,
    program: (at) => machine(at).program.program,
    world: (at) => machine(at).world,
    machine: (at) => machine(at).id,
    pipe: () => pipe,
    repo: (at) => machine(at).repo,
    clock: () => clock,
    cut: (at) => {
      const id = machine(at).id;
      pipe.refuse(id, UNREACHABLE);
      pipe.cut(id);
    },
    restore: (at) => pipe.admit(machine(at).id),
    unplayed: () => machines.flatMap(unplayedOn),
    stop: async () => {
      for (const each of machines) await each.daemon.stop();
    },
  };
};

export const Daemons = {
  one: (harness: Harness): Promise<Daemons> =>
    composed(harness, MACHINES.slice(0, 1), "none"),
  two: (harness: Harness): Promise<Daemons> =>
    composed(harness, MACHINES.slice(0, 2), "tests/own"),
  three: (harness: Harness): Promise<Daemons> =>
    composed(harness, MACHINES, "none"),
};
