import { describe, expect, test } from "bun:test"
import { resolve } from "node:path"

import { GARDENER, RoleId } from "../../../../packages/protocol/src/index"
import { CallName } from "../../../../packages/tend/src/ids"
import { defineRole, defineTool } from "../../../../packages/tend/src/index"
import { memFiles } from "../../../../packages/world/src/fake"
import { realWorld } from "../../../../packages/world/src/real"
import { entries, loadRegistry, type Loaded, type Registry } from "./index"

const ACCEPTANCE = resolve(import.meta.dir, "../../../../tests/acceptance/code")

const registryOf = (loaded: Loaded): Registry => {
  if (loaded.kind === "refused") throw new Error(loaded.why)
  return loaded.registry
}

const bare = (id: string, tools: readonly string[]) => defineRole({ id, tools, listens: [], supervises: [], skills: [], settings: [], secrets: [], template: "garden", helpers: [], supervisedBy: [], worksIn: { kind: "folder" } })

const shelf = defineTool({
  id: "shelf",
  settings: [],
  secrets: [],
  actions: { peek: { says: "The items on the shelf.", input: {}, onlyReads: true, call: async () => ({ kind: "refused", refusal: { kind: { kind: "invalid" }, why: "unused" } }) } },
  listens: [],
  publishes: {},
  ended: async () => {},
})

const planted = async (modules: Readonly<Record<string, unknown>>) => {
  const files = memFiles()
  await files.createDirAll("/code/tools")
  await files.createDirAll("/code/roles")
  for (const path of Object.keys(modules)) await files.writeAtomic(path, new Uint8Array())
  return { files, load: async (path: string) => modules[path] }
}

