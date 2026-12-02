import { describe, expect, test } from "bun:test"
import { RoleId, TendyId, type Json, type PickEntry } from "../../../../packages/protocol/src/index"
import { laddersIn } from "../models/ladders"
import { isModels, servingOf, ANYTHING } from "../models/routing"
import { roleRuns } from "./roles"

const GARDEN = TendyId.spelled("shed")

const BUILDER = RoleId.spelled("builder")

const OLDER: Json = { name: "main", rungs: [{ program: "lamp", credential: { kind: "own" }, model: null, effort: null }], onWarning: "handOff", returnOnReset: false, onRefusal: { program: "lamp", credential: null, model: null, effort: null, back: "stay" }, serves: ["rest"] }

const UNREADABLE: Json = { kind: "models", name: 7, cards: "none" }

const ACCOUNTS: Json = { kind: "accounts", name: "Lamp", applies: { kind: "roles", roles: ["builder"] }, start: "own", cards: [{ id: "own", program: "lamp", credential: { kind: "own" }, serves: [{ kind: "model", model: "lamp-small" }, { kind: "model", model: "lamp-large" }], restore: true, at: { x: 0, y: 0 } }], lines: [] }

const MODELS: Json = { kind: "models", name: "Builder", applies: { kind: "roles", roles: ["builder"] }, start: "large", cards: [{ id: "large", target: { kind: "model", model: "lamp-large" }, effort: null, at: { x: 0, y: 0 } }], lines: [] }

const LAMP = { name: "lamp", kind: "claude-code", shown: "lamp", on: true, models: { listed: { models: [{ id: "lamp-small", name: "Lamp small", efforts: ["low", "high"] }, { id: "lamp-large", name: "Lamp large", efforts: ["high"] }], at: 0 } }, accounts: [] } as unknown as PickEntry

const runsOver = (stored: readonly Json[]) => {
  const maps = () => laddersIn(stored as Json)
  return roleRuns({
    roles: () => [{ id: "builder", name: "Builder" }],
    served: (_, role) => servingOf(maps(), role, [GARDEN], ANYTHING),
    nextStart: () => ({ kind: "on", route: { program: LAMP.name, credential: { kind: "own" }, model: null, effort: null } }),
    maps,
    own: () => stored as never,
    around: () => [GARDEN],
    named: () => "Shed",
    programs: () => [{ name: LAMP.name, machine: "local" }],
    here: "local",
    picks: async () => ({ kind: "read", picks: { entries: [LAMP], ladders: [] } }),
  })
}

describe("a role's set rebuilds only that role's own map", () => {
  test("a model set beside an older-shaped item and an unreadable one keeps both exactly as stored, and only the role's models map changes", async () => {
    const stored = [OLDER, UNREADABLE, ACCOUNTS, MODELS]
    const composed = await runsOver(stored).compose(GARDEN, [{ role: BUILDER, decl: { part: "models", critical: null }, value: [{ model: "lamp-small", effort: null }], was: [{ model: "lamp-large", effort: null }] }], (label) => `${label} moved`)
    const own = composed.kind === "composed" ? (composed.own as readonly Json[]) : []
    const builder = laddersIn(own as Json).filter(isModels).find((one) => String(one.name) === "Builder")
    expect(composed.kind).toBe("composed")
    expect([JSON.stringify(own[0]), JSON.stringify(own[1]), JSON.stringify(own[2])]).toEqual([JSON.stringify(OLDER), JSON.stringify(UNREADABLE), JSON.stringify(ACCOUNTS)])
    expect([own.length, builder?.cards.map((card) => card.target)]).toEqual([4, [{ kind: "model", model: "lamp-small" }]] as never)
  })
})
