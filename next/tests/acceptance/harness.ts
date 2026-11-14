import type { AnswerOf, Hand, InputOf, ProcedureName } from "../../packages/protocol/src/index"
import { ProgramName, RoleId } from "../../packages/protocol/src/index"
import { fakePipe, type FakePipe } from "../../packages/pipe/src/fake"
import { fakeProgram, type FakeProgram } from "../../packages/programs/src/fake"
import type { Capabilities } from "../../packages/programs/src/index"
import { fakeRepo, type FakeRepo } from "../../packages/repo/src/fake"
import type { Data } from "../../packages/view/src/index"
import { FAKE_START, fakeWorld, manualClock, type FakeWorld, type ManualClock } from "../../packages/world/src/fake"
import { parseMachineId, type Files, type MachineId, type World } from "../../packages/world/src/index"
import { installUnder, type Install } from "../../packages/world/src/install"
import { realWorld } from "../../packages/world/src/real"

export type Fakes = {
  readonly machine: MachineId
  readonly program: FakeProgram
  readonly pipe: FakePipe
  readonly repo: FakeRepo
  readonly reaches: readonly MachineId[]
}

export type Code = { readonly folder: string; readonly judging: RoleId }

export type Daemon = {
  call<N extends ProcedureName>(name: N, input: InputOf<N>, as: Hand): Promise<AnswerOf<N>>
  data(): Promise<Data>
  stop(): Promise<void>
}

export type Harness = {
  compose(world: World, install: Install, fakes: Fakes, code: Code): Promise<Daemon>
}

export const MACHINES = ["mac", "devbox"] as const

export const PROGRAM = ProgramName.spelled("claude-code")

export const CAN: Capabilities = {
  steer: true,
  queue: true,
  followUp: false,
  fork: false,
  ownApprovalAsks: false,
  blockingHook: true,
  toolsListChanged: true,
}

export const CODE_FOLDER = "/code"

export const CODE_FILES = [
  "tools/crew.ts",
  "tools/shelf.ts",
  "roles/builder.ts",
  "roles/reviewer.ts",
  "roles/fixer.ts",
  "roles/pantry.ts",
  "roles/judge.ts",
] as const

export const CODE: Code = { folder: CODE_FOLDER, judging: RoleId.spelled("judge") }

const machineNamed = (name: string): MachineId => {
  const parsed = parseMachineId(name)
  if (typeof parsed !== "string") throw new Error(`not a machine name: ${parsed.text}`)
  return parsed
}

const source = new URL("./code/", import.meta.url).pathname

const codeTexts = async (): Promise<readonly (readonly [string, Uint8Array])[]> => {
  const files = realWorld().files
  return Promise.all(CODE_FILES.map(async (path) => [path, await files.read(`${source}${path}`)] as const))
}

const written = async (files: Files, texts: readonly (readonly [string, Uint8Array])[]): Promise<void> => {
  for (const [path, text] of texts) {
    const at = `${CODE_FOLDER}/${path}`
    await files.createDirAll(at.slice(0, at.lastIndexOf("/")))
    await files.writeAtomic(at, text)
  }
}

type Machine = { readonly id: MachineId; readonly world: FakeWorld; readonly install: Install; readonly program: FakeProgram; readonly daemon: Daemon }

export type Daemons = {
  daemon(at: number): Daemon
  program(at: number): FakeProgram
  world(at: number): FakeWorld
  machine(at: number): MachineId
  pipe(): FakePipe
  repo(): FakeRepo
  clock(): ManualClock
  stop(): Promise<void>
}

const onClock = (clock: ManualClock): FakeWorld => {
  const own = fakeWorld(FAKE_START)
  return { ...own, world: { ...own.world, clock }, clock }
}

const composed = async (harness: Harness, names: readonly string[]): Promise<Daemons> => {
  const clock = manualClock(FAKE_START)
  const pipe = fakePipe()
  const repo = fakeRepo()
  const texts = await codeTexts()
  const ids = names.map(machineNamed)
  const machines: Machine[] = []
  for (const at of [...ids.keys()].reverse()) {
    const id = ids[at]!
    const world = onClock(clock)
    await written(world.files, texts)
    const install = installUnder(`/machines/${id}`)
    const program = fakeProgram(PROGRAM, CAN, world.world)
    const reaches = at === 0 ? ids.slice(1) : []
    const daemon = await harness.compose(world.world, install, { machine: id, program, pipe, repo, reaches }, CODE)
    machines.unshift({ id, world, install, program, daemon })
  }
  const machine = (at: number): Machine => {
    const found = machines[at]
    if (found === undefined) throw new Error(`this scenario has ${machines.length} daemon(s), not ${at + 1}`)
    return found
  }
  return {
    daemon: (at) => machine(at).daemon,
    program: (at) => machine(at).program,
    world: (at) => machine(at).world,
    machine: (at) => machine(at).id,
    pipe: () => pipe,
    repo: () => repo,
    clock: () => clock,
    stop: async () => {
      for (const each of machines) await each.daemon.stop()
    },
  }
}

export const Daemons = {
  one: (harness: Harness): Promise<Daemons> => composed(harness, MACHINES.slice(0, 1)),
  two: (harness: Harness): Promise<Daemons> => composed(harness, MACHINES),
}
