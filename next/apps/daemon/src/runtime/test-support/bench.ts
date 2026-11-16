import { afterAll } from "bun:test"

import { CORE_SOURCES, GARDENER, ProgramName, RoleId, startedBy, type Answer, type Hand, type RoleInfo, type TendyId } from "../../../../../packages/protocol/src/index"
import { fakeProgram } from "../../../../../packages/programs/src/fake"
import { NONE } from "../../../../../packages/programs/src/index"
import { fakeRepo } from "../../../../../packages/repo/src/fake"
import { admission } from "../../../../../packages/tend/src/admission"
import { done, refused } from "../../../../../packages/tend/src/answers"
import { defineRole, type Role, type Tool } from "../../../../../packages/tend/src/declare"
import { actionOf, toolOf } from "../../../../../packages/tend/src/ids"
import { getTendy, type Caller } from "../../../../../packages/tend/src/ports"
import { openTend, type Tend } from "../../../../../packages/tend/src/tend"
import type { Bench, HandedOff, MakeBench, MakeProposingBench, ProposingBench } from "../../../../../packages/tend/src/testing/index"
import type { Work } from "../../../../../packages/tend/src/work"
import { FAKE_START, fakeWorld } from "../../../../../packages/world/src/fake"
import { localMachine } from "../../../../../packages/world/src/index"
import { openAsks, type Asks } from "../../asks/index"
import { answerOf, boards, shownBoard, starterOf } from "../../boards/index"
import { handOffLetter, handoffs } from "../../handoffs/index"
import { mail } from "../../mail/index"
import { ANYTHING, LadderName, models, type Ladder } from "../../models/index"
import type { Registry } from "../../registry/index"
import { runs } from "../../runs/index"
import { createDaemonRuntime } from "../../scope/daemon-runtime"
import { pulse } from "../../serve/pulse"
import { openWriter } from "../../state/index"
import { openTendies } from "../../tendies/index"
import { conversations } from "../../turns/index"
import { worktrees } from "../../worktrees/index"
import { runtime } from "../index"
import { callsPicked, roleBookOf, rosterLookup } from "../ports"

const GARDENER_ROLE = defineRole({ id: GARDENER, tools: [], listens: [], supervises: [], skills: [], settings: [], secrets: [], template: "home", helpers: [], supervisedBy: [], worksIn: { kind: "folder" } })

const SOLO: Ladder = { name: LadderName.spelled("solo"), rungs: [], returnOnReset: true, onRefusal: null, serves: [] }

const UNDER = "/bench"

const PERSON: Hand = { kind: "person" }

const registryOf = (tools: readonly Tool[], roles: readonly Role[]): Registry => {
  const byTool = new Map(tools.map((tool) => [tool.id, tool]))
  const byRole = new Map(roles.map((role) => [role.id, role]))
  return {
    role: (id) => byRole.get(id) ?? null,
    roles: () => roles.map((role, slot): RoleInfo => ({ id: role.id, name: role.id, slot, base: true, pickable: role.supervises.length === 0 })),
    tool: (id) => byTool.get(id) ?? null,
    action: (call) => byTool.get(toolOf(call))?.actions[actionOf(call)] ?? null,
    listing: () => [],
  }
}

const unbuilt = (what: string) => (): never => {
  throw new Error(`${what} is not on the daemon's bench`)
}

type Letter = { readonly from: Hand; readonly to: TendyId; readonly body: string }

type Asked = { readonly caller: Caller; readonly to: RoleId; readonly work: Work }

type DaemonBench = Bench & ProposingBench

const stops: (() => Promise<void>)[] = []

afterAll(async () => {
  await Promise.all(stops.splice(0).map((stop) => stop()))
})

const startedOrThrown = (answer: Answer, what: string): TendyId => {
  const tendy = startedBy(answer)
  if (tendy === null) throw new Error(`${what} did not start: ${JSON.stringify(answer)}`)
  return tendy
}