describe("the registry", () => {
  test("reads the code folder's roles and tools once, the Gardener first and pickable roles after it", async () => {
    const registry = registryOf(await loadRegistry(realWorld().files, (path) => import(path), ACCEPTANCE))
    expect(registry.roles().map((role): readonly (string | number | boolean)[] => [role.id, role.slot, role.pickable])).toEqual([
      ["gardener", 0, false],
      ["builder", 1, true],
      ["fixer", 2, true],
      ["reviewer", 3, true],
      ["safety", 4, false],
      ["safety-reviewer", 5, false],
    ])
    expect(registry.action(CallName.spelled("shelf.put"))?.says).toBe("Puts an item on the garden's shelf.")
  })

  test("a role a supervising role lists as a helper is one a started Tendy cannot wear; one only a non-supervising role lists still is", async () => {
    const watch = defineRole({ id: "watch", tools: [], listens: [], supervises: [{ id: "all", when: async () => true, then: async () => ({ kind: "allow", reason: "watched", words: null }) }], skills: [], settings: [], secrets: [], template: "blank", helpers: ["aide"], supervisedBy: [], worksIn: { kind: "folder" } })
    const lead = defineRole({ id: "lead", tools: [], listens: [], supervises: [], skills: [], settings: [], secrets: [], template: "garden", helpers: ["lead"], supervisedBy: [], worksIn: { kind: "folder" } })
    const { files, load } = await planted({ "/code/tools/shelf.ts": { default: shelf }, "/code/roles/gardener.ts": { default: bare(GARDENER, []) }, "/code/roles/watch.ts": { default: watch }, "/code/roles/aide.ts": { default: bare("aide", []) }, "/code/roles/lead.ts": { default: lead } })
    const registry = registryOf(await loadRegistry(files, load, "/code"))
    expect(registry.roles().map((role): readonly (string | boolean)[] => [role.id, role.pickable])).toEqual([["gardener", false], ["aide", false], ["lead", true], ["watch", false]])
  })

  test("a role is named by its id's words, the first one capitalized", async () => {
    const { files, load } = await planted({ "/code/tools/shelf.ts": { default: shelf }, "/code/roles/gardener.ts": { default: bare(GARDENER, []) }, "/code/roles/shelf-keeper.ts": { default: bare("shelf-keeper", []) } })
    const registry = registryOf(await loadRegistry(files, load, "/code"))
    expect(registry.roles().map((role) => role.name)).toEqual(["Gardener", "Shelf keeper"])
  })

  test("lists a role's calls under the names a program sees, each with what it says and its input", async () => {
    const registry = registryOf(await loadRegistry(realWorld().files, (path) => import(path), ACCEPTANCE))
    const listed = registry.listing(RoleId.spelled("builder"))
    expect(listed.map((one): readonly string[] => [one.call, one.mcp])).toEqual([
      ["crew.start", "crew_start"],
      ["crew.mail", "crew_mail"],
      ["crew.takeRole", "crew_takeRole"],
      ["shelf.peek", "shelf_peek"],
      ["shelf.put", "shelf_put"],
    ])
    expect(listed[4]!.input).toMatchObject({ type: "object", properties: { item: { type: "string" } }, required: ["item"] })
  })

  test("refuses a code folder with no Gardener", async () => {
    const { files, load } = await planted({ "/code/tools/shelf.ts": { default: shelf }, "/code/roles/builder.ts": { default: bare("builder", ["shelf.peek"]) } })
    expect(await loadRegistry(files, load, "/code")).toEqual({ kind: "refused", why: `/code/roles holds no ${GARDENER}: Home's Tendy wears it` })
  })

  test("refuses a role that picks a call no tool has, and a file that holds no role", async () => {
    const picking = await planted({ "/code/tools/shelf.ts": { default: shelf }, "/code/roles/gardener.ts": { default: bare("gardener", ["shelf.nope"]) } })
    const empty = await planted({ "/code/roles/gardener.ts": { default: { id: "gardener" } } })
    expect([await loadRegistry(picking.files, picking.load, "/code"), await loadRegistry(empty.files, empty.load, "/code")]).toEqual([
      { kind: "refused", why: "/code/roles/gardener.ts: gardener picks shelf.nope, which no tool has" },
      { kind: "refused", why: "/code/roles/gardener.ts does not default-export a role made by defineRole" },
    ])
  })

  test("refuses a role supervised by a role that is not loaded, or by one that neither supervises nor listens, naming the file, the role and the name; one that only listens is taken", async () => {
    const supervisedBy = (supervisors: readonly string[]) => defineRole({ id: "gardener", tools: [], listens: [], supervises: [], skills: [], settings: [], secrets: [], template: "home", helpers: [], supervisedBy: supervisors, worksIn: { kind: "folder" } })
    const judge = defineRole({ id: "safety", tools: [], listens: [], supervises: [{ id: "all", when: async () => true, then: async () => ({ kind: "allow", reason: "fine", words: null }) }], skills: [], settings: [], secrets: [], template: "blank", helpers: [], supervisedBy: [], worksIn: { kind: "folder" } })
    const missing = await planted({ "/code/roles/gardener.ts": { default: supervisedBy(["safety"]) } })
    const idle = await planted({ "/code/roles/gardener.ts": { default: supervisedBy(["builder"]) }, "/code/roles/builder.ts": { default: bare("builder", []) } })
    const good = await planted({ "/code/roles/gardener.ts": { default: supervisedBy(["safety"]) }, "/code/roles/safety.ts": { default: judge } })
    const lookout = defineRole({ id: "lookout", tools: [], listens: [{ id: "glance", every: 60_000, when: async () => null, then: async () => ({ kind: "settled" }) }], supervises: [], skills: [], settings: [], secrets: [], template: "blank", helpers: [], supervisedBy: [], worksIn: { kind: "folder" } })
    const listening = await planted({ "/code/roles/gardener.ts": { default: supervisedBy(["lookout"]) }, "/code/roles/lookout.ts": { default: lookout } })
    expect([await loadRegistry(missing.files, missing.load, "/code"), await loadRegistry(idle.files, idle.load, "/code")]).toEqual([
      { kind: "refused", why: "/code/roles/gardener.ts: gardener is supervised by safety, which no role in /code/roles is" },
      { kind: "refused", why: "/code/roles/gardener.ts: gardener is supervised by builder, which neither supervises nor listens" },
    ])
    expect(registryOf(await loadRegistry(good.files, good.load, "/code")).role(GARDENER)?.supervisedBy).toEqual([RoleId.spelled("safety")])
    expect(registryOf(await loadRegistry(listening.files, listening.load, "/code")).role(GARDENER)?.supervisedBy).toEqual([RoleId.spelled("lookout")])
  })

  test("a tool in a folder of its own is read from its index.ts, and the files beside it are not tools", async () => {
    const gardener = bare("gardener", ["shelf.peek"])
    const { files, load } = await planted({ "/code/tools/shelf/index.ts": { default: shelf }, "/code/tools/shelf/items.ts": {}, "/code/tools/shelf/index.test.ts": {}, "/code/roles/gardener.ts": { default: gardener } })
    await files.writeAtomic("/code/tools/notes.md", new Uint8Array())

    const registry = registryOf(await loadRegistry(files, load, "/code"))

    expect(registry.listing(RoleId.spelled("gardener")).map((listed) => listed.call)).toEqual([CallName.spelled("shelf.peek")])
    expect(await entries(files, "/code")).toEqual(["/code/tools/shelf/index.ts", "/code/roles/gardener.ts"])
  })

  test("refuses a code folder that is not there", async () => {
    expect(await loadRegistry(memFiles(), async () => null, "/nowhere")).toEqual({ kind: "refused", why: "/nowhere/tools does not exist: the code folder holds tools/ and roles/" })
  })
})
