import { expect, test } from "bun:test"
import { resolve } from "node:path"

import { loadRegistry, type Registry } from "../apps/daemon/src/registry/index"
import { DERIVED_PROVIDED } from "../apps/daemon/src/settings/test-support/provided"
import { PROCEDURES } from "../packages/protocol/src/index"
import { CallName } from "../packages/tend/src/ids"
import { realWorld } from "../packages/world/src/real"

const ROOT = resolve(import.meta.dir, "..")
const CALLS_NAMED = /`([a-z-]+\.[a-zA-Z]+)`/g

const registry = async (): Promise<Registry> => {
  const loaded = await loadRegistry(realWorld().files, (path) => import(path), [ROOT], DERIVED_PROVIDED)
  if (loaded.kind === "refused") throw new Error(loaded.why)
  return loaded.registry
}

const DERIVED_CALLS: readonly string[] = Object.values(PROCEDURES).flatMap((procedure) => (procedure.tool?.calls ?? []))

const shipped = (code: Registry, call: string): boolean => {
  const parsed = CallName.parse(call)
  if (parsed.kind === "refused") return false
  return code.tool(parsed.id) !== null || DERIVED_CALLS.includes(call)
}

test("every tool a shipped tool's words or a shipped role's skill names in backticks is a tool a shipped toolkit has or one Tend derives from its own procedures", async () => {
  const code = await registry()
  const says = code.toolkits().flatMap((toolkit) => Object.entries(toolkit.tools).map(([name, tool]) => [`${toolkit.id}.${name}`, tool.says] as const))
  const skills = code.roles().flatMap((info) => (code.role(info.id)?.skills ?? []).map((skill) => [`${info.id}'s ${skill.name}`, skill.body] as const))
  const unknown = [...says, ...skills].flatMap(([where, words]) => [...words.matchAll(CALLS_NAMED)].map((found) => found[1]!).filter((call) => !shipped(code, call)).map((call) => `${where} names ${call}`))
  expect(unknown).toEqual([])
})

test("every role a person talks to holds board.note, board.erase and board.kit, so it composes visual notes on its own board; Safety's reviewer, which nobody talks to, holds none", async () => {
  const roles = await Promise.all(["builder", "fixer", "gardener", "reader", "reviewer", "safety-reviewer"].map(async (id) => (await import(`./${id}/index`)).default as { readonly id: string; readonly tools: readonly string[] }))
  expect(roles.map((role) => [role.id, ["board.note", "board.erase", "board.kit"].filter((call) => role.tools.includes(call))])).toEqual([
    ["builder", ["board.note", "board.erase", "board.kit"]],
    ["fixer", ["board.note", "board.erase", "board.kit"]],
    ["gardener", ["board.note", "board.erase", "board.kit"]],
    ["reader", ["board.note", "board.erase", "board.kit"]],
    ["reviewer", ["board.note", "board.erase", "board.kit"]],
    ["safety-reviewer", []],
  ])
})

test("every shipped role that holds board.note receives the visual-kit skill via holding", async () => {
  const { roleHeld } = await import("../packages/tend/src/holding")
  const code = await registry()
  const checked = code.roles().map((info) => {
    const held = roleHeld(code, info.id)
    const hasNote = held.tools.some((one) => one.call === "board.note")
    const hasSkill = held.skills.some((one) => String(one.name) === "visual-kit")
    return [String(info.id), hasNote, hasSkill] as const
  })
  expect(checked.filter(([, hasNote, hasSkill]) => hasNote && !hasSkill)).toEqual([])
  expect(checked.some(([, hasNote, hasSkill]) => hasNote && hasSkill)).toBe(true)
})

test("every shipped role that holds files.give also holds board.note, so files.give's word to draw on the board instead is a thing that role can do", async () => {
  const code = await registry()
  const giving = code.roles().flatMap((info) => {
    const role = code.role(info.id)
    return role !== null && role.tools.some((tool) => tool === "files.give") ? [[info.id, role.tools.some((tool) => tool === "board.note")] as const] : []
  })
  expect([giving.length > 0, giving.filter(([, notes]) => !notes).map(([id]) => id)]).toEqual([true, []])
})

test("every shipped role that holds a board tool whose words say to read board.sources also holds board.sources, so those words name a thing that role can do", async () => {
  const code = await registry()
  const pointing = code.toolkits().flatMap((toolkit) => Object.entries(toolkit.tools).flatMap(([name, tool]) => (tool.says.includes("board.sources") && name !== "sources" ? [`${toolkit.id}.${name}`] : [])))
  const told = code.roles().flatMap((info) => {
    const role = code.role(info.id)
    return role !== null && role.tools.some((tool) => pointing.includes(tool)) ? [[info.id, role.tools.some((tool) => tool === "board.sources")] as const] : []
  })
  expect([pointing.length > 0, told.length > 0, told.filter(([, reads]) => !reads).map(([id]) => id)]).toEqual([true, true, []])
})

test("every shipped role that mails a Tendy can also tell it an fyi, and take that fyi back", async () => {
  const code = await registry()
  const mailing = code.roles().flatMap((info) => {
    const role = code.role(info.id)
    return role !== null && role.tools.includes(CallName.spelled("messages.mail")) ? [role] : []
  })
  expect(mailing.length).toBeGreaterThan(0)
  expect(mailing.filter((role) => !role.tools.includes(CallName.spelled("messages.fyi")) || !role.tools.includes(CallName.spelled("messages.unfyi"))).map((role) => role.id)).toEqual([])
})
