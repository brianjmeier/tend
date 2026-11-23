import { describe, expect, test } from "bun:test"

import { RoleId, TendyId, ToolkitId } from "../../protocol/src/index"
import { localMachine } from "../../world/src/index"
import { done } from "./answers"
import { carriedWhy, holding, type Code, type KeptCarry } from "./holding"
import type { RosterEntry } from "./ports"
import { defineRole, type Role } from "./role"
import { defineToolkit, type Toolkit } from "./toolkit"

const GARDEN = TendyId.spelled("t-garden")

const kit = (id: string, base: boolean): Toolkit =>
  defineToolkit({ id, name: id, settings: [], secrets: [], tools: { look: { says: "Looks", input: {}, onlyReads: true, call: async () => done("looked", 0) } }, listens: [], publishes: {}, base, supervises: null, parts: {}, components: {}, ended: async () => {} })

const role = (id: string, carries: readonly string[]): Role => defineRole({ id, tools: [], listens: [], skills: [], settings: [], secrets: [], board: "board.blank", helpers: [], carries, worksIn: { kind: "folder" } })

const codeOf = (toolkits: readonly Toolkit[], roles: readonly Role[]): Code => ({ role: (id) => roles.find((one) => one.id === id) ?? null, toolkit: (id) => toolkits.find((one) => one.id === id) ?? null })

const wearing = (wears: string): RosterEntry => ({ id: GARDEN, name: "garden", role: RoleId.spelled(wears), parent: null, machine: localMachine(), worktree: null, state: { kind: "idle" }, helping: null, turns: 0, result: null })

const keptAt = (wears: string, toolkit: string): KeptCarry => ({ role: RoleId.spelled(wears), toolkit: ToolkitId.spelled(toolkit), at: GARDEN })

describe("what a Tendy holds of what its role carries, and what the settings page says it carries, are one answer", () => {
  test("a Tendy holds exactly the toolkits whose lines carry no fault: its file's and a garden's, and none of a pair naming a role gone, a toolkit every role holds, or one its file already carries", () => {
    const code = codeOf([kit("hours", false), kit("lamp", false), kit("tally", true)], [role("keeper", ["hours"]), role("builder", [])])
    const kept = [keptAt("builder", "lamp"), keptAt("builder", "tally"), keptAt("night-owl", "lamp"), keptAt("keeper", "hours")]
    const held = holding(() => code, () => kept, () => [])
    const page = (wears: string): readonly ToolkitId[] =>
      carriedWhy(code, [RoleId.spelled(wears)], kept)
        .filter((one) => one.role === wears && one.fault === null)
        .map((one) => one.toolkit)
    const roles = ["keeper", "builder", "night-owl"]
    expect(roles.map((wears) => held.holds(wearing(wears)).toolkits)).toEqual(roles.map(page))
    expect(roles.map((wears) => held.starting(RoleId.spelled(wears), wearing("builder"), []).toolkits)).toEqual(roles.map(page))
  })
})