const daemon = async (tools: readonly Tool[], roles: readonly Role[]): Promise<DaemonBench> => {
  const fake = fakeWorld(FAKE_START)
  const world = fake.world
  const machine = localMachine()
  const registry = registryOf(tools, [GARDENER_ROLE, ...roles])
  const report = (what: string, error: unknown): void => {
    throw new Error(`${what}: ${error instanceof Error ? error.message : String(error)}`)
  }
  const opened = await openWriter(world, `${UNDER}/state`, "the daemon's bench", [])
  if (opened.kind !== "opened") throw new Error(`the bench state did not open: ${opened.kind}`)
  const writer = opened.writer
  const scopes = createDaemonRuntime()
  const life = new AbortController()
  const changes = pulse()
  const program = fakeProgram(ProgramName.spelled("stand-in"), NONE, world)
  const talks = conversations(world, `${UNDER}/conversations`, (tool) => tool, life.signal, changes.touch, async () => "no move on the bench")
  const ran = runs({ world, program, scope: scopes.scope("runs"), report, under: UNDER, socket: `${UNDER}/tend.sock`, helper: { command: "/bun", args: [] }, opened: (tendy, _run, running, able) => talks.open(tendy, running, able) })
  const choices = models({ world, writer, ladders: () => [SOLO], fenceOf: () => ANYTHING, credentials: () => [] })
  const trees = worktrees(fakeRepo(), `${UNDER}/worktrees`)
  if ("kind" in trees) throw new Error(trees.why)
  let asking: Asks | null = null
  const tending = await openTendies({
    world,
    machine,
    writer,
    registry: () => registry,
    program: program.name,
    models: choices,
    runs: ran,
    conversations: talks,
    forget: async (tendy) => choices.forget(tendy),
    elsewhere: () => [],
    worktrees: trees,
    setting: () => null,
    touched: changes.touch,
    waiting: (tendy) => (asking === null ? null : asking.waiting(tendy)),
    report,
  })
  if (tending.kind === "refused") throw new Error(tending.why)
  const roster = tending.tendies
  const following = roster.follow(life.signal)
  const lookup = rosterLookup(roster.roster, roster.ended, changes, report)
  const letters = mail({ world, lookup, roles: { roles: () => registry.roles().map((info) => info.id) }, conversations: talks, wake: roster.wake, links: () => null, writer, under: `${UNDER}/mail`, machine, home: machine, life: life.signal, report })
  const sent: Letter[] = []
  const send = (from: Hand, to: TendyId, body: string, key: string | null): Promise<Answer> => {
    sent.push({ from, to, body })
    return letters.send(from, to, body, key)
  }
  const handed = handoffs({
    world,
    writer,
    lookup,
    roles: roleBookOf(registry),
    calls: () => callsPicked(registry),
    send,
    report,
    life: life.signal,
  })
  const askOpening = await openAsks({ world, writer, lookup, mail: send, touched: changes.touch, report, life: life.signal })
  if (askOpening.kind === "refused") throw new Error(askOpening.why)
  const asks = askOpening.asks
  asking = asks
  const starter = (tendy: TendyId) => starterOf(registry.role(getTendy(roster.roster(), tendy)?.role ?? GARDENER_ROLE.id))
  const layouts = boards({ writer, world, home: roster.home, place: (tendy) => roster.boardPlace(tendy), catalogue: () => CORE_SOURCES, touched: changes.touch })
  const handOffsAsked: Asked[] = []
  const calls = runtime({
    world,
    machine,
    registry: () => registry,
    lookup,
    picks: roster.picks,
    admit: admission(roster.roster, () => roleBookOf(registry)),
    turns: talks.events,
    safety: () => "reviewing",
    writer,
    repo: fakeRepo(),
    report,
    start: (by, parent, role, brief, helping) => roster.start({ role, parent, brief, machine }, by, helping),
    end: (by, tendy, why) => roster.end(tendy, by, why),
    setting: () => null,
    mail: (from, to, body) => send(from, to, body, null),
    told: (tendy) => roster.told(tendy),
    ask: (by, ask) => asks.raise(by, ask),
    withdraw: (by, ask, why) => asks.withdraw(by, ask, why),
    close: (by, ask, why, answeredElsewhere) => asks.close(by, ask, why, answeredElsewhere),
    draw: async () => refused("unreachable", "no board is drawn on the daemon's bench"),
    page: async () => refused("unreachable", "no page is drawn on the daemon's bench"),
    propose: async (tendy, edit) => answerOf(await layouts.propose({ kind: "tendy", tendy }, edit, { kind: "tendy", tendy })),
    handOff: (caller, to, work) => {
      handOffsAsked.push({ caller, to, work })
      return handed.handOff(caller, to, work)
    },
  })
  stops.push(async () => {
    life.abort()
    await handed.look()
    await following
    await calls.stop()
    await asks.stop()
    await scopes.dispose()
    await writer.close()
  })
  const tendOf = (tendy: TendyId): Tend => {
    const entry = getTendy(roster.roster(), tendy)
    if (entry === null) throw new Error(`no Tendy ${tendy} is on the bench's roster`)
    return openTend(calls.tendyHand(entry, { kind: "role", role: entry.role }, { kind: "caller" })).tend
  }
  const nameOf = (hand: Hand): string => (hand.kind === "tendy" ? (getTendy(roster.roster(), hand.tendy)?.name ?? hand.tendy) : "Tend")
  const reached = (letter: Letter): readonly HandedOff[] =>
    handOffsAsked
      .filter((one) => handOffLetter(nameOf(one.caller.who), one.to, one.work, false) === letter.body)
      .slice(0, 1)
      .map((one) => ({ by: letter.from, to: one.to, reached: letter.to, work: one.work }))
  return {
    home: roster.home,
    wear: async (role) => tendOf(startedOrThrown(await roster.start({ role: RoleId.spelled(role), parent: roster.home, brief: "", machine }, PERSON, null), `a Tendy wearing ${role}`)),
    tendOf,
    supervise: async (tendy, role) => {
      const now = roster.picks().get(tendy) ?? []
      const answer = await roster.supervise({ tendy, supervisors: [...now, RoleId.spelled(role)] })
      if (answer.kind !== "done") throw new Error(`${role} was not picked over ${tendy}: ${JSON.stringify(answer)}`)
    },
    advance: unbuilt("advance"),
    acted: unbuilt("acted"),
    answer: async (ask, label) => {
      const read = await asks.answer({ ask, values: [label] })
      return read.kind === "answered" ? done("answered", ask) : { kind: "refused", refusal: read.refusal }
    },
    published: unbuilt("published"),
    teach: unbuilt("teach"),
    asks: () => asks.open(),
    handOffs: async () => {
      await handed.look()
      return sent.flatMap(reached)
    },
    press: (call, input) => calls.press(roster.home, call, input, null),
    board: (tendy) => shownBoard(writer.doc(), tendy, starter(tendy)),
  }
}

export const daemonBench: MakeBench = (tools, roles) => daemon(tools, roles)

export const proposingDaemon: MakeProposingBench = (tools, roles) => daemon(tools, roles)
