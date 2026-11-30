import { expect, test } from "bun:test"
import { resolve } from "node:path"

import { loadRegistry, type Registry } from "../apps/daemon/src/registry/index"
import { CallName, toolkitOf } from "../packages/tend/src/ids"
import { realWorld } from "../packages/world/src/real"

const ROOT = resolve(import.meta.dir, "..")
const CALLS_NAMED = /`([a-z-]+\.[a-zA-Z]+)`/g

const registry = async (): Promise<Registry> => {
  const loaded = await loadRegistry(realWorld().files, (path) => import(path), [ROOT], [])
  if (loaded.kind === "refused") throw new Error(loaded.why)
  return loaded.registry
}

const shipped = (code: Registry, call: string): boolean => {
  const parsed = CallName.parse(call)
  if (parsed.kind === "refused") return false
  const open = code.toolkit(toolkitOf(parsed.id))?.opens[call.slice(call.indexOf(".") + 1)]
  return code.tool(parsed.id) !== null || open !== undefined
}

test("every tool a shipped tool's words or a shipped role's skill names in backticks is a tool a shipped toolkit has", async () => {
  const code = await registry()
  const says = code.toolkits().flatMap((toolkit) => [...Object.entries(toolkit.tools), ...Object.entries(toolkit.opens)].map(([name, tool]) => [`${toolkit.id}.${name}`, tool.says] as const))
  const skills = code.roles().flatMap((info) => (code.role(info.id)?.skills ?? []).map((skill) => [`${info.id}'s ${skill.name}`, skill.body] as const))
  const unknown = [...says, ...skills].flatMap(([where, words]) => [...words.matchAll(CALLS_NAMED)].map((found) => found[1]!).filter((call) => !shipped(code, call)).map((call) => `${where} names ${call}`))
  expect(unknown).toEqual([])
})
