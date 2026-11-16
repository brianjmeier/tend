import { GARDENER, RoleId, TendyId, type Hand, type RoleInfo } from "../../../../packages/protocol/src/index"
import { fakeTurnEvents } from "../../../../packages/programs/src/fake"
import { fakeRepo } from "../../../../packages/repo/src/fake"
import { admission } from "../../../../packages/tend/src/admission"
import { done, refused } from "../../../../packages/tend/src/answers"
import { defineRole, type Role, type Tool } from "../../../../packages/tend/src/declare"
import { actionOf, callName, toolOf, type ActionName } from "../../../../packages/tend/src/ids"
import { getTendy, type Caller, type RosterEntry } from "../../../../packages/tend/src/ports"
import { openTend } from "../../../../packages/tend/src/tend"
import { contract, fakeLookup, fakeRoster, type Bench, type HandedOff, type MakeBench } from "../../../../packages/tend/src/testing/index"
import type { Work } from "../../../../packages/tend/src/work"
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake"
import { localMachine } from "../../../../packages/world/src/index"
import { handOffLetter, handoffs } from "../handoffs/index"
import type { Registry } from "../registry/index"
import { openWriter, type Writer } from "../state/index"
import { runtime } from "./index"
import { roleBookOf } from "./ports"

const HOME = TendyId.spelled("t-home")

const GARDENER_ROLE = defineRole({ id: GARDENER, tools: [], listens: [], supervises: [], skills: [], settings: [], secrets: [], template: "home", helpers: [], supervisedBy: [], worksIn: { kind: "folder" } })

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

const entry = (id: TendyId, name: string, role: string, parent: TendyId | null): RosterEntry => ({ id, name, role: RoleId.spelled(role), parent, machine: localMachine(), worktree: null, state: { kind: "idle" }, helping: null })

const unused = async () => refused("unreachable", "not on the hand-off bench")

type Mailed = { readonly from: Hand; readonly to: TendyId; readonly body: string }

type Asked = { readonly caller: Caller; readonly to: RoleId; readonly work: Work }

const unbuilt = (what: string) => (): never => {
  throw new Error(`${what} is not on the daemon's hand-off bench`)
}

const opened = async (fake: ReturnType<typeof fakeWorld>): Promise<Writer> => {
  const kept = await openWriter(fake.world, "/bench/state", "the hand-off bench", [])
  if (kept.kind !== "opened") throw new Error(`the bench state did not open: ${kept.kind}`)
  return kept.writer
}

const handing: MakeBench = (tools, roles): Bench => {
  const fake = fakeWorld(FAKE_START)
  const writing = opened(fake)
  const roster = fakeRoster([entry(HOME, "home", GARDENER, null)])
  const lookup = fakeLookup(roster)
  const registry = registryOf(tools, [GARDENER_ROLE, ...roles])
  const mailed: Mailed[] = []
  const asked: Asked[] = []
  const life = new AbortController()
  const nameOf = (hand: Hand): string => (hand.kind === "tendy" ? (getTendy(roster.roster(), hand.tendy)?.name ?? hand.tendy) : "Tend")
  const made = writing.then((writer) => {
    const module = handoffs({
      world: fake.world,
      writer,
      lookup,
      roles: roleBookOf(registry),
      calls: () => tools.flatMap((tool) => Object.keys(tool.actions).map((action) => callName(tool.id, action as ActionName))),
      send: async (from, to, body) => {
        mailed.push({ from, to, body })
        return done("mailed", to)
      },
      report: (what, error) => {
        throw new Error(`${what}: ${String(error)}`)
      },
      life: life.signal,
    })
    const calls = runtime({
      world: fake.world,
      machine: localMachine(),
      registry: () => registry,
      lookup,
      picks: () => new Map(),
      admit: admission(roster.roster, () => roleBookOf(registry)),
      turns: fakeTurnEvents(),
      safety: () => "reviewing",
      writer,
      repo: fakeRepo(),
      report: () => {},
      start: unused,
      end: unused,
      setting: () => null,
      mail: unused,
      told: async () => ({ kind: "refused", refusal: { kind: { kind: "unreachable" }, why: "not on the hand-off bench" } }),
      ask: unused,
      withdraw: unused,
      close: unused,
      draw: unused,
      page: unused,
      propose: unused,
      handOff: (caller, to, work) => {
        asked.push({ caller, to, work })
        return module.handOff(caller, to, work)
      },
    })
    return { module, calls }
  })
  const reached = (mail: Mailed): readonly HandedOff[] =>
    asked
      .filter((one) => handOffLetter(nameOf(one.caller.who), one.to, one.work, false) === mail.body)
      .slice(0, 1)
      .map((one) => ({ by: mail.from, to: one.to, reached: mail.to, work: one.work }))
  let worn = 0
  return {
    wear: (role) => {
      worn += 1
      const wearer = entry(TendyId.spelled(`t-wearer-${worn}`), `wearer ${worn}`, role, HOME)
      roster.put(wearer)
      const tend = made.then(({ calls }) => openTend(calls.tendyHand(wearer, { kind: "role", role: wearer.role }, { kind: "caller" })).tend)
      return {
        caller: { kind: "tendy", who: { kind: "tendy", tendy: wearer.id }, role: wearer.role, garden: HOME },
        roster: () => roster.roster(),
        handOff: async (to: string, work: Work) => (await tend).handOff(to, work),
      } as never
    },
    tendOf: unbuilt("tendOf"),
    supervise: unbuilt("supervise"),
    advance: unbuilt("advance"),
    acted: unbuilt("acted"),
    answer: unbuilt("answer"),
    published: unbuilt("published"),
    teach: unbuilt("teach"),
    asks: unbuilt("asks"),
    handOffs: async () => {
      const { module } = await made
      await module.look()
      return mailed.flatMap(reached)
    },
  }
}

contract.handOffs(handing)
