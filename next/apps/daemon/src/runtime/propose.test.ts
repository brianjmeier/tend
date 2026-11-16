import { CORE_SOURCES, GARDENER, RoleId, TendyId, type RoleInfo } from "../../../../packages/protocol/src/index"
import { fakeTurnEvents } from "../../../../packages/programs/src/fake"
import { fakeRepo } from "../../../../packages/repo/src/fake"
import { admission } from "../../../../packages/tend/src/admission"
import { refused } from "../../../../packages/tend/src/answers"
import { defineRole, type Role, type Tool } from "../../../../packages/tend/src/declare"
import { actionOf, toolOf } from "../../../../packages/tend/src/ids"
import type { RosterEntry } from "../../../../packages/tend/src/ports"
import { openTend } from "../../../../packages/tend/src/tend"
import { contract, fakeLookup, fakeRoster, type MakeProposingBench } from "../../../../packages/tend/src/testing/index"
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake"
import { localMachine } from "../../../../packages/world/src/index"
import { answerOf, boards, shownBoard, starterOf } from "../boards/index"
import type { Registry } from "../registry/index"
import { openWriter } from "../state/index"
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

const entry = (id: TendyId, role: string, parent: TendyId | null): RosterEntry => ({ id, name: id, role: RoleId.spelled(role), parent, machine: localMachine(), worktree: null, state: { kind: "idle" }, helping: null })

const unused = async () => refused("unreachable", "not on the proposing bench")

const proposing: MakeProposingBench = async (tools, roles) => {
  const fake = fakeWorld(FAKE_START)
  const opened = await openWriter(fake.world, "/bench/state", "the proposing bench", [])
  if (opened.kind !== "opened") throw new Error(`the bench state did not open: ${opened.kind}`)
  const writer = opened.writer
  const roster = fakeRoster([entry(HOME, GARDENER, null)])
  const registry = registryOf(tools, [GARDENER_ROLE, ...roles])
  const starter = (tendy: TendyId) => {
    const found = roster.roster().entries.find((one) => one.id === tendy)
    return starterOf(found === undefined ? null : registry.role(found.role))
  }
  const layouts = boards({
    writer,
    world: fake.world,
    home: HOME,
    place: (tendy) => ({ kind: "here", name: tendy, starter: starter(tendy) }),
    catalogue: () => CORE_SOURCES,
    touched: () => {},
  })
  const calls = runtime({
    world: fake.world,
    machine: localMachine(),
    registry: () => registry,
    lookup: fakeLookup(roster),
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
    told: async () => ({ kind: "refused", refusal: { kind: { kind: "unreachable" }, why: "not on the proposing bench" } }),
    ask: unused,
    withdraw: unused,
    close: unused,
    draw: unused,
    page: unused,
    propose: async (tendy, edit) => answerOf(await layouts.propose({ kind: "tendy", tendy }, edit, { kind: "tendy", tendy })),
    handOff: unused,
  })
  let worn = 0
  return {
    home: HOME,
    wear: (role) => {
      worn += 1
      const wearer = entry(TendyId.spelled(`t-wearer-${worn}`), role, HOME)
      roster.put(wearer)
      return openTend(calls.tendyHand(wearer, { kind: "role", role: wearer.role }, { kind: "caller" })).tend
    },
    press: (call, input) => calls.press(HOME, call, input, null),
    board: (tendy) => shownBoard(writer.doc(), tendy, starter(tendy)),
  }
}

contract.proposals(proposing)
